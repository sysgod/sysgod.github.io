// The part of YAML that descriptions of clouds are written in: maps, lists, words in quotes, rows kept with | and >, short tags (!Ref,
// !Sub).
// Anchors and links between parts are not followed, so a small text never becomes a huge one.
const LIMITS = { rows: 60000, depth: 60 };

function scalar(given) {
  const text = given.trim();
  const tag = text.match(/^!(\w+)\s*([\s\S]*)$/);
  if (tag) {
    const inner = scalar(tag[2]);
    return tag[1] === "Ref" ? { Ref: inner } : { [`Fn::${tag[1]}`]: inner };
  }
  if (/^\[[\s\S]*\]$/.test(text)) {
    return splitFlow(text.slice(1, -1)).map(scalar);
  }
  if (/^\{[\s\S]*\}$/.test(text)) {
    return Object.fromEntries(splitFlow(text.slice(1, -1)).map(part => [String(scalar(part.slice(0, part.indexOf(":")))),
      scalar(part.slice(part.indexOf(":") + 1))]));
  }
  if (/^"[\s\S]*"$/.test(text)) {
    try {
      return JSON.parse(text);
    } catch {
      return text.slice(1, -1);
    }
  }
  if (/^'[\s\S]*'$/.test(text)) {
    return text.slice(1, -1).replace(/''/g, "'");
  }
  return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : { true: true, false: false, null: null, "~": null, "": null }[text]
    ?? (text || null);
}

function splitFlow(text) {
  const parts = [];
  let [depth, quote, start] = [0, "", 0];
  for (let at = 0; at <= text.length; at++) {
    const letter = text[at];
    if (at === text.length || (letter === "," && !depth && !quote)) {
      text.slice(start, at).trim() && parts.push(text.slice(start, at).trim());
      start = at + 1;
    } else if (quote) {
      quote = letter === quote ? "" : quote;
    } else if (letter === "\"" || letter === "'") {
      quote = letter;
    } else {
      depth += "[{".includes(letter) ? 1 : "]}".includes(letter) ? -1 : 0;
    }
  }
  return parts;
}

const withoutRemark = text => text.replace(/^((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^"'#]|(?<=\S)#)*?)\s+#.*$/, "$1");
const KEY = /^("(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'#[{][^#]*?)\s*:(?:\s+([\s\S]*))?$/;

export function readYaml(text) {
  const rows = String(text).replace(/\r/g, "").replace(/\t/g, "  ").split("\n").slice(0, LIMITS.rows + 1);
  if (rows.length > LIMITS.rows) {
    throw new Error("Файл слишком длинный");
  }
  let at = 0;
  const indentOf = row => row.search(/\S/);
  const skip = () => {
    while (at < rows.length && (!rows[at].trim() || /^\s*#/.test(rows[at]) || /^(?:---|\.\.\.)\s*$/.test(rows[at]))) {
      at += 1;
    }
  };
  const keptRows = (indent, isFolded) => {
    const kept = [];
    while (at < rows.length && (!rows[at].trim() || indentOf(rows[at]) > indent)) {
      kept.push(rows[at]);
      at += 1;
    }
    const least = Math.min(...kept.filter(row => row.trim()).map(indentOf), Infinity);
    return kept.map(row => row.slice(Number.isFinite(least) ? least : 0)).join(isFolded ? " " : "\n").trim();
  };
  const valueAfter = (rest, indent, depth) => {
    const words = withoutRemark(rest || "").trim();
    const block = words.match(/^(?:!(\w+)\s+)?([|>])[-+\d]*$/);
    if (block) {
      const kept = keptRows(indent, block[2] === ">");
      return block[1] ? { [`Fn::${block[1]}`]: kept } : kept;
    }
    const tag = words.match(/^!(\w+)$/);
    if (words && !tag) {
      return scalar(words);
    }
    skip();
    const next = at < rows.length ? indentOf(rows[at]) : -1;
    const inner = next > indent || (next === indent && rows[at].trim().startsWith("- ")) ? read(next, depth + 1) : null;
    return tag ? { [tag[1] === "Ref" ? "Ref" : `Fn::${tag[1]}`]: inner } : inner;
  };
  function read(indent, depth) {
    if (depth > LIMITS.depth) {
      throw new Error("Файл устроен слишком сложно");
    }
    const isList = /^-(?:\s|$)/.test(rows[at].trim());
    const result = isList ? [] : {};
    for (skip(); at < rows.length && indentOf(rows[at]) === indent; skip()) {
      const row = rows[at].trim();
      if (isList) {
        if (!/^-(?:\s|$)/.test(row)) {
          break;
        }
        const inner = row.slice(1).trim();
        if (KEY.test(withoutRemark(inner)) && !/^["'[{]/.test(inner)) {
          const step = indent + rows[at].trim().search(/[^-\s]/);
          rows[at] = " ".repeat(step) + inner;
          result.push(read(step, depth + 1));
        } else {
          at += 1;
          result.push(valueAfter(inner, indent, depth));
        }
        continue;
      }
      const [, name, rest] = withoutRemark(row).match(KEY) || [];
      if (name === undefined) {
        throw new Error(`Строка ${at + 1}: не читается «${row.slice(0, 40)}»`);
      }
      at += 1;
      const key = String(scalar(name));
      const value = valueAfter(rest, indent, depth);
      Object.defineProperty(result, key, { value, enumerable: true, configurable: true, writable: true });
    }
    return result;
  }
  skip();
  return at < rows.length ? read(indentOf(rows[at]), 0) : null;
}
