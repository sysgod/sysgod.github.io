// The kit for writing a block of the studio (spec WK-05, block B1): code beside its preview, real rows of the chosen tables, both colour
// sets, a phone width, the errors of the block, a draft by words, and letting it run. The preview is seen only by the one who writes.
import { call } from "./api.js";
import { askHelper } from "./askhelper.js";
import { formDialog, line } from "./asks.js";
import { openWindow, readColours, readForBlock, wordsOfReads } from "./customblock.js";
import { agreementOf, BLOCK_FOLDER, codeMark, readCustom, writeCustom } from "./customcode.js";
import { button, make, openDialog, toast } from "./dom.js";
import { newRow } from "./rows.js";
import { nestOf, problemText, relativePath, state } from "./state.js";
import { parseTable } from "./table.js";

const PREVIEW_MS = 500;
const LOGS_SHOWN = 60;
const PHONE_WIDTH = "375px";
const HELP = `studio.onData(data => { ... })   сразу и после каждой перемены
data.tables[0].rows              строки: [{ "Имя": "Аня", "Счёт": "5" }]
data.tables[0].columns           имена колонок, .types их виды
data.pages[0].text               текст страницы
data.me                          имя того, кто смотрит
studio.open("StudioDocs/X.md")   открыть страницу по нажатию
Цвета: var(--text) --soft --surface --surface-soft --line --accent --good --critical --amber
Высота берётся сама; studio.height(400) ставит свою.`;
const START_VIEW = `<style>
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
  .card { border: 1px solid var(--line); border-radius: 10px; padding: 12px; background: var(--surface); }
  .card small { color: var(--soft); display: block; }
</style>
<div class="cards"></div>
<script>
  studio.onData(({ tables: [table] }) => {
    const [first, ...others] = table.columns;
    document.querySelector(".cards").replaceChildren(...table.rows.map(row => {
      const card = document.createElement("div");
      card.className = "card";
      const name = document.createElement("b");
      name.textContent = row[first];
      card.append(name, ...others.map(column => {
        const line = document.createElement("small");
        line.textContent = column + ": " + row[column];
        return line;
      }));
      return card;
    }));
  });
</script>`;
const STARTS = {
  count: ["Счётчик строк",
    `<style>b { font-size: 48px; line-height: 1.1; color: var(--accent); } p { margin: 0; color: var(--soft); }</style>
<b id="count">0</b>
<p id="words"></p>
<script>
  studio.onData(({ tables }) => {
    document.getElementById("count").textContent = tables[0]?.rows.length ?? "—";
    document.getElementById("words").textContent = "строк в таблице «" + (tables[0]?.name || "") + "»";
  });
</script>`],
  view: ["Свой вид таблицы: карточки", START_VIEW],
  timer: ["Обратный отсчёт", `<style>b { font-size: 40px; } </style>
<b id="left"></b>
<script>
  const goal = new Date("2027-01-31T18:00:00");
  const tell = () => {
    const minutes = Math.max(0, Math.floor((goal - new Date()) / 60000));
    document.getElementById("left").textContent = Math.floor(minutes / 1440) + " дн " + Math.floor(minutes % 1440 / 60) + " ч " + minutes % 60 + " мин";
  };
  tell();
  setInterval(tell, 10000);
</script>`],
  html: ["Пустой HTML", "<h2>Заголовок</h2>\n<p>Текст</p>"],
};

const field = (label, value, more = {}) => make("input", { "aria-label": label, value, ...more });

// options: { path, value, tables: [{ name, views }], pickPage, onSave(value), title }
export function openCustomEditor({ path, value, tables = [], pickPage, onSave, start = "" }) {
  const given = readCustom(value);
  if (!given.code && start) {
    given.code = STARTS[start][1];
    given.name ||= STARTS[start][0];
  }
  const reads = { tables: given.tables, pages: given.pages };
  const name = field("Название", given.name, { maxlength: 80, placeholder: "Например, Счётчик дел" });
  const about = field("Что делает", given.about, { maxlength: 200 });
  const network = field("Сеть", given.hosts.join(", "), { placeholder: "api.site.com, если нужна" });
  const code = make("textarea", { class: "raw custom-code", "aria-label": "Код блока", spellcheck: "false",
    data: { role: "custom-code" } });
  code.value = given.code;
  const readsBox = make("div", { class: "custom-chosen" });
  const stage = make("div", { class: "custom-stage" });
  const logs = make("div", { class: "custom-logs", role: "log", "aria-label": "Сообщения блока", data: { role: "custom-logs" } });
  const looks = { theme: "", isPhone: false };
  let window = null;
  let isTrusted = !given.code || !!start;       // somebody else's code starts only by a press
  let timer = 0;

  const current = () => {
    const words = { name: name.value, about: about.value, ...reads, hosts: readCustom(`network: ${network.value}`).hosts,
      code: code.value.trim() };
    return writeCustom(words);
  };

  function note(kind, text) {
    logs.append(make("p", { class: `is-${kind}`, text }));
    while (logs.children.length > LOGS_SHOWN) {
      logs.firstElementChild.remove();
    }
    logs.scrollTop = logs.scrollHeight;
  }

  async function preview() {
    clearTimeout(timer);
    window?.close();
    logs.replaceChildren();
    if (!isTrusted) {
      stage.replaceChildren(
        make("div", { class: "custom-card" }, make("p", { text: "Код ещё не запускался. Прочитайте его и нажмите «Проверить»" }),
        button("Проверить", run, { class: "primary", data: { role: "custom-run" } })));
      return;
    }
    const found = readCustom(current());
    if (!found.code) {
      stage.replaceChildren(
        make("p", { class: "soft", text: code.value.trim() ? "Код начинается с тега, например <div>" : "Здесь будет ваш блок" }));
      return;
    }
    const data = await readForBlock(found, path);
    [...data.tables, ...data.pages].filter(entry => entry.problem).forEach(entry => note("error", entry.problem));
    const fresh = openWindow({ code: found.code, data, theme: readColours(looks.theme),
      onProblem: (text, at) => note("error", `${text}${at ? `, строка ${at}` : ""}`),
      onLog: note, onHeight(pixels) {
        fresh.element.style.height = `${pixels}px`;
      } });
    window = fresh;
    stage.classList.toggle("is-dark", readColours(looks.theme).isDark);
    stage.style.maxWidth = looks.isPhone ? PHONE_WIDTH : "";
    stage.replaceChildren(fresh.element);
    note("log", `Данные: ${data.tables.map(table => `${table.name || "таблица"}, строк ${table.rows.length}`).join("; ") || "нет"}`);
    if (found.hosts.length) {
      note("log", "Сеть в просмотре закрыта: сайты открывает владелец после выпуска");
    }
  }
  function run() {
    isTrusted = true;
    preview();
  }
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(preview, PREVIEW_MS);
  };
  code.addEventListener("input", later);
  code.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Tab") {
      event.preventDefault();
      code.setRangeText("  ", code.selectionStart, code.selectionEnd, "end");
      later();
    }
  });

  function drawReads() {
    const drop = (list, entry) => {
      list.splice(list.indexOf(entry), 1);
      drawReads();
      later();
    };
    const chip = (words, list, entry) => make("span", { class: "chip back-gray" }, words,
      button("✕", () => drop(list, entry), { class: "chip-drop", "aria-label": `Убрать ${words}` }));
    const options = tables.flatMap(table => [table.name, ...table.views.map(view => `${table.name} / ${view}`)]);
    const choice = make("select", { "aria-label": "Добавить таблицу", data: { role: "custom-table" } },
      make("option", { value: "", text: "+ Таблица этой страницы" }),
      options.map(text => make("option", { value: text, text })));
    choice.addEventListener("change", () => {
      const [table, view = ""] = choice.value.split(" / ");
      reads.tables.push({ title: "", page: "", name: table, view });
      drawReads();
      later();
    });
    readsBox.replaceChildren(...reads.tables.map(entry => chip(wordsOfReads({ tables: [entry], pages: [] })[0], reads.tables, entry)),
      ...reads.pages.map(entry => chip(wordsOfReads({ tables: [], pages: [entry] })[0], reads.pages, entry)),
      options.length ? choice : "", button("+ Страница", async () => {
        const page = await pickPage("Какую страницу читать?");
        if (page) {
          reads.pages.push({ title: page.title, page: relativePath(path, page.path) });
          drawReads();
          later();
        }
      }, { class: "quiet small" }));
  }
  drawReads();

  const wish = field("Опишите блок словами", "", { placeholder: "Например: сколько дел у каждого, полосками",
    data: { role: "custom-wish" } });
  const wait = make("div", {});
  const draft = button("Написать код", async () => {
    draft.disabled = true;
    try {
      const { answer } = await askHelper("block_draft", { path, wish: wish.value.trim(),
        tables: reads.tables.map(({ page, name: table }) => ({ page, name: table })),
        code: code.value.trim() }, wait);
      code.value = answer.code;
      name.value ||= answer.name || "";
      about.value ||= answer.words || "";
      isTrusted = false;                         // code of the assistant is read first, like any code of another
      preview();
      toast("Код готов. Прочитайте его и нажмите «Проверить»");
    } catch (error) {
      toast(problemText(error));
    }
    draft.disabled = false;
  }, { class: "quiet", icon: "bulb", data: { role: "custom-draft" } });
  const starts = make("select", { "aria-label": "Начать с готового" }, make("option", { value: "", text: "Начать с примера…" }),
    Object.entries(STARTS).map(([id, [label]]) => make("option", { value: id, text: label })));
  starts.addEventListener("change", () => {
    if (starts.value) {
      code.value = STARTS[starts.value][1];
      starts.value = "";
      run();
    }
  });
  const look = (label, change, role) => {
    const toggle = button(label, () => {
      toggle.setAttribute("aria-pressed", String(change()));
      preview();
    }, { class: "quiet small", "aria-pressed": "false", data: { role } });
    return toggle;
  };
  const body = [make("div", { class: "custom-kit" },
    make("div", { class: "custom-side" },
      make("div", { class: "date-pair" }, line("Название", name), line("Что делает", about)),
      make("div", { class: "form-line" }, make("span", { text: "Что читает" }), readsBox),
      make("div", { class: "custom-wish" }, wish, draft), wait,
      make("div", { class: "form-line" }, make("span", { class: "custom-code-head" }, "Код: HTML, CSS, JavaScript", starts), code),
      make("details", {}, make("summary", { text: "Что умеет блок" }), make("pre", { class: "custom-help", text: HELP }),
      line("Просит сеть", network,
        "Блок не ходит в сеть, пока владелец не открыл эти сайты"))),
    make("div", { class: "custom-look" }, make("div", { class: "custom-look-head" }, make("b", { text: "Так увидят" }),
      look("Другие цвета", () => {
        looks.theme = looks.theme ? "" : readColours().isDark ? "light" : "dark";
        return !!looks.theme;
      }, "custom-theme"),
      look("Телефон", () => {
        looks.isPhone = !looks.isPhone;
        return looks.isPhone;
      }, "custom-phone"), button("Заново", run, { class: "quiet small", data: { role: "custom-again" } })), stage, logs))];

  const save = async isReleased => {
    const next = current();
    const found = readCustom(next);
    if (!found.code) {
      throw new Error("Код начинается с тега, например <div>");
    }
    if (isReleased) {
      const mark = await codeMark(found.code);
      await call("block_release", { path, code: found.code, name: found.name, agreed: await agreementOf(mark, found, []) });
    }
    await onSave(next);
  };
  const keep = button("Сохранить без выпуска", async () => {
    try {
      await save(false);
      opened.close();
    } catch (error) {
      toast(problemText(error));
    }
  }, { class: "quiet", data: { role: "custom-keep" } });
  const opened = formDialog("Свой блок", body, "Выпустить", () => save(true), { extra: keep, wide: true, onclose: () => {
    clearTimeout(timer);
    window?.close();
  } });
  opened.dialog.classList.add("custom-dialog");
  preview();
  return opened;
}

// ---------------- the library ----------------
async function rightsDialog(rights) {
  const people = [...state.people.map(person => [person.id, person.name]),
    ...(state.groups || []).map(group => [`group:${group.id}`, `Группа ${group.name || group}`])];
  const chooser = (label, rule) => {
    const choice = make("select", { "aria-label": label }, [["all", "Все сотрудники"], ["owner", "Только владелец"],
      ["some", "Выбранные люди и группы"]]
      .map(([id, text]) => make("option", { value: id, text, selected: id === (Array.isArray(rule) ? "some" : rule) })));
    const list = make(
      "div", { class: "custom-people" }, people.map(([id, text]) => make("label", {}, make("input", { type: "checkbox", value: id,
      checked: Array.isArray(rule) && rule.includes(id) }), text)));
    const follow = () => {
      list.hidden = choice.value !== "some";
    };
    choice.addEventListener("change", follow);
    follow();
    return { element: make("div", {}, line(label, choice), list), read: () => (choice.value === "some"
      ? [...list.querySelectorAll("input:checked")].map(input => input.value).join(",") : choice.value) };
  };
  const [create, place] = [chooser("Делать и выпускать блоки", rights.create), chooser("Ставить готовые", rights.place)];
  formDialog("Кто может", [create.element, place.element], "Сохранить", async () => {
    await call("block_rights", { create: create.read(), place: place.read() });
    toast("Права сохранены");
  });
}

// Ready blocks of the studio. onPlace(row) gets a new row that stands for the chosen one.
export async function openLibrary({ path, tables = [], onPlace }) {
  let found;
  try {
    found = await call("block_library", {});
  } catch (error) {
    toast(problemText(error));
    return;
  }
  const take = async (block, chosen) => {
    const source = relativePath(path, block.path);
    await call("block_place", { path, source });
    const value = writeCustom({ name: block.name, source, tables: chosen.map(words => {
      const [table, view = ""] = words.split(" / ");
      return { title: "", page: "", name: table, view };
    }) });
    onPlace(newRow({ kind: "widget", name: "custom", fence: "```", info: "custom" }, value));
  };
  const choose = async block => {
    if (!block.tables.length) {
      await take(block, []);
      opened.close();
      return;
    }
    const options = tables.flatMap(table => [table.name, ...table.views.map(view => `${table.name} / ${view}`)]);
    if (!options.length) {
      throw new Error("Этому блоку нужна таблица, а на странице её нет");
    }
    const choices = block.tables.map(table => make("select", { "aria-label": `Вместо «${table}»` },
      options.map(text => make("option", { value: text, text }))));
    formDialog(block.name, choices.map((choice, index) => line(`Что взять вместо «${block.tables[index]}»`, choice)), "Поставить",
      async () => {
      await take(block, choices.map(choice => choice.value));
      opened.close();
    });
  };
  const list = found.blocks.map(block => make("div", { class: "custom-entry" },
    make("div", {}, make("b", { text: block.name }), make("p", { class: "soft",
    text: [block.about, block.released ? `Сделал блок: ${block.author}` : "Ещё не выпущен"].filter(Boolean).join(". ") })),
  button("Поставить", async () => {
    try {
      await choose(block);
    } catch (error) {
      toast(problemText(error));
    }
  }, { class: "quiet", disabled: !block.released || !found.may_place, data: { role: "custom-take" } })));
  const opened = openDialog("Готовые блоки студии", make("div", { class: "dialog-body", data: { role: "custom-library" } },
    list.length ? list : make("p", { class: "soft", text: "Пока пусто. Напишите свой блок и выберите в его меню «Положить в библиотеку»" }),
    found.may_place ? null : make("p", { class: "soft", text: "Ставить готовые блоки могут не все: список ведёт владелец" }),
    state.me.role === "owner"
    ? make("div", { class: "actions" }, button("Кто может", () => rightsDialog(found.rights),
    { class: "quiet", data: { role: "custom-rights" } })) : null));
}

// The block becomes a page of the library: from there it can stand on any page, and a change of it is seen everywhere.
export async function putInLibrary(value) {
  const block = readCustom(value);
  const title = block.name || "Свой блок";
  const file = title.replace(/[\\/:*?"<>|#%\r\n[\]]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80);
  // A table of one page means nothing on another: only its name stays, as the example of what to choose.
  const kept = writeCustom({ ...block, tables: block.tables.map(({ name, view }) => ({ title: "", page: "", name, view })), pages: [] });
  const fence = "`".repeat(Math.max(3, ...[...kept.matchAll(/`+/g)].map(([ticks]) => ticks.length + 1)));
  return call("create", { path: `${nestOf(BLOCK_FOLDER.slice(0, -1))}/${file}.md`,
    text: `# ${title}\n\n${block.about ? `${block.about}\n\n` : ""}${fence}custom\n${kept}\n${fence}\n` });
}

export const tablesOnPage = rows => rows.filter(row => ["table", "database"].includes(row.kind)).map(row => parseTable(row.raw))
  .filter(table => table.name).map(table => ({ name: table.name, views: table.views.map(view => view.name) }));
