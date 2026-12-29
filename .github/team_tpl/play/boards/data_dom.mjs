// Small nodes of the windows about data: a colour, a value in words, a line of a form.
import { fillColor } from "./shared/colors.mjs";
import { readSet, textOfValue, valueOf } from "./shared/records.mjs";
import { element } from "./dom.mjs";

export const swatchOf = color => element("i", { class: "swatchdot", style: `--swatch: ${fillColor(color || "gray")}` });

// A value as the person sees it in a window: options with their colours, the rest in words.
export function valueNodes(record, field, set, byId) {
  const value = valueOf(record, field, set);
  if (field.kind === "select" || field.kind === "multi") {
    const { optionByKey } = readSet(set);
    return [].concat(value || []).map(key => element("span", { class: "optionchip",
      style: `--swatch: ${fillColor(optionByKey.get(key)?.color
      || "gray")}` }, String(optionByKey.get(key)?.title ?? "")));
  }
  const words = textOfValue(value, field, set, byId);
  return words ? [element("span", { class: value?.problem ? "problem" : "" }, words)] : [];
}

export const formLine = (label, control, more = {}) => element("div", { class: "dataline", ...more }, element("span",
  { class: "datalabel" },
  label), element("div", { class: "datavalue" }, control));

export function chooser(label, entries, value, onchange, more = {}) {
  return element("select", { "aria-label": label, onchange: event => onchange(event.target.value), ...more },
    entries.map(([key, title]) => element("option", { value: key, selected: key === value }, title)));
}
