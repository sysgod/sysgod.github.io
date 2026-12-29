// JSON Canvas 1.0 (https://jsoncanvas.org/spec/1.0/) in and out. What the format lacks travels in `studio` of a node or an edge; things
// that have no node at all (pen, comments, widgets, connectors with a free end) are in the top-level `studio.objects`.
import { applySet, byLayer, cleanFields, DEFAULTS, isObjectId, isThing, newObjectId, PALETTE, SERVER_FIELDS } from "./objects.mjs";
import { boundsOf, holds } from "./geometry.mjs";

const NODE_TYPE = { sticky: "text", text: "text", shape: "text", picture: "file", wiki: "file", link: "link", card: "link",
  frame: "group" };
const GUESSED_TYPE = { text: "sticky", group: "frame", link: "link", file: "wiki" };
const PRESET_COLOR = { 1: "red", 2: "orange", 3: "yellow", 4: "green", 5: "teal", 6: "violet" };
const PICTURE_ENDING = /\.(png|jpe?g|webp|gif)$/i;
const COORDINATES = ["x", "y", "width", "height"];
const EDGE_FIELDS = ["id", "fromId", "toId", "fromSide", "toSide", "fromEnd", "toEnd", "text"];
const REFERENCES = ["frame", "group", "thread", "target", "source"];
const WORDS = ["text", "body", "fromId", "toId"];

const hexOf = color => (PALETTE[color] ? PALETTE[color].fill : color);

function withoutFields(object, names) {
  return Object.fromEntries(Object.entries(object).filter(([field]) => !names.includes(field)));
}

export function fileNameOf(object) {
  const ending = String(object.name || "").match(PICTURE_ENDING);
  return `${object.file}.${ending ? ending[1].toLowerCase() : "png"}`;
}

function toNode(object) {
  const node = { id: object.id, type: NODE_TYPE[object.type] };
  for (const field of COORDINATES) {
    node[field] = Math.round(object[field]);
  }
  if (object.color) {
    node.color = hexOf(object.color);
  }
  const taken = ["id", ...COORDINATES];
  if (node.type === "text") {
    node.text = object.text || "";
    taken.push("text");
  } else if (node.type === "group") {
    node.label = object.text || "";
    taken.push("text");
  } else if (object.type === "wiki") {
    node.file = object.path;
    taken.push("path");
  } else if (object.type === "picture") {
    node.file = `files/${fileNameOf(object)}`;
  } else {
    node.url = object.type === "link" ? object.url : `https://sysgod.github.io/play/tracker/#/item/${object.code}`;
    taken.push("url");
  }
  node.studio = withoutFields(object, taken);
  return node;
}

function toEdge(object) {
  const edge = { id: object.id, fromNode: object.fromId, toNode: object.toId, fromEnd: object.fromEnd || "none", toEnd: object.toEnd
    || "arrow" };
  if (object.fromSide) {
    edge.fromSide = object.fromSide;
  }
  if (object.toSide) {
    edge.toSide = object.toSide;
  }
  if (object.color) {
    edge.color = hexOf(object.color);
  }
  if (object.text) {
    edge.label = object.text;
  }
  edge.studio = withoutFields(object, EDGE_FIELDS);
  return edge;
}

export function toJsonCanvas(objects, board = {}) {
  const layered = [...objects].sort(byLayer)
    .map((object, index) => (!isThing(object) ? object : { ...object, z: index + 1 }));
  const nodeIds = new Set(layered.filter(object => NODE_TYPE[object.type]).map(object => object.id));
  const isEdge = object => object.type === "connector" && nodeIds.has(object.fromId) && nodeIds.has(object.toId);
  return {
    nodes: layered.filter(object => nodeIds.has(object.id)).map(toNode),
    edges: layered.filter(isEdge).map(toEdge),
    studio: {
      format: 1, title: board.title || "", project: board.project || "",
      objects: layered.filter(object => !nodeIds.has(object.id) && !isEdge(object)),
    },
  };
}

// The colour of another program wins only when it is not the one we wrote.
function colorFrom(value, stored) {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (stored && hexOf(stored) === value) {
    return stored;
  }
  const named = Object.keys(PALETTE).find(name => PALETTE[name].fill === String(value).toLowerCase());
  return PRESET_COLOR[value] || named || value;
}

const studioOf = entry => (entry.studio && typeof entry.studio === "object" ? entry.studio : {});

function fromNode(node) {
  const studio = studioOf(node);
  const guessed = GUESSED_TYPE[node.type];
  if (!guessed) {
    throw new Error(`узел ${node.id}: неизвестный тип «${node.type}»`);
  }
  const isOurs = NODE_TYPE[studio.type] === node.type;
  const type = isOurs ? studio.type : guessed;
  const object = { ...(isOurs ? studio : DEFAULTS[type]), type };
  for (const field of COORDINATES) {
    object[field] = node[field];
  }
  object.color = colorFrom(node.color, studio.color) || (isOurs ? undefined : object.color);
  if (node.type === "text") {
    object.text = node.text || "";
  } else if (node.type === "group") {
    object.text = node.label || "";
  } else if (type === "wiki") {
    object.path = node.file;
  } else if (type === "link") {
    object.url = node.url;
  }
  return object;
}

function fromEdge(edge) {
  const studio = studioOf(edge);
  return {
    ...studio, type: "connector", style: studio.style || "curve", fromEnd: edge.fromEnd || "none", toEnd: edge.toEnd || "arrow",
    fromSide: edge.fromSide, toSide: edge.toSide, color: colorFrom(edge.color, studio.color), text: edge.label,
  };
}

// Returns new objects ready to be added. Throws an Error with a sentence when the document is not a canvas.
export function fromJsonCanvas(document, { freshIds = false } = {}) {
  if (!document || !(document.nodes || document.edges) || !Array.isArray(document.nodes || []) || !Array.isArray(document.edges || [])) {
    throw new Error("Это не JSON Canvas: нужны списки nodes и edges");
  }
  const newIds = new Map();
  const idFor = given => {
    const key = String(given);
    if (!newIds.has(key)) {
      newIds.set(key, !freshIds && isObjectId(key) ? key : newObjectId());
    }
    return newIds.get(key);
  };
  const nodes = (document.nodes || []).map(node => ({ ...fromNode(node), id: idFor(node.id) }));
  const orderKept = nodes.every((object, index) => Number.isFinite(object.z) && (index === 0 || object.z > nodes[index - 1].z));
  const present = new Set(nodes.map(object => object.id));
  const edges = (document.edges || [])
    .map(edge => ({ ...fromEdge(edge), id: idFor(edge.id), fromId: idFor(edge.fromNode), toId: idFor(edge.toNode) }))
    .filter(edge => present.has(edge.fromId) && present.has(edge.toId));
  const standard = [...nodes, ...edges];
  if (!orderKept) {
    standard.forEach((object, index) => {
      object.z = index + 1;
    });
  }
  const loose = Array.isArray(studioOf(document).objects) ? studioOf(document).objects.map(object => {
    const ends = Object.fromEntries(["fromId", "toId"].filter(field => object[field]).map(field => [field, idFor(object[field])]));
    return { ...object, ...ends, id: idFor(object.id) };
  }) : [];
  loose.forEach(object => present.add(object.id));
  // Any field that names an object of this file names its copy: a tail of a callout, a record of a talk, a thing in a document.
  // Only our own numbers are looked for: a foreign node may be called "left" or "text", and these are words of our fields too.
  const renamed = value => {
    if (typeof value === "string") {
      return isObjectId(value) ? newIds.get(value) || value : value;
    }
    if (Array.isArray(value)) {
      return value.map(renamed);
    }
    return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, renamed(inner)])) : value;
  };
  const frames = nodes.filter(object => object.type === "frame");
  return [...standard, ...loose].map(({ id, ...fields }) => {
    for (const [field, value] of Object.entries(fields)) {
      if (value && REFERENCES.includes(field)) {
        fields[field] = present.has(value) ? value : idFor(value);
      } else if (value && !WORDS.includes(field)) {
        fields[field] = renamed(value);
      }
    }
    if (fields.frame && !present.has(fields.frame)) {
      delete fields.frame;
    }
    if (!document.studio && NODE_TYPE[fields.type] && fields.type !== "frame") {
      const holder = frames.find(frame => holds(boundsOf(frame), boundsOf(fields)));
      fields.frame = holder && holder.id;
    }
    const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null));
    const stamps = Object.fromEntries(SERVER_FIELDS.filter(field => given[field] !== undefined).map(field => [field, given[field]]));
    return { ...applySet({ id }, cleanFields(given)), ...stamps };
  });
}
