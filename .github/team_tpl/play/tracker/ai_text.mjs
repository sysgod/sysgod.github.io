// The answer of the assistant as a page: Markdown to elements, never through innerHTML. A picture from the net is never loaded (its address
// could carry words away) and
// a link to a strange site shows its whole address before it opens. Shared file: change it in Tools/ServiceKit/page, then page_files.mjs
// copy.
import { el } from "./ai_kit.mjs";

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+(?:\*[^*\n]+)*\*\*)|(\*[^*\s][^*\n]*\*)|(~~[^~\n]+~~)|(!?\[[^\]\n]*\]\([^()\s]+(?:\([^()\s]*\)[^()\s]*)?\))|(\[\d{1,3}\])|(https:\/\/[^\s<>()"'\]]+)/g;

function inline(text, options) {
  const nodes = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    nodes.push(text.slice(last, match.index));
    last = match.index + match[0].length;
    const [whole, code, bold, italic, struck, link, source, address] = match;
    if (code) {
      nodes.push(el("code", {}, code.slice(1, -1)));
    } else if (bold) {
      nodes.push(el("strong", {}, ...inline(bold.slice(2, -2), options)));
    } else if (italic) {
      nodes.push(el("em", {}, ...inline(italic.slice(1, -1), options)));
    } else if (struck) {
      nodes.push(el("s", {}, ...inline(struck.slice(2, -2), options)));
    } else if (link) {
      const [, words, place] = link.match(/^!?\[([^\]]*)\]\((.+)\)$/);
      nodes.push(linkTo(words || place, place, options));
    } else if (source) {
      const number = Number(source.slice(1, -1));
      const found = options.sources?.[number - 1];
      nodes.push(found ? el("button", { type: "button", class: "ai-source", title: found.title,
        "aria-label": `Источник ${number}: ${found.title}`, onclick: () => options.openLink(found.link) }, String(number)) : whole);
    } else {
      nodes.push(linkTo(address, address, options));
    }
  }
  nodes.push(text.slice(last));
  return nodes.filter(node => node !== "");
}

function linkTo(words, place, options) {
  if (!/^(https:\/\/|#|\/(?!\/)|\?)/.test(place)) {
    return words;
  }
  return el("button", { type: "button", class: "ai-link", title: place, onclick: () => options.openLink(place) }, words);
}

const cellsOf = line => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll("\\|", "|"));
const isRule = line => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function listFrom(rows, options) {
  const [, depth, sign] = rows[0].match(LIST);
  const list = el(/\d/.test(sign) ? "ol" : "ul", /\d/.test(sign) ? { start: Number(sign.slice(0, -1)) } : {});
  for (let i = 0; i < rows.length;) {
    const [, , , words] = rows[i].match(LIST);
    const inner = [];
    i += 1;
    while (i < rows.length && rows[i].match(LIST)[1].length > depth.length) {
      inner.push(rows[i]);
      i += 1;
    }
    const task = words.match(/^\[([ xX])\]\s+(.*)$/);
    list.append(el("li", task ? { class: "ai-task" } : {}, task && (task[1] === " " ? "☐ " : "☑ "),
      ...inline(task ? task[2] : words, options), inner.length ? listFrom(inner, options) : null));
  }
  return list;
}

// ```chart with { title, kind: "bar" or "line", rows: [["Январь", 12], …] }: drawn here, nothing of it is code.
const SPACE = "http://www.w3.org/2000/svg";
const MOST_BARS = 40;
const LINE_WIDTH = 300;
const LINE_HEIGHT = 110;

function drawLine(rows, most) {
  const picture = document.createElementNS(SPACE, "svg");
  const line = document.createElementNS(SPACE, "polyline");
  picture.setAttribute("viewBox", `0 0 ${LINE_WIDTH} ${LINE_HEIGHT}`);
  picture.setAttribute("class", "ai-chart-line");
  picture.setAttribute("aria-hidden", "true");
  line.setAttribute("points", rows.map(([, value], index) =>
    `${(index / Math.max(1, rows.length - 1)) * (LINE_WIDTH - 8)
      + 4},${LINE_HEIGHT - 6 - (Math.max(0, value) / most) * (LINE_HEIGHT - 14)}`)
      .join(" "));
  picture.append(line);
  return el("div", {}, picture, el("div", { class: "ai-chart-ends" }, el("small", {}, `${rows[0][0]}: ${rows[0][1]}`),
    el("small", {}, `${rows.at(-1)[0]}: ${rows.at(-1)[1]}`)));
}

function drawBar([label, value], most) {
  const bar = el("i", { class: "ai-chart-bar" });
  bar.style.width = `${Math.max(1, (Math.max(0, value) / most) * 100)}%`;
  return el("div", { class: "ai-chart-row" }, el("span", { class: "ai-cut", title: label }, label), el("span", { class: "ai-chart-space" },
    bar), el("b", {}, value.toLocaleString("ru")));
}

function chartFrom(text) {
  let given = null;
  try {
    given = JSON.parse(text);
  } catch {
    return null;
  }
  const rows = (Array.isArray(given?.rows) ? given.rows : []).filter(entry => Array.isArray(entry) && Number.isFinite(Number(entry[1])))
    .slice(0, MOST_BARS)
    .map(([label, value]) => [String(label), Number(value)]);
  if (!rows.length) {
    return null;
  }
  const most = Math.max(...rows.map(([, value]) => value), 0) || 1;
  return el("figure", { class: "ai-chart" }, given.title && el("figcaption", {}, String(given.title)),
    ...(given.kind === "line" && rows.length > 1 ? [drawLine(rows, most)] : rows.map(entry => drawBar(entry, most))));
}

// The tables of an answer as CSV with the sign Excel knows its letters by; "" when there is none.
export function tablesOf(source) {
  const rows = String(source).split("\n");
  const tables = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].includes("|") && isRule(rows[i + 1] || "")) {
      const table = [cellsOf(rows[i])];
      for (i += 2; i < rows.length && rows[i].includes("|"); i++) {
        table.push(cellsOf(rows[i]));
      }
      tables.push(table);
    }
  }
  const cell = text => (/[";\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  // A cell that begins like a formula would run in Excel.
  const safe = text => cell(/^[=+@]|^-(?![\d.,]+$)/.test(text) ? `'${text}` : text);
  return tables.length ? `\uFEFF${tables.map(table => table.map(line => line.map(safe).join(";")).join("\r\n")).join("\r\n\r\n")}` : "";
}

export function showText(source, options) {
  const page = el("div", { class: "ai-text" });
  const rows = String(source).replace(/\r/g, "").split("\n");
  for (let i = 0; i < rows.length;) {
    const line = rows[i];
    if (/^\s*```/.test(line)) {
      const start = i + 1;
      i = start;
      while (i < rows.length && !/^\s*```/.test(rows[i])) {
        i += 1;
      }
      const inside = rows.slice(start, i).join("\n");
      page.append((/^\s*```chart\b/.test(line) && chartFrom(inside)) || el("pre", {}, el("code", {}, inside)));
      i += 1;
    } else if (/^#{1,6}\s/.test(line)) {
      page.append(el(`h${Math.min(6, line.match(/^#+/)[0].length + 2)}`, {}, ...inline(line.replace(/^#+\s+/, ""), options)));
      i += 1;
    } else if (line.includes("|") && isRule(rows[i + 1] || "")) {
      const head = cellsOf(line);
      const body = [];
      i += 2;
      while (i < rows.length && rows[i].includes("|")) {
        body.push(cellsOf(rows[i]));
        i += 1;
      }
      page.append(el("div", { class: "ai-wide" }, el("table", {},
        el("thead", {}, el("tr", {}, ...head.map(cell => el("th", {}, ...inline(cell, options))))),
        el("tbody", {}, ...body.map(cells => el("tr", {},
          ...head.map((_, index) => el("td", {}, ...inline(cells[index] || "", options)))))))));
    } else if (LIST.test(line)) {
      const start = i;
      while (i < rows.length && LIST.test(rows[i])) {
        i += 1;
      }
      page.append(listFrom(rows.slice(start, i), options));
    } else if (/^\s*>/.test(line)) {
      const start = i;
      while (i < rows.length && /^\s*>/.test(rows[i])) {
        i += 1;
      }
      page.append(el("blockquote", {}, showText(rows.slice(start, i).map(text => text.replace(/^\s*>\s?/, "")).join("\n"), options)));
    } else if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      page.append(el("hr"));
      i += 1;
    } else if (line.trim()) {
      const start = i;
      while (i < rows.length && rows[i].trim() && !/^(\s*```|#{1,6}\s|\s*>)/.test(rows[i]) && !LIST.test(rows[i])
        && !(rows[i].includes("|") && isRule(rows[i + 1] || ""))) {
        i += 1;
      }
      page.append(el("p", {}, ...rows.slice(start, i).flatMap((text, index) => [index ? el("br") : null, ...inline(text, options)])));
    } else {
      i += 1;
    }
  }
  return page;
}
