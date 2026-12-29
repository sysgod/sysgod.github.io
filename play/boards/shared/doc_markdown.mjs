// Markdown in and out of a document, for agents, for files and for what is pasted. Looks Markdown has no signs for (colour, a person) come
// out as plain words. A person and a day are written as links: [@Вадим](person:vadim), [срок](day:2026-12-31).
import { dayInWords } from "./doc_dates.mjs";
import { lettersIn, plainText, runsIn, styleOf, textOfLetters } from "./doc_marks.mjs";

const INLINE = /(\\[\\*_~`[\]#>-]|\*\*(?=\S)[^\n]+?\*\*|__(?=\S)[^\n]+?__|~~(?=\S)[^~\n]+~~|`[^`\n]+`|\*(?=\S)[^*\n]+\*|(?<![\wа-яё])_(?=\S)[^_\n]+_(?![\wа-яё])|\[[^\]\n]+\]\([^)\s]+\))/gi;
const LANGUAGE_LINE = /^\s*```/;

function lettersFrom(text, marks) {
  return text.split(INLINE).filter(Boolean).flatMap(piece => {
    const add = more => ({ ...marks, ...more });
    if (/^\\.$/.test(piece)) {
      return [{ text: piece[1], style: styleOf(marks) }];
    }
    if (piece.length > 4 && /^(\*\*|__)[^]*\1$/.test(piece)) {
      return lettersFrom(piece.slice(2, -2), add({ bold: true }));
    }
    if (piece.length > 4 && /^~~[^]*~~$/.test(piece)) {
      return lettersFrom(piece.slice(2, -2), add({ strike: true }));
    }
    if (piece.length > 2 && /^`[^`]+`$/.test(piece)) {
      return [...piece.slice(1, -1)].map(letter => ({ text: letter, style: styleOf(add({ code: true })) }));
    }
    if (piece.length > 2 && /^(\*|_)[^]*\1$/.test(piece)) {
      return lettersFrom(piece.slice(1, -1), add({ italic: true }));
    }
    const link = piece.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    const chip = link?.[2].match(/^(person|day):(.+)$/);
    if (chip) {
      return [{ text: chip[1] === "day" ? "" : link[1], style: styleOf(chip[1] === "day" ? { day: chip[2] } : { person: chip[2] }) }]
        .filter(letter => letter.style);
    }
    return link ? lettersFrom(link[1], add({ link: link[2] })) : [...piece].map(letter => ({ text: letter, style: styleOf(marks) }));
  });
}

export const inlineFromMarkdown = text => textOfLetters(lettersFrom(text, {}));

export function blocksFromMarkdown(given) {
  const blocks = [];
  let code = null;
  let isGap = false;
  const lines = String(given).replace(/\r\n?/g, "\n").split("\n");
  for (const line of lines) {
    if (LANGUAGE_LINE.test(line)) {
      if (code) {
        blocks.push({ kind: "code", text: plainText(code.join("\n")) });
        code = null;
      } else {
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    const item = line.match(/^(\s*)([-*•]|\d+[.)])\s+(?:\[([ xXхХ])\]\s*)?(.*)$/);
    if (!line.trim()) {
      // One empty line only parts two paragraphs; the second one in a row is an empty paragraph.
      if (isGap) {
        blocks.push({ kind: "p", text: "" });
      }
      isGap = !isGap && blocks.length > 0;
      continue;
    }
    isGap = false;
    if (heading) {
      blocks.push({ kind: `h${Math.min(3, heading[1].length)}`, text: inlineFromMarkdown(heading[2]) });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ kind: "line", text: "" });
    } else if (item) {
      const level = Math.min(5, Math.floor(item[1].replace(/\t/g, "  ").length / 2));
      const kind = item[3] !== undefined ? "check" : /\d/.test(item[2]) ? "number" : "bullet";
      blocks.push({ kind, text: inlineFromMarkdown(item[4]), ...(level ? { level } : {}), ...(/[xXхХ]/.test(item[3] || "") ? { done: 1 }
        : {}) });
    } else if (/^\s*>/.test(line)) {
      const words = line.replace(/^\s*>\s?/, "");
      const callout = words.match(/^\[!([^\]\s]{1,16})\]\s*(.*)$/);
      blocks.push(callout ? { kind: "callout", icon: callout[1], text: inlineFromMarkdown(callout[2]) }
        : { kind: "quote", text: inlineFromMarkdown(words) });
    } else {
      blocks.push({ kind: "p", text: inlineFromMarkdown(line) });
    }
  }
  if (code) {
    blocks.push({ kind: "code", text: plainText(code.join("\n")) });
  }
  return blocks;
}

function runToMarkdown({ text, marks }) {
  if (marks.removed) {
    return "";
  }
  if (marks.day) {
    return dayInWords(marks.day);
  }
  if (marks.code) {
    return `\`${text}\``;
  }
  const [, before, words, after] = text.match(/^(\s*)([^]*?)(\s*)$/);
  if (!words) {
    return text;
  }
  const safe = words.replace(/([\\*`~[\]])/g, "\\$1");
  const signs = [marks.strike && "~~", marks.bold && "**", marks.italic && "*"].filter(Boolean);
  const inner = signs.reduceRight((inside, sign) => `${sign}${inside}${sign}`, safe);
  return `${before}${marks.link ? `[${inner}](${marks.link})` : inner}${after}`;
}

export const inlineToMarkdown = text => runsIn(text).map(runToMarkdown).join("");

// wordsOfThing(ref): the words that stand for an embedded thing.
export function markdownOf(blocks, { wordsOfThing = () => "[вещь с доски]" } = {}) {
  const lines = [];
  let number = 0;
  blocks.forEach((block, index) => {
    const { kind, text, level = 0, done, icon, ref } = block;
    const indent = "  ".repeat(level);
    const words = kind === "code" ? lettersIn(text).map(letter => letter.text).join("") : inlineToMarkdown(text);
    number = kind === "number" ? number + 1 : 0;
    const before = blocks[index - 1];
    if (kind === "p" && before?.kind === "p") {
      lines.push("");
    }
    if (kind === "p" && !words) {
      return;
    }
    lines.push({ h1: `# ${words}`, h2: `## ${words}`, h3: `### ${words}`, bullet: `${indent}- ${words}`,
      number: `${indent}${number}. ${words}`, check: `${indent}- [${done ? "x" : " "}] ${words}`, quote: `> ${words}`,
      callout: `> [!${icon || "💡"}] ${words}`, code: `\`\`\`\n${words}\n\`\`\``, line: "---", embed: wordsOfThing(ref) }[kind]
      ?? words);
  });
  return lines.join("\n");
}
