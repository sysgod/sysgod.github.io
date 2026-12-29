// When something is wrong: the menu «Помощь», a problem told to the tracker, the place taken on the server, the copies kept on this device,
// a page that has grown too big.
import { formDialog, line } from "./asks.js";
import { call, forgetAll, serviceAddress } from "./api.js";
import { button, icon, make, openDialog, openMenu, toast } from "./dom.js";
import { listDrafts } from "./saving.js";
import { pageAddress } from "./render.js";
import { bytesOf, sectionsToSplit, splitPage } from "./splittext.js";
import { go, problemText, state } from "./state.js";
import { install, installHint, isInstalled } from "./install.mjs";
import { readTheme, setTheme, THEMES } from "./theme.js";

const ERRORS_KEPT = 5;
const BIG_FILES = 12;
const WARN_SHARE = 0.8;
const PAGE_CACHES = /^studio-page/;
const lastErrors = [];

const number = value => Number(value).toLocaleString("ru");
export const sizeText = bytes => (bytes >= 1e9 ? `${number((bytes / 1e9).toFixed(1))} ГБ` : bytes >= 1e6
  ? `${number((bytes / 1e6).toFixed(1))} МБ`
  : `${number(Math.ceil(bytes / 1000))} КБ`);

export function watchErrors() {
  const keep = words => {
    lastErrors.push(`${new Date().toLocaleTimeString("ru")} ${words}`.slice(0, 300));
    lastErrors.splice(0, lastErrors.length - ERRORS_KEPT);
  };
  addEventListener("error", event => event.message
    && keep(`${event.message} (${(event.filename || "").split("/").pop()}:${event.lineno})`));
  addEventListener("unhandledrejection", event => keep(String(event.reason?.message || event.reason)));
}

// ---------------- the menu ----------------
export function openHelp(anchor) {
  openMenu(anchor, [
    { label: "Клавиши", icon: "keyboard", note: "?", role: "keys", run: async () => (await import("./shortcuts.js")).openShortcuts() },
    { label: "Цвета: светлые или тёмные", icon: "eye", note: "Ctrl+Shift+L", role: "theme", run: () => themeMenu(anchor) },
    { label: "Сообщить о поломке", icon: "flag", role: "report", run: () => reportDialog() },
    isInstalled() ? null : { label: "Установить как приложение", icon: "download", role: "install", run: installApp },
    { label: "Программы и ключи", icon: "code", role: "programs", run: () => go("#/programs") },
    state.me?.role === "owner" || state.me?.rights?.length ? { label: "Управление", icon: "chart", role: "admin", run: () => go("#/admin") } : null,
    { label: "Сколько места занято", icon: "chart", role: "usage", run: usageDialog },
    { label: "Очистить сохранённое на устройстве", icon: "undo", role: "clear", run: clearDialog },
  ].filter(Boolean), { label: "Помощь" });
}

// An installed app takes the links to the documents from the browser (manifest.json: handle_links, launch_handler).
async function installApp() {
  if (await install()) {
    toast("Готово. Ссылки на документы теперь открываются в приложении");
    return;
  }
  toast(installHint() || "Нажмите значок установки в адресной строке браузера или пункт «Установить» в его меню");
}

// A link that was pressed in another program lands in the window that is open already, without loading it anew: nothing typed is lost.
export function takeLaunchedLinks() {
  globalThis.launchQueue?.setConsumer(({ targetURL }) => {
    const target = targetURL && new URL(targetURL);
    if (target && target.origin === location.origin && target.pathname === location.pathname && target.hash
      && target.hash !== location.hash) {
      location.hash = target.hash;
    }
  });
}

const themeMenu = anchor => openMenu(anchor, Object.entries(THEMES).map(([theme, label]) => ({ label, isActive: readTheme() === theme,
  role: `theme-${theme || "system"}`, run: () => setTheme(theme) })), { label: "Цвета" });

// ---------------- a problem goes to the tracker ----------------
function stateOfScreen(more) {
  const { page, screen, status } = state;
  const saving = screen?.savingState?.() || {};
  return { "Адрес": location.hash
    || "#/", ...(page ? { "Версия страницы": page.rev, "Размер страницы": sizeText(bytesOf(screen?.text?.() ?? page.text)),
    "Можно править": page.can_edit ? "да" : "нет" } : {}), ...saving,
    "Черновики на устройстве": listDrafts().length, "Связь": navigator.onLine
    ? "есть" : "нет", "Экран": `${innerWidth}×${innerHeight}, ${devicePixelRatio}`,
    "Браузер": navigator.userAgent, "Сверка с файлами": status?.sync?.at ? new Date(status.sync.at).toLocaleString("ru") : "неизвестно",
    ...(lastErrors.length ? { "Последние ошибки": lastErrors.join("; ") } : {}),
    ...(more.problem ? { "Что сказала страница": more.problem } : {}) };
}

export function reportDialog(more = {}) {
  const text = make("textarea", { rows: "5", "aria-label": "Что случилось", data: { role: "report-text" },
    placeholder: "Что вы сделали, что ожидали и что получилось" });
  const facts = stateOfScreen(more);
  const about = make("details", { class: "more-settings" }, make("summary", { text: "Что уйдёт вместе с вашими словами" }),
    make("dl", { class: "facts", data: { role: "facts" } }, Object.entries(facts).flatMap(([name, value]) =>
      [make("dt", { text: name }), make("dd", { text: value })])), make("p", { class: "soft", text: "Текст страницы не отправляется." }));
  formDialog("Сообщить о поломке", [line("Что случилось", text), about], "Отправить в Трекер", async () => {
    const { code } = await call("report_problem", { text: text.value, path: state.page?.path || "", state: facts });
    const tracker = state.config.tracker || "../tracker/";
    toast(`Записано в Трекер: ${code}`,
      { label: "Открыть", run: () => open(`${tracker}#/item/${encodeURIComponent(code)}`, "_blank", "noopener") });
  });
}

// ---------------- the place on the server ----------------
export async function usageDialog() {
  const body = make("div", { class: "dialog-body usage" }, make("p", { class: "soft", text: "Считаю…" }));
  openDialog("Сколько места занято", body);
  try {
    const [found, { files: largest }] = await Promise.all([call("usage"), call("big_files").catch(() => ({ files: [] }))]);
    const share = found.bytes / found.most_bytes;
    const bar = (words, part) => {
      const filled = make("i", { class: part > WARN_SHARE ? "is-full" : "" });
      filled.style.width = `${Math.max(0.5, Math.min(100, part * 100))}%`;
      return make("div", { class: "usage-bar", role: "img", "aria-label": words }, filled);
    };
    const { page } = state;
    const size = page ? bytesOf(state.screen?.text?.() ?? page.text) : 0;
    body.replaceChildren(
      make("p", {}, make("b", { data: { role: "usage-size" }, text: `${sizeText(found.bytes)} из ${sizeText(found.most_bytes)}` }),
      " в базе сервера"),
      bar("Занято на сервере", share),
      make("dl", { class: "facts" }, [["Страниц", found.pages], ["В корзине", found.trashed], ["Версий в истории", found.versions],
      ["Комментариев", found.comments],
        ["Файлов и картинок", `${number(found.files)}, ${sizeText(found.file_bytes)}`],
        ["Предел одной страницы", sizeText(found.most_page_bytes)],
        ["Предел одного файла", sizeText(found.most_file_bytes)]].flatMap(([name, value]) => [make("dt", { text: name }),
        make("dd", { text: typeof value === "number" ? number(value) : value })])),
      ...(page ? [make("p", {}, `Эта страница: ${sizeText(size)}`), bar("Занято этой страницей", size / found.most_page_bytes)] : []),
      make("h3", { text: "Самые большие файлы" }), largest.length ? make("ul", { class: "big-files", data: { role: "big-files" } },
      largest.slice(0, BIG_FILES).map(file =>
        make("li", {}, make("span", { text: file.path.split("/").pop(), title: file.path }),
        make("small", { text: `${sizeText(file.bytes)}, ${file.author || "неизвестно кто"}` }))))
        : make("p", { class: "soft", text: "Файлов пока нет" }),
      share > WARN_SHARE
      ? make("p", { class: "problem", text: share >= 1
      ? "Места нет: новые файлы не принимаются, старые открываются. Удалите ненужные страницы и очистите корзину"
        : "Занято больше 80 % места. Когда оно кончится, новые файлы не поместятся" }) : "",
      make("p", { class: "soft", text: `Сосчитано ${new Date(found.at).toLocaleString("ru")}, обновляется раз в час.` }));
  } catch (error) {
    body.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
  }
}

// ---------------- the copies on this device ----------------
function clearDialog() {
  const drafts = listDrafts();
  const list = drafts.length ? [make("p", { text: `Несохранённые черновики (${drafts.length}) останутся:` }),
    make("ul", { class: "drafts" }, drafts.map(path =>
    make("li", {}, make("a", { href: pageAddress(path), text: path.split("/").pop().replace(/\.md$/, "") }))))]
    : [make("p", { text: "Несохранённых черновиков нет." })];
  formDialog("Очистить сохранённое на устройстве",
    [make("p", { text: "Копии страниц и файлы этого сайта удалятся с устройства и загрузятся заново. Вход и ваши тексты останутся." }),
    ...list], "Очистить и загрузить заново", async () => {
    await state.screen?.save();
    // Without a connection there would be nothing to load instead of it.
    await fetch(`${serviceAddress()}/v1/whoami`, { method: "OPTIONS", cache: "no-store" }).catch(() => {
      throw new Error("Сейчас нет связи: без неё страницы не загрузятся заново. Попробуйте, когда связь появится");
    });
    forgetAll();
    if (window.caches) {
      const names = await caches.keys();
      await Promise.all(names.filter(name => PAGE_CACHES.test(name)).map(name => caches.delete(name)));
    }
    location.reload();
  });
}

// ---------------- a page too big ----------------
// Says it before the page stops being saved. screen: { page, editor, box, canEdit(), save(), changed() }
export function watchSize({ page, editor, canEdit }) {
  const banner = make("div", { class: "size-banner", hidden: true, role: "status", data: { role: "size-banner" } });
  const limit = () => state.status?.most_bytes || 1000000;
  function check() {
    const bytes = bytesOf(editor.readText());
    const isOver = bytes > limit();
    banner.hidden = !canEdit() || bytes < limit() * WARN_SHARE;
    banner.classList.toggle("is-over", isOver);
    banner.replaceChildren(...(banner.hidden ? [] : [icon("warning"), make("span", { text: isOver
      ? `Страница занимает ${sizeText(bytes)}, а сервер принимает до ${sizeText(limit())}. Она не сохраняется, черновик цел на этом устройстве.`
      : `Страница занимает ${sizeText(bytes)} из ${sizeText(limit())}. Дальше она перестанет сохраняться.` }),
      button("Разделить", () => splitDialog({ page, editor, limit: limit(), onDone: check }),
      { class: "quiet small", data: { role: "split" } })]));
  }
  return { banner, check };
}

export function splitDialog({ page, editor, limit, onDone = () => {} }) {
  const text = editor.readText();
  const sections = sectionsToSplit(text);
  if (!sections.length) {
    toast("На странице нет разделов с заголовками: поставьте заголовки, и её можно будет разделить");
    return;
  }
  const top = Math.min(...sections.map(section => section.level));
  const whole = bytesOf(text);
  const left = make("p", { data: { role: "split-left" } });
  const boxes = sections.filter(section => section.level === top).map(section => ({ section,
    input: make("input", { type: "checkbox", value: section.line, onchange: () => count() }) }));
  // The biggest ones are ticked until the page is well below the limit.
  let rest = whole;
  for (const { section, input } of [...boxes].sort((first, second) => second.section.bytes - first.section.bytes)) {
    if (rest > limit / 2) {
      input.checked = true;
      rest -= section.bytes;
    }
  }
  const chosen = () => boxes.filter(({ input }) => input.checked).map(({ section }) => section);
  const count = () => {
    left.textContent = `На странице останется ${sizeText(whole - chosen().reduce((sum, section) => sum + section.bytes, 0))}`;
  };
  count();
  formDialog("Разделить страницу", [make("p", { text: "Отмеченные разделы станут страницами внутри этой, на их месте останутся ссылки." }),
    make("div", { class: "split-list" }, boxes.map(({ section, input }) => make("label", {}, input, make("span", { text: section.title }),
      make("small", { text: sizeText(section.bytes) })))), left], "Разделить", async () => {
    const lines = chosen().map(section => section.line);
    if (!lines.length) {
      throw new Error("Отметьте хотя бы один раздел");
    }
    const taken = new Set();
    let plan = splitPage(text, page.path, lines);
    for (let index = 0; index < plan.pages.length;) {
      const next = plan.pages[index];
      try {
        await call("create", { path: next.path, text: next.text, from: page.path });
        index++;
      } catch (error) {
        if (error.status !== 409 || taken.has(next.path.toLowerCase())) {
          throw error;
        }
        taken.add(next.path.toLowerCase());   // such a page is already there: this one gets another number
        plan = splitPage(text, page.path, lines, place => taken.has(place.toLowerCase()));
      }
    }
    editor.remember();
    editor.setText(plan.text);
    editor.changed();
    onDone();
    toast(`Разделено, новых страниц: ${plan.pages.length}`);
  });
}
