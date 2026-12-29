// The top of a page: cover, icon, path, who changed it, owner and check mark; the window with the look of the page.
import { call } from "./api.js";
import { button, icon, make, openDialog, timeText, toast } from "./dom.js";
import { formDialog, line } from "./asks.js";
import { drawCover, pickCover } from "./covers.js";
import { BACKLINKS, DISCUSSIONS, FONTS, readProps, setProps } from "./props.js";
import { setOwn, settings } from "./settings.js";
import { pickSign } from "./signpick.js";
import { isPicturePath } from "./signs.js";
import { drawSign } from "./signview.js";
import { copyText, problemText, state } from "./state.js";

// What a person may want on every page they make.
const LOOK_NAMES = ["font", "small_text", "full_width", "discussions", "backlinks", "cover", "icon"];
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const dayAfter = days => new Date(Date.now() + days * 86400000).toLocaleDateString("sv-SE");
export const isVerified = props => !!props.verified_by && (!props.verified_until || props.verified_until >= today());

// screen: { page, editor, canEdit(), context(), upload(file), openHistory() }
export function createHead(screen) {
  const element = make("div", { class: "page-head" });
  let props = {};

  const change = changes => {
    screen.editor.remember();
    screen.editor.setText(setProps(screen.editor.readText(), changes));
    screen.editor.changed();
    draw();
  };

  const uploadBeside = async file => (await screen.upload(file)).target;
  const chooseSign = () => pickSign(sign => change({ icon: sign }), { canClear: !!props.icon, upload: uploadBeside });
  const chooseCover = () => pickCover({ cover: props.cover || "", upload: uploadBeside, path: screen.page.path, images: screen.page.images,
    onPick: cover => change({ cover, cover_y: "" }) });

  function drawMeta() {
    const { page } = screen;
    const verified = isVerified(props);
    return make("div", { class: "meta" },
      button(page.path, () => copyText(page.path, "Путь скопирован"),
        { class: "path-copy", icon: "copy", title: "Скопировать путь для агента", data: { role: "copy-path" } }),
      button(`${page.author}, ${timeText(page.updated)} · версия ${page.rev}`,
        () => screen.openHistory(),
        { class: "path-copy", icon: "clock", data: { role: "history" } }),
      props.page_owner ? make("span", { class: "chip back-gray", title: "Отвечает за страницу" }, icon("person"), props.page_owner) : null,
      props.verified_by ? make("span", { class: `chip ${verified ? "back-green" : "back-yellow"}`,
        title: `Проверено: ${props.verified_by}` }, icon("check"),
        verified ? `Проверена${props.verified_until ? ` до ${props.verified_until}` : ", без срока"}` : "Пора проверить снова") : null,
      page.pending ? make("span", { class: "chip back-gray", title: "Правка с сайта попадёт в файл при следующей синхронизации",
        text: "ждёт записи на ПК" }) : null);
  }

  function draw() {
    const canEdit = screen.canEdit();
    props = readProps(screen.editor.readText());
    screen.page.icon = props.icon || "";
    element.replaceChildren(...[props.cover ? drawCover(props, screen.context(), canEdit ? { onChange: chooseCover, onMove: part => change({ cover_y: part }) } : {}) : null,
      props.icon ? make(canEdit ? "button" : "span", { class: "page-sign", type: canEdit ? "button" : null, "aria-label": "Значок страницы",
        data: { role: "page-icon" }, onclick: canEdit ? chooseSign : null },
        drawSign(props.icon, screen.page.path, { className: "big-sign", images: screen.page.images })) : null,
      canEdit && (!props.icon || !props.cover) ? make("div", { class: "head-tools" },
        props.icon ? null : button("Значок", chooseSign, { icon: "smile", data: { role: "add-icon" } }),
        props.cover ? null : button("Обложка", chooseCover, { icon: "image", data: { role: "add-cover" } }))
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
    const discussions = make("select", { "aria-label": "Обсуждения", data: { prop: "discussions" },
      onchange: () => change({ discussions: discussions.value }) },
    Object.entries(DISCUSSIONS).map(([value, label]) => make("option", { value, text: label })));
    discussions.value = props.discussions || "";
    const backlinks = make("select", { "aria-label": "Кто ссылается сюда", data: { prop: "backlinks" }, onchange: () => change({ backlinks: backlinks.value }) },
      Object.entries(BACKLINKS).map(([value, label]) => make("option", { value, text: label })));
    backlinks.value = props.backlinks || "";
    const words = [...screen.editor.root.querySelectorAll(".words, td")].map(entry => entry.textContent).join(" ")
      .match(/[\p{L}\p{N}]+/gu)?.length || 0;
    const isOwnLook = () => !!settings.own.page_look;
    const mine = button(" ", async () => {
      const look = Object.fromEntries(LOOK_NAMES.map(name => [name, isPicturePath(props[name] || "") ? null : props[name] || null]));
      try {
        await setOwn({ page_look: isOwnLook() ? null : look });
        toast(isOwnLook() ? "Ваши новые страницы будут выглядеть так же" : "Новые страницы снова обычные");
      } catch (error) {
        toast(problemText(error));
      }
      sayMine();
    }, { class: "quiet", icon: "star", data: { role: "look-default" } });
    const sayMine = () => mine.lastChild.replaceWith(make("span", { text: isOwnLook() ? "Мои новые страницы: обычный вид"
      : "Так же для моих новых страниц" }));
    sayMine();
    openDialog("Вид страницы", make("div", { class: "dialog-body" }, fonts, box("small_text", "Мелкий текст"),
      box("full_width", "Во всю ширину"),
      box("locked", "Закрыть от случайных правок"), box("no_spellcheck", "Не проверять правописание"),
      box("no_outline", "Без содержания сбоку"), line("Обсуждения", discussions), line("Кто ссылается сюда", backlinks), mine, make("p", { class: "soft",
        text: `Слов: ${words}, минут чтения: ${Math.max(1, Math.round(words / 180))}` })));
  }

  function ownerDialog() {
    const names = ["", ...new Set([...state.people.map(person => person.name), props.page_owner].filter(Boolean))];
    const owner = make("select", { "aria-label": "Кто отвечает" },
      names.map(name => make("option", { value: name, text: name || "Никто" })));
    owner.value = props.page_owner || "";
    const until = make("input", { type: "date", "aria-label": "Проверена до", value: props.verified_until || "" });
    const terms = make("div", { class: "actions chips" }, [["Неделя", 7], ["Месяц", 30], ["Квартал", 91], ["Без срока", 0]].map(([label, days]) =>
      button(label, () => {
        checked.checked = true;
        until.value = days ? dayAfter(days) : "";
      }, { class: "quiet small", data: { term: days } })));
    const checked = make("input", { type: "checkbox", checked: isVerified(props) });
    formDialog("Ответственный и проверка", [line("Кто отвечает за страницу", owner), make("label", { class: "scope" }, checked,
      make("span", { text: "Я проверил(а): на странице всё верно" })),
        line("Верно до", until, "После этого дня страница попросит проверить её снова, а ответственный получит весть. Пусто: без срока"), terms], "Сохранить", () =>
      change({ page_owner: owner.value, verified_by: checked.checked ? state.me.name : "",
        verified_until: checked.checked ? until.value : "" }));
  }

  const analyticsDialog = async () => (await import("./pagenumbers.js")).openNumbers(screen.page);

  return { element, draw, change, lookDialog, ownerDialog, analyticsDialog, props: () => props };
}
