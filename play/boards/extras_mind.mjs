// More hands for a mind map: the look of a thought, free places, a thought between two, connections across the tree, a branch in the
// clipboard, the map as a file. The rules are in shared/mind_more.mjs, the drawing in shared/widget_mind.mjs.
import { ownStyle, lookChange } from "./shared/cell_looks.mjs";
import { alignFree, addBranch, addOutline, branchOf, branchToOutline, insertBetween, linkNodes, linksFrom, mindFromBranch, mindToRows,
  shiftNode, turnFree, unlinkNodes } from "./shared/mind_more.mjs";
import { keysBelow, mindToOutline, moveNode, nodeOf } from "./shared/widget_mind.mjs";
import { toCsv } from "./shared/widget_table.mjs";
import { layoutOf, spotAt, widgetChange } from "./shared/widgets.mjs";
import { colorRow, letterRows, pick, row, title } from "./look_menus.mjs";
import { element, field, formDialog, saveFile } from "./dom.mjs";
import { icon } from "./icons.mjs";

export const MIND_CLIP = "application/x-studio-mind";
const SCOPES = { node: "Мысль", branch: "Ветка", map: "Вся карта" };
const PLATES = [["", "shape", "Плашка как обычно"], ["none", "text", "Без плашки"], ["oval", "plate_oval", "Овал"],
  ["round", "plate_round", "Скруглённая"], ["box", "plate_box", "Прямоугольник"]];
const LINES = [["curve", "line_curve", "Плавные"], ["straight", "line_straight", "Прямые"], ["elbow", "line_elbow", "Уголком"]];
const WIDTHS = [["", "Сама"], [1, "1 px"], [2, "2 px"], [4, "4 px"], [6, "6 px"]];

// The branch copied last. The words of it lie in the clipboard of the computer too, so it can be pasted anywhere.
let copied = { text: "", branch: null };

const nameOf = (object, key) => (String(nodeOf(object, key)?.text || "").replace(/\s+/g, " ").trim() || "Без текста").slice(0, 40);

// ---------------------------------------------------------------- the panels

export function thoughtPanel(bar, id) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  const chosen = tools.partSpot?.key || "";
  let scope = chosen ? "node" : "map";
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    const node = object && chosen && nodeOf(object, chosen);
    if (!object || (chosen && !node)) {
      return [];
    }
    const keys = scope === "map" ? ["all"] : scope === "branch" ? [chosen, ...keysBelow(node)] : [chosen];
    const spot = layoutOf(object, tools.store.objects).spots.find(entry => entry.key === (chosen || "root"));
    const seen = { ...ownStyle(object, "all"), ...(scope === "map" ? {} : ownStyle(object, chosen)) };
    const change = look => {
      const known = scope === "map" ? Object.keys(object).filter(name => /^style\.\w+\.all\.\w+$/.test(name)
        && Object.hasOwn(look, name.split(".")[3])).map(name => [name, null]) : [];
      const plain = look.bold === null && spot?.node.depth < 2 ? { ...look, bold: false } : look;
      tools.editInside(object, { ...Object.fromEntries(known),
        ...lookChange(object, "cell", keys.map(key => ({ key, name: "all" })), plain) });
      refresh();
    };
    return [
      chosen ? element("div", { class: "scopes" }, Object.entries(SCOPES).map(([name, label]) => element("button", { type: "button",
        class: "chip", "data-scope": name, "aria-pressed": String(name === scope), onclick: () => {
          scope = name;
          refresh();
        } }, label))) : null,
      row(PLATES.map(([plate, face, label]) => pick(`plate_${plate || "usual"}`, label, icon(face), (seen.plate || "") === plate,
        () => change({ plate: plate || null })))),
      seen.plate === "none" ? null : [title("Заливка"), colorRow(seen.color, { theme, canBeNone: true, name: "fill",
        run: color => change({ color: color || null }) }),
      row(element("label", { class: "slider" }, "Плотность", element("input", { type: "range", min: 0, max: 1, step: 0.1,
        value: seen.opacity ?? 1, "data-look": "opacity", "aria-label": "Плотность заливки",
        onchange: event => change({ opacity: Number(event.target.value) === 1 ? null : Number(event.target.value) }) })))],
      ...letterRows(bar, { type: "node", ...seen, bold: seen.bold ?? !!spot?.bold }, change,
        { align: spot?.align || "center", isNarrow: true }),
    ];
  };
}

export function mapPanel(bar, id) {
  const { tools } = bar;
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    const change = set => {
      tools.editInside(tools.store.objects.get(id), set);
      refresh();
    };
    const item = (name, label, isOn, run) => element("button", { type: "button", class: "menuitem", "data-menu": name,
      "aria-pressed": String(!!isOn), onclick: run }, isOn ? icon("check", 18) : element("i"), element("span", {}, label));
    return object ? [
      title("Линии"),
      row(LINES.map(([line, face, label]) => pick(`mindline_${line}`, label, icon(face), (object.mindLines || "curve") === line,
        () => change({ mindLines: line === "curve" ? null : line })))),
      row(WIDTHS.map(([width, label]) => element("button", { type: "button", class: "chip", "data-width": String(width),
        "aria-pressed": String((object.lineWidth || "") === width), onclick: () => change({ lineWidth: width || null }) }, label))),
      item("plain_lines", "Линии цвета веток", !object.plainLines, () => change({ plainLines: object.plainLines ? null : true })),
      title("Порядок"),
      item("free", "Порядок сам", !object.freeNodes, () => change(turnFree(object))),
      object.freeNodes ? item("align_map", "Выровнять сейчас", false, () => change(alignFree(object))) : null,
      title("Скачать"),
      item("mind_txt", "Списком", false, () => saveMap(bar, object, "txt")),
      item("mind_csv", "CSV: уровень в своей колонке", false, () => saveMap(bar, object, "csv")),
    ] : [];
  };
}

// ---------------------------------------------------------------- connections: press «Связать», then the other thought

function startLink(tools, id, from) {
  tools.mindLink = { id, from };
  tools.emit("hint", { text: "Нажмите на мысль, с которой связать. Esc отменит" });
}

// true: this press ended a connection.
export function finishLink(tools, object, world) {
  const link = tools.mindLink;
  if (!link) {
    return false;
  }
  tools.mindLink = null;
  const spot = object.id === link.id && spotAt(object, ...world, tools.store.objects);
  if (!spot || spot.kind !== "node") {
    tools.emit("hint", { text: "Связь отменена: нажата не мысль этой карты" });
    return false;
  }
  const set = linkNodes(object, link.from, spot.key);
  if (!Object.keys(set).length) {
    tools.emit("hint", { text: "Мысль с самой собой не связать" });
    return true;
  }
  tools.editInside(object, set);
  tools.choosePart(object.id, spot);
  return true;
}

export function dropLink(tools) {
  const wasOn = !!tools.mindLink;
  tools.mindLink = null;
  return wasOn;
}

function linkForm(tools, id, { from, to, other, text }) {
  const object = tools.store.objects.get(id);
  formDialog(`Связь с «${nameOf(object, other)}»`, [
    field("Подпись", element("input", { name: "text", maxlength: 200, value: text })),
    element("label", { class: "check" }, element("input", { type: "checkbox", name: "gone" }), "Убрать связь"),
  ], "Сохранить", given => {
    tools.editInside(tools.store.objects.get(id) || object, given.gone ? unlinkNodes(from, to) : { [`style.${from}.${to}.link`]:
      given.text.trim() });
  });
}

// ---------------------------------------------------------------- a branch in the clipboard

function remember(object, key) {
  const branch = branchOf(object, key);
  copied = { branch, text: branchToOutline(branch) };
  return copied;
}

export function copyThought(tools, event, object, spot) {
  const { text, branch } = remember(object, spot.key);
  event.clipboardData.setData("text/plain", text);
  event.clipboardData.setData(MIND_CLIP, JSON.stringify(branch));
  if (event.type === "cut" && spot.key !== "root" && tools.store.canEdit && !object.locked) {
    tools.removePart();
  }
}

const plainText = text => text.replace(/\r/g, "").trim();

// What was copied as a branch, when that is what lies in the clipboard now.
function branchIn(event, text) {
  try {
    const own = event?.clipboardData.getData(MIND_CLIP);
    if (own) {
      return JSON.parse(own);
    }
  } catch {
    // A foreign program may put anything there.
  }
  return copied.branch && plainText(copied.text) === plainText(text) ? copied.branch : null;
}

function putInto(tools, object, key, branch, text) {
  const { key: made, set } = branch ? addBranch(object, key, branch) : addOutline(object, key, text);
  if (made) {
    tools.editInside(object, set);
    tools.choosePart(object.id, { kind: "node", key: made });
  }
}

// true: the clipboard went into a mind map, the chosen one or a new one.
export function pasteThought(tools, event, text) {
  const spot = tools.partSpot;
  const branch = branchIn(event, text);
  if (spot?.kind === "node") {
    putInto(tools, tools.store.objects.get(tools.part.id), spot.key, branch, text);
    return true;
  }
  if (!branch) {
    return false;
  }
  tools.addWidget("mindmap", mindFromBranch(branch));
  return true;
}

// ---------------------------------------------------------------- a drag in a map whose thoughts stand where they were put

export function dragFreely(tools, object, start, spot) {
  let set = {};
  const branch = new Set([spot.key, ...keysBelow(nodeOf(object, spot.key))]);
  const others = layoutOf(object, tools.store.objects).nodes.filter(node => !branch.has(node.key));
  return {
    move: ({ world }) => {
      const [x, y] = world;
      const under = others.find(node => x > node.x && x < node.x + node.width && y > node.y && y < node.y + node.height);
      set = { ...shiftNode(object, spot.key, x - start[0], y - start[1]), ...(under ? moveNode(object, spot.key, under.key) : {}) };
      tools.dropMark = under ? { ghost: under, line: { x: under.x, y: under.y + under.height, width: under.width, height: 4 } } : null;
      const { x: left, y: top, ...inside } = widgetChange(object, set);
      tools.store.preview([{ id: object.id, set: { ...inside, ...(left === undefined ? {} : { x: left, y: top }) } }]);
    },
    finish: () => {
      tools.dropMark = null;
      tools.editInside(object, set);
      tools.choosePart(object.id, spot);
    },
  };
}

// ---------------------------------------------------------------- the bar

function branchEntries(bar, object, spot) {
  const { tools } = bar;
  const isRoot = spot.key === "root";
  const paste = async () => {
    const text = await navigator.clipboard?.readText().catch(() => "") || copied.text;
    if (text) {
      putInto(tools, tools.store.objects.get(object.id), spot.key, branchIn(null, text), text);
    } else {
      tools.emit("hint", { text: "Буфер пустой: сначала скопируйте ветку" });
    }
  };
  return [
    isRoot ? null : { name: "between", icon: "between", label: "Вставить мысль перед этой", hint: "Shift + Tab",
      run: () => tools.addAndType(object, insertBetween(object, spot.key), "node") },
    { name: "mind_link", icon: "connector", label: "Связать с другой мыслью", run: () => startLink(tools, object.id, spot.key) },
    ...linksFrom(object, spot.key).map(link => ({ name: "mind_link_edit", icon: "edit", label: `Связь: ${nameOf(object, link.other)}`,
      run: () => linkForm(tools, object.id, link) })),
    { name: "copy_branch", icon: "copy", label: "Скопировать ветку", hint: "Ctrl + C", run: async () => {
      const { text } = remember(object, spot.key);
      await navigator.clipboard?.writeText(text).catch(() => {});
      tools.emit("hint", { text: "Ветка скопирована: выберите мысль в любой карте и вставьте" });
    } },
    { name: "paste_branch", icon: "import", label: "Вставить сюда веткой", hint: "Ctrl + V", run: paste },
  ].filter(Boolean);
}

const saveMap = ({ screen }, object, kind) => {
  const name = nameOf(object, "root").replace(/[\\/:*?"<>|]/g, " ");
  saveFile(`${name}.${kind === "csv" ? "csv" : "txt"}`, kind === "csv"
    ? new Blob([toCsv(mindToRows(object))], { type: "text/csv" }) : new Blob([mindToOutline(object)], { type: "text/plain" }));
  screen.tools.emit("hint", { text: "Карта сохранена файлом" });
};

export function mindExtras(bar, object, spot) {
  return [
    bar.panelButton("text", spot ? "Вид мысли" : "Вид мыслей", () => thoughtPanel(bar, object.id)),
    spot ? bar.menuButton("branch", "Ветка: вставить между, связать, скопировать", () => branchEntries(bar, object, spot)) : null,
    bar.panelButton("mindlines", "Карта: линии, порядок, скачать", () => mapPanel(bar, object.id)),
  ];
}


