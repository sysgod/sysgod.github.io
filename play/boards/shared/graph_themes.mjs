// How a scheme looks: ready themes and own ones. A theme = { label, node, shapes: { diamond: {...} }, edge, group }, each part is a set of
// usual fields of an object, so what a theme paints is what a hand could paint too.
import { cleanFields } from "./fields.mjs";

const SHARES = { diamond: { color: "yellow" }, ellipse: { color: "green" }, cylinder: { color: "blue" }, note: { color: "yellow" } };

export const GRAPH_THEMES = {
  usual: { label: "Обычная", node: { color: "white" }, shapes: SHARES, edge: {}, group: {} },
  ocean: { label: "Океан", node: { color: "#d0ebff", strokeColor: "#1971c2", textColor: "#0b3d66" },
    shapes: { diamond: { color: "#99e9f2" },
    cylinder: { color: "#a5d8ff" }, note: { color: "#e7f5ff" } }, edge: { color: "#1971c2" }, group: { color: "#e7f5ff" } },
  forest: { label: "Лес", node: { color: "#d3f9d8", strokeColor: "#2b8a3e", textColor: "#1b4332" }, shapes: { diamond: { color: "#fff3bf" },
    cylinder: { color: "#b2f2bb" }, note: { color: "#f4fce3" } }, edge: { color: "#2b8a3e" }, group: { color: "#ebfbee" } },
  sunset: { label: "Закат", node: { color: "#ffe8cc", strokeColor: "#d9480f", textColor: "#5c2b0b" },
    shapes: { diamond: { color: "#ffc9c9" },
    cylinder: { color: "#ffd8a8" }, note: { color: "#fff4e6" } }, edge: { color: "#d9480f" }, group: { color: "#fff4e6" } },
  plain: { label: "Чертёж", node: { color: "#ffffff", strokeColor: "#1f2329", textColor: "#1f2329", lineWidth: 1 }, shapes: {},
    edge: { color: "#1f2329", lineWidth: 2 }, group: { color: "#ffffff", strokeColor: "#1f2329" } },
  night: { label: "Ночь", node: { color: "#343a40", strokeColor: "#ced4da", textColor: "#ffffff" }, shapes: { diamond: { color: "#5f3dc4" },
    cylinder: { color: "#1864ab" }, note: { color: "#495057" } }, edge: { color: "#868e96" }, group: { color: "#212529" } },
  sketch: { label: "От руки", node: { color: "#fffdf5", strokeColor: "#495057", textColor: "#343a40", font: "hand", lineWidth: 3 },
      shapes: {
    diamond: { color: "#fff3bf" } }, edge: { color: "#495057" }, group: { color: "#fffdf5", stroke: "dash" } },
};
const NODE_LOOK = ["color", "strokeColor", "textColor", "font", "lineWidth", "stroke", "bold", "italic", "textSize"];
const EDGE_LOOK = ["color", "lineWidth", "stroke", "style", "textSize"];
const picked = (from, names) => cleanFields(Object.fromEntries(names.filter(name => from?.[name] !== undefined && from[name] !== null)
  .map(name => [name, from[name]])));

// A foreign theme keeps only the fields of a look, each checked by its own rule.
export function cleanTheme(given) {
  const theme = given && typeof given === "object" ? given : {};
  return { label: String(theme.label || "Своя тема").slice(0, 60), node: picked(theme.node, NODE_LOOK), edge: picked(theme.edge, EDGE_LOOK),
    group: picked(theme.group, NODE_LOOK), shapes: Object.fromEntries(Object.entries(theme.shapes || {}).slice(0, 40)
      .filter(([shape]) => /^\w{1,40}$/.test(shape)).map(([shape, look]) => [shape, picked(look, NODE_LOOK)])) };
}

// The own theme out of what a person has painted: a thing, a line and a group taken as samples.
export const themeFrom = (label, { node, edge, group }) => cleanTheme({ label, node, edge, group, shapes: {} });

// The field `theme` of a scheme: the name of a ready theme or an own one as JSON, so the scheme looks the same for everybody.
export function themeOf(diagram) {
  const { theme = "" } = diagram;
  if (theme.startsWith("{")) {
    try {
      return cleanTheme(JSON.parse(theme));
    } catch {
      return GRAPH_THEMES.usual;
    }
  }
  return Object.hasOwn(GRAPH_THEMES, theme) ? GRAPH_THEMES[theme] : GRAPH_THEMES.usual;
}
