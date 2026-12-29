// Text of a scheme in any language we know -> { kind, language, model } for things joined by lines or { kind, language, plan } for the
// others.
import { parseDiagram } from "./diagram.mjs";
import { GraphModel, GRAPH_LIMITS } from "./graph_model.mjs";
import { planCross, planGantt, planGit, planJourney, planKanban, planMind, planPacket, planPie, planQuadrant, planSankey, planSequence,
  planTimeline } from "./mermaid_charts.mjs";
import { parseFlow } from "./mermaid_flow.mjs";
import { parseArchitecture, parseBlocks, parseC4, parseClasses, parseRequirements, parseStates, parseTables } from "./mermaid_kinds.mjs";
import { isPlant, readPlant } from "./plantuml.mjs";
import { isCloud, parseCloud } from "./cloud_files.mjs";
import { isCsvDiagram, parseCsvDiagram } from "./csv_diagram.mjs";
import { isSql, parseSql } from "./sql_tables.mjs";

// The first word of a Mermaid text, its name for a person, its reader.
const KINDS = [
  ["flow", /^(?:graph|flowchart(?:-elk)?)\b/i, "Блок-схема", parseFlow, true], ["state", /^stateDiagram(?:-v2)?\b/i, "Состояния",
    parseStates, true],
  ["class", /^classDiagram(?:-v2)?\b/i, "Классы", parseClasses, true], ["er", /^erDiagram\b/i, "Таблицы (ER)", parseTables, true],
  ["requirement", /^requirementDiagram\b/i, "Требования", parseRequirements, true],
  ["c4", /^C4(?:Context|Container|Component|Dynamic|Deployment)\b/, "C4", parseC4, true],
  ["block", /^block(?:-beta)?\b/i, "Блоки", parseBlocks, true], ["architecture", /^architecture(?:-beta)?\b/i, "Архитектура",
    parseArchitecture, true],
  ["sequence", /^sequenceDiagram\b/i, "Последовательность", planSequence], ["mindmap", /^mindmap\b/i, "Карта мыслей", planMind],
  ["gantt", /^gantt\b/i, "План Ганта", planGantt], ["pie", /^pie\b/i, "Круг", planPie], ["xychart", /^xychart(?:-beta)?\b/i, "График",
    planCross],
  ["kanban", /^kanban\b/i, "Канбан", planKanban], ["journey", /^journey\b/i, "Путь игрока", planJourney],
  ["timeline", /^timeline\b/i, "Лента времени", planTimeline], ["quadrant", /^quadrantChart\b/i, "Четыре квадрата", planQuadrant],
  ["git", /^gitGraph\b/i, "Ветки git", planGit], ["sankey", /^sankey(?:-beta)?\b/i, "Потоки", planSankey],
  ["packet", /^packet(?:-beta)?\b/i, "Пакет", planPacket],
];
const UNKNOWN = /^(?:zenuml|radar(?:-beta)?|treemap(?:-beta)?|venn(?:-beta)?|ishikawa(?:-beta)?)\b/i;
export const LANGUAGES = { mermaid: "Mermaid", plantuml: "PlantUML", arrows: "Стрелки", sql: "SQL", csv: "CSV с правилами",
  cloud: "Облако" };
export const KIND_LABEL = { ...Object.fromEntries(KINDS.map(([kind, , label]) => [kind, label])), component: "Компоненты",
  activity: "Действия",
  json: "JSON", arrows: "Стрелки", sql: "Таблицы SQL", csv: "Таблица CSV", cloud: "Облачная сеть", wbs: "Состав работ" };

// Fences and the front matter become empty rows: the numbers of the other rows stay those of the text.
function openedRows(text) {
  const rows = String(text).replace(/\r/g, "").split("\n");
  const first = rows.findIndex(row => row.trim());
  if (rows[first]?.trim() === "---") {
    const until = rows.findIndex((row, index) => index > first && row.trim() === "---");
    const title = rows.slice(first, until).map(row => row.match(/^\s*title:\s*(.+)$/)?.[1]).find(Boolean) || "";
    return { rows: until < 0 ? rows : rows.map((row, index) => (index <= until ? "" : row)), title };
  }
  return { rows: rows.map(row => (/^\s*(?:```|~~~)\w*\s*$/.test(row) ? "" : row)), title: "" };
}

const headOf = rows => rows.find(row => row.trim() && !row.trim().startsWith("%%"))?.trim() || "";

// "mermaid", "plantuml", "sql" or "" when a text is not a scheme at all.
export function languageOf(text) {
  if (isPlant(text)) {
    return "plantuml";
  }
  const head = headOf(openedRows(text).rows);
  return KINDS.some(([kind, pattern]) => pattern.test(head) && (kind !== "block" || /^block-beta\b|^block\s*$/i.test(head))
    && !/^(?:graph|pie|kanban|timeline|journey|block|packet|architecture|mindmap|gantt)\s+[^:\s]{2}[^:]*\s\S+\s\S/.test(head)) ? "mermaid"
    : isSql(text) ? "sql" : isCsvDiagram(text) ? "csv" : isCloud(text) ? "cloud" : "";
}

function modelOfArrows(text) {
  const parsed = parseDiagram(text);
  const model = new GraphModel("arrows", "arrows");
  model.title = parsed.title;
  model.way = parsed.direction;
  const rows = String(text).split(/\r?\n/);
  const rowOf = words => Math.max(0, rows.findIndex(row => row.toLowerCase().includes(words.toLowerCase())));
  parsed.nodes.forEach(node => model.node(node.key, { text: node.text, shape: node.shape || "rounded" }, rowOf(node.text)));
  parsed.edges.forEach(edge => {
    const [first, second] = [model.nodes.get(edge.from).text, model.nodes.get(edge.to).text];
    const line = rows.findIndex(row => row.toLowerCase().includes(first.toLowerCase()) && row.toLowerCase().includes(second.toLowerCase())
      && (!edge.label || row.includes(edge.label)));
    model.edge(edge.from, edge.to, { label: edge.label, fromEnd: edge.arrow.startsWith("<") ? "arrow" : "none",
      toEnd: ["--", "---"].includes(edge.arrow) ? "none" : "arrow" }, Math.max(0, line));
  });
  return model.settle();
}

export function readScript(text, wanted = "") {
  if (String(text).length > GRAPH_LIMITS.text) {
    throw new Error(`Текст схемы длиннее ${GRAPH_LIMITS.text} букв`);
  }
  if (!String(text).trim()) {
    throw new Error("Текст схемы пуст");
  }
  const language = languageOf(text) || (wanted === "mermaid" || wanted === "plantuml" ? "" : wanted) || "arrows";
  if (language === "plantuml") {
    const read = readPlant(text);
    return checked({ language, kind: (read.model || read.plan).kind, ...read });
  }
  if (language === "csv" || language === "cloud") {
    const model = language === "csv" ? parseCsvDiagram(text) : parseCloud(text);
    return checked({ language, kind: language, model });
  }
  if (language === "sql") {
    return checked({ language, kind: "sql", model: parseSql(text) });
  }
  const { rows, title } = openedRows(text);
  const head = headOf(rows);
  if (language === "arrows") {
    if (UNKNOWN.test(head) || /^@start/i.test(head)) {
      throw new Error(`Вид «${head.split(/\s/)[0]}» пока не читается. Есть: `
        + `${KINDS.map(([kind, , label]) => `${label} (${kind})`).join(", ")}`);
    }
    return checked({ language, kind: "arrows", model: modelOfArrows(text) });
  }
  const [kind, , , read, isModel] = KINDS.find(([, pattern]) => pattern.test(head));
  const found = read(rows.join("\n"));
  found.title = found.title || title;
  return checked({ language, kind, ...(isModel ? { model: found } : { plan: found }) });
}

function checked(read) {
  if (read.model && !read.model.nodes.size && !read.model.groups.size) {
    const [problem] = read.model.problems;
    throw new Error(problem ? `Строка ${problem.line + 1}: ${problem.text}` : "В схеме нет ни одной фигуры");
  }
  return { ...read, problems: (read.model || read.plan).problems, title: (read.model || read.plan).title };
}
