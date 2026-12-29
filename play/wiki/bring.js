// Files of a computer or of another program -> pages (spec WK-07). Everything is read here, in the browser; first the window says what will be
// made and what will not, then the pages go in parts, and the whole import can be taken back with one press.
import { readScans } from "./ai_scan.js";
import { call } from "./api.js";
import { chooseFiles, line } from "./asks.js";
import { button, confirmDialog, icon, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { chooseFolder } from "./folderpick.js";
import { IMPORT_ENDINGS, readFiles } from "./importers.js";
import { markOf, planImport, runImport } from "./import_plan.js";
import { pageAddress } from "./render.js";
import { actions, fileOf, go, problemText } from "./state.js";

const SHOWN = 200;
const KNOWN = "Markdown, HTML, CSV, Excel, Word, PDF, EPUB, OPML, а ещё выгрузки Notion, Confluence, Trello, Asana, Monday, Evernote и Quip.";
const plural = (count, one, few, many) => {
  const [last, two] = [count % 10, count % 100];
  return `${count} ${last === 1 && two !== 11 ? one : last > 1 && last < 5 && (two < 12 || two > 14) ? few : many}`;
};
const pagesWord = count => plural(count, "страница", "страницы", "страниц");
const filesWord = count => plural(count, "файл", "файла", "файлов");

function fold(title, lines, role) {
  return lines.length ? make("details", { class: "import-list", data: { role } }, make("summary", { text: title }),
    make("ul", {}, lines.slice(0, SHOWN).map(([name, note]) => make("li", {}, make("span", { text: name }), note ? make("small", { class: "soft", text: note }) : null)),
      lines.length > SHOWN ? make("li", { class: "soft", text: `и ещё ${lines.length - SHOWN}` }) : null)) : null;
}

// Where to: a folder, a space, my own closed place, or inside the page this window was opened from.
async function placeMenu(anchor, page, use) {
  const spaces = await call("spaces", {}).then(answer => answer.spaces.filter(space => space.folder && (space.mine || space.kind === "open"))).catch(() => []);
  openMenu(anchor, [
    ...(page ? [{ label: `Внутрь страницы «${page.title}»`, icon: "page", run: () => use(page.path.replace(/\.md$/i, "")) }] : []),
    { label: "Мои личные страницы", icon: "lock", role: "place-own", run: () => call("private_place", {}).then(answer => use(answer.folder), error => toast(problemText(error))) },
    ...spaces.slice(0, 12).map(space => ({ label: `Пространство «${space.name}»`, icon: "folder", run: () => use(space.folder) })),
    { label: "Другая папка…", icon: "search", role: "place-folder", run: () => chooseFolder("В какую папку загрузить").then(path => path && use(path)) }],
  { label: "Куда загрузить" });
}

// page: { path, title } of the page the window was opened from, if there is one.
export function importDialog(folder, page = null) {
  let place = folder;
  let isStopped = false;
  const box = make("div", { class: "dialog-body import-body" });
  const opened = openDialog("Загрузить страницы", box, { onclose: () => {
    isStopped = true;
  } });
  const show = (...nodes) => box.replaceChildren(...nodes.filter(Boolean));
  const fail = error => show(make("p", { class: "problem", role: "alert", text: problemText(error) }),
    make("div", { class: "actions" }, button("Назад", first, { class: "primary" })));

  function first() {
    const name = make("span", { text: place });
    const where = make("button", { type: "button", class: "place-button", "aria-label": "Куда загрузить", data: { role: "import-place" },
      onclick: () => placeMenu(where, page, path => {
        place = path;
        name.textContent = path;
      }) }, icon("folder"), name);
    const earlier = make("div");
    const pick = button("Выбрать файлы", () => chooseFiles(IMPORT_ENDINGS.map(ending => `.${ending}`).join(","), true, look),
      { class: "primary", icon: "file", data: { role: "import-files" } });
    show(line("Куда", where), make("p", { class: "soft", text: `${KNOWN} Можно сразу несколько или одним zip.` }),
      make("div", { class: "actions" }, pick), earlier);
    call("imports", {}).then(({ imports }) => earlier.replaceChildren(...drawEarlier(imports))).catch(() => {});
  }

  function drawEarlier(imports) {
    const shown = imports.filter(entry => entry.state !== "undone").slice(0, 8);
    return shown.length ? [make("h3", { class: "soft", text: "Мои загрузки" }), make("div", { class: "rows" }, shown.map(entry => make("div",
      { class: "list-row import-row", data: { import: entry.id } }, make("b", { text: entry.source || entry.folder }), make("small", {
        text: [entry.kind, entry.state === "open" ? `пришло ${entry.done} из ${entry.pages + entry.files}, выберите те же файлы, чтобы продолжить`
          : entry.pages ? pagesWord(entry.pages) : "", entry.left ? `не вошло ${entry.left}` : "", timeText(entry.created)].filter(Boolean).join(" · ") }),
      button("Итог", () => call("import_show", { id: entry.id }).then(finish, fail), { class: "quiet small", data: { role: "import-show" } }),
      button("Отменить", () => undo(entry.id), { class: "quiet small", data: { role: "import-undo" } }))))] : [];
  }

  // A PDF of pictures has no letters: the assistant can read it, but its pages go to the studio PC, so it is asked first.
  const askScans = scans => new Promise(resolve => show(make("p", { text: `Это скан, букв в нём нет: ${scans.map(entry => entry.name).join(", ")}` }),
    make("div", { class: "actions" }, button("Без него", () => resolve(false), { class: "quiet" }),
      button("Прочитать с Муркой", () => resolve(true), { class: "primary", data: { role: "import-scan" } }))));

  // What will be made, before anything is made.
  async function look(files) {
    show(make("p", { class: "soft", role: "status", text: "Читаю файлы…" }));
    try {
      const given = await Promise.all(files.map(async file => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
      // One moment for the words above to be drawn: a big archive takes seconds.
      await new Promise(resolve => setTimeout(resolve, 30));
      const mark = await markOf(given);
      const take = await readFiles(given);
      const scans = take.skipped.filter(entry => /скан/.test(entry.why));
      if (scans.length && await askScans(scans)) {
        const wait = make("div", {});
        show(make("p", { text: "Мурка читает скан" }), wait);
        await readScans(take, given, wait);
      }
      const { imports } = await call("imports", { mark, limit: 50 });
      const open = imports.find(entry => entry.state === "open");
      const known = open ? await call("import_show", { id: open.id }) : null;
      confirm(await planImport(take, open ? open.folder : place, call, known), { mark, known, source: files.map(file => file.name).join(", ") });
    } catch (error) {
      fail(error);
    }
  }

  function confirm(plan, { mark, known, source }) {
    const tables = plan.pages.reduce((sum, entry) => sum + entry.tables, 0);
    const start = button(known ? "Продолжить" : "Загрузить", () => send(plan, { mark, known, source }), { class: "primary", data: { role: "import-run" } });
    start.disabled = !plan.pages.length;
    show(make("p", {}, make("b", { data: { role: "import-sum" }, text: [pagesWord(plan.pages.length), tables ? plural(tables, "таблица", "таблицы", "таблиц") : "",
      plan.files.length ? filesWord(plan.files.length) : ""].filter(Boolean).join(", ") }), make("span", { class: "soft", text: ` · ${plan.kind}` })),
    known ? make("p", { text: "Эту загрузку прервали. Продолжу с того же места." }) : make("p", { class: "soft", text: `Лягут в «${plan.folder}»` }),
    ...plan.notes.map(note => make("p", { class: "soft", text: note })),
    fold("Что появится", plan.pages.map(entry => [entry.title || fileOf(entry.path), entry.path]), "import-pages"),
    fold(`Не войдёт: ${plan.skipped.length}`, plan.skipped.map(entry => [entry.name, entry.why]), "import-skipped"),
    make("div", { class: "actions" }, button("Назад", first, { class: "quiet" }), start));
  }

  async function send(plan, options) {
    isStopped = false;
    const bar = make("progress", { max: 1, value: 0, "aria-label": "Загрузка" });
    const words = make("p", { role: "status", data: { role: "import-state" }, text: "Начинаю" });
    show(words, bar, make("p", { class: "soft", text: "Если закрыть окно, загрузка остановится. Выберите те же файлы, и она продолжится." }),
      make("div", { class: "actions" }, button("Остановить", () => {
        isStopped = true;
      }, { class: "quiet", data: { role: "import-stop" } })));
    try {
      const answer = await runImport({ ...options, plan, call, isStopped: () => isStopped, onStep: ({ done, total, words: what }) => {
        bar.max = total;
        bar.value = done;
        words.textContent = `${what}: ${done} из ${total}`;
      } });
      actions.loadSide();
      if (answer.isStopped) {
        toast("Загрузка остановлена. Пришедшее осталось, её можно продолжить или отменить");
        if (opened.dialog.isConnected) {
          first();
        }
        return;
      }
      finish(answer);
    } catch (error) {
      fail(error);
    }
  }

  function finish(answer) {
    const [main] = answer.created_pages;
    const path = main?.path || answer.rows_on;
    show(make("p", {}, make("b", { data: { role: "import-done" }, text: answer.state === "open" ? "Загрузка не закончена"
      : answer.rows_on ? `Строки добавлены на «${fileOf(answer.rows_on)}»` : `Готово: ${pagesWord(answer.created_pages.length)}` })),
    fold("Созданные страницы", answer.created_pages.map(entry => [entry.title, entry.path]), "import-pages"),
    fold(`Не вошло: ${answer.refused.length}`, answer.refused.map(entry => [entry.name, entry.why]), "import-skipped"),
    make("div", { class: "actions" }, button("Отменить загрузку", () => undo(answer.id), { class: "quiet", data: { role: "import-undo" } }),
      path ? button("Открыть", () => {
        opened.close();
        go(pageAddress(path));
      }, { class: "primary", data: { role: "import-open" } }) : null));
  }

  async function undo(id) {
    try {
      const ask = await call("import_undo", { id });
      const changed = ask.changed.length;
      const isSure = await confirmDialog("Отменить загрузку?", ask.rows_on ? `Добавленные строки уйдут со страницы «${fileOf(ask.rows_on)}».`
        : `${pagesWord(ask.pages)} уйдёт в корзину, оттуда их можно вернуть.${changed ? ` ${pagesWord(changed)} изменили после загрузки, эти останутся.` : ""}`, "Отменить загрузку",
      { danger: true });
      if (!isSure) {
        return;
      }
      let answer = null;
      do {
        answer = await call("import_undo", { id, sure: true });
      } while (answer.state === "more");
      actions.loadSide();
      toast(answer.kept.length ? `Загрузка отменена, осталось: ${answer.kept.length}` : "Загрузка отменена");
      first();
    } catch (error) {
      fail(error);
    }
  }
  first();
}
