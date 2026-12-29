// Two parts of the side panel: the check of the board for people who see badly, and the whole board as a list to read and to jump from.
import { checkBoard, describeAloud, LEVELS, listAloud } from "./shared/accessibility.mjs";
import { openAltForm } from "./alt_text.mjs";
import { element } from "./dom.mjs";
import { announce } from "./speech.mjs";

const SHOWN = 200;

function issueNode(side, issue) {
  const { screen } = side;
  const { store, tools } = screen;
  const object = store.objects.get(issue.id);
  const again = () => side.fill();
  const mend = !store.canEdit || !object || object.locked ? null : issue.needsAlt ? ["Описать", () => openAltForm(screen, object,
    { onSaved: again })] : issue.needsText ? ["Подписать", () => {
    screen.showObject(object);
    tools.edit(object.id);
  }] : issue.fix ? ["Исправить", () => {
    store.edit([{ id: issue.id, set: issue.fix }]);
    again();
  }] : null;
  return element("li", { class: "issue", "data-issue": issue.rule, "data-object": issue.id },
    element("button", { type: "button", class: "issueplace", onclick: () => object && screen.showObject(object),
      "aria-label": `${LEVELS[issue.level]}: ${issue.text}. ${issue.name}. Показать на доске` },
      element("b", {}, issue.text), element("span", { class: "muted" }, issue.name)),
    mend ? element("button", { type: "button", class: "ghost small", "data-action": "mend", onclick: mend[1],
      "aria-label": `${mend[0]}: ${issue.name}` }, mend[0]) : null);
}

export function checkPanel(side) {
  const issues = checkBoard(side.store.objects);
  const part = level => {
    const found = issues.filter(issue => issue.level === level);
    return found.length ? [element("h3", { "data-level": level }, `${LEVELS[level]}: ${found.length}`),
      element("ul", { class: "issues" }, found.slice(0, SHOWN).map(issue => issueNode(side, issue)))] : [];
  };
  if (!issues.length) {
    return [element("p", { class: "empty", role: "status" }, side.store.objects.size
      ? "Препятствий не найдено: буквы видны, у картинок есть описания, у рамок названия." : "Доска пустая, проверять нечего.")];
  }
  return [element("p", { class: "muted", role: "status" }, "Нажмите на строку, чтобы увидеть место на доске."), ...part("error"),
    ...part("warning")];
}

export function boardAsList(side) {
  const { screen } = side;
  const { objects } = side.store;
  const groups = listAloud(objects);
  if (!groups.length) {
    return [element("p", { class: "empty" }, "Доска пустая.")];
  }
  const go = object => element("li", {}, element("button", { type: "button", class: "listed", "data-object": object.id, onclick: () => {
    if (object.type === "connector") {
      screen.tools.select([object.id], { isAlone: true });
    } else {
      screen.showObject(object);
    }
    announce(`Выбрано. ${describeAloud(object, objects)}`);
  } }, describeAloud(object, objects)));
  return groups.map(({ frame, title, objects: inside }) => element("section", {},
    element("h3", {}, frame ? element("button", { type: "button", class: "listed", "data-object": frame.id,
      onclick: () => screen.showObject(frame) }, title) : title),
    inside.length ? element("ul", { class: "aslist" }, inside.map(go)) : element("p", { class: "muted" }, "Пусто")));
}
