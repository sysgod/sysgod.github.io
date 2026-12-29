// The hand that changes one value of a row (or of many rows at once): each kind of a field has its own small window beside the cell.
// What is saved goes by the numbers of the rows, so a value written by somebody else meanwhile in another field stays.
import { cellField, newKey } from "./shared/cells.mjs";
import { factsNow } from "./shared/draw_records.mjs";
import { nameOfRecord, newOption, readSet, readWords, setValue, textOfValue, valueOf, withoutCells } from
  "./shared/records.mjs";
import { trackerAddress } from "./shared/tracker_rows.mjs";
import { swatchOf } from "./data_dom.mjs";
import { readPicture, uploadBlob, uploadPicture } from "./api.mjs";
import { element, iconButton, openMenu, pickFiles, saveFile, timeAgo, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { boardOfObject } from "./home_data.mjs";
import { boardPeople } from "./people.mjs";

const LINE_KINDS = ["name", "text", "number", "link"];
const plain = text => String(text ?? "").trim().toLowerCase();

// what = { screen, set() (as it is now), records() (rows of the set), ids (whose value), field (its key) }.
function saver({ screen, ids }) {
  return setOf => {
    const { store } = screen;
    store.edit(ids.map(id => store.objects.get(id)).filter(Boolean).map(record => ({ id: record.id, set: setOf(record) })));
  };
}

// anchor: { x, y, width, height } on the screen. onDone(how): how = "down", "right", "left" after Enter and Tab, "" after anything else.
export function editValue(what, anchor, { firstLetter = "", onDone = () => {}, setField = null } = {}) {
  const { screen, ids, field } = what;
  const record = screen.store.objects.get(ids[0]);
  if (!record || !screen.store.canEdit || record.locked) {
    return null;
  }
  // The number is given by the tracker: a press opens the record itself.
  if (field.tracker === "code" && record.item) {
    window.open(trackerAddress(record.item), "_blank", "noopener,noreferrer");
    return null;
  }
  const kind = field.kind;
  const tools = { ...what, record, value: valueOf(record, field, what.set()), save: saver(what), onDone, firstLetter, setField };
  if (LINE_KINDS.includes(kind)) {
    return editLine(tools, anchor);
  }
  const point = { x: anchor.x, y: anchor.y + anchor.height };
  const editors = { check: toggle, date: editDate, select: editChoice, multi: editChoice, person: editPeople, updates: editNews,
    files: editFiles, depends: editDepends, formula: tellFormula };
  return editors[kind]?.(tools, point);
}

function toggle({ field, value, save, onDone }) {
  save(record => setValue(record, field, !value));
  onDone("");
}

// ---------------------------------------------------------------- words, numbers, links: written right in the cell

function editLine({ field, value, save, onDone, firstLetter, set }, { x, y, width, height }) {
  const words = field.kind === "link" ? (value ? (value.title ? `[${value.title}](${value.url})` : value.url) : "")
    : field.kind === "number" ? String(value).replace(".", ",") : String(value);
  const isLong = field.kind === "text" || field.kind === "name";
  const input = element(isLong ? "textarea" : "input", { class: "datainput", maxlength: field.kind === "name" ? 5000 : 20000,
    "aria-label": field.title, "data-editor": field.kind, ...(isLong ? { rows: 1 } : { type: "text" }),
    ...(field.kind === "number" ? { inputmode: "decimal" } : {}), value: firstLetter || words,
    placeholder: field.kind === "link" ? "https://…" : "" });
  const wide = Math.max(width, Math.min(innerWidth - 16, field.kind === "number" ? 120 : 220));
  Object.assign(input.style, { left: `${Math.max(4, Math.min(innerWidth - wide - 4, x))}px`, top: `${y}px`, width: `${wide}px`,
    minHeight: `${Math.max(36, height)}px` });
  const grow = () => {
    if (isLong) {
      input.style.height = "auto";
      input.style.height = `${Math.min(260, Math.max(height, input.scrollHeight + 2))}px`;
      input.style.top = `${Math.max(4, Math.min(y, innerHeight - input.offsetHeight - 8))}px`;
    }
  };
  let isOver = false;
  const close = how => {
    if (isOver) {
      return;
    }
    if (how !== "cancel" && input.value !== words) {
      const answer = field.kind === "name" ? { value: input.value } : readWords(field, input.value, { set: set(),
        today: factsNow().today });
      if (answer.problem) {
        toast(answer.problem, { isBad: true });
        if (how) {
          input.setAttribute("aria-invalid", "true");
          input.focus();
          return;
        }
      } else {
        save(record => setValue(record, field, answer.value));
      }
    }
    isOver = true;
    input.remove();
    onDone(how === "cancel" ? "" : how);
  };
  input.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape") {
      close("cancel");
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      close("down");
    } else if (event.key === "Tab") {
      event.preventDefault();
      close(event.shiftKey ? "left" : "right");
    }
  });
  input.addEventListener("input", grow);
  input.addEventListener("blur", () => close(""));
  document.body.append(input);
  grow();
  input.focus({ preventScroll: true });
  if (!firstLetter) {
    input.select();
  } else {
    input.setSelectionRange(input.value.length, input.value.length);
  }
  return () => close("");
}

// ---------------------------------------------------------------- a list to choose from

const row = (label, { isOn, run, name, sign = null, hint = "" }) => element("button", { type: "button", class: "menuitem",
  role: "menuitemcheckbox", "aria-checked": String(!!isOn), "data-choice": name, onclick: run }, isOn ? icon("check", 18) : element("i"),
sign, element("span", {}, label), hint ? element("small", { class: "muted" }, hint) : null);

// A menu that stays open and is filled anew after every press. build(refill, close, words) -> nodes; the field on top narrows the list.
function listWindow(anchor, title, build, { search = "", onEnter = null } = {}) {
  const list = element("div", { class: "datalist" });
  const input = search && element("input", { type: "search", placeholder: search, "aria-label": search, oninput: () => refill(),
    onkeydown: event => {
      if (event.key === "Enter") {
        event.preventDefault();
        onEnter?.(input.value.trim(), list);
        input.value = "";
        refill();
      }
    } });
  const refill = () => list.replaceChildren(...build(refill, () => close(), plain(input ? input.value : "")).filter(Boolean));
  const close = openMenu(anchor, [element("b", { class: "datatitle" }, title), input || null, list], { className: "datamenu" });
  refill();
  if (input && matchMedia("(pointer: fine)").matches) {
    input.focus({ preventScroll: true });
  }
  return close;
}

function editChoice({ screen, field, save, set, ids, setField, onDone }, anchor) {
  const isMany = field.kind === "multi";
  // The field as it is now: options appear while the list is open, and a value read by the old list would lose them.
  const fresh = () => readSet(set()).byKey.get(field.key) || field;
  const now = () => {
    const record = screen.store.objects.get(ids[0]);
    return record ? [].concat(valueOf(record, fresh(), set()) || []) : [];
  };
  const choose = (key, close) => {
    const have = now();
    if (isMany) {
      const isOn = have.includes(key);
      save(record => {
        const own = [].concat(valueOf(record, fresh(), set()) || []);
        return setValue(record, fresh(), isOn ? own.filter(entry => entry !== key) : [...new Set([...own, key])]);
      });
    } else {
      save(record => setValue(record, fresh(), key));
      close();
      onDone("");
    }
  };
  const make = (title, close = () => {}) => {
    const known = fresh().options.find(option => plain(option.title) === plain(title));
    const made = known ? { key: known.key } : newOption(set(), field.key, { title });
    if (made.set) {
      screen.store.edit([{ id: set().id, set: made.set }]);
    }
    choose(made.key, close);
  };
  const close = listWindow(anchor, field.title, (refill, shut, words) => {
    const { options } = fresh();
    const have = now();
    const found = options.filter(option => plain(option.title).includes(words));
    return [...found.map(option => row(String(option.title), { isOn: have.includes(option.key), name: option.key,
      sign: swatchOf(option.color),
      run: () => {
        choose(option.key, shut);
        if (isMany) {
          refill();
        }
      } })),
    words && !options.some(option => plain(option.title) === words) ? row(`Новый вариант «${words}»`, { name: "new", run: () => {
      make(words, shut);
      refill();
    } }) : null,
    !isMany && have.length ? row("Без значения", { name: "none", run: () => choose("", shut) }) : null,
    !options.length && !words ? element("p", { class: "muted" }, "Вариантов ещё нет: напишите первый и нажмите Enter") : null,
    setField ? element("button", { type: "button", class: "menuitem", "data-choice": "setup", onclick: () => {
      shut();
      setField(field.key);
    } }, icon("edit", 18), element("span", {}, "Настроить варианты")) : null];
  }, { search: "Найти или добавить", onEnter: words => words && make(words, isMany ? undefined : () => close()) });
  return close;
}

function editPeople({ screen, field, save, set, ids, onDone }, anchor) {
  let people = [];
  const now = () => {
    const record = screen.store.objects.get(ids[0]);
    return record ? valueOf(record, field, set()) : [];
  };
  let refill = () => {};
  const flip = person => {
    const isOn = now().some(entry => entry.id === person.id);
    save(record => {
      const own = valueOf(record, field, set());
      return setValue(record, field, isOn ? own.filter(entry => entry.id !== person.id) : [...own.filter(entry => entry.id !== person.id),
        person]);
    });
    refill();
    onDone("");
  };
  const close = listWindow(anchor, field.title, (again, _, words) => {
    refill = again;
    const have = now();
    const all = [...have.filter(person => !people.some(entry => entry.id === person.id)), ...people];
    const found = all.filter(person => plain(person.name).includes(words));
    return [...found.slice(0, 40).map(person => row(person.name, { isOn: have.some(entry => entry.id === person.id), name: person.id,
      run: () => flip(person), hint: person.id === screen.store.me.id ? "это вы" : "" })),
    !found.length ? element("p", { class: "muted" }, people.length ? "Такого человека нет" : "Читаю список людей") : null];
  }, { search: "Имя" });
  boardPeople(screen).then(list => {
    people = list;
    refill();
  });
  return close;
}

function editDate({ field, value, save, onDone }, anchor) {
  const put = day => {
    save(record => setValue(record, field, day));
    close();
    onDone("");
  };
  const { today } = factsNow();
  const input = element("input", { type: "date", value, "aria-label": field.title, "data-editor": "date", onchange: () => input.value
    && put(input.value) });
  const words = element("input", { type: "text", placeholder: "или словами: завтра, 5 марта", "aria-label": "День словами",
    onkeydown: event => {
      if (event.key === "Enter") {
        const answer = readWords(field, words.value, { today });
        if (answer.problem) {
          toast(answer.problem, { isBad: true });
        } else {
          put(answer.value);
        }
      }
    } });
  const near = (label, day) => element("button", { type: "button", class: "chip", "data-day": day, onclick: () => put(day) }, label);
  const shift = count => readWords(field, today, { today }).value && new Date(Date.parse(`${today}T00:00:00Z`) + count * 86400000)
    .toISOString().slice(0, 10);
  const close = openMenu(anchor, [element("b", { class: "datatitle" }, field.title), input, element("div", { class: "chips" },
    near("Сегодня", today), near("Завтра", shift(1)), near("Через неделю", shift(7)), value ? near("Без даты", "") : null), words],
  { className: "datamenu" });
  input.focus({ preventScroll: true });
  return close;
}

// ---------------------------------------------------------------- news, files, links between rows, formulas

function newsNode(entry, { store }, remove) {
  return element("div", { class: "message" }, element("div", { class: "who" }, element("b", {}, String(entry.name || "")),
    element("span", { class: "muted" }, timeAgo(entry.at)), entry.by === store.me.id && store.canEdit && remove
      ? iconButton("trash", "Убрать новость", remove, { class: "tool small" }) : null), element("p", {}, String(entry.text || "")));
}

export function addNews(screen, id, field, text) {
  const { store } = screen;
  const key = newKey("u");
  store.edit([{ id, set: Object.fromEntries(Object.entries({ text: text.slice(0, 5000), by: store.me.id, name: store.me.name,
    at: Date.now(),
    f: field.key }).map(([name, value]) => [cellField(key, name), value])) }]);
}

// Words not sent yet, by row and field: the window is drawn anew when others change the row.
const unsent = new Map();

export function newsBox(screen, id, field, set, refill) {
  const { store } = screen;
  const record = store.objects.get(id);
  const list = record ? valueOf(record, field, set) : [];
  const place = `${id}|${field.key}`;
  const area = element("textarea", { rows: 2, maxlength: 5000, placeholder: "Что нового", "aria-label": `Новость: ${field.title}`,
    value: unsent.get(place) || "", oninput: () => unsent.set(place, area.value),
    onkeydown: event => (event.ctrlKey || event.metaKey) && event.key === "Enter" && send() });
  const send = () => {
    if (area.value.trim()) {
      addNews(screen, id, field, area.value.trim());
      area.value = "";
      unsent.delete(place);
      refill();
    }
  };
  return [store.canEdit ? element("div", { class: "newsadd" }, area, element("button", { type: "button", class: "primary",
    "data-action": "news-send", onclick: send }, "Записать")) : null,
  ...list.map(entry => newsNode(entry, screen, () => {
    store.edit([{ id, set: withoutCells(store.objects.get(id), entry.key) }]);
    refill();
  })), list.length ? null : element("p", { class: "muted" }, "Новостей ещё нет")];
}

function editNews({ screen, field, set, ids }, anchor) {
  return listWindow(anchor, field.title, refill => newsBox(screen, ids[0], field, set(), refill));
}

export async function addFilesTo(screen, id, field, files) {
  const { store } = screen;
  const board = boardOfObject(store, id);
  for (const file of files) {
    try {
      const isPicture = file.type.startsWith("image/") && file.type !== "image/svg+xml";
      const { file: number, name } = isPicture ? await uploadPicture(board, file) : await uploadBlob(board, file,
        file.name || "файл");
      const key = newKey("a");
      store.edit([{ id, set: Object.fromEntries(Object.entries({ file: number, name, mime: file.type || "application/octet-stream",
        at: Date.now(), f: field.key }).map(([cell, value]) => [cellField(key, cell), value])) }]);
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }
}

async function takeFile(entry) {
  try {
    saveFile(entry.name || "файл", await readPicture(entry.file));
  } catch (error) {
    toast("Файл не загрузился. Попробуйте ещё раз", { isBad: true });
  }
}

export function filesBox(screen, id, field, set, refill) {
  const { store } = screen;
  const record = store.objects.get(id);
  const list = record ? valueOf(record, field, set) : [];
  const pick = async () => {
    const files = await pickFiles("", true);
    await addFilesTo(screen, id, field, files);
    refill();
  };
  return [...list.map(entry => {
    const picture = String(entry.mime || "").startsWith("image/") && element("img", { alt: "", class: "filethumb" });
    if (picture) {
      readPicture(entry.file).then(blob => {
        picture.src = URL.createObjectURL(blob);
        picture.onload = () => URL.revokeObjectURL(picture.src);
      }).catch(() => picture.remove());
    }
    return element("div", { class: "filerow" }, picture || icon("file", 20), element("button", { type: "button", class: "link",
      onclick: () => takeFile(entry) }, String(entry.name || "файл")), store.canEdit ? iconButton("trash", "Убрать файл", () => {
      store.edit([{ id, set: withoutCells(store.objects.get(id), entry.key) }]);
      refill();
    }, { class: "tool small" }) : null);
  }), store.canEdit ? element("button", { type: "button", class: "ghost", "data-action": "file-add", onclick: pick }, icon("plus", 18),
    "Файл или картинка") : null, list.length || store.canEdit ? null : element("p", { class: "muted" }, "Файлов нет")];
}

function editFiles({ screen, field, set, ids }, anchor) {
  return listWindow(anchor, field.title, refill => filesBox(screen, ids[0], field, set(), refill));
}

function editDepends({ screen, field, save, set, ids, records, onDone }, anchor) {
  const now = () => {
    const record = screen.store.objects.get(ids[0]);
    return record ? valueOf(record, field, set()) : [];
  };
  return listWindow(anchor, `${field.title}: сначала эти`, (refill, _, words) => {
    const have = now();
    const found = records().filter(record => !ids.includes(record.id) && plain(record.text).includes(words));
    const order = [...found.filter(record => have.includes(record.id)), ...found.filter(record => !have.includes(record.id))];
    return [...order.slice(0, 60).map(record => row(nameOfRecord(record), { isOn: have.includes(record.id), name: record.id, run: () => {
      const isOn = now().includes(record.id);
      save(entry => {
        const own = valueOf(entry, field, set());
        return setValue(entry, field, isOn ? own.filter(id => id !== record.id) : [...own, record.id]);
      });
      refill();
      onDone("");
    } })), order.length ? null : element("p", { class: "muted" }, "Других строк нет")];
  }, { search: "Найти строку" });
}

function tellFormula({ field, value, set, setField }, anchor) {
  return openMenu(anchor, [element("b", { class: "datatitle" }, field.title), element("p", {}, value === "" ? "Формула ещё не написана"
    : textOfValue(value, field, set())), element("p", { class: "muted" }, "Это поле считается само, рукой его не меняют"),
  setField ? { name: "formula_edit", icon: "edit", label: "Изменить формулу", run: () => setField(field.key) } : null],
  { className: "datamenu" });
}

