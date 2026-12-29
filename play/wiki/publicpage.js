// A published page for people without a login: only its text, pictures and, when allowed, its nested pages. No menus, names or search.
import { call, setPublicId } from "./api.js";
import { icon, make } from "./dom.js";
import { drawCover } from "./covers.js";
import { createEditor } from "./editor.js";
import { outlineOf } from "./markdown.js";
import { readProps } from "./props.js";
import { drawSign } from "./signview.js";
import { drawInlineMath } from "./widgets.js";

const app = document.getElementById("app");

export async function openPublic(id, number = "") {
  setPublicId(id);
  const page = await call("public_page", { id, ...(number ? { page: number } : {}) });
  document.title = page.title;
  const props = readProps(page.text);
  const context = () => ({ path: page.path, links: {}, images: page.images, people: new Set(), me: "", canEdit: false,
    onMath: drawInlineMath,
    publicLink: target => `#/public/${id}/${target}` });
  const host = { context: context(), canEdit: () => false, outline: () => outlineOf(page.text), crumbs: () => [], children: () => [],
    readItem: async () => null,
    readSynced: async () => ({ nodes: [] }), saveFile: () => {}, runActions: () => {}, boardsPage: "" };
  const editor = createEditor({ text: page.text, path: page.path, context, canEdit: () => false, host, headingTools: () => null,
    copy: text => navigator.clipboard.writeText(text),
    tableOptions: row => ({ path: `public:${id}`, key: row.id, context: context(), canEdit: false, onChange: () => {} }), editRaw: () => {},
    onChange: () => {}, onTyped: () => {},
    onFocus: () => {}, openLink: () => {} });
  app.className = "public";
  const list = (page.pages || []).filter(entry => entry.id !== page.id);
  app.replaceChildren(make("main", { class: `public-page ${props.full_width ? "is-wide" : ""} ${props.small_text ? "is-small" : ""} font-${props.font || "plain"}` },
    props.cover ? drawCover(props, context()) : null, props.icon ? make("span", { class: "page-sign" }, drawSign(props.icon, page.path, { className: "big-sign", images: page.images })) : null, editor.root,
    list.length ? make("nav", { class: "public-pages", "aria-label": "Другие страницы" },
      list.map(entry => make("a", { href: `#/public/${id}/${entry.id}` },
      entry.icon ? drawSign(entry.icon) : icon("page"), make("span", { text: entry.title })))) : null));
}
