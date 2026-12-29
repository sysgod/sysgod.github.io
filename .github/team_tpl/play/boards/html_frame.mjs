// Live pages HTML on a board: opened over their card in a closed frame (shared/closed_page.mjs), put there from a file or from pasted code,
// and turned into a prototype: the page itself says from inside of the same closed frame where its headings, buttons and fields stand.
import { closedPage, CLOSED_RIGHTS } from "./shared/closed_page.mjs";
import { lookOfHtml } from "./shared/css_look.mjs";
import { screensOfHtml, screensOfReport } from "./shared/html_words.mjs";
import { FONTS } from "./shared/fonts.mjs";
import { DEVICES } from "./shared/proto_devices.mjs";
import { skinSet } from "./shared/proto_skins.mjs";
import { call } from "./api.mjs";
import { element, field, formDialog, openDialog, pickFiles, timeAgo, toast } from "./dom.mjs";
import { putMade } from "./proto_hands.mjs";
import { guarded } from "./page_parts.mjs";

const MOST_BYTES = 3 * 1024 * 1024;
const MEASURE_MS = 9000;
const HTML_FILES = ".html,.htm,text/html";
export const isHtmlFile = file => /\.html?$/i.test(file.name) || file.type === "text/html";

const closedFrame = (html, { sites = [], title = "Страница", ...more } = {}) => element("iframe", { sandbox: CLOSED_RIGHTS, referrerpolicy: "no-referrer",
  allow: "", title, class: "closedpage", srcdoc: closedPage(html, { sites, title }), ...more });

export const readPage = (screen, object) => call("html_read", { board: screen.boardId, object: object.id });

// Nothing of the page works before somebody presses.
export async function openPage(screen, object, { isWhole = false } = {}) {
  try {
    const { html, sites } = await readPage(screen, object);
    screen.outside.show(object, closedFrame(html, { sites, title: object.text || "Страница" }), {});
    isWhole && screen.outside.setWhole(true);
  } catch (error) {
    toast(`Страница не открылась: ${error.message}`, { isBad: true });
  }
}

// ---------------------------------------------------------------- onto the board

export async function putPage(screen, html, { title = "", place = null, object = null } = {}) {
  if (new Blob([html]).size > MOST_BYTES) {
    throw new Error("Страница больше 3 МБ. Уменьшите картинки внутри неё");
  }
  const [x, y] = object ? [] : place || screen.tools.freePoint("page");
  const { id } = await call("html_put", { board: screen.boardId, html, title, ...(object ? { object: object.id } : { x: Math.round(x), y: Math.round(y) }) });
  await screen.store.hurry();
  screen.tools.setTool("select");
  const show = () => screen.store.objects.has(id) && screen.tools.select([id], { isAlone: true });
  show() || setTimeout(show, 700);
  toast(object ? "Новая версия страницы на месте прежней" : "Страница на доске. Двойное нажатие откроет её", object ? {} : { action: "Открыть",
    onAction: () => screen.store.objects.has(id) && openPage(screen, screen.store.objects.get(id)) });
  return id;
}

export async function putHtmlFile(screen, file, place = null, object = null) {
  try {
    await putPage(screen, await file.text(), { title: file.name.replace(/\.html?$/i, ""), place, object });
  } catch (error) {
    toast(`Файл не положен: ${error.message}`, { isBad: true });
  }
}

export function askPage(screen, object = null) {
  const area = element("textarea", { name: "html", rows: 9, spellcheck: "false", placeholder: "<h1>Мой экран</h1>…", "aria-label": "Код страницы",
    class: "htmlcode" });
  const close = formDialog(object ? "Новая версия страницы" : "Живая страница", [
    element("p", { class: "muted" }, "Страница откроется на доске в закрытой рамке: без сети, без входа в студию и без доступа к доске."),
    element("button", { type: "button", class: "ghost", "data-action": "html-file", onclick: async () => {
      const [file] = await pickFiles(HTML_FILES);
      if (file) {
        close();
        putHtmlFile(screen, file, null, object);
      }
    } }, "Выбрать файл HTML"),
    field("Или вставьте код", area), object ? null : field("Название", element("input", { name: "title", maxlength: 200 }))].filter(Boolean),
  "Положить", async ({ html, title = "" }) => {
    if (!html.trim()) {
      throw new Error("Вставьте код или выберите файл");
    }
    await putPage(screen, html, { title: title.trim(), object });
  }, { wide: true });
}

export async function openPageVersions(screen, object) {
  const { now, versions } = await call("html_versions", { board: screen.boardId, object: object.id });
  const close = openDialog("Версии страницы", element("ul", { class: "rows" }, versions.map(version => element("li", {}, element("div", { class: "row" },
    element("b", {}, version.title || "Страница"), element("span", { class: "muted" }, `${version.author_name}, ${timeAgo(version.created)}`)),
  version.id === now ? element("span", { class: "muted" }, "сейчас") : screen.store.canEdit ? element("button", { type: "button", class: "ghost",
    "data-version": version.id, onclick: guarded(async () => {
      await call("html_back", { board: screen.boardId, object: object.id, version: version.id });
      await screen.store.hurry();
      close();
    }, "Прежняя версия вернулась") }, "Вернуть") : null))));
}

// ---------------------------------------------------------------- a page becomes a prototype

// Works inside of the closed frame and only tells what it sees: words, places, kinds. It is made of our text, the key is a number.
function measure(key) {
  const LEAVES = "h1,h2,h3,h4,h5,h6,button,a,input,textarea,select,img,svg,canvas,video,iframe,progress,meter,hr,ul,ol,table,nav,[role=button],[role=tablist]";
  const cut = text => String(text || "").replace(/\s+/g, " ").trim().slice(0, 600);
  const isSeen = node => {
    const look = window.getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return look.display !== "none" && look.visibility !== "hidden" && look.opacity !== "0" && box.width >= 4 && box.height >= 4;
  };
  const entries = node => [...node.querySelectorAll({ TABLE: "tr", NAV: "a, button", SELECT: "option" }[node.tagName] || (node.matches("[role=tablist]")
    ? "[role=tab], button, a" : ":scope > li"))].slice(0, 24).map(entry => ({ text: entry.tagName === "TR"
    ? [...entry.children].map(cell => cut(cell.innerText).replace(/\|/g, "/")).join("|") : cut(entry.innerText || entry.textContent),
  href: (entry.matches("a") ? entry : entry.querySelector("a"))?.getAttribute("href") || "" }));
  const labelOf = node => cut(node.labels?.[0]?.innerText || node.placeholder || node.getAttribute("aria-label") || (/button|submit/.test(node.type) ? node.value : ""));
  const report = root => {
    const from = root.getBoundingClientRect();
    const things = [];
    const tell = (node, box, more = {}) => {
      const look = window.getComputedStyle(node);
      things.push({ x: Math.max(0, box.left - from.left), y: Math.max(0, box.top - from.top), width: box.width, height: box.height,
        size: parseFloat(look.fontSize), align: { center: "center", right: "right", end: "right" }[look.textAlign] || "", ...more });
    };
    const walk = node => {
      if (things.length > 158 || !isSeen(node)) {
        return;
      }
      const box = node.getBoundingClientRect();
      const tag = node.tagName.toLowerCase();
      const isList = tag === "ul" || tag === "ol" ? node.querySelector(":scope > li") && !node.querySelector("input, button, img") : tag === "nav"
        ? node.querySelectorAll("a, button").length > 1 : true;
      if (node.matches(LEAVES) && isList) {
        if (/^(checkbox|radio)$/.test(node.type || "") && node.labels?.[0]) {
          const label = node.labels[0].getBoundingClientRect();
          tell(node, { left: Math.min(box.left, label.left), top: Math.min(box.top, label.top), width: Math.max(box.right, label.right) - Math.min(box.left,
            label.left), height: Math.max(box.height, label.height) }, { tag, type: node.type, text: labelOf(node), isOn: node.checked });
          return;
        }
        tell(node, box, { tag, type: node.type || "", role: node.getAttribute("role") || "", className: String(node.className?.baseVal ?? node.className),
          text: /^(input|textarea|select)$/.test(tag) ? labelOf(node) : cut(node.innerText), href: node.getAttribute("href") || "", value: node.value,
          isOn: !!node.checked, isLow: box.top - from.top > innerHeight * 0.7, items: /^(ul|ol|table|nav|select)$/.test(tag) || node.matches("[role=tablist]")
            ? entries(node) : [] });
        return;
      }
      if (tag === "label" && node.control) {
        node.contains(node.control) && walk(node.control);
        return;
      }
      const look = window.getComputedStyle(node);
      const isPlate = node !== root && box.height > 30 && (parseFloat(look.borderTopWidth) > 0 || !/rgba\(0, 0, 0, 0\)|transparent/.test(look.backgroundColor));
      isPlate && box.height < innerHeight * 0.8 && tell(node, box, { tag: "box" });
      const words = [...node.childNodes].some(child => child.nodeType === 3 && child.textContent.trim());
      if (words && ![...node.children].some(child => child.matches(LEAVES) || window.getComputedStyle(child).display === "block")) {
        const range = document.createRange();
        range.selectNodeContents(node);
        tell(node, range.getBoundingClientRect(), { tag: "p", text: cut(node.innerText), bold: parseInt(look.fontWeight, 10) >= 600 });
        return;
      }
      [...node.children].forEach(walk);
    };
    walk(root);
    return { id: root.id || root.dataset?.screen || "", title: cut(root.getAttribute("aria-label") || root.dataset?.title || ""), width: innerWidth, things };
  };
  const wait = () => new Promise(done => setTimeout(done, 60));
  setTimeout(async () => {
    const found = [...document.querySelectorAll("section[id], main[id], [data-screen]")].filter(node => !node.parentElement.closest("section[id], [data-screen]"));
    const list = [];
    if (found.length > 1) {
      // Screens that are shown one at a time are shown one at a time here too.
      for (const node of found.slice(0, 30)) {
        found.forEach(other => other.style.setProperty("display", other === node ? "block" : "none", "important"));
        await wait();
        list.push(report(node));
      }
    } else {
      list.push(report(document.body));
    }
    parent.parent.postMessage({ kind: "studio-page-measured", key, list }, "*");
  }, 900);
}

// Only the inner window of our own frame is heard, only with our number, and only numbers and words are taken (screensOfReport).
function measured(html, { sites, width, height }) {
  const key = Math.random().toString(36).slice(2);
  const script = `<script>(${measure})(${JSON.stringify(key)})</script>`;
  const frame = closedFrame(html + script, { sites, title: "Читаю страницу", "aria-hidden": "true", tabindex: "-1" });
  frame.className = "closedpage is-measured";
  Object.assign(frame.style, { width: `${width}px`, height: `${height}px` });
  return new Promise(resolve => {
    const heard = new AbortController();
    const finish = list => {
      heard.abort();
      clearTimeout(timer);
      frame.remove();
      resolve(list);
    };
    const timer = setTimeout(() => finish(null), MEASURE_MS);
    addEventListener("message", event => {
      if (event.source === frame.contentWindow?.[0] && event.data?.kind === "studio-page-measured" && event.data.key === key) {
        finish(event.data.list);
      }
    }, { signal: heard.signal });
    document.body.append(frame);
  });
}

const MEASURED_AT = { phone: [390, 844], game: [390, 693], tablet: [820, 1180], computer: [1280, 800] };

export async function pageToPrototype(screen, objects, device) {
  const screens = [];
  let look = {};
  for (const object of objects) {
    toast(`Читаю «${object.text || "страницу"}»…`);
    const { html, sites } = await readPage(screen, object);
    const [width, height] = MEASURED_AT[device];
    const read = screensOfReport(await measured(html, { sites, width, height }) || [], { device });
    const own = read.screens.length ? read.screens : screensOfHtml(html, { device }).screens;
    // Links lead by the place in the order, and the screens of the second page stand after those of the first.
    const shift = goal => (goal ? String(Number(goal) + screens.length) : goal);
    const shifted = own.map(entry => ({ ...entry, parts: entry.parts.map(part => ({ ...part, ...(part.go ? { go: shift(part.go) } : {}),
      ...(part.go_items ? { go_items: part.go_items.map(shift) } : {}) })) }));
    screens.push(...shifted);
    look = Object.keys(look).length ? look : skinSet(lookOfHtml(html), FONTS);
  }
  if (!screens.length) {
    throw new Error("на странице не нашлось ни слов, ни кнопок");
  }
  return putMade(screen, { title: objects[0].text || "Прототип", screens, look });
}

export function askPrototype(screen, objects) {
  const close = openDialog("Сделать прототипом", [element("p", { class: "muted" }, "Каждый раздел страницы станет экраном из готовых частей. Сама страница останется."),
    element("div", { class: "templates" }, Object.entries(DEVICES).map(([device, { label }]) => element("button", { type: "button", class: "template",
      "data-device": device, onclick: async () => {
        close();
        try {
          await pageToPrototype(screen, objects, device);
        } catch (error) {
          toast(`Не получилось: ${error.message}`, { isBad: true });
        }
      } }, element("b", {}, label))))]);
}

export function pageEntries(screen, chosen) {
  if (!chosen.length || !chosen.every(object => object.type === "page")) {
    return [];
  }
  const [object] = chosen;
  const { canEdit } = screen.store;
  const isOne = chosen.length === 1;
  return [isOne ? { name: "page-open", icon: "play", label: "Открыть здесь", run: () => openPage(screen, object) } : null,
    isOne ? { name: "page-whole", icon: "fit", label: "Открыть во весь экран", run: () => openPage(screen, object, { isWhole: true }) } : null,
    canEdit ? { name: "page-prototype", icon: "prototype", label: isOne ? "Сделать прототипом" : `Сделать прототипом страниц: ${chosen.length}`,
      run: () => askPrototype(screen, chosen) } : null,
    canEdit && isOne && !object.locked ? { name: "page-new", icon: "edit", label: "Новая версия страницы", run: () => askPage(screen, object) } : null,
    isOne ? { name: "page-versions", icon: "history", label: "Прежние версии", run: guarded(() => openPageVersions(screen, object)) } : null].filter(Boolean);
}
