// A block written by the studio inside a page (spec WK-05, block B1): the closed window, what it is given to read, the cards that stand
// before the first show. The window has no login: the page reads for it with the rights of the person who looks, and only what the lines of
// the block name (core/customcode.mjs).
import { call, isPublicView } from "./api.js";
import { button, icon, make, toast } from "./dom.js";
import { BLOCK_FOLDER, readCustom } from "./customcode.js";
import { resolveTarget } from "./markdown.js";
import { emptyBox, sizedBox } from "./mediaview.js";
import { pageAddress } from "./render.js";
import { prepareFrames } from "./siteview.js";
import { go, problemText, state } from "./state.js";

const LOOK_AGAIN_MS = 15000;
const AFTER_CHANGE_MS = 2500;
const LEAST_HEIGHT = 24;
const MOST_HEIGHT = 2400;
const ROWS_READ = 1000;
const COLOURS = { text: "--text", soft: "--soft", surface: "--surface-1", "surface-soft": "--surface-0", line: "--line", accent: "--accent",
  good: "--good",
  critical: "--critical", amber: "--amber" };

export function readColours(forced = "") {
  const style = getComputedStyle(document.documentElement);
  const isDark = forced ? forced === "dark" : (parseInt(style.getPropertyValue("--surface-1").trim().slice(1, 3), 16) || 0) < 128;
  const own = Object.fromEntries(Object.entries(COLOURS).map(([name, variable]) => [name, style.getPropertyValue(variable).trim()]));
  const pairs = { dark: { text: "#efefef", soft: "#a3a9b3", surface: "#191a1d", "surface-soft": "#111214", line: "#2d3036",
    accent: "#58a6f5" },
    light: { text: "#191919", soft: "#5c6470", surface: "#ffffff", "surface-soft": "#f4f5f7", line: "#e1e4e8", accent: "#1f6fc9" } };
  return { isDark, colours: forced ? { ...own, ...pairs[forced] } : own };
}

// { tables: [{ name, view, columns: [names], rows: [{ Колонка: значение }] }], pages: [{ path, title, text }], me }
export async function readForBlock({ tables, pages }, path) {
  const pathOf = page => (page ? resolveTarget(page, path)?.path || page : path);
  const orProblem = work => work.catch(error => ({ problem: problemText(error) }));
  const [readTables, readPages] = await Promise.all([
    Promise.all(tables.map(
      entry => orProblem(call("table", { path: pathOf(entry.page), limit: ROWS_READ, ...(entry.name ? { name: entry.name } : {}),
      ...(entry.view ? { view: entry.view } : {}) }).then(
      answer => ({ name: answer.name, view: entry.view, columns: answer.columns.map(column => column.name),
      types: Object.fromEntries(answer.columns.map(column => [column.name, column.type])), total: answer.total,
      rows: answer.rows.map(row => row.cells) }))))),
    Promise.all(pages.map(
    entry => orProblem(call("read", { path: pathOf(entry.page) }).then(({ path: found, title, text }) => ({ path: found, title, text }))))),
  ]);
  return { tables: readTables.map((entry, index) => ({ name: tables[index].name, columns: [], rows: [], ...entry })), pages: readPages,
    me: state.me?.name || "" };
}

// The closed window. onProblem(text, line), onLog(kind, text), onHeight(pixels). send(data), paint(theme), close().
export function openWindow({ code, hosts = [], data, theme = readColours(), title = "Свой блок", onProblem = () => {}, onLog = () => {},
  onHeight = () => {} }) {
  const frame = make("iframe", { class: "custom-frame", title, sandbox: "allow-scripts", referrerpolicy: "no-referrer" });
  const tell = (studio, given) => frame.contentWindow?.postMessage({ studio, ...given }, "*");
  let isStarted = false;
  const listen = event => {
    if (event.source !== frame.contentWindow || !event.data?.studio) {
      return;
    }
    const { studio, ...given } = event.data;
    if (studio === "ready" && !isStarted) {
      isStarted = true;
      tell("start", { code, hosts, data, theme });
    } else if (studio === "size" || studio === "height") {
      onHeight(Math.min(MOST_HEIGHT, Math.max(LEAST_HEIGHT, Number(given.pixels) || 0)), studio === "height");
    } else if (studio === "problem") {
      onProblem(String(given.text).slice(0, 500), Number(given.line) || 0);
    } else if (studio === "log") {
      onLog(String(given.kind), String(given.text).slice(0, 2000));
    } else if (studio === "open" && navigator.userActivation?.isActive !== false && /\.md(#|$)/i.test(String(given.path))) {
      go(pageAddress(String(given.path)));
    }
  };
  addEventListener("message", listen);
  // Before the window gets its address the page itself is closed for all sites but its list: a block cannot send its window elsewhere.
  prepareFrames().then(() => {
    frame.src = "customframe.html";
  });
  return { element: frame, send: fresh => tell("data", { data: fresh }), paint: colours => tell("theme", { theme: colours }),
    close: () => removeEventListener("message", listen) };
}

// ---------------- the block on a page ----------------
const nameOfTable = ({ page, title, name, view }) =>
  `таблицу «${name || "первая"}»${view ? `, вид «${view}»` : ""}${page ? ` со страницы «${title || page}»` : ""}`;
export function wordsOfReads({ tables, pages }) {
  const list = [...tables.map(nameOfTable), ...pages.map(({ title, page }) => `страницу «${title || page}»`)];
  return list.length ? list : ["ничего не читает"];
}

function card(name, words, ...more) {
  return make("div", { class: "custom-card", data: { role: "custom-card" } }, make("b", {}, icon("code"), name), words,
    make("div", { class: "actions" }, ...more));
}

async function press(work, again) {
  try {
    await work();
    again();
  } catch (error) {
    toast(problemText(error));
  }
}

function consentCard(found, again) {
  const list = make("ul", { class: "custom-reads" }, wordsOfReads(found.reads).map(
    text => make("li", { text: /^ничего/.test(text) ? "Ничего не читает" : `Прочитает ${text}` })),
    make("li", { text: found.hosts.length ? `Ходит в сеть: ${found.hosts.join(", ")}` : "В сеть не ходит" }),
    make("li", { text: "Видит только то, что открыто вам, и ничего не меняет" }));
  return card(found.name, make("div", {}, found.about ? make("p", { text: found.about }) : null,
    make("p", { class: "soft", text: `Сделал блок: ${found.author}` }), list),
    button("Показать", () => press(() => call("block_agree", { what: found.what }), again),
    { class: "primary", data: { role: "custom-agree" } }));
}

function waitingCard(found, host, row, again) {
  if (found.state === "unplaced") {
    return card(found.name, make("p", { class: "soft", text: found.may_place ? "Готовый блок студии ещё не разрешён на этой странице"
      : "Поставить готовый блок может не каждый. Попросите владельца или автора страницы" }),
    found.may_place && host.canEdit()
    ? button("Разрешить здесь", () => press(() => call("block_place", { path: host.context.path, source: found.source }), again),
      { class: "primary", data: { role: "custom-place" } }) : null);
  }
  return card(found.name,
    make("p", { class: "soft", text: found.may_create
    ? "Код этого блока ещё не выпущен. Посмотрите его и выпустите, тогда он откроется у всех"
    : "Код этого блока ещё не выпущен. Это делает тот, кому владелец разрешил делать блоки" }),
  found.may_create && host.canEdit() && !found.source ? button("Посмотреть и выпустить", () => host.editCustom(row),
  { class: "primary", data: { role: "custom-review" } }) : null,
  found.source ? make("a", { class: "quiet-link", href: pageAddress(found.source), text: "Открыть страницу блока" }) : null);
}

function networkNote(found, again) {
  const closed = found.wants.filter(site => !found.hosts.includes(site));
  if (!closed.length) {
    return null;
  }
  return make("p", { class: "custom-note soft", data: { role: "custom-network" } }, `Блок просит сеть: ${closed.join(", ")}. `,
    found.is_owner
    ? button("Открыть эти сайты блоку", () => press(() => call("block_network", { mark: found.mark, hosts: found.wants }), again),
    { class: "quiet small" })
    : "Её открывает владелец");
}

export function drawCustom(row, host) {
  if (isPublicView()) {
    return emptyBox("code", "Этот блок виден сотрудникам студии");
  }
  if (!row.value.trim()) {
    return emptyBox("code", "Нажмите, чтобы написать блок");
  }
  const box = make("div", { class: `custom-block ${row.attributes?.full ? "custom-full" : ""}`, data: { role: "custom-block" } },
    make("p", { class: "soft", text: "Открываю блок" }));
  const again = () => fill();
  let window = null;
  let shown = "";
  async function fill() {
    window?.close();
    let found;
    try {
      found = await call("block_open", { path: host.context.path, value: row.value });
    } catch (error) {
      box.replaceChildren(card(readCustom(row.value).name || "Свой блок", make("p", { class: "soft", text: problemText(error) }),
        button("Повторить", again, { class: "quiet" })));
      return;
    }
    if (found.state !== "ready") {
      box.replaceChildren(found.state === "unagreed" ? consentCard(found, again) : waitingCard(found, host, row, again));
      return;
    }
    const data = await readForBlock(found.reads, host.context.path);
    shown = JSON.stringify(data);
    const problem = make("p", { class: "custom-problem", role: "alert", hidden: true, data: { role: "custom-problem" } });
    const isFull = !!row.attributes?.full;
    const own = Number(row.attributes?.height) || 0;
    window = openWindow({ code: found.code, hosts: found.hosts, data, title: found.name, onProblem(text) {
      problem.textContent = `Ошибка в блоке «${found.name}»: ${text}`;
      problem.hidden = false;
    }, onHeight(pixels) {
      if (!isFull && !own) {
        window.element.style.height = `${pixels}px`;
      }
    } });
    if (own && !isFull) {
      window.element.style.height = `${own}px`;
    }
    box.replaceChildren(isFull ? window.element : sizedBox(row, host, window.element, { tall: window.element }), problem,
      networkNote(found, again) || "");
    if (isFull) {
      fillPage(box);
    }
    watch(found.reads);
  }

  // Read again by itself: every quarter of a minute, soon after a change on this page, at another theme.
  function watch(reads) {
    const current = window;
    const isGone = () => !box.isConnected || window !== current;
    const stop = () => {
      clearInterval(timer);
      removeEventListener("wiki-change", soon);
      themes.disconnect();
      current.close();
    };
    async function look() {
      if (isGone()) {
        stop();
        return;
      }
      if (document.hidden || !(reads.tables.length || reads.pages.length)) {
        return;
      }
      const fresh = await readForBlock(reads, host.context.path);
      const text = JSON.stringify(fresh);
      const isLost = [...fresh.tables, ...fresh.pages].some(entry => entry.problem) && !navigator.onLine;
      if (text !== shown && !isLost && !isGone()) {
        shown = text;
        current.send(fresh);
      }
    }
    let soonTimer = 0;
    const soon = () => {
      clearTimeout(soonTimer);
      soonTimer = setTimeout(look, AFTER_CHANGE_MS);
    };
    const timer = setInterval(look, LOOK_AGAIN_MS);
    addEventListener("wiki-change", soon);
    const themes = new MutationObserver(() => current.paint(readColours()));
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
  }
  fill();
  return box;
}

// The block takes the whole page: the title, the other blocks and the discussion step aside until the person asks for them.
function fillPage(box) {
  const page = box.closest(".page");
  if (!page) {
    return;
  }
  const isShown = page.dataset.isWhole !== "1";
  page.classList.toggle("is-own-page", isShown);
  const toggle = button("", () => {
    const isNow = page.classList.toggle("is-own-page");
    page.dataset.isWhole = isNow ? "" : "1";
    label();
  }, { class: "quiet small custom-whole", data: { role: "custom-whole" } });
  const label = () => {
    toggle.textContent = page.classList.contains("is-own-page") ? "Показать страницу" : "Во весь экран";
  };
  label();
  box.append(toggle);
}

export const isLibraryPage = path => path.toLowerCase().startsWith(BLOCK_FOLDER.toLowerCase());
