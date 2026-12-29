// What is done with whole schemes on the page: a new one from a text, a template or files, ready things wrapped and taken out, files of
// other programs in and out (spec BD-03 §21).
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { makeScheme, takeOut, wrapThings } from "./shared/graph_actions.mjs";
import { renderSvg } from "./shared/svg.mjs";
import { insideOf } from "./shared/graph_build.mjs";
import { languageOf, readScript } from "./shared/graph_read.mjs";
import { GRAPH_TEMPLATES } from "./shared/graph_templates.mjs";
import { freePlace, shiftChanges } from "./shared/layout.mjs";
import { topLayer } from "./shared/objects.mjs";
import { FILE_FORMATS, outgoing, writeSchemeFile } from "./shared/scheme_files.mjs";
import { entityFields } from "./shared/widget_entity.mjs";
import { blobToAddress, isGuest, readPicture } from "./api.mjs";
import { confirmDialog, element, openDialog, saveFile, toast } from "./dom.mjs";

// Everything made here comes as one step for Ctrl+Z and is shown whole.
export function putObjects(screen, objects, { chosen = [] } = {}) {
  const { store, tools } = screen;
  store.add(objects);
  tools.setTool("select");
  tools.select(chosen, { isAlone: true });
  showWhole(screen, objects);
}

function showWhole({ side, view }, objects) {
  const bounds = uniteBounds(objects.filter(object => !object.frame && Number.isFinite(object.width) && object.type !== "connector")
    .map(boundsOf));
  if (!bounds) {
    return;
  }
  // An open panel stands over the right side of the board: what is new lies beside it.
  const { width: covered } = side.node.hidden || view.width < 700 ? { width: 0 } : side.node.getBoundingClientRect();
  view.flyTo(view.cameraFor({ ...bounds, width: bounds.width * view.width / Math.max(200, view.width - covered) },
    { margin: view.width < 700 ? 16 : 60, largest: 1 }));
}

// place: the point it was dropped on, otherwise the free side of the board. The scheme stands ready in the frame it was dropped into.
export function newScheme(screen, script, { language = "", title = "", place = null, isOpened = true } = {}) {
  const { store, tools } = screen;
  tools.commitText();
  const made = makeScheme(script, { language, title, z: topLayer(store.objects.values()) + 1 });
  const map = new Map(made.changes.map(({ id, set }) => [id, { id, ...set }]));
  const { width, height } = made.diagram;
  const at = place ? { x: Math.round(place[0] - width / 2), y: Math.round(place[1] - height / 2) } : freePlace(store.objects);
  shiftChanges(new Set(map.keys()), at.x, at.y, map).forEach(({ id, set }) => map.set(id, { ...map.get(id), ...set }));
  store.add([...map.values()]);
  tools.setTool("select");
  tools.select([made.diagram.id], { isAlone: true });
  if (isOpened && screen.view.width >= 700) {
    screen.side.open("scheme");
  }
  showWhole(screen, [...map.values()]);
  if (made.sheet.read.problems.length) {
    const [{ line, text }] = made.sheet.read.problems;
    toast(`Строка ${line + 1}: ${text}`, { isBad: true });
  }
  return made.diagram.id;
}

// Words that say by themselves that they are a scheme: Mermaid, PlantUML, SQL, a CSV with rules, Terraform.
export function takeScheme(screen, text) {
  if (isGuest() || !languageOf(text)) {
    return false;
  }
  newScheme(screen, text);
  return true;
}

const previews = new Map();

// A small picture of a ready scheme, drawn by the same code as the board. It is an image, so nothing in it can act.
function previewOf(id, script) {
  if (!previews.has(id)) {
    const { diagram, changes } = makeScheme(script);
    const objects = changes.map(change => ({ id: change.id, ...change.set }));
    const { svg } = renderSvg(objects, { padding: 4, area: diagram });
    previews.set(id, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  }
  return element("img", { src: previews.get(id), alt: "", loading: "lazy" });
}

export function openTemplates(screen) {
  const close = openDialog("Готовые схемы",
    [element("p", { class: "muted" }, "Схема открывается вместе со своим текстом: меняйте фигуры на доске или строки в тексте."),
    element("div", { class: "templates" }, GRAPH_TEMPLATES.map(({ id, label, about, script }) => element("button",
      { type: "button", class: "template",
      "data-scheme-template": id, onclick: () => {
        close();
        newScheme(screen, script, { title: label });
      } }, previewOf(id, script), element("b", {}, label), element("span", { class: "muted" }, about)))),
    element("button", { type: "button", class: "ghost", "data-action": "scheme-own-text", onclick: () => {
      close();
      openText(screen);
    } }, "Свой текст")], { wide: true });
}

export function openText(screen, given = "") {
  const area = element("textarea", { rows: 12, spellcheck: "false", "aria-label": "Текст схемы", name: "text",
    placeholder: "flowchart LR\n  Меню --> Игра\n\nПодойдут Mermaid, PlantUML, CREATE TABLE, Terraform, CSV с правилами и простые "
      + "стрелки: Меню -> Игра" }, given);
  const said = element("p", { class: "muted", role: "status" });
  const check = () => {
    try {
      const { problems, language } = readScript(area.value);
      said.textContent = problems.length ? `Строка ${problems[0].line + 1}: ${problems[0].text}` : `Читается: ${language}`;
      said.className = problems.length ? "problem" : "muted";
    } catch (error) {
      said.textContent = area.value.trim() ? error.message : "";
      said.className = "problem";
    }
  };
  area.addEventListener("input", check);
  const close = openDialog("Схема из текста",
    [area, said, element("div", { class: "actions" }, element("button", { type: "button", class: "primary",
    "data-action": "scheme-draw", onclick: () => {
      try {
        newScheme(screen, area.value);
        close();
      } catch (error) {
        said.textContent = error.message;
        said.className = "problem";
      }
    } }, "Нарисовать"))], { wide: true });
}

export function wrap(screen, chosen) {
  const { store, tools } = screen;
  try {
    const { diagram, changes } = wrapThings(chosen, store.objects, { z: Math.min(...chosen.map(object => object.z || 0)) - 1 });
    store.edit(changes);
    tools.select([diagram.id], { isAlone: true });
  } catch (error) {
    toast(error.message, { isBad: true });
  }
}

export function unwrap(screen, chosen) {
  screen.store.edit(takeOut(chosen, screen.store.objects));
  toast("Вынуто: стоит справа от схемы");
}

export function newEntity(screen) {
  screen.tools.addWidget("entity", { ...entityFields({ text: "Таблица", rows: [["id", "int", "PK"], ["name", "text", ""]] }) });
}

// ---------------------------------------------------------------- out

async function picturesFor(objects) {
  const pictures = new Map();
  for (const { file } of objects.filter(object => object.file && object.type === "picture")) {
    if (!pictures.has(file)) {
      pictures.set(file, await blobToAddress(await readPicture(file)));
    }
  }
  return pictures;
}

const partsOfScheme = (chosen, objects) => (chosen.length === 1 && chosen[0].type === "diagram"
  ? [chosen[0], ...insideOf(chosen[0], objects).values()] : chosen);

async function saveAs(screen, format, chosen) {
  const { store } = screen;
  const left = screen.leavingNow;
  const list = outgoing(partsOfScheme(chosen.filter(object => left.has(object.id)), left), left);
  const { ending, type } = FILE_FORMATS[format];
  const { body, problems, counts } = await writeSchemeFile(format, list, left, { title: store.board.title,
    pictures: await picturesFor(list) });
  const save = () => saveFile(screen.nameFor(ending), new Blob([body], { type }));
  if (format !== "bpmn") {
    save();
    return;
  }
  // The check comes before the file: what will go into it and what will not.
  const bad = problems.filter(problem => problem.isBad);
  const close = openDialog("Проверка BPMN", [
    element("p", { "data-part": "bpmn-counts" }, counts
      ? `В файл войдёт: фигур ${counts.things}, связей ${counts.lines}, пулов ${counts.pools}` : "В файл ничего не войдёт"),
    problems.length ? element("ul", { class: "rows", "data-part": "bpmn-problems" },
      problems.map(({ id, text, isBad }) => element("li", {}, element("button",
      { type: "button", class: `row${isBad ? " bad" : ""}`, onclick: () => {
        close();
        const object = store.objects.get(id);
        object && screen.showObject(object);
      } }, element("span", {}, text))))) : element("p", { class: "muted" }, "Ошибок нет."),
    element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "bpmn-save", onclick: () => {
      close();
      save();
    } }, bad.length ? "Всё равно скачать" : "Скачать"))]);
}

export const schemeExports = screen => Object.entries(FILE_FORMATS).map(([format, { label, about }]) =>
  ({ name: format, title: label, about,
  make: chosen => saveAs(screen, format, chosen) }));

export function removeWithInside(screen, diagram) {
  const { store, tools } = screen;
  const inside = [...insideOf(diagram, store.objects).keys()];
  confirmDialog("Убрать схему целиком?", `Вместе с ней уйдут фигуры и связи: ${inside.length}. Вернуть можно Ctrl+Z или из корзины.`,
      "Убрать", () => {
    store.edit([diagram.id, ...inside].map(id => ({ id, set: { deleted: true } })));
    tools.select([]);
  });
}

