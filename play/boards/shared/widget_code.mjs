// Code on the board: lines of one width with colours of a programmer's editor, laid out without a browser. Documents: doc_layout.mjs.
import { roundedBox } from "./shapes.mjs";
import { wrapClamped } from "./text.mjs";

const TITLE = 36;
export const MONO_WIDTH = 0.55;

const KEYWORDS = new Set(("abstract and as async await base bool boolean break case catch class const continue def default delete do "
  + "double elif "
  + "else end enum export extends extern false final finally float fn for foreach from func function get global if implements import "
    + "in int "
  + "interface internal is lambda let local long match mut namespace new nil none None not null object or out override package pass "
    + "private "
  + "protected public raise readonly ref return sealed select self set static string struct super switch this throw true True try type "
    + "typeof "
  + "undefined using var virtual void when where while with yield False SELECT FROM WHERE INSERT UPDATE DELETE JOIN ORDER BY GROUP AND OR")
  .split(" "));
// In this order: a comment, words in quotes, a number, a name, anything else.
const TOKEN = new RegExp([/(\/\/.*|\/\*.*?\*\/|^\s*#(?!include|region|if|end).*|--\s.*)/, /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)/,
  /(\b\d[\d_.]*\w*\b)/, /([A-Za-z_]\w*)/, /(\s+|.)/].map(part => part.source).join("|"), "g");
const CODE_COLORS = {
  light: { comment: "#667080", string: "#2b8a3e", number: "#c2410c", word: "#6741d9" },
  dark: { comment: "#a0a7b1", string: "#8ce99a", number: "#ffa94d", word: "#b197fc" },
};
const USUAL_SIZE = 14;
const LINE_SHARE = 20 / USUAL_SIZE;
export const CODE_SIZES = [10, 12, 14, 16, 20, 24, 32];
export const LANGUAGES = { "": "Не указан", js: "JavaScript", ts: "TypeScript", "c#": "C#", python: "Python", java: "Java", kotlin: "Kotlin",
  swift: "Swift", cpp: "C++", c: "C", go: "Go", rust: "Rust", php: "PHP", ruby: "Ruby", lua: "Lua", shader: "Shader (HLSL, GLSL)",
  sql: "SQL", json: "JSON", yaml: "YAML", xml: "XML", html: "HTML", css: "CSS", markdown: "Markdown", bash: "Bash",
  powershell: "PowerShell", diff: "Diff", text: "Просто текст" };

export function layoutCode(object) {
  const size = object.textSize || USUAL_SIZE;
  const step = size * LINE_SHARE;
  const head = object.noTitle ? 0 : TITLE;
  const lines = String(object.body || "").replace(/\r/g, "").replace(/\t/g, "    ").split("\n");
  const count = String(lines.length).length;
  const gutter = object.noNumbers ? 16 : count * size * MONO_WIDTH + 24;
  const letters = Math.max(4, Math.floor((object.width - gutter - 14) / (size * MONO_WIDTH)));
  const rows = [];
  lines.forEach((line, index) => {
    for (let start = 0; start === 0 || start < line.length; start += letters) {
      rows.push({ text: line.slice(start, start + letters), number: start ? "" : String(index + 1) });
    }
  });
  return { width: object.width, height: Math.round(Math.max(head ? 90 : 50, rows.length * step + head + 24)), rows, gutter, size, step, head,
    spots: [] };
}

export function drawCode(object, { theme }, { height, rows, gutter, size, step, head }) {
  const { x, y, width } = object;
  const colors = theme.board === "#17181b" ? CODE_COLORS.dark : CODE_COLORS.light;
  const parts = [{ path: roundedBox(x, y, width, height, 8), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 }];
  if (head) {
    const title = object.text || (object.language ? LANGUAGES[object.language] || object.language : "Код");
    parts.push({ path: `M${x} ${y + head}h${width}`, stroke: theme.sheetLine, strokeWidth: 1 },
      { lines: [{ text: wrapClamped(title, width - 28, 14, 1, true)[0], x: x + 14, y: y + 23 }],
        size: 14, bold: true, color: theme.muted, anchor: "start" });
  }
  const firstLine = y + head + 8 + size;
  const left = x + gutter;
  const byColor = new Map();
  rows.forEach((row, index) => {
    const down = firstLine + index * step;
    const add = (color, text, column) => byColor.set(color, [...(byColor.get(color) || []),
      { text, x: left + column * size * MONO_WIDTH, y: down }]);
    let column = 0;
    for (const [text, comment, string, number, word] of row.text.matchAll(TOKEN)) {
      const color = comment ? colors.comment : string ? colors.string : number ? colors.number : KEYWORDS.has(word) ? colors.word
        : theme.ink;
      if (text.trim()) {
        add(color, text, column);
      }
      column += [...text].length;
    }
  });
  parts.push({ lines: (object.noNumbers ? [] : rows).map((row, index) => ({ text: row.number, x: left - 12, y: firstLine + index * step }))
    .filter(line => line.text), size: size * 0.86, font: "mono", color: theme.muted, opacity: 0.7, anchor: "end" });
  // spacing: letters of a monospaced font stand exactly in columns, whichever font this computer has.
  byColor.forEach((lines, color) => parts.push({ lines, size, font: "mono", spacing: MONO_WIDTH, color, anchor: "start" }));
  return parts;
}
