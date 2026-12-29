// Which way a paragraph is written (spec WK-06). By itself it goes as its first letter goes; whoever needs the other way sets a mark at the
// start of the words: U+200F or U+200E. It is a sign of Unicode without a look, so any program that opens the file shows the same.
import { openMenu } from "./dom.js";
import { hasWords } from "./blockview.js";

const SIGNS = { rtl: "\u200F", ltr: "\u200E" };
const NAMES = { "": "Само, по первой букве", rtl: "Справа налево", ltr: "Слева направо" };
const directionOf = (editor, row) => Object.keys(SIGNS).find(name => SIGNS[name] === (editor.runsOf(row)[0]?.text || "")[0]) || "";
function turn(editor, row, name) {
  const [first = { text: "", marks: {} }, ...rest] = editor.runsOf(row);
  const words = Object.values(SIGNS).includes(first.text[0]) ? first.text.slice(1) : first.text;
  editor.setRuns(row, [{ ...first, text: `${SIGNS[name] || ""}${words}` }, ...rest], 0);
}

// Adds «Направление письма…» to the menu of a block. extras: what blockextras.js gives.
export function addDirection(extras, { editor, canEdit }) {
  return { ...extras, entries(row, list, anchor) {
    const more = extras.entries(row, list, anchor);
    const rows = list.filter(hasWords);
    if (!canEdit() || !rows.length || !more.list) {
      return more;
    }
    const now = rows.length === 1 ? directionOf(editor, rows[0]) : null;
    const entry = { label: "Направление письма…", icon: "text", role: "direction",
      run: () => openMenu(anchor, Object.entries(NAMES).map(([name, label]) =>
      ({ label, role: `direction-${name || "auto"}`, isActive: now === name, run: () => {
        editor.remember();
        rows.forEach(one => turn(editor, one, name));
      } })),
    { label: "Направление письма" }) };
    return { ...more, list: [...more.list, entry] };
  } };
}
