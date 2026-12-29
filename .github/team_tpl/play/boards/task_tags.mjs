// Labels of a card of a task: words with a colour, the same ones the stickies have, so a filter of the board finds both.
import { element } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { fillColor } from "./shared/colors.mjs";

const COLORS = ["blue", "green", "yellow", "red", "violet", "teal", "orange", "pink"];
const LIMIT = 12;

export function setTag(store, ids, name, { isOff = false } = {}) {
  const words = name.replace(/[|\n]/g, " ").trim().slice(0, 40);
  if (!words) {
    return;
  }
  const known = [...store.objects.values()].flatMap(object => object.tags || []).find(tag => tag.split("|")[0] === words);
  const color = COLORS[[...words].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % COLORS.length];
  store.edit(ids.map(id => store.objects.get(id)).filter(Boolean).map(object => {
    const others = (object.tags || []).filter(tag => tag.split("|")[0] !== words);
    const next = isOff ? others : [...others, known || `${words}|${color}`].slice(0, LIMIT);
    return { id: object.id, set: { tags: next.length ? next : null } };
  }));
}

export function tagPanelFor(screen, object, canEdit, refill) {
  const { store } = screen;
  const known = [...new Set([...store.objects.values()].flatMap(entry => entry.tags || []))].map(tag => tag.split("|")[0]).sort();
  const input = element("input", { type: "text", maxlength: 40, placeholder: "+ метка", "aria-label": "Новая метка", list: "tasktags",
    class: "taginput", onkeydown: event => {
      if (event.key === "Enter") {
        event.preventDefault();
        setTag(store, [object.id], input.value);
        input.blur();
        refill();
      }
    } });
  return [...(object.tags || []).map(tag => {
    const [name, color] = tag.split("|");
    return element("span", { class: "optionchip", style: `--swatch: ${fillColor(color)}` }, name, canEdit ? element("button",
      { type: "button",
      class: "chipclose", "aria-label": `Убрать метку ${name}`, onclick: () => {
        setTag(store, [object.id], name, { isOff: true });
        refill();
      } }, icon("close", 14)) : null);
  }), canEdit ? input : null, canEdit ? element("datalist", { id: "tasktags" }, known.map(name => element("option", { value: name })))
    : null];
}
