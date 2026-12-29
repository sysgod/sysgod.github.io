// Small shared pieces of the tracker page: safe HTML, dates, Markdown, toasts, icons.
import { isHerFace, MURKA_FACE } from "./murka.mjs";

class SafeHtml {
  constructor(text) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, sign => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[sign]);
}

export const raw = text => new SafeHtml(String(text));

function insert(value) {
  if (value === null || value === undefined || value === false) {
    return "";
  }
  if (Array.isArray(value)) {
    return value.map(insert).join("");
  }
  return value instanceof SafeHtml ? value.text : escapeHtml(value);
}

// Every value is escaped; only another html`...` or raw() goes in as it is.
export function html(strings, ...values) {
  return raw(strings.reduce((text, part, index) => text + part + (index < values.length ? insert(values[index]) : ""), ""));
}

const ICONS = {
  bug: "M8 9a4 4 0 018 0v5a4 4 0 01-8 0zM3 13h5M16 13h5M5 7l3 2M19 7l-3 2M5 19l3-2M19 19l-3-2M9 5l1.500-2M15 5l-1.500-2",
  change: "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3",
  task: "M4 12l5 5L20 6",
  idea: "M9 18h6M10 21h4M8 14a6 6 0 118 0c-1 1-1 2-1 3H9c0-1 0-2-1-3z",
  plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18", menu: "M4 6h16M4 12h16M4 18h16", search: "M11 4a7 7 0 110 14 7 7 0 010-14zM16 16l4 4",
  inbox: "M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5", mine: "M12 4a4 4 0 110 8 4 4 0 010-8zM5 20c0-4 3-6 7-6s7 2 7 6", triage: "M4 5h16l-6 8v5l-4 2v-7z",
  art: "M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15 9h.01", report: "M5 20V10M12 20V4M19 20v-7", trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
  help: "M9 9a3 3 0 115 2c-1 1-2 1.500-2 3M12 18h.01", settings: "M12 9a3 3 0 110 6 3 3 0 010-6zM12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2",
  rules: "M13 3L5 14h6l-1 7 8-11h-6z", all: "M4 5h16M4 10h16M4 15h16M4 20h16", list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  board: "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v12h-4z", calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", timeline: "M4 6h8M8 12h10M6 18h7",
  gallery: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", overview: "M4 19V5M4 19h16M8 15l3-4 3 2 4-6", clip: "M20 11l-8 8a5 5 0 01-7-7l8-8a3 3 0 015 5l-8 8a1.500 1.500 0 01-2-2l7-7",
  table: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14", charts: "M5 20V11M10 20V5M15 20v-6M20 20V8", goals: "M12 4a8 8 0 110 16 8 8 0 010-16zM12 9a3 3 0 110 6 3 3 0 010-6z",
  portfolio: "M4 8h16v11H4zM9 8V5h6v3M4 13h16", load: "M4 20h16M6 16h4v4H6zM11 11h4v9h-4zM16 6h3v14h-3z", clock: "M12 4a8 8 0 110 16 8 8 0 010-16zM12 8v4l3 2",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", book: "M5 4h6a2 2 0 012 2v14a2 2 0 00-2-2H5zM19 4h-4a2 2 0 00-2 2v14a2 2 0 012-2h4z", tag: "M4 4h8l8 8-8 8-8-8zM8.500 8.500h.01",
  ticket: "M4 7h16v3a2 2 0 000 4v3H4v-3a2 2 0 000-4zM14 7v10", release: "M12 3l7 4v9l-7 5-7-5V7zM5 7l7 4 7-4M12 11v10", client: "M4 20V8l8-4 8 4v12zM9 20v-6h6v6", flag: "M6 21V4h11l-2 4 2 4H6",
  star: "M12 4l2.500 5 5.500 1-4 4 1 5.500-5-2.500-5 2.500 1-5.500-4-4 5.500-1z", murka: MURKA_FACE,
  heart: "M12 20C5 15 4 11 4 9a4 4 0 018-1 4 4 0 018 1c0 2-1 6-8 11z", form: "M5 4h14v16H5zM8 9h8M8 13h8M8 17h4", files: "M6 3h8l4 4v14H6zM14 3v4h4",
  comment: "M4 5h16v11H9l-5 4z", print: "M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z", lock: "M6 11h12v9H6zM9 11V8a3 3 0 016 0v3",
  people: "M9 5a3 3 0 110 6 3 3 0 010-6zM3 19c0-3 3-5 6-5s6 2 6 5M16 6a3 3 0 010 5M17 14c2 0 4 2 4 5", link: "M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1", repeat: "M4 11a7 7 0 0112-4l3 3M20 13a7 7 0 01-12 4l-3-3M19 4v6h-6M5 20v-6h6",
};

export function icon(name, size = 18) {
  return raw(`<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${ICONS[name] || ICONS.task}" fill="none"`
    + " stroke=\"currentColor\" stroke-width=\"1.900\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>");
}

// The sign of the assistant: the cat of Мурка, or the sign the owner or the person has set instead.
export const face = (look = "", size = 18) => (isHerFace(look) ? icon("murka", size) : look);

// ---------------------------------------------------------------- time

const DAY = 86400000;

export function isoDate(date) {
  const two = number => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function fromIso(text) {
  return new Date(`${text}T00:00:00`);
}

export function addDays(text, days) {
  const date = fromIso(text);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

export function dayNumber(text) {
  const [year, month, day] = text.split("-").map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / DAY);
}

// The look of dates and the zone of the clock are chosen by the person (look.js).
let dateForm = "";
let clockZone;
export const setDateForm = (form, zone) => {
  dateForm = form;
  clockZone = zone || undefined;
};
export const chosenZone = () => clockZone;

export function shortDate(text) {
  const date = fromIso(text);
  if (dateForm === "iso" || dateForm === "dots") {
    return dateForm === "iso" ? text : text.split("-").reverse().join(".");
  }
  const near = Math.abs(date.getTime() - Date.now()) < 200 * DAY;
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: dateForm === "words" ? "long" : "short", ...(near ? {} : { year: "numeric" }) });
}

export function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) {
    return "только что";
  }
  if (minutes < 60) {
    return `${minutes} мин назад`;
  }
  if (minutes < 60 * 24) {
    return `${Math.round(minutes / 60)} ч назад`;
  }
  return minutes < 60 * 24 * 7 ? `${Math.round(minutes / 1440)} дн назад` : new Date(time).toLocaleDateString("ru-RU");
}

export function fullTime(time) {
  return new Date(time).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: clockZone });
}

// 90 -> «1 ч 30 м»
export function durationText(minutes) {
  if (!minutes) {
    return "";
  }
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return [hours ? `${hours.toLocaleString("ru-RU")} ч` : "", rest ? `${rest} м` : ""].filter(Boolean).join(" ");
}

// «1.5», «1,5 ч», «90 м», «2 ч 30 м», «1:30» -> minutes; a lone number means hours
export function parseDuration(text) {
  const clean = String(text).trim().toLowerCase().replace(",", ".");
  if (!clean) {
    return 0;
  }
  const clock = clean.match(/^(\d+):(\d{2})$/);
  const words = clean.match(/^(?:(\d+(?:\.\d+)?)\s*(?:ч|h)[а-яa-z]*\.?)?\s*(?:(\d+)\s*(?:м|m)[а-яa-z]*\.?)?$/);
  if (/^\d+(\.\d+)?$/.test(clean)) {
    return Math.round(Number(clean) * 60);
  }
  if (!clock && !words) {
    throw new Error(`Не понял время «${text}». Пример: 1.5 ч, 45 м, 2 ч 30 м`);
  }
  return clock ? Number(clock[1]) * 60 + Number(clock[2]) : Math.round(Number(words[1] || 0) * 60) + Number(words[2] || 0);
}

// 1 запись, 2 записи, 5 записей
export function plural(count, one, few, many) {
  const tens = Math.abs(count) % 100;
  const units = tens % 10;
  if (tens > 10 && tens < 20) {
    return `${count} ${many}`;
  }
  return `${count} ${units === 1 ? one : units > 1 && units < 5 ? few : many}`;
}

// ---------------------------------------------------------------- Markdown: a small safe part. The text is escaped first, then marked up.

const CODE_LINK = /(^|[\s(,;])([BDITP]-\d+(?:\.\d+)?)(?=$|[\s).,:;!?])/g;

// Drawn stickers of thanks: `:sticker-thanks:` in any text (word_box.js offers them, block_work.css draws them).
export const STICKERS = { thanks: "Спасибо!", great: "Отлично!", hero: "Герой дня", done: "Сделано", coffee: "Перерыв", star: "Звезда",
  fire: "Огонь!", rocket: "Полетели!", flower: "Это тебе", hug: "Обнимаю", clever: "Гениально", calm: "Спокойно" };
const sticker = (all, name) => STICKERS[name] ? `<span class="wk-sticker wk-s-${name}" role="img" aria-label="Наклейка: ${STICKERS[name]}"><b>${STICKERS[name]}</b></span>` : all;
// A picture or a video kept by the tracker itself: `![name](file:id)`. The page loads it with the pass of the person (showPictures).
const inside = (_, name, id) => /\.(webm|mp4|mov|m4v)$/i.test(name) ? `<button type="button" class="ghost" data-play="${id}">▶ ${name}</button>`
  : `<img class="wk-inside" data-file="${id}" alt="${name}">`;

function inline(escaped) {
  const codes = [];
  const kept = escaped.replace(/`([^`\n]+)`/g, (_, code) => `\u0000${codes.push(code) - 1}\u0000`);
  const marked = kept
    .replace(/!\[([^\]\n]*)\]\(file:([\w-]{1,60})\)/g, inside)
    .replace(/:sticker-(\w+):/g, sticker)
    .replace(/\[([^\]\n]+)\]\((#\/[^\s)]+)\)/g, "<a href=\"$2\">$1</a>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "<a href=\"$2\" target=\"_blank\" rel=\"noopener noreferrer\">$1</a>")
    .replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, "$1<a href=\"$2\" target=\"_blank\" rel=\"noopener noreferrer\">$2</a>")
    .replace(/(^|[\s(])(#\/[a-z]+\/[^\s<]*[^\s<.,;:!?)])/g, "$1<a href=\"$2\">$2</a>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|\s)_([^_\n]+)_(?=$|\s)/g, "$1<i>$2</i>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(CODE_LINK, "$1<a href=\"#/item/$2\">$2</a>")
    .replace(/(^|\s)@([\w]+)/g, "$1<span class=\"mention\">@$2</span>");
  return marked.replace(/\u0000(\d+)\u0000/g, (_, index) => `<code>${codes[Number(index)]}</code>`);
}

export function markdown(text) {
  const lines = escapeHtml(text).split("\n");
  const output = [];
  let list = "";
  const closeList = () => {
    if (list) {
      output.push(`</${list}>`);
      list = "";
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("```")) {
      closeList();
      const code = [];
      for (i += 1; i < lines.length && !lines[i].startsWith("```"); i++) {
        code.push(lines[i]);
      }
      output.push(`<pre><code>${code.join("\n")}</code></pre>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(line)) {
      closeList();
      const rows = [];
      for (; i < lines.length && /^\|.*\|\s*$/.test(lines[i]); i++) {
        rows.push(lines[i].trim().slice(1, -1).split("|").map(cell => cell.trim()));
      }
      i -= 1;
      const isHeaded = rows[1]?.every(cell => /^:?-{2,}:?$/.test(cell));
      const cells = (row, tag) => `<tr>${row.map(cell => `<${tag}>${inline(cell)}</${tag}>`).join("")}</tr>`;
      output.push(`<table class="table">${rows.filter((_, index) => !(isHeaded && index === 1)).map((row, index) => cells(row, isHeaded && !index ? "th" : "td")).join("")}</table>`);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    const item = line.match(/^\s*(?:([-*•])|\d+[.)])\s+(.+)$/);
    if (item) {
      const wanted = item[1] ? "ul" : "ol";
      if (list !== wanted) {
        closeList();
        output.push(`<${wanted}>`);
        list = wanted;
      }
      const box = item[2].match(/^\[([ xXхХ])\]\s+(.*)$/);
      output.push(box ? `<li class="tick">${box[1] === " " ? "☐" : "☑"} ${inline(box[2])}</li>` : `<li>${inline(item[2])}</li>`);
      continue;
    }
    closeList();
    if (heading) {
      output.push(`<h${heading[1].length + 2}>${inline(heading[2])}</h${heading[1].length + 2}>`);
    } else if (line.startsWith("&gt; ")) {
      output.push(`<blockquote>${inline(line.slice(5))}</blockquote>`);
    } else if (/^-{3,}$/.test(line.trim())) {
      output.push("<hr>");
    } else if (line.trim()) {
      output.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return raw(output.join(""));
}

// ---------------------------------------------------------------- files made by the page

// A cell that starts like a formula is kept as words: Excel would run it.
export function csvLine(cells) {
  return cells.map(cell => {
    const text = String(cell ?? "").replace(/^([=+@]|-(?!\d))/, "'$1");
    return /[";\n\r]/.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text;
  }).join(";");
}

export function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------------------------------------------------------------- messages

// A pile of notices covers the work under it: the same words come once, and the oldest plain one gives way first.
const MOST_TOASTS = 3;
// How long a line stays is chosen by the person (look.js); a word longer than usual gets more time by itself.
let toastSeconds = 0;
export const setToastSeconds = seconds => { toastSeconds = seconds || 0; };

function makeRoomForToast(text) {
  const shown = [...document.querySelectorAll("#toasts .toast")];
  const same = shown.filter(box => box.dataset.plain && box.firstChild.textContent === text);
  same.forEach(box => box.remove());
  const rest = shown.filter(box => !same.includes(box));
  const extra = Math.max(0, rest.length - MOST_TOASTS + 1);
  [...rest.filter(box => box.dataset.plain), ...rest.filter(box => !box.dataset.plain)].slice(0, extra).forEach(box => box.remove());
}

export function toast(text, { bad = false, action = "", onAction = null } = {}) {
  makeRoomForToast(text);
  const box = document.createElement("div");
  box.className = `toast${bad ? " bad" : ""}`;
  if (!bad && !action) {
    box.dataset.plain = "1";
  }
  box.append(Object.assign(document.createElement("span"), { textContent: text }));
  if (action) {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: action });
    button.addEventListener("click", () => {
      box.remove();
      onAction();
    });
    box.append(button);
  }
  const close = Object.assign(document.createElement("button"), { type: "button", textContent: "✕" });
  close.setAttribute("aria-label", "Закрыть");
  close.addEventListener("click", () => box.remove());
  box.append(close);
  document.getElementById("toasts").append(box);
  setTimeout(() => box.remove(), toastSeconds ? toastSeconds * 1000 : action || bad ? 9000 : 4000);
}

export function debounce(callback, delay) {
  let timer = 0;
  return (...given) => {
    clearTimeout(timer);
    timer = setTimeout(() => callback(...given), delay);
  };
}
