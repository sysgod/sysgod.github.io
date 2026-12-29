// Links of other services in a space, beside its boards (catalogue "links-in-spaces").
import { call } from "./api.mjs";
import { element, field, formDialog, iconButton, openMenu } from "./dom.mjs";
import { button, guarded } from "./page_parts.mjs";

export function linksPart(space) {
  const box = element("div", { class: "spacelinks", "data-part": "space-links" });
  const save = async given => show(await call("space_link_save", { space: space.id, ...given }));
  const edit = (link = null) => formDialog(link ? "Изменить ссылку" : "Ссылка в пространстве", [
    field("Адрес", element("input", { name: "url", type: "url", required: true, placeholder: "https://…", value: link?.url || "" })),
    field("Название", element("input", { name: "title", maxlength: 120, value: link?.title || "",
      placeholder: "само возьмётся имя сайта" })),
    field("Заметка", element("input", { name: "note", maxlength: 300, value: link?.note || "" }))], link ? "Сохранить" : "Добавить",
  given => save({ ...given, ...(link ? { link: link.id } : {}) }));

  function show({ links, may_edit: mayEdit }) {
    box.replaceChildren(...links.map(link => element("span", { class: "spacelink", "data-link": link.id },
      element("a", { href: link.url, target: "_blank", rel: "noopener noreferrer", title: link.note || link.url }, link.title),
      mayEdit ? iconButton("more", `Ссылка: ${link.title}`, event => openMenu(event.currentTarget, [
        { name: "link-edit", icon: "edit", label: "Изменить", run: () => edit(link) },
        { name: "link-remove", icon: "trash", label: "Убрать", isBad: true, run: guarded(() => save({ link: link.id, remove: true })) }]),
      { class: "tool small" }) : null)), mayEdit ? button("Ссылка", "space-link-add", () => edit()) : "");
  }
  call("space_links", { space: space.id }).then(show, () => box.remove());
  return box;
}
