// A text that is only read: a page of the trash, a template before it is taken, a page through the eyes of another person.
import { createEditor } from "./editor.js";
import { outlineOf } from "./markdown.js";
import { drawInlineMath } from "./widgets.js";
import { copyText, go, state } from "./state.js";

export function drawReader(text, path, more = {}) {
  const context = () => ({ path, links: {}, images: {}, people: new Set(state.people.map(person => person.name.toLowerCase())), me: "", canEdit: false, onMath: drawInlineMath, ...more });
  const host = { context: context(), canEdit: () => false, outline: () => outlineOf(text), crumbs: () => [], children: () => [], readItem: async () => null,
    readSynced: async () => ({ nodes: [] }), saveFile: () => {}, runActions: () => {}, boardsPage: "" };
  return createEditor({ text, path, context, canEdit: () => false, host, headingTools: () => null, copy: words => copyText(words, "Скопировано"),
    tableOptions: row => ({ path: `read:${path}`, key: row.id, context: context(), canEdit: false, onChange: () => {} }), editRaw: () => {}, onChange: () => {}, onTyped: () => {},
    onFocus: () => {}, openLink: address => (address.startsWith("#") ? go(address) : open(address, "_blank", "noopener")) });
}
