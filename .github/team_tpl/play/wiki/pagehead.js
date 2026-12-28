// The top of a page: cover, icon, path, who changed it, owner and check mark; the window with the look of the page.
import { call } from "./api.js";
import { button, icon, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { chooseFiles, emojiMenu, formDialog, line } from "./asks.js";
import { COLOURS } from "./markdown.js";
import { FONTS, readProps, setProps } from "./props.js";
import { pictureOf } from "./render.js";
import { copyText, problemText, state } from "./state.js";
import { openHistory } from "./dialogs.js";

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
export const isVerified = props => !!props.verified_by && (!props.verified_until || props.verified_until >= today());

// screen: { page, editor, canEdit(), context(), upload(file), reload() }
export function createHead(screen) {
  const element = make("div", { class: "page-head" });
  let props = {};

  const change = changes => {
    screen.editor.remember();
    screen.editor.setText(setProps(screen.editor.readText(), changes), { isOwn: true });
    screen.editor.changed();
    draw();
  };

  function coverMenu(anchor) {
    openMenu(anchor, [
      { label: "Своя картинка", icon: "image", run: () => chooseFiles("image/*", false, async ([file]) => {
        try {
          change({ cover: (await screen.upload(file)).target });
        } catch (error) {
          toast(error.message);
        }
      }) },
      ...COLOURS.map(name => ({ label: { gray: "Серая", brown: "Коричневая", orange: "Оранжевая", yellow: "Жёлтая", green: "Зелёная",
        blue: "Синяя",
        purple: "Фиолетовая", pink: "Розовая", red: "Красная" }[name], swatch: `${name}_bg`, run: () => change({ cover: name }) })),
      props.cover ? { label: "Убрать обложку", icon: "close", run: () => change({ cover: "" }) } : null,
    ], { label: "Обложка" });
  }

  function drawCover(canEdit) {
    if (!props.cover) {
      return null;
    }
    const isColour = COLOURS.includes(props.cover);
    return make("div", { class: `page-cover ${isColour ? `back-${props.cover}` : ""}` },
      isColour ? null : pictureOf(props.cover, "", screen.context()),
      canEdit ? button("Обложка", event => coverMenu(event.currentTarget), { class: "quiet small", data: { role: "cover" } }) : null);
  }

  function drawMeta() {
    const { page } = screen;
    const verified = isVerified(props);
    return make("div", { class: "meta" },
      button(page.path, () => copyText(page.path, "Путь скопирован"),
        { class: "path-copy", icon: "copy", title: "Скопировать путь для агента", data: { role: "copy-path" } }),
      button(`${page.author}, ${timeText(page.updated)} · версия ${page.rev}`,
        () => openHistory(page, screen.canEdit(), () => screen.reload()),
        { class: "path-copy", icon: "clock", data: { role: "history" } }),
      props.page_owner ? make("span", { class: "chip back-gray", title: "Отвечает за страницу" }, icon("person"), props.page_owner) : null,
      props.verified_by ? make("span", { class: `chip ${verified ? "back-green" : "back-yellow"}`,
        title: `Проверено: ${props.verified_by}` }, icon("check"),
        verified ? `Проверена${props.verified_until ? ` до ${props.verified_until}` : ""}` : "Пора проверить снова") : null,
      page.pending ? make("span", { class: "chip back-gray", title: "Правка с сайта попадёт в файл при следующей синхронизации",
        text: "ждёт записи на ПК" }) : null);
  }

  function draw() {
    const canEdit = screen.canEdit();
    props = readProps(screen.editor.readText());
    screen.page.icon = props.icon || "";
    element.replaceChildren(...[drawCover(canEdit),
      props.icon ? make(canEdit ? "button" : "span", { class: "page-sign", type: canEdit ? "button" : null, "aria-label": "Значок страницы",
        text: props.icon,
        data: { role: "page-icon" }, onclick: canEdit ? event =>
        emojiMenu(event.currentTarget, sign => change({ icon: sign }), { canClear: true }) : null }) : null,
      canEdit && (!props.icon || !props.cover) ? make("div", { class: "head-tools" },
        props.icon ? null : button("Значок", event => emojiMenu(event.currentTarget, sign => change({ icon: sign })),
          { icon: "smile", data: { role: "add-icon" } }),
        props.cover ? null : button("Обложка", event => coverMenu(event.currentTarget), { icon: "image", data: { role: "add-cover" } }))
          : null,
      drawMeta()].filter(Boolean));
    screen.dress(props);
  }

  function lookDialog() {
    const box = (name, label) => {
      const input = make("input", { type: "checkbox", checked: !!props[name], onchange: () => change({ [name]: input.checked }),
        data: { prop: name } });
      return make("label", { class: "scope" }, input, make("span", { text: label }));
    };
    const fonts = make("div", { class: "font-choice" }, Object.entries(FONTS)
      .map(([value, label]) => make("button", { type: "button", class: `font-${value || "plain"}`,
      "aria-pressed": String((props.font || "") === value), data: { font: value || "plain" }, onclick: event => {
        change({ font: value });
        fonts.querySelectorAll("button").forEach(entry => entry.setAttribute("aria-pressed", String(entry === event.currentTarget)));
      } }, make("b", { text: "Аа" }), make("span", { text: label }))));
    const words = [...screen.editor.root.querySelectorAll(".words, td")].map(entry => entry.textContent).join(" ")
      .match(/[\p{L}\p{N}]+/gu)?.length || 0;
    openDialog("Вид страницы", make("div", { class: "dialog-body" }, fonts, box("small_text", "Мелкий текст"),
      box("full_width", "Во всю ширину"),
      box("locked", "Закрыть от случайных правок"), make("p", { class: "soft",
        text: `Слов: ${words}, минут чтения: ${Math.max(1, Math.round(words / 180))}` })));
  }

  function ownerDialog() {
    const names = ["", ...new Set([...state.people.map(person => person.name), props.page_owner].filter(Boolean))];
    const owner = make("select", { "aria-label": "Кто отвечает" },
      names.map(name => make("option", { value: name, text: name || "Никто" })));
    owner.value = props.page_owner || "";
    const until = make("input", { type: "date", "aria-label": "Проверена до", value: props.verified_until || "" });
    const checked = make("input", { type: "checkbox", checked: isVerified(props) });
    formDialog("Ответственный и проверка", [line("Кто отвечает за страницу", owner), make("label", { class: "scope" }, checked,
      make("span", { text: "Я проверил(а): на странице всё верно" })),
        line("Верно до", until, "После этого дня страница попросит проверить её снова")], "Сохранить", () =>
      change({ page_owner: owner.value, verified_by: checked.checked ? state.me.name : "",
        verified_until: checked.checked ? until.value : "" }));
  }

  async function analyticsDialog() {
    const body = make("div", { class: "dialog-body" }, make("p", { class: "soft", text: "Считаю…" }));
    openDialog("Кто читает страницу", body);
    try {
      const answer = await call("analytics", { path: screen.page.path });
      const most = Math.max(1, ...answer.days.map(day => day.opened));
      body.replaceChildren(make("p", { text: `Открывали: ${answer.total}, людей: ${answer.people}` }),
        make("div", { class: "day-bars", role: "img", "aria-label": "Просмотры по дням" }, [...answer.days].reverse().map(day => {
          const bar = make("i", { title: `${day.day}: ${day.opened}` });
          bar.style.height = `${Math.max(4, day.opened / most * 60)}px`;
          return bar;
        })), ...answer.readers.map(reader => make("div", { class: "list-row" }, make("b", { text: reader.name }),
          make("small", { text: `${reader.opened} раз, последний ${timeText(reader.last)}` }))));
    } catch (error) {
      body.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
    }
  }

  return { element, draw, change, lookDialog, ownerDialog, analyticsDialog, props: () => props };
}
