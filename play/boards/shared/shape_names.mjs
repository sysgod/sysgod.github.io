// Our shape for the name another program gives it: draw.io, Visio, OmniGraffle, clouds, tables.
import { KIT_LOOKS } from "./kit_labels.mjs";
import { SHAPE_KITS, SHAPE_LABEL } from "./objects.mjs";

const NAMES = new Map();
const simple = words => String(words).toLowerCase().replace(/[^a-z0-9а-я]+/g, "");
const SAME_NAMES = { process: "rectangle", rect: "rectangle", square: "rectangle", box: "rectangle", roundedrectangle: "rounded",
  roundrect: "rounded",
  roundedprocess: "rounded", circle: "ellipse", oval: "ellipse", decision: "diamond", rhombus: "diamond", database: "cylinder",
    data: "parallelogram",
  can: "cylinder", directdata: "cylinder", cylinder2: "cylinder", cylinder3: "cylinder", datastore: "cylinder", terminator: "pill",
    startend: "pill",
  start: "pill", step: "chevron", umlactor: "actor", person: "actor", user: "actor", stickman: "actor", folder: "package",
    predefinedprocess: "subprocess",
  subprocess: "subprocess", manualinput: "manual_input", manualoperation: "manual", preparation: "hexagon", offpagereference: "offpage",
  offpageconnector: "offpage", internalstorage: "storage", storeddata: "stored_data", multidocument: "documents", card: "punch_card",
    tape: "document",
  dataobject: "document", righttriangle: "triangle", uturnarrow: "arrow", singlearrow: "arrow", simplearrow: "arrow", rightarrow: "arrow",
  leftarrow: "arrow_left", doublearrow: "arrow_both", callout: "callout", stickynote: "note", wave: "document", plus: "cross",
    umllifeline: "lifeline",
  adjustablewidthcross: "cross", ibeam: "rectangle", verticalstack: "documents", cube: "uml_node", swimlane: "container" };

// Our shape for a foreign name: "Decision", "lambda function", "mxgraph.aws4.lambda". kit: letters our names of that maker begin with.
export function shapeNamed(name, kit = "") {
  if (!NAMES.size) {
    for (const [shape, label] of Object.entries(SHAPE_LABEL)) {
      const isKit = shape.includes("_");
      for (const words of [shape, isKit ? `${shape.slice(0, shape.indexOf("_"))}:${simple(shape.slice(shape.indexOf("_") + 1))}` : "",
        isKit ? `${shape.slice(0, shape.indexOf("_"))}:${simple(label)}` : simple(label)]) {
        const known = words.includes(":") ? words : simple(words);
        known && !NAMES.has(known) && NAMES.set(known, shape);
      }
    }
  }
  const wanted = simple(String(name).replace(/\.\d+$/, ""));
  if (kit) {
    const short = wanted.replace(/^(?:amazon|aws|azure|google|cloud)|(?:service|2|services)$/g, "");
    return NAMES.get(`${kit}:${wanted}`) || NAMES.get(`${kit}:${short}`) || "";
  }
  return (SHAPE_LABEL[SAME_NAMES[wanted]] ? SAME_NAMES[wanted] : "") || NAMES.get(wanted) || "";
}

// The tile of a service has the colour of its group; a person may paint it anew like any shape.
export const lookOfShape = shape => (KIT_LOOKS[shape] ? { color: KIT_LOOKS[shape].color } : {});

const SAID = { bpmn_tasks: "bpmn процесс бизнес", bpmn_events: "bpmn процесс бизнес", bpmn_gates: "bpmn процесс бизнес", uml_more: "класс",
  aws: "amazon облако", azure: "microsoft облако", gcp: "google gcp облако", kubernetes: "k8s кубер облако", edge: "облако",
    network: "сеть",
  electric: "схема электрика", floor: "план комната мебель", technology: "логотип программа язык", crm: "продажи", plant: "завод" };

// Shapes whose name, key or kit holds all the words: [{ kit, label, shape, name }], those that begin with the words first.
export function findShapes(query, { limit = 120, kits = null } = {}) {
  const words = String(query || "").toLowerCase().replace(/ё/g, "е").split(/\s+/).filter(Boolean);
  const found = [];
  for (const [kit, { label, shapes, isHidden }] of Object.entries(SHAPE_KITS)) {
    if (isHidden || (kits && !kits.includes(kit))) {
      continue;
    }
    for (const [shape, name] of Object.entries(shapes)) {
      const text = `${name} ${shape.replace(/_/g, " ")} ${label} ${SAID[kit] || ""}`.toLowerCase().replace(/ё/g, "е");
      if (words.every(word => text.includes(word))) {
        const start = name.toLowerCase().replace(/ё/g, "е");
        found.push({ kit, label, shape, name, rank: !words.length ? 0 : start.startsWith(words.join(" ")) ? 0 : start.includes(words[0])
          ? 1 : 2 });
      }
    }
  }
  return found.sort((first, second) => first.rank - second.rank).slice(0, limit).map(({ rank: _, ...entry }) => entry);
}
