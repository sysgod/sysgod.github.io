// Files of Visio (.vsdx, .vsdm, .vssx) in and out: pages, shapes with their outlines, groups, words, lines glued to shapes. Lucidchart and
// Lucidspark give away their boards as the same file. Visio counts in inches from the lower left corner, the board in points from the
// upper.
import { shapeNamed } from "./shape_names.mjs";
import { FILE_LIMITS, formOf, keptOf, pagesOf, pointsOfLine, readKept, seenLook } from "./foreign_pages.mjs";
import { plainColor } from "./graph_model.mjs";
import { stepsOf } from "./path_box.mjs";
import { shapeFromPaths } from "./svg_shape.mjs";
import { allNodes, escapeText, nodeOf, nodesOf, parseXml, wordsOf } from "./xml.mjs";
import { unzip, zip } from "./zip.mjs";

const INCH = 96;
const show = value => String(Math.round(value * 10000) / 10000);
const DEEPEST = 12;

// ---------------------------------------------------------------- in

const cellsOf = node => new Map(nodesOf(node, "Cell").map(cell => [cell.attributes.N, cell.attributes.V]));
const sectionsOf = (node, name) => nodesOf(node, "Section").filter(section => section.attributes.N === name);
const numberOf = value => (Number.isFinite(parseFloat(value)) ? parseFloat(value) : undefined);

// A shape on a page says only what differs from its master.
class Sheet {
  constructor(node, master) {
    this.node = node;
    this.cells = cellsOf(node);
    this.master = master;
    this.masterCells = master ? cellsOf(master) : new Map();
  }

  raw(name) {
    return this.cells.get(name) ?? this.masterCells.get(name);
  }

  number(name, usual = 0) {
    return numberOf(this.raw(name)) ?? usual;
  }

  sections(name) {
    const own = sectionsOf(this.node, name);
    const inherited = this.master ? sectionsOf(this.master, name) : [];
    const said = new Set(own.map(section => section.attributes.IX));
    return [...inherited.filter(section => !said.has(section.attributes.IX)), ...own];
  }

  words() {
    const text = nodeOf(this.node, "Text") || (this.master && nodeOf(this.master, "Text"));
    return text ? wordsOf(text).replace(/\r?\n$/, "").replace(/\u2028/g, "\n").trim() : "";
  }

  row(section, name) {
    for (const found of [...this.sections(section)].reverse()) {
      const row = nodesOf(found, "Row").find(entry => entry.attributes.N === name);
      if (row) {
        return cellsOf(row);
      }
    }
    return null;
  }

  letters(name) {
    for (const section of [...this.sections("Character")].reverse()) {
      const value = nodesOf(section, "Row").map(row => cellsOf(row).get(name)).find(found => found !== undefined);
      if (value !== undefined) {
        return value;
      }
    }
    return undefined;
  }
}

// The outline of one geometry section as a path of SVG, in inches, y still upwards. Rows of a master may be changed one by one.
function pathOfGeometry(section, sheet, inherited) {
  const own = nodesOf(section, "Row");
  const rows = new Map([...(inherited ? nodesOf(inherited, "Row") : []), ...own].map(row => [row.attributes.IX, row]));
  const said = new Map((inherited ? nodesOf(inherited, "Row") : []).map(row => [row.attributes.IX, cellsOf(row)]));
  const [width, height] = [sheet.number("Width", 1), sheet.number("Height", 1)];
  let path = "";
  let [x, y] = [0, 0];
  for (const [index, row] of [...rows].slice(0, 3000)) {
    const cells = new Map([...(said.get(index) || []), ...cellsOf(row)]);
    const at = name => numberOf(cells.get(name)) ?? 0;
    const type = row.attributes.T;
    if (row.attributes.Del === "1") {
      continue;
    }
    const isRelative = type.startsWith("Rel");
    const [scaleX, scaleY] = isRelative ? [width, height] : [1, 1];
    const [nextX, nextY] = [at("X") * scaleX, at("Y") * scaleY];
    if (type === "MoveTo" || type === "RelMoveTo") {
      path += `M${show(nextX)} ${show(nextY)}`;
    } else if (type === "LineTo" || type === "RelLineTo") {
      path += `L${show(nextX)} ${show(nextY)}`;
    } else if (type === "RelCubBezTo") {
      path += `C${show(at("A") * width)} ${show(at("B") * height)} ${show(at("C") * width)} ${show(at("D") * height)} ${show(nextX)} `
        + `${show(nextY)}`;
    } else if (type === "RelQuadBezTo") {
      path += `Q${show(at("A") * width)} ${show(at("B") * height)} ${show(nextX)} ${show(nextY)}`;
    } else if (type === "ArcTo") {
      const bow = at("A");
      const chord = Math.hypot(nextX - x, nextY - y);
      const radius = bow ? (chord ** 2 / 4 + bow ** 2) / (2 * Math.abs(bow)) : 0;
      path += radius ? `A${show(radius)} ${show(radius)} 0 ${Math.abs(bow) > chord / 2 ? 1 : 0} ${bow > 0 ? 1 : 0} ${show(nextX)} `
        + `${show(nextY)}`
        : `L${show(nextX)} ${show(nextY)}`;
    } else if (type === "EllipticalArcTo") {
      path += arcThrough([x, y], [at("A"), at("B")], [nextX, nextY], at("C"), at("D") || 1);
    } else if (type === "Ellipse") {
      const [radiusX, radiusY] = [Math.hypot(at("A") - at("X"), at("B") - at("Y")), Math.hypot(at("C") - at("X"), at("D") - at("Y"))];
      path += `M${show(at("X") - radiusX)} ${show(at("Y"))}a${show(radiusX)} ${show(radiusY)} 0 1 0 ${show(radiusX * 2)} 0a`
          + `${show(radiusX)} ${
        show(radiusY)} 0 1 0 ${show(-radiusX * 2)} 0z`;
    } else if (type === "PolylineTo" || type === "NURBSTo" || type === "SplineKnot") {
      const [, numbers = ""] = String(cells.get(type === "PolylineTo" ? "A" : "E") || "").match(/\(([^)]*)\)/) || [];
      const list = numbers.split(",").map(Number);
      const step = type === "PolylineTo" ? 2 : 4;
      const [kindX, kindY] = type === "PolylineTo" ? [list[0], list[1]] : [list[2], list[3]];
      const inner = list.slice(type === "PolylineTo" ? 2 : 4);
      for (let i = 0; i + 1 < inner.length && i < 4000; i += step) {
        path += `L${show(inner[i] * (kindX === 0 ? width : 1))} ${show(inner[i + 1] * (kindY === 0 ? height : 1))}`;
      }
      path += `L${show(nextX)} ${show(nextY)}`;
    } else {
      continue;
    }
    [x, y] = [nextX, nextY];
  }
  return /NaN/.test(path) ? "" : path;
}

// An arc through three points of an ellipse turned by `angle`, whose long axis is `ratio` times the short one.
function arcThrough(from, middle, to, angle, ratio) {
  const [cosine, sine] = [Math.cos(-angle), Math.sin(-angle)];
  const [first, second, third] = [from, middle, to].map(point => [(point[0] * cosine - point[1] * sine) / ratio,
    point[0] * sine + point[1] * cosine]);
  const turn = 2 * (first[0] * (second[1] - third[1]) + second[0] * (third[1] - first[1]) + third[0] * (first[1] - second[1]));
  if (Math.abs(turn) < 1e-9) {
    return `L${show(to[0])} ${show(to[1])}`;
  }
  const square = point => point[0] ** 2 + point[1] ** 2;
  const centerX = (square(first) * (second[1] - third[1]) + square(second) * (third[1] - first[1])
    + square(third) * (first[1] - second[1])) / turn;
  const centerY = (square(first) * (third[0] - second[0]) + square(second) * (first[0] - third[0])
    + square(third) * (second[0] - first[0])) / turn;
  const radius = Math.hypot(first[0] - centerX, first[1] - centerY);
  const isUp = turn > 0;
  const side = (third[0] - first[0]) * (centerY - first[1]) - (third[1] - first[1]) * (centerX - first[0]);
  const isLarge = isUp ? side < 0 : side > 0;
  return `A${show(radius * ratio)} ${show(radius)} ${show(angle * 180 / Math.PI)} ${isLarge ? 1 : 0} ${isUp ? 1 : 0} ${show(to[0])} `
    + `${show(to[1])}`;
}

function pathsOfSheet(sheet) {
  const found = [];
  const masters = new Map((sheet.master ? sectionsOf(sheet.master, "Geometry") : []).map(section => [section.attributes.IX, section]));
  for (const section of sheet.sections("Geometry")) {
    const inherited = masters.get(section.attributes.IX);
    const cells = new Map([...(inherited ? cellsOf(inherited) : []), ...cellsOf(section)]);
    if (cells.get("NoShow") === "1") {
      continue;
    }
    const path = pathOfGeometry(section, sheet, inherited === section ? null : inherited);
    path && found.push({ path, isLine: cells.get("NoFill") === "1" });
  }
  return found;
}

const isBox = paths => paths.length === 1 && /^M[^MLCAQ]*(?:L[^MLCAQ]*){3,4}$/.test(paths[0].path) && (() => {
  const points = stepsOf(paths[0].path).filter(step => step.length === 3).map(step => step.slice(1));
  return points.every((point, index) => !index || Math.abs(point[0] - points[index - 1][0]) < 0.01
    || Math.abs(point[1] - points[index - 1][1]) < 0.01);
})();

const ARROWS = { 0: "none", 1: "arrow", 2: "triangle", 3: "arrow", 4: "triangle", 5: "arrow", 10: "circle", 13: "triangle",
  14: "triangle_open", 20: "circle_open",
  22: "diamond_open", 23: "bar", 11: "diamond", 24: "one_only", 27: "crow", 28: "crow_one", 29: "crow_zero", 30: "one_zero" };
const DASHES = { 0: "none", 1: undefined, 2: "dash", 3: "dot", 10: "dot" };

// Colours of a theme cannot be known without the theme: the usual look stays then.
const colorOf = value => plainColor(String(value ?? ""));

export async function readVisio(bytes) {
  const files = unzip(bytes);
  const part = async name => (files.has(name) ? parseXml(await files.get(name).text()) : null);
  const targets = async name => new Map(allNodes(await part(name), "Relationship")
    .map(({ attributes }) => [attributes.Id, attributes.Target]));
  const list = await part("visio/pages/pages.xml");
  if (!list && !files.has("visio/masters/masters.xml")) {
    throw new Error("Это не файл Visio (.vsdx)");
  }
  const masters = await readMasters(part, targets);
  const pages = [];
  const links = await targets("visio/pages/_rels/pages.xml.rels");
  for (const [index, entry] of allNodes(list, "Page").slice(0, FILE_LIMITS.pages + 1).entries()) {
    if (entry.attributes.Background === "1") {
      continue;
    }
    const target = links.get(nodeOf(entry, "Rel")?.attributes.id) || `page${index + 1}.xml`;
    const contents = nodeOf(await part(`visio/pages/${target.replace(/^.*\//, "")}`), "PageContents");
    const size = cellsOf(nodeOf(entry, "PageSheet"));
    const title = entry.attributes.Name || entry.attributes.NameU || `Страница ${index + 1}`;
    pages.push(contents ? pageOf(contents, title, (numberOf(size.get("PageHeight")) ?? 11) * INCH, masters) : { title, nodes: [],
      edges: [] });
  }
  return pages;
}

async function readMasters(part, targets) {
  const masters = new Map();
  const list = await part("visio/masters/masters.xml");
  const links = await targets("visio/masters/_rels/masters.xml.rels");
  for (const [index, entry] of allNodes(list, "Master").slice(0, 600).entries()) {
    const target = links.get(nodeOf(entry, "Rel")?.attributes.id) || `master${index + 1}.xml`;
    const contents = nodeOf(await part(`visio/masters/${target.replace(/^.*\//, "")}`), "MasterContents");
    const shapes = new Map(allNodes(contents, "Shape").map(shape => [shape.attributes.ID, shape]));
    masters.set(entry.attributes.ID, { name: entry.attributes.NameU || entry.attributes.Name || "", shapes, contents,
      first: nodesOf(nodeOf(contents, "Shapes"), "Shape")[0] });
  }
  return masters;
}

const SAME = [1, 0, 0, 1, 0, 0];
const through = (matrix, x, y) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
const chained = (first, second) => [first[0] * second[0] + first[2] * second[1], first[1] * second[0] + first[3] * second[1],
  first[0] * second[2] + first[2] * second[3], first[1] * second[2] + first[3] * second[3], ...through(first, second[4], second[5])];

function pageOf(contents, title, pageHeight, masters) {
  const page = { title, nodes: [], edges: [] };
  const glued = new Map();
  for (const connect of allNodes(nodeOf(contents, "Connects"), "Connect")) {
    const { FromSheet, FromCell, ToSheet } = connect.attributes;
    glued.set(`${FromSheet}:${FromCell}`, ToSheet);
  }
  const visit = (node, matrix, holder, group, depth) => {
    if (depth > DEEPEST || page.nodes.length + page.edges.length > FILE_LIMITS.things * 2) {
      return;
    }
    const master = masters.get(node.attributes.Master);
    const inner = master ? master.first : group && node.attributes.MasterShape ? group.shapes.get(node.attributes.MasterShape) : null;
    const sheet = new Sheet(node, inner);
    const kept = readKept(sheet.row("User", "Studio")?.get("Value"));
    const id = node.attributes.ID;
    const words = sheet.words();
    const look = { text: words, kept, textColor: colorOf(sheet.letters("Color")) || undefined,
      lineWidth: sheet.raw("LineWeight") === undefined ? undefined
        : Math.max(1, Math.min(20, Math.round(sheet.number("LineWeight") * INCH))),
      stroke: DASHES[sheet.raw("LinePattern")] };
    if (sheet.raw("BeginX") !== undefined && sheet.raw("EndX") !== undefined) {
      const ends = [["BeginX", "BeginY"], ["EndX", "EndY"]].map(pair => through(matrix, ...pair.map(name => sheet.number(name) * INCH)))
        .map(point => [point[0], pageHeight - point[1]]);
      page.edges.push({ key: id, ...look, from: glued.get(`${id}:BeginX`) || "", to: glued.get(`${id}:EndX`) || "", points: ends,
        style: sheet.raw("ConLineRouteExt") === "2" ? "curve" : sheet.raw("ShapeRouteStyle") === "2" ? "straight" : "elbow",
        color: colorOf(sheet.raw("LineColor")) || undefined, fromEnd: ARROWS[sheet.raw("BeginArrow")] || "none",
          toEnd: ARROWS[sheet.raw("EndArrow")] || "none" });
      return;
    }
    const [width, height] = [Math.abs(sheet.number("Width", 1)) * INCH, Math.abs(sheet.number("Height", 1)) * INCH];
    const angle = sheet.number("Angle");
    const [pinX, pinY] = [sheet.number("PinX") * INCH, sheet.number("PinY") * INCH];
    const [ownX, ownY] = [sheet.number("LocPinX", sheet.number("Width", 1) / 2) * INCH,
      sheet.number("LocPinY", sheet.number("Height", 1) / 2) * INCH];
    const [cosine, sine] = [Math.cos(angle), Math.sin(angle)];
    const own = chained(matrix, [cosine, sine, -sine, cosine, pinX - ownX * cosine + ownY * sine, pinY - ownX * sine - ownY * cosine]);
    const [middleX, middleY] = through(own, width / 2, height / 2);
    const paths = pathsOfSheet(sheet);
    const children = nodesOf(nodeOf(node, "Shapes") || (master && nodeOf(inner, "Shapes")), "Shape");
    const isGroup = children.length > 0;
    const isDrawn = paths.length > 0 && !(sheet.raw("FillPattern") === "0" && sheet.raw("LinePattern") === "0");
    if (!isGroup || words || kept || isDrawn) {
      const named = shapeNamed(master?.name || "") || shapeNamed(node.attributes.NameU || "");
      const flipped = paths.map(({ path, isLine }) => ({ isLine, path: turnedOver(path) }));
      const isPlainWords = !paths.length || !isDrawn;
      page.nodes.push({ key: id, x: middleX - width / 2, y: pageHeight - middleY - height / 2, width, height, angle: -Math.atan2(own[1],
        own[0]) * 180 / Math.PI, ...look,
        color: sheet.raw("FillPattern") === "0" ? undefined : colorOf(sheet.raw("FillForegnd")) || undefined,
          strokeColor: sheet.raw("LinePattern") === "0" ? undefined : colorOf(sheet.raw("LineColor")) || undefined,
        shape: named || (isBox(paths) ? sheet.number("Rounding") > 0 ? "rounded" : "rectangle" : ""), paths: named || isBox(paths)
          || isPlainWords ? null : flipped,
        isOtherShape: false, isText: isPlainWords && !!words && !isGroup, parent: holder, valign: sheet.raw("VerticalAlign") === "0"
          ? "top" : undefined, textSize: sheet.letters("Size") === undefined ? undefined
          : Math.max(8, Math.min(200, Math.round(numberOf(sheet.letters("Size")) * INCH))) });
    }
    const isKeptHolder = kept && ["frame", "diagram", "lanes", "pool"].includes(kept.type);
    children.forEach(child => visit(child, own, isKeptHolder ? id : holder, master || group, depth + 1));
  };
  nodesOf(nodeOf(contents, "Shapes"), "Shape").forEach(node => visit(node, SAME, "", null, 0));
  // Our own file remembers the names of the board, so things there find each other; the numbers of Visio are only places in the page.
  const names = new Map([...page.nodes, ...page.edges].map(part => [part.key, part.kept?.key ? String(part.kept.key) : part.key]));
  const shapes = new Set(page.nodes.map(node => node.key));
  [...page.nodes, ...page.edges].forEach(part => {
    part.key = names.get(part.key);
  });
  page.edges.forEach(edge => {
    edge.from = shapes.has(edge.from) ? names.get(edge.from) : "";
    edge.to = shapes.has(edge.to) ? names.get(edge.to) : "";
  });
  page.nodes.forEach(node => {
    node.parent = names.get(node.parent) || "";
  });
  return page;
}

// y grows down on the board and up in Visio.
const turnedOver = path => stepsOf(path).map(([letter, ...numbers]) => letter + numbers.map((value, index) => show(index % 2 ? -value
  : value)).join(" ")).join("");

// A stencil (.vssx): every master is one own shape.
export async function readVisioShapes(bytes) {
  const files = unzip(bytes);
  const part = async name => (files.has(name) ? parseXml(await files.get(name).text()) : null);
  const targets = async name => new Map(allNodes(await part(name), "Relationship")
    .map(({ attributes }) => [attributes.Id, attributes.Target]));
  if (!files.has("visio/masters/masters.xml")) {
    throw new Error("В файле нет набора фигур Visio");
  }
  const shapes = [];
  for (const master of (await readMasters(part, targets)).values()) {
    const found = [];
    const visit = (node, matrix, depth) => {
      const sheet = new Sheet(node, null);
      const [width, height] = [sheet.number("Width", 1), sheet.number("Height", 1)];
      const isTop = depth === 0;
      const angle = isTop ? 0 : sheet.number("Angle");
      const [cosine, sine] = [Math.cos(angle), Math.sin(angle)];
      const [ownX, ownY] = [sheet.number("LocPinX", width / 2), sheet.number("LocPinY", height / 2)];
      const [pinX, pinY] = isTop ? [ownX, ownY] : [sheet.number("PinX"), sheet.number("PinY")];
      const own = chained(matrix, [cosine, sine, -sine, cosine, pinX - ownX * cosine + ownY * sine, pinY - ownX * sine - ownY * cosine]);
      pathsOfSheet(sheet).forEach(({ path, isLine }) => {
        const placed = stepsOf(path).map(([letter, ...numbers]) => {
          const next = [];
          for (let i = 0; i < numbers.length; i += 2) {
            const [x, y] = through(own, numbers[i], numbers[i + 1]);
            next.push(show(x * INCH), show(-y * INCH));
          }
          return letter + next.join(" ");
        }).join("");
        found.push({ path: placed, isLine });
      });
      if (depth < DEEPEST) {
        nodesOf(nodeOf(node, "Shapes"), "Shape").forEach(child => visit(child, own, depth + 1));
      }
    };
    nodesOf(nodeOf(master.contents, "Shapes"), "Shape").forEach(node => visit(node, SAME, 0));
    if (found.length) {
      try {
        shapes.push({ name: (master.name || "Фигура").slice(0, 80), ...shapeFromPaths(found) });
      } catch {
        // A master too detailed for the board is left out.
      }
    }
  }
  if (!shapes.length) {
    throw new Error("В наборе нет фигур с контуром");
  }
  return shapes;
}

// ---------------------------------------------------------------- out

const cell = (name, value, more = "") => `<Cell N="${name}" V="${escapeText(value)}"${more}/>`;
const row = (type, index, cells) => `<Row T="${type}" IX="${index}">`
  + `${Object.entries(cells).map(([name, value]) => cell(name, show(value))).join("")}</Row>`;

function geometry(path, index, height, { isLine = false } = {}) {
  let count = 0;
  const at = (x, y) => ({ X: x / INCH, Y: (height - y) / INCH });
  let first = null;
  const rows = stepsOf(path).map(([letter, ...numbers]) => {
    count += 1;
    const end = letter === "Z" ? first : at(...numbers.slice(-2));
    if (letter === "M") {
      first = end;
      return row("MoveTo", count, end);
    }
    if (letter !== "C") {
      return row("LineTo", count, end || { X: 0, Y: 0 });
    }
    const [one, two] = [at(numbers[0], numbers[1]), at(numbers[2], numbers[3])];
    return { one, two, end, index: count };
  });
  return { index, isLine, rows };
}

// Curves are written as shares of the box: that is the only curve of three handles in the format.
function geometrySection({ index, isLine, rows }, width, height) {
  const share = point => [point.X / (width / INCH), point.Y / (height / INCH)];
  return `<Section N="Geometry" IX="${index}">${cell("NoFill", isLine ? 1 : 0)}${cell("NoLine", 0)}${cell("NoShow", 0)}${rows.map(entry => {
    if (typeof entry === "string") {
      return entry;
    }
    const [one, two, end] = [share(entry.one), share(entry.two), share(entry.end)];
    return row("RelCubBezTo", entry.index, { X: end[0], Y: end[1], A: one[0], B: one[1], C: two[0], D: two[1] });
  }).join("")}</Section>`;
}

const arrowNumber = name => ({ none: 0, arrow: 1, triangle: 4, triangle_open: 14, diamond: 11, diamond_open: 22, circle: 10,
  circle_open: 20, bar: 23, crow: 27,
  crow_one: 28, crow_zero: 29, one_only: 24, one_zero: 30 })[name] ?? 0;

function shapeXml(object, number, page) {
  const look = seenLook(object);
  const [width, height] = [object.width || 40, object.height || 40];
  const form = object.type === "text" ? null : formOf(object);
  const sections = form ? [[form.path, false], [form.extra, true], [form.marks, false]].filter(([path]) => path)
    .map(([path, isLine], index) => geometrySection(geometry(path, index, height, { isLine }), width, height)).join("") : "";
  const kept = keptOf(object);
  const dash = { dash: 2, dot: 3, none: 0 }[object.stroke] ?? 1;
  return `<Shape ID="${number}" NameU="${escapeText(object.type)}.${number}" Type="Shape">`
      + `${cell("PinX", show((object.x + width / 2 - page.left) / INCH))}${
    cell("PinY", show((page.bottom - object.y - height / 2) / INCH))}${cell("Width", show(width / INCH))}${
    cell("Height", show(height / INCH))}${
    cell("LocPinX", show(width / 2 / INCH), " F=\"Width*0.5\"")}${cell("LocPinY", show(height / 2 / INCH), " F=\"Height*0.5\"")}${
    cell("Angle", show(-(object.angle || 0) * Math.PI / 180))}${cell("FillForegnd", look.color || "#ffffff")}${
    cell("FillPattern", look.color ? 1 : 0)}${
    cell("LineColor", look.strokeColor || "#000000")}${cell("LinePattern", look.strokeColor ? dash : 0)}${
    cell("LineWeight", show((object.lineWidth || 2) / INCH))}${
    ["frame", "diagram", "pool", "lanes"].includes(object.type) ? cell("VerticalAlign", 0) : ""}${lettersXml(object, look)}${
    kept ? `<Section N="User"><Row N="Studio">${cell("Value", kept, " U=\"STR\"")}</Row></Section>` : ""}${sections}<Text>${
    escapeText(look.text)}</Text></Shape>`;
}

const lettersXml = (object, look) => `<Section N="Character"><Row IX="0">${cell("Color", look.textColor || "#1f2329")}${
  cell("Size", show((object.textSize || 16) / INCH))}${cell("Style", object.bold ? 17 : 0)}</Row></Section>`;

function lineXml(connector, number, page, all, numbers) {
  const look = seenLook(connector);
  const points = pointsOfLine(connector, all);
  if (points.length < 2) {
    return null;
  }
  const place = point => [(point[0] - page.left) / INCH, (page.bottom - point[1]) / INCH];
  const [first, last] = [place(points[0]), place(points[points.length - 1])];
  const [left, bottom] = [Math.min(first[0], last[0]), Math.min(first[1], last[1])];
  const [width, height] = [Math.abs(last[0] - first[0]), Math.abs(last[1] - first[1])];
  // Places of the page, not of the board: what lies on the page moves together.
  const moved = Object.fromEntries([["fromX", page.left], ["toX", page.left], ["fromY", page.top], ["toY", page.top]]
    .filter(([field]) => Number.isFinite(connector[field])).map(([field, shift]) => [field, connector[field] - shift]));
  const bends = connector.bends ? { bends: connector.bends.map((value, index) => value - (index % 2 ? page.top : page.left)) } : {};
  const kept = keptOf({ ...connector, ...moved, ...bends, key: connector.id });
  const rows = points.map((point, index) => {
    const [x, y] = place(point);
    return row(index ? "LineTo" : "MoveTo", index + 1, { X: x - left, Y: y - bottom });
  }).join("");
  const glue = [["BeginX", 9, connector.fromId], ["EndX", 12, connector.toId]].filter(([, , id]) => numbers.has(id))
    .map(([name, part, id]) =>
    `<Connect FromSheet="${number}" FromCell="${name}" FromPart="${part}" ToSheet="${numbers.get(id)}" ToCell="PinX" ToPart="3"/>`)
      .join("");
  return { glue, xml: `<Shape ID="${number}" NameU="Dynamic connector.${number}" Type="Shape">${cell("PinX", show(left + width / 2))}`
      + `${cell("PinY", show(bottom + height / 2))}${
    cell("Width", show(width))}${cell("Height", show(height))}${cell("LocPinX", show(width / 2))}${cell("LocPinY", show(height / 2))}${
    cell("BeginX", show(first[0]))}${
    cell("BeginY", show(first[1]))}${cell("EndX", show(last[0]))}${cell("EndY", show(last[1]))}${cell("ObjType", 2)}${
    cell("LineColor", look.strokeColor)}${
    cell("LineWeight", show((connector.lineWidth || 2) / INCH))}${cell("LinePattern", { dash: 2, dot: 3 }[connector.stroke] ?? 1)}${
    cell("BeginArrow", arrowNumber(connector.fromEnd || "none"))}${cell("EndArrow", arrowNumber(connector.toEnd || "arrow"))}${
    cell("FillPattern", 0)}${
    cell("ShapeRouteStyle", connector.style === "straight" ? 2 : 1)}${cell("ConLineRouteExt", connector.style === "curve" ? 2 : 1)}${
    lettersXml(connector, look)}${kept ? `<Section N="User"><Row N="Studio">${
    cell("Value", kept, " U=\"STR\"")}</Row></Section>` : ""}<Section N="Geometry" IX="0">${
    cell("NoFill", 1)}${rows}</Section><Text>${escapeText(look.text)}</Text></Shape>` };
}

const HEAD = "<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?>\n";
const SPACE = "xmlns=\"http://schemas.microsoft.com/office/visio/2012/main\" "
  + "xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"";
const RELATIONS = "xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"";

export async function writeVisio(objects, all, { title = "Доска", isWhole = false } = {}) {
  const pages = pagesOf(objects, { title, isWhole });
  const files = [];
  const entries = [];
  for (const [index, page] of pages.entries()) {
    const things = page.objects.filter(object => object.type !== "connector" && Number.isFinite(object.x));
    const margin = 40;
    const left = Math.min(...things.map(object => object.x), Infinity) - margin;
    const top = Math.min(...things.map(object => object.y), Infinity) - margin;
    const right = Math.max(...things.map(object => object.x + (object.width || 40)), -Infinity) + margin;
    const bottom = Math.max(...things.map(object => object.y + (object.height || 40)), -Infinity) + margin;
    const box = things.length ? { left, top, right, bottom } : { left: 0, top: 0, right: 800, bottom: 600 };
    const numbers = new Map(page.objects.map((object, place) => [object.id, place + 1]));
    const marked = things.map(object => shapeXml({ ...object, key: object.id }, numbers.get(object.id), box));
    const lines = page.objects.filter(object => object.type === "connector").map(object => lineXml(object, numbers.get(object.id), box,
      all, numbers)).filter(Boolean);
    const glue = lines.map(line => line.glue).join("");
    files.push([`visio/pages/page${index + 1}.xml`,
        `${HEAD}<PageContents ${SPACE} xml:space="preserve"><Shapes>${marked.join("")}${lines.map(line => line.xml).join("")}</Shapes>${
      glue ? `<Connects>${glue}</Connects>` : ""}</PageContents>`]);
    entries.push(`<Page ID="${index}" NameU="Page-${index + 1}" Name="${escapeText(page.title)}"><PageSheet>`
        + `${cell("PageWidth", show((box.right - box.left) / INCH))}${
      cell("PageHeight", show((box.bottom - box.top) / INCH))}</PageSheet><Rel r:id="rId${index + 1}"/></Page>`);
  }

  const visio = "http://schemas.microsoft.com/visio/2010/relationships";
  return zip([
    ["[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" `
      + "ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" "
        + "ContentType=\"application/xml\"/>"
      + "<Override PartName=\"/visio/document.xml\" ContentType=\"application/vnd.ms-visio.drawing.main+xml\"/>"
      + `<Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>${pages.map((_, index) =>
        `<Override PartName="/visio/pages/page${index + 1}.xml" ContentType="application/vnd.ms-visio.page+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${HEAD}<Relationships ${RELATIONS}><Relationship Id="rId1" Type="${visio}/document" Target="visio/document.xml"/>`
      + `</Relationships>`],
    ["visio/document.xml", `${HEAD}<VisioDocument ${SPACE}><DocumentSettings/><Colors/><FaceNames/><StyleSheets/></VisioDocument>`],
    ["visio/_rels/document.xml.rels", `${HEAD}<Relationships ${RELATIONS}><Relationship Id="rId1" Type="${visio}/pages" `
      + `Target="pages/pages.xml"/></Relationships>`],
    ["visio/pages/pages.xml", `${HEAD}<Pages ${SPACE}>${entries.join("")}</Pages>`],
    ["visio/pages/_rels/pages.xml.rels", `${HEAD}<Relationships ${RELATIONS}>${pages.map((_, index) =>
      `<Relationship Id="rId${index + 1}" Type="${visio}/page" Target="page${index + 1}.xml"/>`).join("")}</Relationships>`],
    ...files,
  ]);
}
