// The page of one space or team, #/space/<id>: its sections with boards in the order people gave them. It is the list of boards with a
// head.
import { call } from "./api.mjs";
import { element, formDialog, iconButton, openMenu, toast } from "./dom.mjs";
import { dragOrder } from "./drag_order.mjs";
import { icon } from "./icons.mjs";
import { collect } from "./blocks.mjs";
import { BoardList } from "./list.mjs";
import { button, guarded, iconFace, many } from "./page_parts.mjs";
import { linksPart } from "./space_links.mjs";
import { openBlueprint, openDelete, openMerge, openNews, openSpacePeople, openSpaceSettings, overviewPart } from "./space_windows.mjs";

const canWrite = level => ["edit", "content", "manage"].includes(level);

export class SpaceScreen extends BoardList {
  constructor(root, id, given) {
    super(root, given);
    this.where = { space: id };
    this.spaceId = id;
    this.days = 1;
    this.stop = new AbortController();
  }

  async open() {
    this.space = await call("space_read", { space: this.spaceId });
    this.head = element("section", { class: "spacehead" });
    await super.open();
    this.root.querySelector(".listbar h1").textContent = this.space.title;
    this.root.querySelector(".listbar > a.tool").setAttribute("href", "#/spaces");
    this.root.querySelector(".listtools").before(this.head);
    document.title = `${this.space.title} · Доски`;
    this.showHead();
    dragOrder(this.grid, { grip: "[data-grip]", item: ".card[data-order]", into: ".sectionhead", signal: this.stop.signal,
      onDrop: (board, before, target, place) => this.drop(board, before, target, place) });
    dragOrder(this.grid, { grip: "[data-section-grip]", item: ".sectionhead[data-order]", signal: this.stop.signal,
      onDrop: (section, before) => this.orderSections(section, before) });
  }

  close() {
    super.close();
    this.stop.abort();
  }

  async refresh() {
    this.space = await call("space_read", { space: this.spaceId });
    this.showHead();
    await this.load();
  }

  showHead() {
    const { space } = this;
    const isLeader = space.level === "manage";
    const again = guarded(() => this.refresh());
    const more = [
      isLeader && { name: "space-settings", icon: "edit", label: "Название, доступ, правила", run: () => openSpaceSettings(space, () => {
        this.root.querySelector(".listbar h1").textContent = space.title;
        this.showHead();
      }) },
      canWrite(space.level) && { name: "blueprint", icon: "template", label: "Сохранить готовым пространством",
        run: () => openBlueprint(space) },
      isLeader && { name: "space-merge", icon: "group", label: "Соединить с другим", run: guarded(() => openMerge(space, ({ into }) => {
        location.hash = `#/space/${into}`;
      })) },
      isLeader && { name: "space-delete", icon: "trash", label: "Удалить", isBad: true, run: () => openDelete(space, () => {
        toast("Убрано. Вернуть можно 90 дней");
        location.hash = "#/spaces";
      }) }];
    const inside = space.spaces.map(entry => element("a", { class: "chip", href: `#/space/${entry.id}` }, iconFace(entry.icon),
      entry.title));
    this.head.replaceChildren(...[element("div", { class: "spaceline" }, iconFace(space.icon),
      space.parent_title ? element("a", { href: `#/space/${space.parent}` }, space.parent_title) : null,
      space.about ? element("span", { class: "grow" }, space.about) : element("span", { class: "grow" }),
      element("div", { class: "actions" }, button(many(Math.max(1, space.people.length), "человек", "человека", "человек"), "space-people",
        guarded(() => openSpacePeople(space.id, again))), button("Новости", "space-news",
          guarded(() => openNews(space, this.boards, () => this.showHead()))),
      ...collect("spaceParts", { space }), canWrite(space.level) ? button("Раздел", "section-add", () => this.addSection()) : null,
      more.some(Boolean) ? iconButton("more", "Ещё о пространстве", event => openMenu(event.currentTarget, more.filter(Boolean)),
        { "data-action": "space-more" }) : null)),
    inside.length ? element("nav", { class: "spacechips", "aria-label": "Пространства команды" }, inside) : null,
    linksPart(space),
    overviewPart(space, days => {
      this.days = days;
      this.showHead();
    }, this.days)].filter(Boolean));
  }

  // ---------------------------------------------------------------- sections

  async saveSections(sections, message = "") {
    this.space = await call("space_set", { space: this.spaceId, sections });
    message && toast(message);
    this.show();
  }

  addSection() {
    formDialog("Новый раздел", [element("input", { name: "name", required: true, maxlength: 60, "aria-label": "Название раздела",
      placeholder: "Уровни" })], "Добавить",
      ({ name }) => this.saveSections([...this.space.sections, name]));
  }

  orderSections(id, before) {
    const { sections } = this.space;
    const moved = sections.find(section => section.id === id);
    const others = sections.filter(section => section.id !== id);
    const place = before ? others.findIndex(section => section.id === before) : others.length;
    guarded(() => this.saveSections([...others.slice(0, place), moved, ...others.slice(place)]))();
  }

  sectionHead(section, count) {
    const { sections } = this.space;
    const index = sections.indexOf(section);
    const move = step => () => this.orderSections(section.id, (step < 0 ? sections[index - 1] : sections[index + 2])?.id || "");
    const mayChange = canWrite(this.space.level) && section.id;
    const menu = mayChange && iconButton("more", `Раздел: ${section.name}`, () => openMenu(menu, [
      { name: "section-name", icon: "edit", label: "Переименовать", run: () => formDialog("Раздел",
        [element("input", { name: "name", value: section.name, required: true,
        maxlength: 60, "aria-label": "Название раздела" })], "Сохранить",
          ({ name }) => this.saveSections(sections.map(entry => (entry === section ? { ...entry, name } : entry)))) },
      index > 0 && { name: "section-up", icon: "up", label: "Выше", run: move(-1) },
      index < sections.length - 1 && { name: "section-down", icon: "down", label: "Ниже", run: move(1) },
      { name: "section-remove", icon: "trash", label: "Убрать раздел, доски останутся", isBad: true,
        run: guarded(() => this.saveSections(sections.filter(entry => entry !== section))) }]),
    { class: "tool small" });
    return element("div", { class: "folder sectionhead", "data-section": section.id, ...(section.id ? { "data-order": section.id } : {}) },
      mayChange ? element("button", { type: "button", class: "tool small grip", "data-section-grip": "", title: "Перетащить раздел",
        "aria-label": "Перетащить раздел" }, icon("grip")) : null,
      element("h2", {}, section.name), element("span", { class: "muted" }, String(count)), menu);
  }

  // ---------------------------------------------------------------- boards

  show() {
    if (this.filter.trash || this.filter.query || !this.boards.length) {
      super.show();
      return;
    }
    super.show();
    const { sections } = this.space;
    const known = new Set(sections.map(section => section.id));
    const order = (first, second) => second.pinned - first.pinned || first.place - second.place;
    const inSection = id => this.boards.filter(board => (known.has(board.section) ? board.section : "") === id).sort(order);
    const loose = inSection("");
    const parts = [...(loose.length || !sections.length ? [[{ id: "", name: sections.length ? "Без раздела" : "Доски" }, loose]] : []),
      ...sections.map(section => [section, inSection(section.id)])];
    this.projects.hidden = true;
    this.grid.replaceChildren(...parts.flatMap(([section, boards]) => [this.sectionHead(section, boards.length),
      ...boards.map(board => this.card(board))]));
  }

  card(board) {
    const card = super.card(board);
    if (this.filter.trash || !["edit", "manage"].includes(board.level)) {
      return card;
    }
    card.dataset.order = board.id;
    card.append(element("button", { type: "button", class: "tool grip cardgrip", "data-grip": "", title: "Перетащить",
      "aria-label": `Перетащить: ${board.title}` }, icon("grip")));
    board.pinned && card.append(element("span", { class: "pinned", title: "Закреплена" }, icon("pin", 16)));
    return card;
  }

  menuOf(board) {
    if (this.filter.trash) {
      return super.menuOf(board);
    }
    const { sections } = this.space;
    const place = (given, message) => guarded(async () => {
      await call("space_place", { board: board.id, ...given });
      await this.load();
    }, message);
    const mayMove = ["edit", "manage"].includes(board.level);
    return [mayMove && { name: "pin", icon: "pin", label: board.pinned ? "Открепить" : "Закрепить сверху",
      run: place({ pinned: !board.pinned }, "") },
      ...(mayMove && sections.length ? [{ name: "to-section", icon: "folder", label: "В раздел…",
        run: () => openMenu(this.grid.querySelector(`[data-board=${board.id}] .cardmenu`),
        [{ id: "", name: "Без раздела" }, ...sections].map(section => ({ name: `section_${section.id}`,
          icon: section.id === board.section ? "check" : "folder", label: section.name,
          run: place({ section: section.id }, "") }))) }] : []), ...super.menuOf(board)];
  }

  drop(board, before, target, place) {
    const isHead = place === "into";
    const own = isHead ? target.dataset.section : this.boards.find(entry => entry.id === target.dataset.board)?.section || "";
    // The next card may already stand in the next section: then this one goes to the end of its own.
    const next = this.boards.find(entry => entry.id === before);
    const first = isHead ? this.boards.filter(entry => entry.section === own
      && entry.id !== board).sort((one, other) => one.place - other.place)[0] : null;
    guarded(async () => {
      await call("space_place", { board, section: own, before: isHead ? first?.id || "" : next?.section === own ? before : "" });
      await this.load();
    })();
  }

  openNew() {
    super.openNew({ space: this.spaceId });
  }
}
