// Small parts shared by the windows of sharing, spaces, the shelf of templates and the administration (spec BD-03 §7-§11).
import { call, hasService } from "./api.mjs";
import { element, toast } from "./dom.mjs";

export function choose(options, value, run, more = {}) {
  const node = element("select", { ...more, onchange: () => run(node.value) }, options.map(([name, label]) =>
    element("option", { value: name }, label)));
  node.value = String(value ?? "");
  return node;
}

export function tick(label, isOn, run, more = {}) {
  const input = element("input", { type: "checkbox", role: "switch", checked: !!isOn, ...more, onchange: () => run(input.checked) });
  return element("label", { class: "check settingrow" }, input, element("span", {}, label));
}

export const button = (label, name, run, more = {}) => element("button", { type: "button", class: "ghost", "data-action": name, ...more,
  onclick: event => run(event.currentTarget) }, label);

// Runs, says what went wrong, and never lets the same button be pressed twice at once.
export const guarded = (run, message = "") => async node => {
  node instanceof HTMLElement && node.toggleAttribute("disabled", true);
  try {
    await run(node);
    message && toast(message);
  } catch (error) {
    toast(error.message, { isBad: true });
  }
  node instanceof HTMLElement && node.toggleAttribute("disabled", false);
};

// The answer to a request for access. A studio may take them on a page of its own: then the way there is one press.
export const sayAsked = ({ text, address = "" }) => toast(text, address ? { action: "Открыть", onAction: () => window.open(address, "_blank",
  "noopener") } : {});

// Folded by default, so a window stays short; what is open stays open when the window is drawn again.
const unfolded = new Set();
export function fold(name, title, ...content) {
  const node = element("details", { "data-fold": name, class: "fold", ontoggle: () => (node.open ? unfolded.add(name)
    : unfolded.delete(name)) },
    element("summary", {}, title), element("div", { class: "stack" }, content.flat()));
  node.open = unfolded.has(name);
  return node;
}

export const table = (heads, rows, more = {}) => element("div", { class: "tablebox" }, element("table", { class: "plaintable", ...more },
  element("thead", {}, element("tr", {}, heads.map(head => element("th", {}, head)))),
  element("tbody", {}, rows.map(cells => element("tr", {}, cells.map(cell => element("td", {}, cell ?? "")))))));

export const day = moment => (moment ? new Date(moment).toLocaleDateString("ru", { day: "numeric", month: "short", year: "numeric" }) : "");

// 1 доска, 2 доски, 5 досок
export function many(count, one, few, lots) {
  const [ten, hundred] = [count % 10, count % 100];
  return `${count} ${ten === 1 && hundred !== 11 ? one : ten > 1 && ten < 5 && (hundred < 12 || hundred > 14) ? few : lots}`;
}

// A table for Excel. A cell that begins like a formula stays words.
export function tableFile(rows) {
  const cell = value => `"${String(value ?? "").replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""')}"`;
  return new Blob([`\ufeff${rows.map(row => row.map(cell).join(";")).join("\r\n")}`], { type: "text/csv" });
}

let known = null;
// [{ id, name }] the people of the studio and, as `group:...`, their groups.
export async function studioPeople({ isFresh = false } = {}) {
  if (!known || isFresh) {
    known = Promise.all([hasService("tracker") ? call("people", {}, { service: "tracker" }).catch(() => ({ people: [] })) : { people: [] },
      call("groups", {}).catch(() => ({ groups: [] }))])
      .then(([{ people }, { groups }]) => ({ people: people.filter(entry => entry.active !== 0 && entry.active !== false)
        .map(({ id, name }) => ({ id, name })), groups: groups.map(({ id, name }) => ({ id, name })) }));
  }
  return known;
}

// «Добавить человека…»: one list with the people and the groups that are not there yet.
export function picker({ people, groups = [] }, taken, run, { label = "Добавить человека", ...more } = {}) {
  const isFree = entry => !taken.includes(entry.id);
  const options = list => list.filter(isFree).map(({ id, name }) => element("option", { value: id }, name));
  const node = element("select", { "aria-label": label, ...more, onchange: () => {
    const chosen = [...people, ...groups].find(entry => entry.id === node.value);
    node.value = "";
    chosen && run(chosen);
  } }, element("option", { value: "" }, `${label}…`), options(people),
  groups.some(isFree) ? element("optgroup", { label: "Группы" }, options(groups)) : null);
  return node;
}

// A chosen file as a picture of 64 px for an icon.
export async function smallPicture(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = element("canvas", { width: 64, height: 64 });
  const side = Math.min(bitmap.width, bitmap.height);
  canvas.getContext("2d").drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 64, 64);
  for (const quality of [0.85, 0.6, 0.3]) {
    const address = canvas.toDataURL("image/webp", quality);
    if (address.length < 6000) {
      return address;
    }
  }
  throw new Error("Картинка слишком пёстрая для значка, возьмите проще");
}

export const iconFace = value => (!value ? null : value.startsWith("data:image/")
  ? element("img", { class: "ownicon", src: value, alt: "" }) : element("span", { class: "ownicon", "aria-hidden": "true" }, value));
