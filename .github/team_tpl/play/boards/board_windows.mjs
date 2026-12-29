// Windows for one board or many: move, copy with a choice, state, owner, and what "О доске" shows besides (spec BD-03 §8b).
import { call, isGuest } from "./api.mjs";
import { ticksFor } from "./closed_ticks.mjs";
import { element, field, formDialog } from "./dom.mjs";
import { boardForm } from "./forms.mjs";
import { choose, fold, guarded, picker, studioPeople, tick } from "./page_parts.mjs";
import { preferences } from "./preferences.mjs";
import { iconChoice } from "./space_windows.mjs";

export const STATES = [["", "Без состояния"], ["draft", "черновик"], ["review", "на проверке"], ["accepted", "принята"],
  ["done", "готова"], ["old", "устарела"]];
export const stateName = state => STATES.find(([id]) => id && id === state)?.[1] || "";

export async function spaceOptions(first) {
  const { spaces } = await call("spaces", {});
  return [...first, ...spaces.filter(space => ["edit", "content", "manage"].includes(space.level)).map(space => [space.id, space.title])];
}

// run(action, given) does it to all of them; the window is the same for one board and for a hundred.
export async function openMove(boards, run) {
  const same = name => (boards.every(board => (board[name] || "") === (boards[0][name] || "")) ? boards[0][name] || "" : "");
  const spaces = await spaceOptions([["keep", "Как сейчас"], ["", "Без пространства"]]);
  const known = await studioPeople();
  const told = new Map();
  const names = element("span", { class: "muted" });
  formDialog(boards.length === 1 ? `Перенести «${boards[0].title}»` : `Перенести: ${boards.length}`, [
    field("Пространство", choose(spaces, "keep", () => {}, { name: "space" })),
    field("Проект", element("input", { name: "project", value: same("project"), maxlength: 60, list: "projects", autocomplete: "off" })),
    element("datalist", { id: "projects" }, JSON.parse(localStorage.getItem("boards_projects")
      || "[]").map(project => element("option", { value: project }))),
    field("Папка", element("input", { name: "folder", value: same("folder"), maxlength: 60, autocomplete: "off" })),
    element("p", { class: "muted" }, "В пространстве доска открыта его людям, если вы её владелец."),
    fold("tell", "Сообщить людям", picker({ people: known.people }, [], ({ id, name }) => {
      told.set(id, name);
      names.textContent = [...told.values()].join(", ");
    }, { "data-action": "tell-person" }), names, element("input", { name: "text", maxlength: 300, placeholder: "Что сказать",
      "aria-label": "Что сказать" }))],
  "Перенести", async ({ space, project, folder, text }) => {
    if (project.trim() !== same("project") || folder.trim() !== same("folder")) {
      await run("move", { project: project.trim(), folder: folder.trim() });
    }
    if (space !== "keep") {
      await run("space", { space });
    }
    told.size && await call("boards_tell", { boards: boards.map(board => board.id).slice(0, 50), people: [...told.keys()], text });
  });
}

export async function openCopy(board, done) {
  const spaces = await spaceOptions([["", "Без пространства"]]);
  const more = { people: false, talks: true };
  const ticks = await ticksFor({ board: board.id });
  const isOwner = board.level === "manage";
  boardForm("Копия доски", { ...board, title: `${board.title} (копия)`.slice(0, 120) }, "Сделать копию", async ({ space = "", ...given }) =>
    done(await call("board_copy", { board: board.id, ...given, space, ...more, closed: ticks.opened() })), [
    ticks.node,
    field("Пространство", choose(spaces, spaces.some(([id]) => id === board.space) ? board.space : "", () => {}, { name: "space" })),
    isOwner ? tick("Открыть тем же людям", false, isOn => {
      more.people = isOn;
    }, { "data-copy": "people" }) : null,
    tick("Вместе с рассказами голосом", true, isOn => {
      more.talks = isOn;
    }, { "data-copy": "talks" })].filter(Boolean));
}

// ---------------------------------------------------------------- more of the window "О доске"

export function detailsPart(boardId, { info, onTheme = () => {}, onChange = () => {} }) {
  if (isGuest()) {
    return null;
  }
  const mayEdit = ["edit", "manage"].includes(info.level);
  const box = element("section", { class: "stack", "data-part": "details" });
  const save = given => guarded(async () => {
    await call("board_state", { board: boardId, ...given });
    given.theme !== undefined && onTheme(given.theme);
    await onChange();
  }, "Сохранено")();
  call("board_details", { board: boardId }).then(details => {
    const label = details.may_label && details.labels.length ? field("Метка важности", choose([["", "без метки"],
      ...details.labels.map(entry => [entry.id, entry.name])], details.label, value => guarded(async () => {
      await call("board_label", { board: boardId, label: value });
      await onChange();
    }, "Метка поставлена")(), { "data-action": "board-label" })) : null;
    const row = (name, value) => (value ? [element("dt", {}, name), element("dd", {}, value)] : []);
    box.replaceChildren(...[element("dl", {}, row("Пространство", details.space
      && element("a", { href: `#/space/${details.space.id}` }, details.space.title)),
      row("Версий", String(details.versions)), row("Состояние", mayEdit ? "" : details.state_name),
        row("Метка", !label && details.label_name),
      row("Метку поставил(а)", details.label_by)),
    mayEdit ? field("Состояние", choose(STATES, details.state, status => save({ status }), { "data-action": "board-state" })) : null, label,
    details.label_about ? element("p", { class: "muted" }, details.label_about,
      details.label_url ? [" ", element("a", { href: details.label_url, target: "_blank", rel: "noopener noreferrer" },
      "Правила")] : null) : null,
    mayEdit ? element("h3", {}, "Значок") : null, mayEdit ? iconChoice(details.icon, icon => save({ icon })) : null,
    mayEdit ? field("Тема этой доски", choose([["", "у каждого своя"], ["light", "у всех светлая"], ["dark", "у всех тёмная"]],
      details.theme || "",
      theme => save({ theme }), { "data-action": "board-theme" })) : null].filter(Boolean));
  }).catch(error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
  return box;
}

export const setBoardTheme = theme => preferences.force(theme);
