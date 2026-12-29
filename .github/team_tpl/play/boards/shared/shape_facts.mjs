// Facts of a thing: pairs "name and value" that are seen when the pointer rests on it. They lie in cells: cell.m1a2.name, cell.m1a2.value.
import { cellField, cellsOf, newKey } from "./cells.mjs";

export const FACTS = { most: 60, name: 80, value: 500 };
export const FACT_TYPES = ["shape", "sticky", "entity", "picture", "text", "frame", "connector", "diagram", "pool"];

const isFactKey = key => /^m[a-z0-9]+$/.test(key);

export function factsOf(object) {
  return [...cellsOf(object)].filter(([key, cell]) => isFactKey(key) && typeof cell.name === "string")
    .map(([key, cell]) => ({ key, name: cell.name,
    value: String(cell.value ?? "") })).sort((first, second) => first.name.localeCompare(second.name, "ru") || (first.key < second.key
      ? -1 : 1));
}

export const factSet = (key, name, value) => ({ [cellField(key, "name")]: String(name).trim().slice(0, FACTS.name),
  [cellField(key, "value")]: String(value ?? "")
  .slice(0, FACTS.value) });
export const factGone = key => ({ [cellField(key, "name")]: null, [cellField(key, "value")]: null });
export const newFactKey = () => newKey("m");

// { region: "eu", team: "art" } -> fields. The keys come from the order, so the same text gives the same fields.
export function factsFields(facts) {
  return Object.assign({}, ...Object.entries(facts || {}).filter(([name]) => name.trim()).slice(0, FACTS.most).map(([name, value], index) =>
    factSet(`m${(index + 1).toString(36)}`, name, typeof value === "object" ? JSON.stringify(value) : value)));
}
