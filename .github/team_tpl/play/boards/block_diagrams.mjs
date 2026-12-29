// Block "diagrams" (spec BD-03 §21): schemes linked with their text, tables of a base, pools, shapes of many kits and own ones, files of
// draw.io, Visio, BPMN, Lucidchart and OmniGraffle, facts of things, the cost of a cloud.
import { insideOf, nodeOf } from "./shared/graph_build.mjs";
import { SCHEME_ENDINGS } from "./shared/scheme_files.mjs";
import { followLanes, poolFields } from "./shared/widget_pool.mjs";
import { isGuest } from "./api.mjs";
import { takeLater } from "./bring_files.mjs";
import { CloudView, cloudPanel, cloudParts } from "./cloud_panel.mjs";
import { element, pickFiles } from "./dom.mjs";
import { openKits } from "./kit_window.mjs";
import { newEntity, openTemplates, removeWithInside, schemeExports, takeScheme, unwrap, wrap } from "./scheme_actions.mjs";
import { schemeFocus } from "./scheme_focus.mjs";
import { schemeHandles, SCHEME_WIDGETS } from "./scheme_hands.mjs";
import { SchemePanel, schemeOf } from "./scheme_panel.mjs";
import { calloutHandles, factsPanel, factsTip, lineButtons, linesPanel, mayHaveFacts } from "./shape_hands.mjs";

const OPENED = SCHEME_ENDINGS.filter(ending => !["yaml", "yml", "json", "csv", "txt", "md"].includes(ending));
const endingOf = file => file.name.split(".").pop().toLowerCase();
const WRAPPED = ["shape", "entity", "sticky", "text", "picture", "card", "connector", "diagram"];

const schemePanel = {
  title: "Схема",
  follows: false,
  build(side) {
  const [chosen] = side.screen.tools.selected;
  const diagram = schemeOf(side.store, chosen) || side.store.objects.get(side.schemeId);
  if (!diagram) {
    return [element("p", { class: "empty" }, "Выберите схему на доске или создайте новую."),
      element("button", { type: "button", class: "ghost",
      "data-action": "scheme-templates", onclick: () => openTemplates(side.screen) }, "Готовые схемы")];
  }
  side.schemeId = diagram.id;
  side.scheme?.close();
  side.scheme = new SchemePanel(side, diagram.id);
  return [side.scheme.box];
} };

function schemeEntries(screen, chosen) {
  const { store, tools } = screen;
  if (!store.canEdit) {
    return [];
  }
  const [first] = chosen;
  const isScheme = chosen.length === 1 && first.type === "diagram" && !first.node;
  const inside = chosen.filter(object => object.type !== "diagram" && schemeOf(store, object));
  const mayWrap = !isScheme && !inside.length && chosen.every(object => WRAPPED.includes(object.type))
    && chosen.some(object => object.type !== "connector");
  return [
    mayWrap ? { name: "scheme-wrap", icon: "scheme", label: "Собрать в схему с текстом", run: () => wrap(screen, chosen) } : null,
    inside.length === chosen.length ? { name: "scheme-unwrap", icon: "ungroup", label: "Вынуть из схемы",
      run: () => unwrap(screen, chosen) } : null,
    inside.length ? { name: "scheme-open", icon: "scheme", label: "Показать в тексте схемы", run: () => screen.side.open("scheme") } : null,
    isScheme ? { name: "scheme-things", icon: "select_more", label: "Выбрать всё внутри",
      run: () => tools.select([...insideOf(first, store.objects).values()]
      .filter(object => nodeOf(object) && object.type !== "diagram").map(object => object.id), { isAlone: true }) } : null,
    isScheme ? { name: "scheme-remove", icon: "trash", label: "Убрать вместе с содержимым", isBad: true,
      run: () => removeWithInside(screen, first) } : null,
  ];
}

export const diagramsBlock = {
  name: "diagrams",
  icons: {
    ungroup: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z",
    entity: "M4 4h16v16H4zM4 9h16M4 14.500h16M11 9v11",
    scheme_templates: "M4 4h7v5H4zM13 15h7v5h-7zM7.500 9v8.500H13M15 4h5v5h-5z",
    pool: "M3 5h18v14H3zM7 5v14M7 12h14",
    kits: "M12 3l4 4-4 4-4-4zM4 14h7v7H4zM17 14a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7",
    facts: "M4 6h7M4 12h7M4 18h7M14 6h6M14 12h6M14 18h6",
    cloud: "M7 18a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1.500A3.300 3.300 0 0 1 17 18z",
    lines_of: "M12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5M3 5l6.500 5M21 5l-6.500 5M3 19l6.500-5M21 19l-6.500-5",
  },
  insert: screen => (isGuest() ? [] : [["Списки и схемы", [
    { name: "scheme_templates", label: "Готовые схемы и схема из текста", run: () => openTemplates(screen) },
    { name: "pool", label: "Бассейн с дорожками", run: () => screen.tools.addWidget("pool", poolFields()) },
    { name: "entity", label: "Таблица базы данных", run: () => newEntity(screen) },
    { name: "kits", label: "Свои фигуры", run: () => openKits(screen) },
  ]], ["Файлы", [
    { name: "import", label: "Схема из файла: draw.io, Visio, BPMN, Lucidchart, OmniGraffle", run: async () => {
      const files = await pickFiles(SCHEME_ENDINGS.map(ending => `.${ending}`).join(","), true);
      files.forEach(file => takeLater(screen, file, null));
    } }]]]),
  widgets: SCHEME_WIDGETS,
  handles: (tools, object) => [...calloutHandles(tools, object), ...schemeHandles(tools, object)],
  tip: factsTip,
  panels: { scheme: schemePanel, facts: factsPanel, objectlines: linesPanel, cloud: cloudPanel },
  focus: { diagram: { build: schemeFocus } },
  takeScheme,
  exports: schemeExports,
  properties: (bar, chosen) => lineButtons(bar, chosen),
  objectMenu: (screen, chosen) => [
    ...schemeEntries(screen, chosen),
    chosen.length === 1 && mayHaveFacts(chosen[0]) ? { name: "facts", icon: "facts", label: "Сведения",
      run: () => screen.side.open("facts") } : null,
    chosen.length === 1 && chosen[0].type !== "connector" ? { name: "lines-of", icon: "lines_of", label: "Связи предмета",
      run: () => screen.side.open("objectlines") } : null,
  ],
  boardMenu: screen => [
    cloudParts(screen.store).length ? { name: "cloud", icon: "cloud", label: "Облако: что и почём", run: () => screen.side.open("cloud") }
      : null,
    screen.store.canEdit && !isGuest() ? { name: "kits", icon: "kits", label: "Свои фигуры", run: () => openKits(screen) } : null,
  ],
  // A CSV with rules is a scheme, any other CSV stays a table (block "extras").
  takeFile(screen, file, place) {
    if (isGuest() || !OPENED.includes(endingOf(file))) {
      return false;
    }
    takeLater(screen, file, place);
    return true;
  },
  start(screen) {
    screen.store.companions.push(followLanes);
    const follow = () => ["facts", "objectlines"].includes(screen.side.kind) && screen.side.boardChanged();
    screen.tools.addEventListener("selection", follow, { signal: screen.stop.signal });
    return new CloudView(screen);
  },
};

