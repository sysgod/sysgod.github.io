// How long boards live, cases that forbid deleting, labels of importance, the search for secrets, the log of one board (spec BD-03 §9-§10).
import { call, readPicture } from "./api.mjs";
import { confirmDialog, element, field, formDialog, iconButton, openDialog, saveFile, toast } from "./dom.mjs";
import { rulesOf } from "./office_rules.mjs";
import { button, choose, day, fold, guarded, many, picker, studioPeople, table, tableFile, tick } from "./page_parts.mjs";
import { zip } from "./shared/zip.mjs";

const count = number => many(number, "доска", "доски", "досок");
const boardLink = ({ id, board, title }) => element("a", { href: `#/${id || board}` }, title || id || board);

// ---------------------------------------------------------------- keeping

const PLAN = [["purge", "Удалятся навсегда"], ["trash", "Уйдут в корзину"], ["warn", "Владельцев предупредим"],
  ["kept", "Останутся: держит дело или срок"]];
const DONE = { purge: "удалена навсегда", trash: "ушла в корзину", warn: "владелец предупреждён" };

async function buildKeeping(page) {
  const [numbers, plan, rules] = await Promise.all([call("keeping", {}), call("cleaning_plan", {}), rulesOf(page, ["part:keeping"])]);
  return [element("p", {},
    `Живых: ${numbers.boards}. В корзине: ${numbers.trashed}. За 30 дней удалено ${numbers.purged_30}, убрано в корзину `
      + `${numbers.moved_30}, предупреждений ${numbers.warned_30}. `
    + `Дел с запретом удаления: ${numbers.holds}.`), element("section", { class: "rulegroup stack" }, element("h3", {}, "Правила"), rules),
  element("section", { class: "rulegroup stack", "data-part": "plan" }, element("h3", {}, "Что сделает ближайшая уборка"),
    element("p", { class: "muted" }, "Это только показ. Уборка идёт раз в час сама."),
    PLAN.map(([name, title]) => fold(`plan-${name}`, `${title}: ${plan[name].length}`,
      plan[name].length ? table(["Доска", "Владелец", "Почему"], plan[name].map(board => [boardLink(board), board.owner_name, board.why]))
      : element("p", { class: "muted" }, "Ничего.")))),
  fold("keep-terms", `Корзина по срокам: ${numbers.terms.length}`, table(["Доска", "Убрал(а)", "Когда", "Исчезнет"],
    numbers.terms.map(board => [boardLink(board), board.trashed_by, day(board.trashed),
    board.held ? "держит дело" : board.leaves ? day(board.leaves) : "никогда"]))),
  fold("keep-log", `Что убрано за 30 дней: ${numbers.log.length}`, table(["Доска", "Что", "Почему", "Когда"],
    numbers.log.map(row => [row.title, DONE[row.action] || row.action, row.why, day(row.created)])))];
}

// ---------------------------------------------------------------- cases

const KIND = { board: "доска", person: "человек", space: "пространство" };
const fileWords = title => String(title).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80);

// Boards one after another into one archive: what is on them, all versions, the log, the pictures. It can be stopped and says what failed.
async function saveCase(hold, boards) {
  const files = [];
  const failed = [];
  let isStopped = false;
  const words = element("p", { role: "status" }, "Начинаю…");
  const close = openDialog("Выгрузка дела", element("div", { class: "stack", "data-part": "case-progress" }, words,
    button("Остановить", "case-stop", () => {
    isStopped = true;
  })), { onClose: () => {
    isStopped = true;
  } });
  const seenPictures = new Set();
  for (const [index, { id, title }] of boards.entries()) {
    if (isStopped) {
      break;
    }
    words.textContent = `${index + 1} из ${boards.length}: ${title}`;
    try {
      const folder = `${fileWords(title)} ${id}`;
      const whole = await call("case_board", { board: id });
      const { canvas, log, versions, next, ...about } = whole;
      for (let before = next; before && !isStopped;) {
        const more = await call("case_board", { board: id, before });
        log.push(...more.log);
        before = more.next;
      }
      files.push([`${folder}/о доске.json`, JSON.stringify({ ...about, versions }, null, 1)],
        [`${folder}/доска.canvas`, JSON.stringify(canvas, null, 1)], [`${folder}/журнал.csv`,
        new Uint8Array(await tableFile([["Когда", "Кто", "Чем", "Вещь", "Поля"],
          ...log.map(row => [new Date(row.created).toISOString(), row.author_name, row.via, row.object, JSON.stringify(row.fields)])])
          .arrayBuffer())]);
      const texts = [JSON.stringify(canvas)];
      for (const version of versions) {
        const kept = await call("case_board", { board: id, version: version.id });
        texts.push(JSON.stringify(kept.canvas));
        files.push([`${folder}/версии/${new Date(version.created).toISOString().replaceAll(":", "-").slice(0, 19)} ${version.id}.canvas`,
          JSON.stringify(kept.canvas, null, 1)]);
      }
      for (const [, picture, ending] of texts.join().matchAll(/files\/([0-9a-f]{8,64})\.([a-z0-9]{2,5})/g)) {
        if (!seenPictures.has(picture)) {
          seenPictures.add(picture);
          await readPicture(picture).then(async blob => files.push([`files/${picture}.${ending}`,
            new Uint8Array(await blob.arrayBuffer())]), () => failed.push(`${title}: картинка ${picture}`));
        }
      }
    } catch (error) {
      failed.push(`${title}: ${error.message}`);
    }
  }
  const wasStopped = isStopped;
  close();
  failed.length && files.push(["не вышло.txt", failed.join("\n")]);
  if (wasStopped) {
    toast("Выгрузка остановлена, файла нет");
    return;
  }
  saveFile(`дело ${fileWords(hold.name)} ${new Date().toISOString().slice(0, 10)}.zip`,
    new Blob([await zip(files)], { type: "application/zip" }));
  toast(failed.length ? `Выгружено, не вышло: ${failed.length}. Список внутри архива` : `Выгружено: ${count(boards.length)}`,
    { isBad: failed.length > 0 });
}

async function openHold(page, hold) {
  const box = element("div", { class: "stack" });
  openDialog(hold.name, box, { wide: true, onClose: () => page.load() });
  const [known, { spaces }] = await Promise.all([studioPeople(), call("spaces", {})]);
  const change = given => guarded(async () => {
    const { holds } = await call("hold_set", { hold: hold.id, name: hold.name, ...given });
    Object.assign(hold, holds.find(entry => entry.id === hold.id));
    await show();
  }, "Сохранено")();
  const boardField = element("input", { placeholder: "Номер или адрес доски", "aria-label": "Номер или адрес доски",
    "data-hold-board": "" });
  async function show() {
    const { boards } = await call("hold_boards", { hold: hold.id });
    const isOpen = !hold.closed;
    box.replaceChildren(...[hold.about ? element("p", {}, hold.about) : null,
      element("p", { class: "muted" }, isOpen ? "Пока дело открыто, его доски и все версии нельзя удалить навсегда ни рукой, ни уборкой."
      : `Закрыто ${day(hold.closed)}: ${hold.closed_by}`),
      element("h3", {}, "Кого и что держит"), element("div", { class: "chips" },
        hold.targets.map(target => element("span", { class: "chip", "data-target": target.target },
        `${KIND[target.kind]}: ${target.name || target.target}`,
        isOpen ? iconButton("close", `Отпустить: ${target.name}`, () => change({ remove: [target] }), { class: "tool small" }) : null))),
      isOpen ? element("div", { class: "searchfilters" }, picker({ people: known.people }, hold.targets.map(target => target.target),
        ({ id, name }) => change({ add: [{ kind: "person", target: id, name }] }),
        { label: "Человек", "data-action": "hold-person" }), picker({ people: spaces.map(({ id, title }) => ({ id, name: title })) },
          hold.targets.map(target => target.target), ({ id, name }) =>
        change({ add: [{ kind: "space", target: id, name }] }), { label: "Пространство", "data-action": "hold-space" }), boardField,
          button("Держать доску", "hold-board", guarded(async () => {
        const [id] = boardField.value.match(/b_[0-9a-f]{12}/) || [];
        if (!id) {
          throw new Error("Нужен номер доски вида b_… или её адрес");
        }
        const { boards: [board] } = await call("office_boards", { query: id }).catch(() => ({ boards: [] }));
        boardField.value = "";
        await change({ add: [{ kind: "board", target: id, name: board?.title || id }] });
      }))) : null, element("h3", {}, `Под делом: ${count(boards.length)}`), boards.length
        ? table(["Доска", "Правка", "Версий", "В корзине"], boards.map(board => [board.title, day(board.updated), String(board.versions),
        board.trashed ? "да" : ""])) : null, element("div", { class: "actions" },
          boards.length ? button("Выгрузить архивом", "case-save", () => saveCase(hold, boards)) : null,
          isOpen ? button("Закрыть дело", "hold-close", () =>
        confirmDialog("Закрыть дело?", "Его доски снова пойдут по обычным срокам: просроченные исчезнут при ближайшей уборке.",
          "Закрыть дело", () => change({ close: true })), { class: "ghost danger" }) : null)].filter(Boolean));
  }
  await show();
}

async function buildCases(page) {
  const { holds } = await call("holds", {});
  return [element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "hold-new",
    onclick: () => formDialog("Новое дело", [field("Название", element("input", { name: "name", maxlength: 100,
    required: true })), field("О чём", element("textarea", { name: "about", rows: 3, maxlength: 600 }))], "Завести", async given => {
    const { holds: list, saved } = await call("hold_set", given);
    await page.load();
    setTimeout(guarded(() => openHold(page, list.find(hold => hold.id === saved))));
  }) }, "Новое дело")), holds.length ? table(["Дело", "Держит", "Завёл(а)", "Состояние"],
    holds.map(hold => [button(hold.name, `hold-${hold.id}`, guarded(() => openHold(page, hold)), { class: "linkbutton" }),
    many(hold.targets.length, "запись", "записи", "записей"), `${hold.author_name}, ${day(hold.created)}`,
      hold.closed ? `закрыто ${day(hold.closed)}` : "открыто"]))
    : element("p", { class: "muted" },
      "Дел нет. Дело не даёт удалить навсегда доски человека, пространства или одну доску, пока идёт разбор.")];
}

// ---------------------------------------------------------------- labels of importance

const COLOR = [["gray", "серая"], ["green", "зелёная"], ["blue", "синяя"], ["yellow", "жёлтая"], ["orange", "оранжевая"],
  ["red", "красная"], ["violet", "фиолетовая"]];
const labelSign = ({ name, color, id }) => element("i", { class: `sign labelsign ${color}`, "data-label-sign": id }, name);

async function buildLabels(page) {
  const [{ labels, usual, bans }, numbers] = await Promise.all([call("labels", {}), call("label_numbers", {})]);
  const countOf = id => numbers.labels.find(label => label.id === id)?.boards || 0;
  // Nothing is written before the person has seen what changes for the boards that are there.
  const save = async (next, more = {}) => {
    const { changed, removed } = await call("labels_set", { labels: next, ...more, dry: true });
    const put = guarded(async () => {
      await call("labels_set", { labels: next, ...more });
      await page.load();
    }, "Метки сохранены");
    const lines = [...changed.map(entry => `«${entry.name}», ${count(entry.boards)}: `
      + `${[...entry.added.map(ban => `нельзя ${bans[ban]}`), ...entry.lifted.map(ban => `снова можно ${bans[ban]}`)].join("; ")}`
      + `${entry.links_off ? `. Погаснет ссылок: ${entry.links_off}` : ""}`),
        ...removed.filter(entry => entry.boards).map(entry => `Метка «${entry.name}» снимется: ${count(entry.boards)}`)];
    if (!lines.length) {
      await put();
      return;
    }
    const close = openDialog("Что изменится", element("div", { class: "stack", "data-part": "effects" },
      element("ul", {}, lines.map(line => element("li", {}, line))), element("div", { class: "actions" },
      element("button", { type: "button", class: "primary", "data-action": "effects-yes", onclick: () => {
        close();
        put();
      } }, "Применить"), button("Не менять", "effects-no", () => close()))));
  };
  const edit = label => formDialog(label.id ? "Метка" : "Новая метка", [field("Название",
    element("input", { name: "name", maxlength: 40, required: true, value: label.name || "" })),
    field("Цвет", choose(COLOR, label.color || "gray", () => {}, { name: "color" })),
      field("Что значит", element("input", { name: "about", maxlength: 300, value: label.about || "" })),
    field("Адрес правил (https://)", element("input", { name: "url", type: "url", value: label.url || "" })),
      element("fieldset", { class: "stack" }, element("legend", {}, "На доске с этой меткой нельзя"),
      Object.entries(bans).map(([id, words]) => element("label", { class: "check settingrow" },
        element("input", { type: "checkbox", name: `ban_${id}`, checked: !!label.bans?.includes(id) }), element("span", {}, words)))),
    field("Хранить не меньше, дней", element("input", { name: "keep", type: "number", min: 0, max: 3650,
      value: String(label.keep_days || 0) }))], "Сохранить", async given => {
    const next = { ...(label.id ? { id: label.id } : {}), name: given.name, color: given.color, about: given.about, url: given.url,
      keep_days: Number(given.keep) || 0,
      bans: Object.keys(bans).filter(ban => given[`ban_${ban}`]) };
    const list = label.id ? labels.map(entry => (entry.id === label.id ? next : entry)) : [...labels, next];
    setTimeout(guarded(() => save(list)));
  });
  const move = (index, step) => {
    const list = [...labels];
    [list[index], list[index + step]] = [list[index + step], list[index]];
    return save(list);
  };
  return [element("p", { class: "muted" }, "От мягкой к строгой. Снизить метку может только владелец доски."),
    labels.length ? table(["Метка", "Нельзя", "Досок", ""], labels.map((label, index) => [
    element("span", {}, labelSign(label), " ", label.about, label.url ? element("a",
      { href: label.url, target: "_blank", rel: "noopener noreferrer" }, " Правила") : null),
    label.bans.map(ban => bans[ban]).join("; ") || "ничего не запрещает", String(countOf(label.id)),
      element("div", { class: "actions" }, iconButton("up", `Мягче: ${label.name}`, guarded(() => move(index, -1)),
      { class: "tool small", disabled: !index }), iconButton("down", `Строже: ${label.name}`, guarded(() => move(index, 1)),
        { class: "tool small", disabled: index === labels.length - 1 }),
    button("Изменить", `label-${label.id}`, () => edit(label)), iconButton("trash", `Убрать метку: ${label.name}`,
      guarded(() => save(labels.filter(entry => entry !== label))), { class: "tool small" }))])) : null,
  element("p", { class: "muted" }, `Без метки: ${numbers.without} из ${numbers.all}`),
    element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "label-new",
    onclick: () => edit({}) }, "Новая метка")),
  labels.length ? field("Метка новых досок", choose([["", "без метки"], ...labels.map(({ id, name }) => [id, name])], usual,
    value => guarded(() => save(labels, { usual: value }))(), { "data-action": "label-usual" })) : null];
}

// ---------------------------------------------------------------- the search for personal and secret data

const TYPES = [["sticky", "стикеры"], ["text", "надписи"], ["shape", "фигуры"], ["card", "карточки"], ["table", "таблицы"],
  ["comment", "обсуждения"], ["doc", "документы"], ["picture", "картинки"]];

async function buildFinding(page) {
  const [found, report, { labels }, rules] = await Promise.all([call("detectors", {}), call("findings_report", {}), call("labels", {}),
    rulesOf(page, ["finding", "labels_auto"])]);
  const labelChoice = (value, run, name) => choose([["", "без метки"], ...labels.map(({ id, name: title }) => [id, title])], value, run,
    { "data-detector-label": name, "aria-label": "Какая метка нужна" });
  const save = given => guarded(async () => {
    await call("detectors_set", given);
    await page.load();
  }, "Сохранено")();
  const editOwn = entry => formDialog("Свой поиск", [field("Что ищем", element("input",
    { name: "name", maxlength: 40, required: true, value: entry.name || "" })), field("Слова, каждое с новой строки",
    element("textarea", { name: "words", rows: 5, required: true, value: (entry.words || []).join("\n") })),
      element("fieldset", { class: "stack" }, element("legend", {}, "Где (ничего не выбрано: везде)"), TYPES.map(([id, label]) =>
    element("label", { class: "check settingrow" }, element("input", { type: "checkbox", name: `type_${id}`,
      checked: !!entry.types?.includes(id) }), element("span", {}, label)))),
  field("Какая метка нужна", labelChoice(entry.label || "", () => {}, "own")),
    field("Вместо готового", choose([["", "ничего не заменяет"], ...found.usual.map(({ id, name }) => [id, name])], entry.replaces || "",
    () => {}, { name: "replaces" }))],
  "Сохранить", async given => {
    const next = { ...(entry.id ? { id: entry.id } : {}), name: given.name, words: given.words.split("\n"),
      types: TYPES.map(([id]) => id).filter(id => given[`type_${id}`]),
      label: document.querySelector("[data-detector-label=own]").value, replaces: given.replaces };
    await call("detectors_set", { own: entry.id ? found.own.map(known => (known.id === entry.id ? next : known)) : [...found.own, next] });
    await page.load();
  });
  const search = guarded(async node => {
    let [after, objects, all] = ["", 0, 0];
    do {
      const part = await call("find_secrets", { after });
      [after, objects, all] = [part.next, objects + part.objects, all + part.found];
      node.textContent = `Проверено ${objects}…`;
    } while (after && !page.isClosed);
    toast(`Проверено ${objects}, найдено ${all}`);
    await page.load();
  });
  return [...rules, element("div", { class: "actions" }, element("button", { type: "button", class: "primary",
    "data-action": "find-secrets", disabled: !found.on, onclick: event => search(event.currentTarget) }, "Проверить все доски сейчас")),
    found.on ? null : element("p", { class: "muted" }, "Включите поиск, чтобы новые правки проверялись сразу, а старые доски ночью."),
    element("section", { class: "rulegroup stack", "data-part": "report" }, element("h3", {}, "Найдено"),
      element("p", {}, report.kinds.length ? report.kinds.map(entry => `${entry.detector_name}: ${entry.count}`).join(", ") : "Ничего."),
      report.boards.length ? table(["Доска", "Что", "Метка", "Нужна"], report.boards.map(board => [element("span", {}, boardLink(board),
        board.shared ? element("i", { class: "sign" }, "по ссылке") : null),
        board.detectors.map(entry => `${entry.detector_name}: ${entry.count}`).join(", "), board.label_name || "нет",
          board.needed ? element("b", { class: "problem", "data-needed": board.board }, board.needed) : "хватает"])) : null),
    element("section", { class: "rulegroup stack" }, element("h3", {}, "Что ищем"),
      found.usual.map(entry => element("div", { class: "person-row" }, element("div", { class: "grow" },
      tick(entry.name, !entry.off && !entry.replaced, isOn =>
      save({ usual: { [entry.id]: { off: !isOn, label: entry.label } } }), { "data-detector": entry.id, disabled: entry.replaced })),
        labelChoice(entry.label, label => save({ usual: { [entry.id]: { off: entry.off, label } } }), entry.id))),
    found.own.map(entry => element("div", { class: "person-row", "data-own-detector": entry.id },
      element("div", { class: "grow" }, tick(entry.name, !entry.off, isOn => save({ own: found.own.map(known => (known === entry
      ? { ...known, off: !isOn }
      : known)) }))), button("Слова", "own-edit", () => editOwn(entry)), iconButton("trash", `Убрать: ${entry.name}`,
        () => save({ own: found.own.filter(known => known !== entry) }), { class: "tool small" }))),
    element("div", { class: "actions" }, button("Свои слова…", "own-new", () => editOwn({}))))];
}

// ---------------------------------------------------------------- the log of one board

async function buildChanges(page) {
  const id = page.more;
  const rules = await rulesOf(page, ["log_days"]);
  const address = element("input", { placeholder: "Номер или адрес доски", "aria-label": "Доска", value: id, "data-log-board": "" });
  const form = element("form", { class: "searchfilters", onsubmit: event => {
    event.preventDefault();
    const [board] = address.value.match(/b_[0-9a-f]{12}/) || [];
    board ? location.hash = `#/admin/changes/${board}` : toast("Нужен номер доски вида b_… или её адрес", { isBad: true });
  } }, address, element("button", { type: "submit", class: "ghost" }, "Показать"));
  if (!id) {
    return [...rules, form];
  }
  const { rows, more } = await call("content_log", { board: id });
  const lines = rows.map(row => [new Date(row.created).toLocaleString("ru"), row.author_name, row.via, row.object, row.fields.join(", "),
    row.text]);
  return [...rules, form, element("div", { class: "actions" }, button("Таблицей", "changes-csv", guarded(async () => {
    const all = [...rows];
    for (let isMore = more; isMore && all.length < 50000;) {
      const next = await call("content_log", { board: id, before: all[all.length - 1].seq, limit: 2000 });
      all.push(...next.rows);
      isMore = next.more;
    }
    saveFile(`журнал ${id}.csv`, tableFile([["Когда", "Кто", "Чем", "Вещь", "Поля", "Текст"],
      ...all.map(row => [new Date(row.created).toISOString(), row.author_name, row.via, row.object, row.fields.join(" "), row.text])]));
  }))), rows.length ? table(["Когда", "Кто", "Чем", "Вещь", "Что", "Текст"], lines.slice(0, 300))
    : element("p", { class: "muted" }, "Записей нет.")];
}

// ---------------------------------------------------------------- where the data lie

async function buildPlace(page) {
  const [{ place, paused, places }, rules] = await Promise.all([call("data_place", {}), rulesOf(page, ["paused"])]);
  let wanted = "eu-only";
  const command = element("code", { class: "commandline", "data-part": "move-command" });
  const show = () => {
    command.textContent = `node Tools/Boards/move_data.mjs move ${wanted}`;
  };
  show();
  return [element("p", {}, `Сейчас: ${places[place] || place || "место не выбирали, облако поставило базу рядом с тем, кто её создал"}.`),
    element("section", { class: "rulegroup stack" }, element("h3", {}, "Перенести"),
      field("Куда", choose(Object.entries(places), wanted, value => {
      wanted = value;
      show();
    }, { "data-action": "place" })), element("ol", { class: "stack" }, element("li", {}, "Остановите правки:", rules),
    element("li", {}, "Владелец запускает на ПК студии:", command, element("small", { class: "muted" },
      "Доски, люди и доступ к ним, версии, картинки, журнал уйдут в новую базу. Программа сверит обе строка в строку и ничего не включит, "
      + "если есть хоть одно отличие. Старая база остаётся.")), element("li", {},
        "Программа назовёт две строки для настроек. После них и выкладки снимите галочку.")),
    paused ? element("p", { class: "askbox" }, "Сейчас доски только читаются. То, что люди успели изменить, ждёт в их браузерах.") : null),
    element("p", { class: "muted" }, "Люди, вход и группы лежат в базе трекера, у неё свой перенос.")];
}

const group = "Хранение и секреты";
export const dataParts = [
  { name: "keeping", group, title: "Корзина и сроки", words: "хранение удалить уборка забытые показ", role: "keeping",
    build: buildKeeping },
  { name: "cases", group, title: "Дела", words: "запрет удаления разбор выгрузка архив версии", role: "cases", build: buildCases },
  { name: "labels", group, title: "Метки важности", words: "классификация запреты копирование выгрузка ии", role: "sensitive",
    build: buildLabels },
  { name: "finding", group, title: "Личное и секретное", words: "поиск паспорт карта ключ пароль находки", role: "sensitive",
    build: buildFinding },
  { name: "place", group, title: "Где лежат данные", words: "регион перенос страна база облако", role: "security", build: buildPlace },
  { name: "changes", group, title: "Журнал доски", words: "кто что когда менял", role: "keeping", build: buildChanges },
];
