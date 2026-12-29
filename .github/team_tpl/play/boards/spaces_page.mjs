// The page #/spaces: my teams and spaces, pinned first, in my own groups and order; doors of teams I may enter; what was deleted.
import { call } from "./api.mjs";
import { element, formDialog, iconButton, openMenu } from "./dom.mjs";
import { dragOrder } from "./drag_order.mjs";
import { icon } from "./icons.mjs";
import { button, day, guarded, iconFace, many } from "./page_parts.mjs";
import { openMake } from "./space_windows.mjs";

export class SpacesPage {
  constructor(root) {
    this.root = root;
    this.stop = new AbortController();
    this.isTrash = false;
  }

  async open() {
    this.body = element("main", { class: "grid spacegrid" });
    this.trashButton = iconButton("trash", "Корзина пространств", () => {
      this.isTrash = !this.isTrash;
      this.trashButton.setAttribute("aria-pressed", String(this.isTrash));
      this.load();
    }, { "data-action": "spaces-trash", "aria-pressed": "false" });
    this.makers = element("div", { class: "actions" });
    this.root.replaceChildren(element("div", { class: "listpage" }, element("header", { class: "listbar" },
      element("a", { class: "tool", href: "#/", title: "Все доски",
      "aria-label": "Все доски" }, icon("back")), element("h1", {}, "Пространства"), element("span", { class: "grow" }), this.trashButton,
        this.makers), this.body));
    dragOrder(this.body, { grip: "[data-grip]", item: "[data-order]", signal: this.stop.signal,
      onDrop: (space, before, target) => this.drop(space, before, target) });
    await this.load();
  }

  close() {
    this.stop.abort();
  }

  async load() {
    const { spaces, me, may_make: mayMake } = await call("spaces", this.isTrash ? { trash: true } : {});
    Object.assign(this, { spaces, me });
    const made = ({ space }) => {
      location.hash = `#/space/${space}`;
    };
    this.makers.replaceChildren(...(mayMake ? [button("Команда", "team-new", guarded(() => openMake({ kind: "team", onDone: made }))),
      element("button", { type: "button", class: "primary", "data-action": "space-new",
        onclick: event => guarded(() => openMake({ onDone: made }))(event.currentTarget) },
        icon("plus", 18), "Пространство")] : []));
    this.show();
  }

  show() {
    if (this.isTrash) {
      this.body.replaceChildren(...(this.spaces.length ? this.spaces.map(space => element("article",
        { class: "card spacecard", "data-space": space.id },
        element("div", { class: "cardface" }, element("b", {}, iconFace(space.icon), space.title), element("span", { class: "muted" },
          `Убрал(а) ${space.trashed_by}, вернуть можно до ${day(space.gone_at)}`)),
            space.level === "manage" ? element("div", { class: "actions" },
          button("Вернуть", "space-return", guarded(async () => {
            await call("space_return", { space: space.id });
            await this.load();
          }, "Возвращено вместе с досками"))) : null)) : [element("div", { class: "state" }, element("h2", {}, "Корзина пуста"))]));
      return;
    }
    const mine = this.spaces.filter(space => space.level);
    const doors = this.spaces.filter(space => space.kind === "team" && !space.is_in && space.privacy !== "hidden");
    const order = (first, second) => second.pinned - first.pinned || first.place - second.place
      || first.title.localeCompare(second.title, "ru");
    const shelves = new Map([["", []]]);
    mine.sort(order).forEach(space => shelves.set(space.shelf, [...(shelves.get(space.shelf) || []), space]));
    const nodes = [...shelves].filter(([, spaces]) => spaces.length).sort(([first], [second]) => (first === "") - (second === "")
      || first.localeCompare(second, "ru"))
      .flatMap(([shelf, spaces]) => [...(shelves.size > 1 ? [element("h2", { class: "folder", "data-shelf": shelf }, icon("folder", 18),
        shelf || "Остальные")] : []),
        ...spaces.map(space => this.card(space))]);
    this.body.replaceChildren(...(nodes.length ? nodes : [element("div", { class: "state" }, element("h2", {}, "Пространств ещё нет"),
      element("p", {}, "Пространство держит доски одной работы вместе: разделы, свои люди, новости, обзор недели."))]),
    ...(doors.length ? [element("h2", { class: "folder" }, "Команды, в которые можно войти"), ...doors.map(space => this.door(space))]
      : []));
  }

  card(space) {
    const numbers = [space.kind === "team" ? "команда" : "", many(space.boards, "доска", "доски", "досок"),
      many(Math.max(1, space.people), "человек", "человека", "человек")];
    const menu = iconButton("more", `Действия: ${space.title}`, () => openMenu(menu, [
      { name: "space-pin", icon: "pin", label: space.pinned ? "Открепить" : "Закрепить сверху",
        run: () => this.mark(space, { pinned: !space.pinned }) },
      { name: "space-shelf", icon: "folder", label: "В группу…", run: () => this.chooseShelf(space) }]), { class: "tool cardmenu" });
    return element("article", { class: "card spacecard", "data-space": space.id, "data-order": space.id },
      element("a", { class: "cardface", href: `#/space/${space.id}` },
      element("b", {}, iconFace(space.icon), space.title), element("span", { class: "muted" }, space.about || " "),
        element("span", { class: "muted" }, numbers.filter(Boolean).join(" · "))),
    element("button", { type: "button", class: "tool grip cardgrip", "data-grip": "", title: "Перетащить",
      "aria-label": `Перетащить: ${space.title}` }, icon("grip")),
    space.pinned ? element("span", { class: "pinned", title: "Закреплено" }, icon("pin", 16)) : null, menu);
  }

  door(space) {
    return element("article", { class: "card spacecard", "data-door": space.id },
      element("div", { class: "cardface" }, element("b", {}, iconFace(space.icon), space.title),
      element("span", { class: "muted" }, space.about || many(space.people, "человек", "человека", "человек"))),
        element("div", { class: "actions" }, space.asked
      ? element("span", { class: "muted" }, "Просьба отправлена") : button(space.privacy === "open" ? "Войти" : "Попроситься",
        "team-join", guarded(async () => {
        const { is_in: isIn } = await call("space_join", { space: space.id });
        isIn ? location.hash = `#/space/${space.id}` : await this.load();
      }))));
  }

  async mark(space, changes) {
    Object.assign(space, changes);
    await guarded(() => call("space_marks", { marks: [{ space: space.id, pinned: space.pinned, place: space.place,
      shelf: space.shelf }] }))();
    this.show();
  }

  chooseShelf(space) {
    const shelves = [...new Set(this.spaces.map(entry => entry.shelf).filter(Boolean))];
    formDialog("Группа на этой странице", [element("p", { class: "muted" }, "Группы видите только вы."),
      element("input", { name: "shelf", value: space.shelf || "", maxlength: 40, list: "shelves",
      "aria-label": "Группа", placeholder: "Работа" }), element("datalist", { id: "shelves" },
        shelves.map(shelf => element("option", { value: shelf })))], "Сохранить",
    ({ shelf }) => this.mark(space, { shelf: shelf.trim() }));
  }

  drop(id, before, target) {
    const moved = this.spaces.find(space => space.id === id);
    const near = this.spaces.find(space => space.id === target.dataset.order);
    const shown = [...this.body.querySelectorAll("[data-order]")].map(node => node.dataset.order).filter(entry => entry !== id);
    shown.splice(before ? shown.indexOf(before) : shown.length, 0, id);
    Object.assign(moved, { shelf: near.shelf, pinned: near.pinned });
    const marks = shown.map((entry, index) => {
      const space = this.spaces.find(known => known.id === entry);
      space.place = index + 1;
      return { space: entry, place: space.place, pinned: space.pinned, shelf: space.shelf };
    });
    guarded(() => call("space_marks", { marks }))();
    this.show();
  }
}
