// BPMN 2.0 XML: what of a board goes into the file, a check with reasons before that, and reading such a file. Pools are participants,
// lanes are lanes of a process, a line between two pools is a message, a line to data or a note is an association.
import { FILE_LIMITS, keptOf, pointsOfLine, readKept } from "./foreign_pages.mjs";
import { cellsOf } from "./cells.mjs";
import { lanesOf, layoutPool } from "./widget_pool.mjs";
import { allNodes, escapeText, nodeOf, nodesOf, parseXml, wordsOf } from "./xml.mjs";

const DEFINITION = { message: "messageEventDefinition", timer: "timerEventDefinition", condition: "conditionalEventDefinition",
  signal: "signalEventDefinition",
  error: "errorEventDefinition", escalation: "escalationEventDefinition", compensation: "compensateEventDefinition",
    link: "linkEventDefinition",
  cancel: "cancelEventDefinition", terminate: "terminateEventDefinition" };
const TASKS = { bpmn_task: "task", rectangle: "task", rounded: "task", task_user: "userTask", task_service: "serviceTask",
  bpmn_send: "sendTask", bpmn_receive: "receiveTask",
  bpmn_manual: "manualTask", bpmn_rule: "businessRuleTask", bpmn_script: "scriptTask", bpmn_call: "callActivity",
    bpmn_subprocess: "subProcess", subprocess: "subProcess",
  bpmn_event_subprocess: "subProcess", bpmn_transaction: "transaction", bpmn_adhoc: "adHocSubProcess", bpmn_loop: "task",
    bpmn_parallel: "task", bpmn_sequential: "task",
  bpmn_compensation: "task" };
const GATES = { gateway_one: "exclusiveGateway", gateway_all: "parallelGateway", gateway_any: "inclusiveGateway",
  bpmn_gate: "exclusiveGateway", diamond: "exclusiveGateway",
  bpmn_gate_event: "eventBasedGateway", bpmn_gate_event_start: "eventBasedGateway", bpmn_gate_event_all: "eventBasedGateway",
    bpmn_gate_complex: "complexGateway" };
const DATA = { bpmn_data: "dataObjectReference", bpmn_data_list: "dataObjectReference", bpmn_data_in: "dataObjectReference",
  bpmn_data_out: "dataObjectReference",
  document: "dataObjectReference", bpmn_store: "dataStoreReference", cylinder: "dataStoreReference", bpmn_note: "textAnnotation",
    note: "textAnnotation", bpmn_group: "group" };

// { tag, inner, kind: event | task | gate | data, place: start | middle | end } or null.
function elementOf(object) {
  if (object.type === "sticky" || object.type === "text") {
    return { tag: "textAnnotation", kind: "data" };
  }
  const { shape = "" } = object;
  if (object.type !== "shape") {
    return null;
  }
  if (TASKS[shape]) {
    const repeat = { bpmn_loop: "<standardLoopCharacteristics/>", bpmn_parallel: "<multiInstanceLoopCharacteristics/>",
      bpmn_sequential: "<multiInstanceLoopCharacteristics isSequential=\"true\"/>" }[shape] || "";
    return { tag: TASKS[shape], kind: "task", inner: repeat, more: shape === "bpmn_event_subprocess" ? " triggeredByEvent=\"true\""
      : shape === "bpmn_compensation"
      ? " isForCompensation=\"true\"" : "" };
  }
  if (GATES[shape]) {
    return { tag: GATES[shape], kind: "gate", more: shape === "bpmn_gate_event_start" ? " instantiate=\"true\""
      : shape === "bpmn_gate_event_all"
      ? " instantiate=\"true\" eventGatewayType=\"Parallel\"" : "" };
  }
  if (DATA[shape]) {
    return { tag: DATA[shape], kind: "data" };
  }
  const plain = { event_start: ["start"], event_middle: ["catch"], event_end: ["end"], event_message: ["catch", "message"],
    event_timer: ["catch", "timer"],
    ellipse: ["start"], pill: ["start"] }[shape];
  const [, place, what] = shape.match(/^bpmn_(start|catch|throw|soft|end)_(\w+)$/) || [];
  const [where, sign] = plain || [place, what];
  if (!where) {
    return null;
  }
  const many = { many: ["message", "signal"], all: ["message", "signal"] }[sign] || (sign ? [sign] : []);
  const signs = many.filter(name => DEFINITION[name]).map(name => `<${DEFINITION[name]}/>`).join("");
  const isSoft = where === "soft";
  return { tag: { start: "startEvent", end: "endEvent", throw: "intermediateThrowEvent" }[where] || "intermediateCatchEvent",
    kind: "event", isSoft,
    place: { start: "start", end: "end" }[where] || "middle", inner: signs, more: sign === "all" ? " parallelMultiple=\"true\"" : "" };
}

const nameOf = object => (object.text || "").replace(/\n/g, " ");

// Where a start or an end is meant by an ordinary oval depends on its lines.
function settledElement(object, element, incoming, outgoing) {
  if (element && ["ellipse", "pill"].includes(object.shape) && incoming && !outgoing) {
    return { ...element, tag: "endEvent", place: "end" };
  }
  return element;
}

function laneAt(pool, object) {
  const middle = [object.x + object.width / 2, object.y + object.height / 2];
  const { rows = [] } = layoutPool(pool);
  const under = rows.filter(row => row.key && middle[0] >= row.x && middle[0] <= row.x + row.width && middle[1] >= row.y
    && middle[1] <= row.y + row.height);
  return under.sort((first, second) => first.width * first.height - second.width * second.height)[0]?.key || "";
}

// What goes into the file and what is wrong: { things, lines, pools, problems: [{ id, text, isBad }] }. isBad = another program refuses it.
export function checkBpmn(objects, all) {
  const problems = [];
  const list = [...objects];
  const connectors = list.filter(object => object.type === "connector");
  const pools = list.filter(object => object.type === "pool");
  const things = new Map();
  const say = (object, text, isBad = false) => problems.push({ id: object.id, text, isBad });
  for (const object of list) {
    if (["connector", "pool", "frame", "diagram", "comment", "reply"].includes(object.type)) {
      continue;
    }
    const [incoming, outgoing] = ["toId", "fromId"].map(field => connectors.filter(line => line[field] === object.id).length);
    const element = settledElement(object, elementOf(object), incoming, outgoing);
    if (!element) {
      say(object, `«${nameOf(object) || object.type}» не войдёт: такого в BPMN нет`);
      continue;
    }
    const pool = pools.find(entry => object.frame === entry.id) || pools.find(entry => object.x + object.width / 2 >= entry.x && object.x
      + object.width / 2
      <= entry.x + entry.width && object.y + object.height / 2 >= entry.y && object.y + object.height / 2 <= entry.y + entry.height);
    things.set(object.id, { object, element, pool: pool?.id || "", lane: pool ? laneAt(pool, object) : "" });
    if (element.kind !== "data" && !nameOf(object) && element.kind === "task") {
      say(object, "Задача без названия");
    }
    if (element.place === "start" && incoming) {
      say(object, `В начало «${nameOf(object) || "без названия"}» входит связь: в начало входить нельзя`, true);
    }
    if (element.place === "end" && outgoing) {
      say(object, `Из конца «${nameOf(object) || "без названия"}» выходит связь: из конца выходить нельзя`, true);
    }
    if (["task", "gate"].includes(element.kind) && !incoming && !outgoing) {
      say(object, `«${nameOf(object) || "Шлюз"}» ни с чем не связан`);
    }
    if (element.kind === "gate" && incoming + outgoing === 2 && incoming === 1) {
      say(object, `У шлюза «${nameOf(object) || "без названия"}» один вход и один выход: выбирать не из чего`);
    }
  }
  const lines = [];
  for (const line of connectors) {
    const [from, to] = [things.get(line.fromId), things.get(line.toId)];
    const [first, second] = [line.fromId, line.toId].map(id => pools.find(pool => pool.id === id));
    if ((!from && !first) || (!to && !second)) {
      say(line, `Связь «${line.text || "без подписи"}» не войдёт: у неё нет обоих концов в схеме`);
      continue;
    }
    const isData = from?.element.kind === "data" || to?.element.kind === "data";
    const isMessage = !isData && (first || second || from.pool !== to.pool);
    lines.push({ line, tag: isData ? "association" : isMessage ? "messageFlow" : "sequenceFlow", pool: from?.pool || to?.pool || "" });
    if (isMessage && !first && !second && (!from.pool || !to.pool)) {
      say(line, "Связь выходит из бассейна наружу: оба конца должны лежать в бассейнах", true);
    }
  }
  const flow = [...things.values()].filter(({ element }) => element.kind !== "data");
  if (!flow.length) {
    problems.push({ id: "", text: "Нет ни одной задачи, события или шлюза BPMN", isBad: true });
  } else if (!flow.some(({ element }) => element.place === "start")) {
    problems.push({ id: "", text: "Нет начала процесса" });
  }
  if (flow.length && !flow.some(({ element }) => element.place === "end")) {
    problems.push({ id: "", text: "Нет конца процесса" });
  }
  return { things, lines, pools, problems, all };
}

const safeId = id => `id_${String(id).replace(/[^\w.-]/g, "_")}`;
const show = value => String(Math.round(value * 100) / 100);
const NOTE = "xmlns:studio=\"https://sysgod.github.io/play/boards/bpmn\"";

export function writeBpmn(objects, all, { title = "Процесс" } = {}) {
  const checked = checkBpmn(objects, all);
  const { things, lines, pools } = checked;
  const kept = object => `<extensionElements><studio:kept value="${escapeText(keptOf(object))}"/></extensionElements>`;
  const processes = ["", ...pools.map(pool => pool.id)].map(poolId => {
    const pool = pools.find(entry => entry.id === poolId);
    const own = [...things.values()].filter(thing => thing.pool === poolId);
    const flows = lines.filter(line => line.pool === poolId && line.tag !== "messageFlow");
    if (!own.length && !pool) {
      return "";
    }
    const laneSet = list => (list.length ? `<laneSet>${list.map(lane => `<lane id="${safeId(`${poolId}.${lane.key}`)}" name="${
      escapeText(cellsOf(pool).get(lane.key)?.text || "")}">${
      own.filter(thing => thing.lane === lane.key && thing.element.kind !== "data").map(({ object }) =>
      `<flowNodeRef>${safeId(object.id)}</flowNodeRef>`).join("")}${
      lane.lanes.length ? laneSet(lane.lanes).replace(/laneSet>/g, "childLaneSet>") : ""}</lane>`)
      .join("")}</laneSet>` : "");
    const parts = own.map(({ object, element }) => {
      const id = safeId(object.id);
      if (element.tag === "textAnnotation") {
        return { isLate: true, xml: `<textAnnotation id="${id}">${kept(object)}<text>${escapeText(object.text || "")}</text>`
          + `</textAnnotation>` };
      }
      if (element.tag === "group") {
        return { isLate: true, xml: `<group id="${id}">${kept(object)}</group>` };
      }
      const [incoming, outgoing] = [["incoming", "toId"], ["outgoing", "fromId"]].map(([tag, field]) =>
        flows.filter(entry => entry.tag === "sequenceFlow"
        && entry.line[field] === object.id).map(entry => `<${tag}>${safeId(entry.line.id)}</${tag}>`).join(""));
      return { xml: `<${element.tag} id="${id}" name="${escapeText(object.text || "")}"${element.more || ""}>${kept(object)}`
          + `${element.kind === "data" ? "" : incoming + outgoing}${
        element.inner || ""}</${element.tag}>` };
    });
    const arrows = flows.map(({ line, tag }) =>
        ({ isLate: tag === "association", xml: `<${tag} id="${safeId(line.id)}"${tag === "sequenceFlow" ? ` name="${
      escapeText(line.text || "")}"` : ""} sourceRef="${safeId(line.fromId)}" targetRef="${safeId(line.toId)}">${kept(line)}</${tag}>` }));
    return `<process id="process_${poolId || "main"}" isExecutable="false">${pool ? laneSet(lanesOf(pool)) : ""}${[...parts, ...arrows]
      .sort((first, second) => (first.isLate ? 1 : 0) - (second.isLate ? 1 : 0)).map(part => part.xml).join("")}</process>`;
  }).join("");
  const messages = lines.filter(line => line.tag === "messageFlow");
  const talks = pools.length ? `<collaboration id="collaboration">`
    + `${pools.map(pool => `<participant id="${safeId(pool.id)}" name="${escapeText(pool.text || "")}" `
    + `processRef="process_${pool.id}">${kept(pool)}</participant>`).join("")}${messages.map(({ line }) => `<messageFlow id="`
        + `${safeId(line.id)}" name="${
    escapeText(line.text || "")}" sourceRef="${safeId(line.fromId)}" targetRef="${safeId(line.toId)}">${
    kept(line)}</messageFlow>`).join("")}</collaboration>` : "";
  const bounds = object => `<dc:Bounds x="${show(object.x)}" y="${show(object.y)}" width="${show(object.width)}" height="`
    + `${show(object.height)}"/>`;
  const lanes = pools.flatMap(pool => (layoutPool(pool).rows || []).filter(row => row.key)
    .map(row => `<bpmndi:BPMNShape id="shape_${safeId(`${pool.id}.${row.key}`)}" `
    + `bpmnElement="${safeId(`${pool.id}.${row.key}`)}" isHorizontal="${pool.direction !== "down"}">${bounds(row)}</bpmndi:BPMNShape>`));
  const pictures = [...pools, ...[...things.values()].map(thing => thing.object)].map(object =>
      `<bpmndi:BPMNShape id="shape_${safeId(object.id)}" bpmnElement="${
    safeId(object.id)}"${object.type === "pool" ? ` isHorizontal="${object.direction !== "down"}"` : ""}>${
    bounds(object)}</bpmndi:BPMNShape>`);
  const wayOf = line => pointsOfLine(line, all).map(point => `<di:waypoint x="${show(point[0])}" y="${show(point[1])}"/>`).join("");
  const edges = lines.map(({ line }) => `<bpmndi:BPMNEdge id="edge_${safeId(line.id)}" bpmnElement="${safeId(line.id)}">${wayOf(line)}`
    + "</bpmndi:BPMNEdge>");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" `
    + "xmlns:bpmndi=\"http://www.omg.org/spec/BPMN/20100524/DI\" xmlns:dc=\"http://www.omg.org/spec/DD/20100524/DC\" "
    + `xmlns:di="http://www.omg.org/spec/DD/20100524/DI" ${NOTE} id="definitions" name="${escapeText(title)}" `
      + `targetNamespace="https://sysgod.github.io/play/boards">`
    + `${talks}${processes}<bpmndi:BPMNDiagram id="diagram"><bpmndi:BPMNPlane id="plane" bpmnElement="`
      + `${pools.length ? "collaboration" : "process_main"}">`
    + `${pictures.join("")}${lanes.join("")}${edges.join("")}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></definitions>`;
  return { xml, problems: checked.problems, counts: { things: things.size, lines: lines.length, pools: pools.length } };
}

// ---------------------------------------------------------------- in

const swap = given => Object.fromEntries(Object.entries(given).map(([ours, theirs]) => [theirs, ours]).reverse());
const TASK_SHAPE = { ...swap(TASKS), task: "bpmn_task", subProcess: "bpmn_subprocess" };
const GATE_SHAPE = { ...swap(GATES), exclusiveGateway: "gateway_one", eventBasedGateway: "bpmn_gate_event" };
const DATA_SHAPE = { dataObjectReference: "bpmn_data", dataObject: "", dataStoreReference: "bpmn_store", textAnnotation: "bpmn_note",
  group: "bpmn_group" };
const SIGN = Object.fromEntries(Object.entries(DEFINITION).map(([name, tag]) => [tag, name]));

function eventShape(node) {
  const signs = node.children.filter(child => SIGN[child.name]).map(child => SIGN[child.name]);
  const sign = signs.length > 1 ? (node.attributes.parallelMultiple === "true" ? "all" : "many") : signs[0];
  const place = { startEvent: "start", endEvent: "end", intermediateThrowEvent: "throw" }[node.name] || "catch";
  return !sign ? { start: "event_start", end: "event_end" }[place] || "event_middle" : `bpmn_${place}_${sign}`;
}

const placeLine = [["sequenceFlow", "arrow"], ["messageFlow", "arrow"], ["association", "none"], ["dataInputAssociation", "arrow"],
  ["dataOutputAssociation", "arrow"]];

export const isBpmn = text => /<(?:\w+:)?definitions\b[^>]*BPMN/i.test(String(text).slice(0, 4000));

export function readBpmn(text) {
  if (String(text).length > FILE_LIMITS.letters) {
    throw new Error("Файл BPMN слишком большой");
  }
  const root = nodeOf(parseXml(String(text)), "definitions");
  if (!root) {
    throw new Error("Это не файл BPMN 2.0");
  }
  const boxes = new Map(allNodes(root, "BPMNShape").map(node => [node.attributes.bpmnElement, nodeOf(node, "Bounds")?.attributes]));
  const ways = new Map(allNodes(root, "BPMNEdge").map(node => [node.attributes.bpmnElement, nodesOf(node, "waypoint")
    .map(point => [Number(point.attributes.x),
    Number(point.attributes.y)])]));
  const page = { title: root.attributes.name || "Процесс", nodes: [], edges: [] };
  let count = 0;
  const keptIn = node => readKept(nodeOf(node, "extensionElements", "kept")?.attributes.value);
  const put = (node, fields) => {
    const box = boxes.get(node.attributes.id);
    count += 1;
    page.nodes.push({ key: node.attributes.id, x: box ? Number(box.x) : (count % 8) * 200, y: box ? Number(box.y) : 1000
      + Math.floor(count / 8) * 140,
      width: box ? Number(box.width) : 120, height: box ? Number(box.height) : 80, text: node.attributes.name || "", kept: keptIn(node),
        ...fields });
  };
  const processOf = new Map(allNodes(root, "participant").map(node => [node.attributes.processRef, node]));
  for (const node of processOf.values()) {
    const process = nodesOf(root, "process").find(entry => entry.attributes.id === node.attributes.processRef);
    const read = (set, depth) => nodesOf(set, "lane")
      .map(lane => ({ text: lane.attributes.name || "", lanes: depth < 4 ? read(nodeOf(lane, "childLaneSet"), depth + 1) : [] }));
    put(node, { pool: { lanes: read(nodeOf(process, "laneSet"), 1), direction: "right" } });
  }
  const visit = (holder, owner) => {
    for (const node of holder.children.filter(child => child.name)) {
      const parent = owner ? { parent: owner } : {};
      if (TASK_SHAPE[node.name]) {
        put(node, { shape: TASK_SHAPE[node.name], ...parent });
        visit(node, owner);
      } else if (GATE_SHAPE[node.name]) {
        put(node, { shape: GATE_SHAPE[node.name], ...parent });
      } else if (/Event$/.test(node.name)) {
        put(node, { shape: eventShape(node), ...parent });
      } else if (DATA_SHAPE[node.name]) {
        put(node, { shape: DATA_SHAPE[node.name], ...parent, text: node.attributes.name || wordsOf(nodeOf(node, "text")) });
      }
    }
  };
  nodesOf(root, "process").forEach(process => visit(process, processOf.get(process.attributes.id)?.attributes.id || ""));
  const known = new Set(page.nodes.map(node => node.key));
  for (const [tag, end] of placeLine) {
    for (const node of allNodes(root, tag)) {
      const [from, to] = [node.attributes.sourceRef, node.attributes.targetRef];
      page.edges.push({ key: node.attributes.id, from: known.has(from) ? from : "", to: known.has(to) ? to : "",
        points: ways.get(node.attributes.id) || [],
        text: node.attributes.name || "", toEnd: end, stroke: tag === "sequenceFlow" ? undefined : "dash", kept: keptIn(node) });
    }
  }
  // Our own names come back, so what stood in a frame of the board finds it again.
  const plainId = key => String(key).replace(/^id_/, "");
  page.nodes.forEach(node => {
    node.key = plainId(node.key);
    node.parent = node.parent && plainId(node.parent);
  });
  page.edges.forEach(edge => {
    [edge.key, edge.from, edge.to] = [plainId(edge.key), edge.from && plainId(edge.from), edge.to && plainId(edge.to)];
  });
  return [page];
}
