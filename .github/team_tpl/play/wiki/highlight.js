// Colours for code: comments, strings, numbers, key words. Pieces of plain text come out, the page makes elements of them.
import { make } from "./dom.js";

const words = text => new Set(text.split(" "));
const C_LIKE = words("abstract as async await base bool break byte case catch char class const continue default delegate delete do double else enum "
  + "event explicit export extends extern false finally float for foreach from function get goto if implements import in instanceof int interface "
  + "internal is let lock long namespace new null object of operator out override params private protected public readonly ref return sealed set "
  + "short sizeof static string struct super switch this throw true try type typeof undefined using var virtual void volatile while with yield");
const LANGUAGES = {
  python: { keys: words("and as assert async await break class continue def del elif else except False finally for from global if import in is "
    + "lambda None nonlocal not or pass raise return True try while with yield self"), comment: "#" },
  sql: { keys: words("select from where and or not in insert into values update set delete create table index view join left right inner on group "
    + "by order having limit as distinct null primary key exists case when then else end union all like between is desc asc"),
      comment: "--",
  isLoose: true },
  shell: { keys: words("if then else elif fi for in do done while case esac function return export local echo cd exit set sudo"),
    comment: "#" },
  yaml: { keys: words("true false null yes no"), comment: "#" },
  ruby: { keys: words("alias and begin break case class def do else elsif end ensure false for if in module next nil not or redo rescue retry "
    + "return self super then true undef unless until when while yield"), comment: "#" },
  lua: { keys: words("and break do else elseif end false for function goto if in local nil not or repeat return then true until while"), comment: "--" },
  rust: { keys: words("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref "
    + "return self Self static struct super trait true type unsafe use where while bool char f32 f64 i32 i64 str u8 u32 u64 usize"), comment: "//" },
  go: { keys: words("break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package "
    + "range return select struct switch true type var bool byte error float64 int int64 rune string uint"), comment: "//" },
  css: { keys: words("important media supports keyframes from to"), comment: "/*" },
  html: { keys: words(""), comment: "<!--", isMarkup: true },
};
const NAMES = { py: "python", gdscript: "python", rb: "ruby", rs: "rust", golang: "go", bash: "shell", sh: "shell", powershell: "shell", ps1: "shell", cmd: "shell", yml: "yaml", toml: "yaml",
  ini: "yaml",
  xml: "html", svg: "html", scss: "css" };
const PLAIN = ["", "text", "txt", "plain", "md", "markdown", "log"];
export const LANGUAGE_LIST = ["text", "js", "ts", "csharp", "python", "json", "html", "css", "sql", "shell", "yaml", "cpp", "java",
  "kotlin", "glsl", "hlsl", "go", "rust", "php", "ruby", "swift", "dart", "lua", "gdscript", "powershell", "xml", "toml", "ini", "scss",
  "markdown"];
const LONGEST = 40000;

function ruleOf(name) {
  const language = LANGUAGES[NAMES[name] || name];
  const comments = { "//": "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/", "#": "#[^\\n]*", "--": "--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/", "/*": "\\/\\*[\\s\\S]*?\\*\\/",
    "<!--": "<!--[\\s\\S]*?-->" };
  const comment = language ? comments[language.comment] : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
  const strings = "\"(?:[^\"\\\\\\n]|\\\\.)*\"|'(?:[^'\\\\\\n]|\\\\.)*'|`(?:[^`\\\\]|\\\\.)*`";
  const markup = language?.isMarkup ? "|(?<tag><\\/?[\\w:-]+|\\/?>)" : "";
  return { language, rule: new RegExp(`(?<comment>${comment})|(?<string>${strings})${markup}|(?<number>\\b(?:0x[\\da-f]+|\\d[\\d_]*(?:\\.\\d+)?)\\b)`
    + "|(?<word>[A-Za-z_$][\\w$]*)", "gi") };
}

// [{ text, kind }], the texts joined are the same code.
export function codePieces(text, name) {
  const wanted = name.toLowerCase();
  if (PLAIN.includes(wanted) || text.length > LONGEST) {
    return [{ text, kind: "" }];
  }
  const { language, rule } = ruleOf(wanted);
  const keys = language ? language.keys : C_LIKE;
  const pieces = [];
  let at = 0;
  for (const match of text.matchAll(rule)) {
    const { comment, string, number, tag, word } = match.groups;
    const isKey = word && keys.has(language?.isLoose ? word.toLowerCase() : word);
    const isCall = word && !isKey && text[match.index + word.length] === "(";
    const kind = comment ? "comment" : string ? "string" : number ? "number" : tag || isKey ? "key" : isCall ? "call" : "";
    if (kind) {
      pieces.push({ text: text.slice(at, match.index), kind: "" }, { text: match[0], kind });
      at = match.index + match[0].length;
    }
  }
  pieces.push({ text: text.slice(at), kind: "" });
  return pieces.filter(piece => piece.text);
}

export const codeNodes = (text, name) => codePieces(text, name)
  .map(piece => (piece.kind ? make("span", { class: `code-${piece.kind}`, text: piece.text }) : document.createTextNode(piece.text)));
