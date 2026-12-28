// Windows of a board: help, forms for new things, templates, stickies into the tracker.
import { shortText, topLayer } from "./shared/objects.mjs";
import { countBoard } from "./shared/contents.mjs";
import { uniteBounds } from "./shared/geometry.mjs";
import { freePlace, shiftChanges, topBlocks } from "./shared/layout.mjs";
import { buildTemplate, listTemplates } from "./shared/templates.mjs";
import { call, hasService } from "./api.mjs";
import { embedOf } from "./shared/embeds.mjs";
import { PICTURE_ADDRESS } from "./pictures.mjs";
import { element, field, formDialog, openDialog, toast } from "./dom.mjs";
import { boardForm } from "./forms.mjs";

const TASK_TYPES = [["task", "Задача"], ["bug", "Баг"], ["change", "Правка"], ["idea", "Идея"]];
const TITLE_LIMIT = 100;
const KEYS = [
  ["V, H", "выбор, двигать холст"], ["N, T, S", "стикер, текст, фигура"], ["R, O", "прямоугольник, овал"], ["L, F", "связь, рамка"],
  ["P, M, E", "карандаш, маркер, ластик"], ["Q", "обвести и выбрать"], ["C", "комментарий"], ["Ctrl + F", "найти и заменить"],
  ["Ctrl + K", "ссылка на страницу или видео"], ["Ctrl + стрелка", "следующий такой же со связью"],
    ["Tab, Shift + Tab", "следующий объект, прежний"],
  ["Пробел + мышь", "двигать холст"], ["Колесо, Ctrl + колесо", "масштаб"], ["Shift + колесо", "вбок"],
    ["Shift + 1, Shift + 2", "вся доска, выбранное"], ["Ctrl + 0", "масштаб 100 %"],
  ["Enter, двойное нажатие", "изменить текст"], ["Esc", "закончить, снять выбор"], ["Ctrl + Z, Ctrl + Shift + Z", "отменить своё, вернуть"],
    ["Ctrl + C, X, V", "копировать, вырезать, вставить"],
  ["Ctrl + D, Alt + мышь", "сделать копию"], ["Ctrl + A, Ctrl + G", "выбрать всё, сгруппировать"],
  ["Ctrl + Shift + L, Ctrl + Shift + H", "замок, скрыть"], ["Ctrl + ], Ctrl + [", "на передний план, назад"],
    ["PageUp, PageDown", "на один слой"],
  ["Ctrl + B, I, U", "жирный, наклонный, подчёркнутый"], ["Ctrl + Shift + X", "зачёркнутый"],
    ["Ctrl + Alt + C, V", "вид скопировать, вставить"],
  ["G, Shift + M", "сетка, карта доски"], ["Ctrl + P", "печать"],
  ["Стрелки, Shift + стрелки", "сдвинуть чуть, сильнее"], ["Ctrl при перетаскивании", "без прилипания"],
    ["Shift при перетаскивании", "по прямой"], ["Delete", "удалить в корзину"],
];
const HANDS = [
  ["Один палец", "двигает холст, а выбранный объект тянет"], ["Два пальца", "масштаб и холст, с любым инструментом"], ["Нажать", "выбрать"],
    ["Нажать дважды", "изменить текст"], ["Держать", "выбрать несколько"],
  ["Связь", "нажать начало, потом конец"],
];

export const withWindows = Base => class extends Base {
  openHelp() {
    const table = rows => element("dl", { class: "keys" },
      rows.flatMap(([keys, meaning]) => [element("dt", {}, keys), element("dd", {}, meaning)]));
    const isTouch = matchMedia("(pointer: coarse)").matches;
    const parts = [[element("h3", {}, "Пальцами"), table(HANDS)], [element("h3", {}, "Мышью и клавишами"), table(KEYS)]];
    openDialog("Клавиши и жесты", isTouch ? parts.flat() : parts.reverse().flat(), { wide: true });
  }

  openStatistics() {
    const { types, authors, colors, tags, votes, comments, letters, objects } = countBoard(this.store.objects.values());
    const part = (title, rows) => (rows.length ? [element("h3", {}, title),
      element("dl", { class: "counts" }, rows.slice(0, 12).flatMap(([name, count]) =>
      [element("dt", {}, name), element("dd", {}, String(count))]))] : []);
    openDialog("Что на доске", objects ? [...part("Всего", [["Объектов", objects], ["Букв", letters], ["Открытых вопросов", comments.open],
      ["Закрытых вопросов", comments.closed]]), ...part("Виды", types), ...part("Кто сколько", authors), ...part("Цвета стикеров", colors),
    ...part("Метки", tags), ...part("Больше всего голосов", votes)] : element("p", {}, "Доска пустая"), { wide: true });
  }

  openBoardForm() {
    const { board } = this.store;
    boardForm("Доска", board, "Сохранить", async given => {
      await call("board_set", { board: this.boardId, ...given });
      Object.assign(board, given);
      this.showTop();
    });
  }

  openCardForm() {
    formDialog("Карточка трекера", field("Номер записи",
      element("input", { name: "code", placeholder: "B-12", required: true, autocapitalize: "characters", autocomplete: "off" })),
      "Добавить", ({ code }) => {
      const clean = code.trim().toUpperCase().replace(/^([A-ZТВ])-?(\d)/, "$1-$2").replace("Т-", "T-").replace("В-", "B-");
      if (!/^[A-Z]-\d+(\.\d+)?$/.test(clean)) {
        throw new Error("Номер выглядит так: B-12 или T-7");
      }
      this.tools.create("card", this.tools.freePoint("card"), { code: clean });
    });
  }

  openWikiForm() {
    formDialog("Страница вики", field("Путь страницы",
      element("input", { name: "path", placeholder: "StudioDocs/DevelopmentRules.md", required: true, autocomplete: "off" })), "Добавить",
      ({ path }) => {
        this.tools.create("wiki", this.tools.freePoint("wiki"), { path: path.trim().replaceAll("\\", "/") });
      });
  }

  openLinkForm() {
    formDialog("Ссылка", [field("Адрес страницы, картинки или видео",
      element("input", { name: "url", type: "url", placeholder: "https://", required: true })),
      field("Подпись", element("input", { name: "text", maxlength: 200 }))],
      "Добавить", ({ url, text }) => {
        if (!/^https?:\/\/\S+$/i.test(url.trim())) {
          throw new Error("Нужен адрес, который начинается с https://");
        }
        if (!text.trim() && PICTURE_ADDRESS.test(url.trim())) {
          this.addPictures([{ url: url.trim() }]);
          return;
        }
        this.tools.addAddress(url.trim(), this.tools.freePoint(embedOf(url.trim()) ? "embed" : "link"), text.trim());
      });
  }

  openTemplates() {
    const close = openDialog("Шаблоны", element("div", { class: "templates" },
      listTemplates().map(({ id, title, summary }) => element("button", {
      type: "button", class: "template", "data-template": id, onclick: () => {
        close();
        this.addTemplate(id);
      } }, element("b", {}, title), element("span", { class: "muted" }, summary)))), { wide: true });
  }

  addTemplate(id) {
    const { store, view } = this;
    const layer = topLayer(store.objects.values()) + 1;
    const built = new Map(buildTemplate(id, { z: layer }).map(object => [object.id, object]));
    const place = freePlace(store.objects);
    const bounds = uniteBounds(topBlocks(built).map(block => block.bounds));
    shiftChanges(new Set(built.keys()), place.x - bounds.x, place.y - bounds.y, built)
      .forEach(({ id: key, set }) => built.set(key, { ...built.get(key), ...set }));
    store.add([...built.values()]);
    view.flyTo(view.cameraFor(uniteBounds(topBlocks(built).map(block => block.bounds)), { margin: view.width < 700 ? 16 : 40 }));
  }

  // Chosen stickies become items of the tracker; each sticky then carries the number of its item.
  openTrackerDialog() {
    const { store } = this;
    const stickies = this.tools.selected.filter(object => object.type === "sticky" && !object.item && (object.text || "").trim());
    if (!hasService("tracker")) {
      toast("Адрес трекера не задан, завести запись нельзя", { isBad: true });
      return;
    }
    if (!stickies.length) {
      toast("На выбранных стикерах нет текста");
      return;
    }
    const created = new Map();
    const list = element("ul", { class: "rows" },
      stickies.map(sticky => element("li", { "data-sticky": sticky.id }, shortText(sticky, 90))));
    formDialog(stickies.length === 1 ? "Завести в трекере" : `Завести в трекере: ${stickies.length}`, [
      list,
      field("Что это", element("select", { name: "type" }, TASK_TYPES.map(([value, label]) => element("option", { value }, label)))),
      field("Проект", element("input", { name: "project", value: store.board.project || "", placeholder: "RailEmpire" })),
    ], "Завести", async ({ type, project }) => {
      for (const sticky of stickies.filter(entry => !created.has(entry.id))) {
        const text = sticky.text.trim();
        const [line] = text.split("\n");
        const title = line.length > TITLE_LIMIT ? `${line.slice(0, TITLE_LIMIT - 1)}…` : line;
        const address = `${location.href.split("#")[0]}#/${this.boardId}/${sticky.id}`;
        const { item } = await call("add", { type, title, ...(project.trim() ? { project: project.trim() } : {}),
          body: `${text}\n\nС доски «${store.board.title}»: ${address}` },
          { service: "tracker", key: `board_${sticky.id}` });
        created.set(sticky.id, item.code);
        store.edit([{ id: sticky.id, set: { item: item.code } }], { isUndoable: false });
        list.querySelector(`[data-sticky="${sticky.id}"]`)?.prepend(element("b", {}, `${item.code} `));
      }
      toast(`Заведено: ${[...created.values()].join(", ")}`);
    });
  }
};
