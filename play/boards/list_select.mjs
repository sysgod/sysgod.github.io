// Many boards at once: ticks on the cards and a bar below (spec BD-03 §8b). A long list goes in parts of fifty, the bar says how far it is,
// and whatever could not be done comes back by name with the reason.
import { call } from "./api.mjs";
import { confirmDialog, element, iconButton, openDialog, openMenu, saveFile, toast } from "./dom.mjs";
import { openMove, STATES } from "./board_windows.mjs";
import { closedWords } from "./closed_ticks.mjs";
import { button, choose, guarded, many, studioPeople } from "./page_parts.mjs";
import { zip } from "./shared/zip.mjs";

const AT_ONCE = 50;
const count = number => many(number, "доска", "доски", "досок");

export class Selection {
  constructor(list) {
    this.list = list;
    this.chosen = new Set();
    this.isOn = false;
    this.bar = element("div", { class: "selectbar", role: "toolbar", "aria-label": "Выбранные доски", hidden: true });
  }

  turn(isOn) {
    this.isOn = isOn;
    this.chosen.clear();
    this.list.grid.classList.toggle("selecting", isOn);
    this.bar.isConnected || this.list.root.querySelector(".listpage").append(this.bar);
    this.bar.hidden = !isOn;
    this.list.show();
    this.show();
  }

  dress(board, card) {
    if (!this.isOn) {
      return;
    }
    const input = element("input", { type: "checkbox", class: "cardtick", checked: this.chosen.has(board.id),
      "aria-label": `Выбрать: ${board.title}` });
    const turn = isOn => {
      input.checked = isOn;
      isOn ? this.chosen.add(board.id) : this.chosen.delete(board.id);
      card.classList.toggle("chosen", isOn);
      this.show();
    };
    card.classList.toggle("chosen", input.checked);
    input.addEventListener("change", () => turn(input.checked));
    card.addEventListener("click", event => {
      if (event.target !== input && !event.target.closest(".cardmenu")) {
        event.preventDefault();
        turn(!input.checked);
      }
    }, { capture: true });
    card.append(input);
  }

  get boards() {
    return this.list.boards.filter(board => this.chosen.has(board.id));
  }

  show(words = "") {
    const { list, chosen } = this;
    const isTrash = list.filter.trash;
    const seen = [...list.grid.querySelectorAll("[data-board]")].map(node => node.dataset.board);
    const act = (label, name, run, more = {}) => button(label, name, run, { disabled: !chosen.size, ...more });
    const more = iconButton("more", "Ещё действия", () => openMenu(more, this.moreMenu()),
      { "data-action": "bulk-more", disabled: !chosen.size });
    this.bar.replaceChildren(...[element("b", { role: "status" }, words || (chosen.size ? count(chosen.size) : "Выберите доски")),
      button(chosen.size === seen.length && seen.length ? "Снять всё" : "Все", "bulk-all", () => {
        const isAll = chosen.size === seen.length;
        chosen.clear();
        isAll || seen.forEach(id => chosen.add(id));
        list.show();
        this.show();
      }),
      ...(isTrash ? [act("Вернуть", "bulk-restore", () => this.run("restore")),
        act("Удалить навсегда", "bulk-purge", () => confirmDialog("Удалить навсегда?",
        `${count(chosen.size)} со всеми версиями и картинками. Вернуть будет нельзя.`, "Удалить навсегда", () => this.run("purge")),
          { class: "ghost danger" })]
        : [act("Перенести", "bulk-move", guarded(() => openMove(this.boards, (action, given) => this.run(action, given)))),
          act("Скачать", "bulk-save", () => this.save()), act("В корзину", "bulk-trash", () => this.run("trash")), more]),
      iconButton("close", "Закончить выбор", () => this.turn(false), { "data-action": "bulk-close" })].filter(Boolean));
  }

  moreMenu() {
    const isManager = this.boards.every(board => board.level === "manage");
    const ask = (title, options, action, given) => () => {
      const close = openDialog(title, choose([["?", "Выберите…"], ...options], "?", value => {
        close();
        this.run(action, given(value));
      }, { "data-action": "bulk-choice", "aria-label": title }));
    };
    return [{ name: "bulk-star", icon: "star", label: "Отметить звездой", run: () => this.run("star", { on: true }) },
      { name: "bulk-state", icon: "check", label: "Состояние…", run: ask("Состояние", STATES, "state", status => ({ status })) },
      { name: "bulk-label", icon: "lock", label: "Метка важности…", run: guarded(async () => {
        const { labels } = await call("labels", {});
        ask("Метка важности", [["", "Без метки"], ...labels.map(label => [label.id, label.name])], "label", label => ({ label }))();
      }) },
      isManager && { name: "bulk-access", icon: "people", label: "Кому открыты…",
        run: ask("Кому открыты", [["", "Вся студия, каждый по своей роли"],
        ["comment", "Вся студия, но только смотрит и комментирует"], ["view", "Вся студия, но только смотрит"],
          ["closed", "Только названным людям"]], "access", team => ({ team })) },
      isManager && { name: "bulk-owner", icon: "profile", label: "Другой владелец…", run: guarded(async () => {
        const { people } = await studioPeople();
        ask("Другой владелец", people.map(({ id, name }) => [id, name]), "owner",
          person => ({ person, name: people.find(entry => entry.id === person).name }))();
      }) }].filter(Boolean);
  }

  async run(action, given = {}) {
    const ids = [...this.chosen];
    const failed = [];
    let done = 0;
    for (let start = 0; start < ids.length; start += AT_ONCE) {
      this.show(`${start} из ${ids.length}…`);
      const answer = await call("boards_bulk", { boards: ids.slice(start, start + AT_ONCE), action, given }).catch(error => ({ done: [],
        failed: ids.slice(start, start + AT_ONCE).map(board => ({ board, reason: error.message })) }));
      done += answer.done.length;
      failed.push(...answer.failed);
    }
    this.finish(done, failed);
    await this.list.load();
    // What could not be done stays chosen, so another try needs no search.
    this.chosen = new Set(failed.map(entry => entry.board).filter(id => this.list.boards.some(board => board.id === id)));
    this.list.show();
    this.show();
  }

  finish(done, failed) {
    done && toast(`Готово: ${count(done)}`);
    if (failed.length) {
      const nameOf = id => this.list.boards.find(board => board.id === id)?.title || id;
      openDialog(`Не вышло: ${count(failed.length)}`, element("ul", { class: "rows", "data-part": "bulk-failed" },
        failed.map(({ board, reason }) =>
        element("li", { class: "row" }, element("b", {}, nameOf(board)), element("span", { class: "muted" }, reason)))));
    }
  }

  async save() {
    const files = new Map();
    const failed = [];
    let [pages, closed] = [0, 0];
    for (const board of this.boards) {
      this.show(`${files.size + failed.length + 1} из ${this.chosen.size}…`);
      try {
        const { title, canvas, pages_left_out: out = 0, closed_out: shut = 0 } = await call("export_canvas", { board: board.id });
        pages += out;
        closed += shut;
        const name = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || board.id;
        files.set(files.has(`${name}.canvas`) ? `${name} ${board.id}.canvas` : `${name}.canvas`, JSON.stringify(canvas, null, 1));
      } catch (error) {
        failed.push({ board: board.id, reason: error.message });
      }
    }
    files.size && saveFile(`доски ${new Date().toISOString().slice(0, 10)}.zip`,
      new Blob([await zip([...files])], { type: "application/zip" }));
    this.finish(files.size, failed);
    pages && toast(`Страниц HTML в файлы не поместилось: ${pages}, остались карточки. С ними: «Копия со всеми файлами» на самой доске`, { isBad: true });
    closed && toast(`Остались на досках: ${closedWords(closed)}. Взять закрытую можно на самой доске, «Скачать»`);
    this.show();
  }
}
