// One window of settings (spec WK-06): everything a person may set for themselves, and for the owner what stands for the whole wiki. A
// field
// at the top finds a setting by its words. Each choice is saved at once and only its own row is drawn again, so news from other people and
// other devices never takes away what is being typed here.
import { call, readPlace } from "./api.js";
import { button, icon, make, openDialog, toast } from "./dom.js";
import { startField } from "./homepage.js";
import { choice } from "./pagelist.js";
import { deviceZone, ownDate } from "./ownclock.js";
import { cityOf } from "./ownlook.js";
import { leaveButton } from "./places_menu.js";
import { onSettings, setOwn, setStudio, settings } from "./settings.js";
import { pickSign } from "./signpick.js";
import { drawSign } from "./signview.js";
import { actions, go, isPhone, problemText, state } from "./state.js";
import { deviceNews } from "./following.js";
import { lettersField } from "./letterfield.js";
import { LOOKS } from "./talkpanel.js";
import { setTheme, THEMES } from "./theme.js";

const NEWS = { mention: "Меня упомянули", reply: "Ответ в моём обсуждении", comment: "Комментарий на моей странице",
  update: "Изменилась страница, за которой слежу",
  suggest: "Предложена правка", decided: "Решили мою правку", assign: "Меня назначили", access: "Мне открыли доступ", ask: "Просьба ко мне",
  answer: "Ответ на мою просьбу",
  rule: "Правило таблицы написало мне", verify: "Пора проверить страницу", keys: "Программы и ключи" };
const WEEK = { 0: "С понедельника", 5: "С субботы", 6: "С воскресенья" };
const HOURS = Object.fromEntries(Array.from({ length: 24 }, (_, hour) => [hour, `${String(hour).padStart(2, "0")}:00`]));
const WHO = { members: "Любой участник", owner: "Только владелец" };
const NIGHT = { from: 22, to: 9 };

const isOwner = () => state.me.role === "owner";
async function save(work) {
  try {
    await work();
    toast("Сохранено");
    return true;
  } catch (error) {
    toast(problemText(error));
    return false;
  }
}
const own = changes => save(() => setOwn(changes));
const studio = changes => save(() => setStudio(changes));
const link = (words, address, sign = "forward") => close => button(words, () => {
  close();
  go(address);
}, { class: "quiet small", icon: sign });

const tick = (label, isOn, onChange, name) => {
  const box = make("input",
    { type: "checkbox", checked: isOn, data: { setting: name }, onchange: () => onChange(box.checked).then(isSaved => {
    box.checked = isSaved ? box.checked : !box.checked;
  }) });
  return make("label", { class: "scope" }, box, make("span", { text: label }));
};

function zoneField() {
  const { zone = "" } = settings.own;
  const list = Object.fromEntries([["", `Как на устройстве: ${cityOf(deviceZone())}`],
    ...Intl.supportedValuesOf("timeZone").map(name => [name, name.replace(/_/g, " ")])]);
  const clock = make("small",
    { class: "soft",
      text: `Сейчас ${ownDate(Date.now())
        .toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}. «Как на устройстве» сам меняется в поездке.` });
  return [choice("Часовой пояс", zone, list, value => own({ zone: value })), clock];
}

function quietFields() {
  const { quiet } = settings.own.news || {};
  const change = part => own({ news: { quiet: part } });
  return [tick("Ночью не писать мне в Telegram и на телефон", !!quiet, isOn => change(isOn ? NIGHT : null), "quiet"),
    quiet ? make("div", { class: "share-row" },
    choice("Тихо с", quiet.from, HOURS, value => change({ ...quiet, from: Number(value) })),
    choice("Тихо до", quiet.to, HOURS, value => change({ ...quiet, to: Number(value) }))) : null,
  make("small", { class: "soft", text: "Что пришло в тихие часы, придёт после них. Во входящих вести видны сразу." })];
}

function newsFields() {
  const off = settings.own.news?.off || [];
  return Object.entries(NEWS)
    .map(([kind, words]) =>
      tick(words, !off.includes(kind), isOn => own({ news: { off: isOn ? (settings.own.news?.off || []).filter(entry => entry !== kind)
    : [...(settings.own.news?.off || []), kind] } }), `news-${kind}`));
}

// The name is saved when the field is left, so half of a word never goes to everybody.
function nameField() {
  const field = make("input", { "aria-label": "Имя вики", value: settings.studio.name || "", maxlength: 60, placeholder: "Вики студии",
    onchange: () => studio({ name: field.value.trim() }) });
  return field;
}
const signField = () => button(settings.studio.icon ? drawSign(settings.studio.icon, "", { className: "sign" }) : "Выбрать значок",
  () => pickSign(value => studio({ icon: value }), { canClear: true }), { class: "quiet small", data: { setting: "icon" } });

// The studio is closed after thirty days, its data are erased by hand on the PC of the owner: nothing disappears by one press.
function deleteField() {
  const box = make("div", {}, make("small", { class: "soft", text: "Загружаю…" }));
  const draw = ({ title, delete_at: deleteAt }) => {
    const name = make("input", { "aria-label": "Имя студии", placeholder: title });
    const act = given => call("studio_delete", given).then(draw, error => toast(problemText(error)));
    box.replaceChildren(...(deleteAt ? [make("p", { class: "problem", data: { role: "studio-ends" },
      text: `${ownDate(deleteAt)
        .toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })} студия закроется для всех` }),
      button("Передумать, оставить", () => act({ on: false }), { class: "primary small", icon: "undo", data: { role: "studio-keep" } })]
      : [make("small",
        { class: "soft", text: `Напишите «${title}» и нажмите. 30 дней можно передумать, потом студия закроется для всех, кроме вас.` }),
        name,
        button("Удалить студию", () => act({ on: true, name: name.value }),
          { class: "danger small", icon: "trash", data: { role: "studio-delete" } })]));
  };
  call("studio_here").then(draw, error => box.replaceChildren(make("p", { class: "problem", text: problemText(error) })));
  return box;
}

// { id, title, rows: [{ id, label, words, draw(close) }] }. words: what else a person may type to find it.
function sections() {
  const mine = [
    { id: "look", title: "Вид", sign: "eye", rows: [
      { id: "theme", label: "Цвета", words: "тема тёмная светлая ночь",
        draw: () => choice("Цвета", settings.own.theme || "", THEMES, value => {
        setTheme(value);
        return own({ theme: value });
      }) },
      { id: "contrast", label: "Высокий контраст", words: "зрение буквы линии",
        draw: () => tick("Тёмные буквы и чёткие линии", !!settings.own.contrast, isOn => own({ contrast: isOn }), "contrast") },
      { id: "mirror", label: "Письмо справа налево", words: "иврит арабский зеркально rtl",
        draw: () => [tick("Зеркальная вики: панель справа", !!settings.own.mirror, isOn => own({ mirror: isOn }), "mirror"),
        make("small", { class: "soft", text: "Абзац на иврите или арабском и без этого пишется справа налево." })] },
      { id: "talk", label: "Обсуждения на страницах", words: "комментарии спрятать",
        draw: () => choice("Обсуждения на страницах", settings.own.talk || "", LOOKS, value => own({ talk: value })) },
      { id: "panel", label: "Боковая панель", words: "разделы кнопки вкладки",
        draw: () => button("Настроить панель", () => actions.panelDialog(), { class: "quiet small", icon: "sidebar" }) }] },
    { id: "time", title: "Время", sign: "globe", rows: [
      { id: "zone", label: "Часовой пояс", words: "время город поездка", draw: zoneField },
      { id: "week", label: "Неделя начинается", words: "понедельник воскресенье календарь",
        draw: () => choice("Неделя начинается", settings.own.week || 0, WEEK, async value => {
        await own({ week: Number(value) });
        await call("calendar_settings_save", { changes: { first_day: Number(value) } }).catch(() => {});
      }) }] },
    { id: "start", title: "При входе", sign: "home",
      rows: [{ id: "startup", label: "Что открывать", words: "запуск начало страница", draw: () => startField() }] },
    { id: "news", title: "Вести", sign: "bell", rows: [
      { id: "kinds", label: "О чём сообщать", words: "входящие уведомления", draw: newsFields },
      { id: "quiet", label: "Тихие часы", words: "ночь не беспокоить", draw: quietFields },
      { id: "telegram", label: "Куда", words: "телеграм бот",
        draw: () => tick("Писать мне в Telegram", settings.own.news?.telegram !== false,
          isOn => own({ news: { telegram: isOn } }), "telegram") },
      { id: "mail", label: "Письма", words: "почта письмо адрес сводка день", draw: lettersField },
      { id: "push", label: "Уведомления", words: "телефон компьютер экран пуш звук", draw: deviceNews },
  { id: "digest", label: "Сводка недели", words: "итоги понедельник",
    draw: close =>
    [tick("По понедельникам присылать, что изменилось и что читают", !!settings.own.news?.digest, isOn => own({ news: { digest: isOn } }),
      "digest"),
        link("Открыть сводку", "#/digest")(close)] }] },
    { id: "me", title: "Я", sign: "person", rows: [
      { id: "card", label: "Моя карточка", words: "фото имя обложка отпуск", draw: link("Открыть мою карточку", "#/person/me", "person") },
      { id: "device", label: "На этом устройстве", words: "приложение установить интернет сеть место офлайн",
        draw: () => button("Страницы и приложение",
        () => actions.openDevice(), { class: "quiet small", icon: "download", data: { setting: "device" } }) },
      { id: "login", label: "Вход и устройства", words: "пароль ключ сессии выйти",
        draw: () =>
        make("a", { class: "quiet small", href: `${state.config.tracker || "../tracker/"}#/account`,
          text: "Открыть в трекере: вход общий" }) },
      readPlace()
      ? { id: "leave", label: "Уйти из этой студии", words: "выйти место", draw: () => leaveButton(readPlace()) } : null].filter(
        Boolean) }];
  const forAll = [{ id: "studio", title: "Вся вики", sign: "settings", rows: [
    { id: "name", label: "Имя вики", words: "название студия место", draw: nameField },
    { id: "icon", label: "Значок вики", words: "логотип", draw: signField },
    { id: "space_makers", label: "Кто создаёт пространства", words: "команда",
      draw: () => choice("Кто создаёт пространства", settings.studio.space_makers || "members", WHO,
        value => studio({ space_makers: value })) },
    { id: "emoji_makers", label: "Кто добавляет свои эмодзи", words: "значки",
      draw: () => choice("Кто добавляет свои эмодзи", settings.studio.emoji_makers || "members", WHO,
        value => studio({ emoji_makers: value })) },
    { id: "web_links", label: "Ссылки без входа", words: "интернет гости доступ",
      draw: () => [tick("Разрешить ссылки, по которым страницу открывают без входа", !!settings.studio.web_links,
      isOn => studio({ web_links: isOn }), "web_links"),
      make("small", { class: "soft", text: "Если выключить, все такие ссылки сразу перестают открываться." })] },
    { id: "cards_off", label: "Карточки людей", words: "профиль имя наведение",
      draw: () => tick("Показывать карточку человека при наведении на имя", !settings.studio.cards_off,
        isOn => studio({ cards_off: !isOn }), "cards") },
    { id: "closed_group", label: "Ограниченные участники", words: "группа доступ",
      draw: () => [choice("Ограниченные участники", settings.studio.closed_group || "", { "": "Нет таких",
      ...Object.fromEntries((state.groups || []).map(group => [group.id, `Группа «${group.name}»`])) },
      value => studio({ closed_group: value })),
    make("small", { class: "soft", text: "Люди этой группы видят только то, куда их позвали." })] },
    { id: "trash_days", label: "Сколько хранить корзину", words: "удалить стереть дни", draw: link("Открыть корзину", "#/trash", "trash") },
    readPlace() ? { id: "delete", label: "Удалить эту студию", words: "место закрыть стереть", draw: deleteField } : null,
    { id: "people", label: "Люди и группы", words: "позвать гость роль", draw: link("Открыть", "#/people", "people") }].filter(Boolean) }];
  return isOwner() ? [...mine, ...forAll] : mine;
}

// What stands in the fields of words of a row: when it is not what was drawn, a person has typed something and has not saved it.
const typedIn = values => [...values.querySelectorAll("input:not([type=checkbox]), textarea")].map(field => field.value).join("\n");

export function openSettings(part = "") {
  let open = part;
  const list = sections();
  const field = make("input",
    { type: "search", "aria-label": "Найти настройку", placeholder: "Найти настройку", value: "", oninput: () => draw() });
  const tabs = make("nav", { class: "settings-tabs", "aria-label": "Разделы настроек" });
  const rows = make("div", { class: "settings-rows" });
  let opened = null;
  let stop = () => {};
  const close = () => opened.close();
  const drawn = new Map();
  const drawRow = row => {
    const values = make("div", { class: "setting-value" }, row.draw(close));
    drawn.set(row.id, { row, values, typed: typedIn(values) });
    return make("div", { class: "setting", data: { settingRow: row.id } }, make("b", { text: row.label }), values);
  };
  function draw() {
    const typed = field.value.trim().toLowerCase();
    if (!list.some(section => section.id === open)) {
      open = list[0].id;
    }
    drawn.clear();
    tabs.replaceChildren(
      ...list.map(section =>
        make("button",
          { type: "button", "aria-pressed": String(!typed && section.id === open), data: { settings: section.id }, onclick: () => {
      field.value = "";
      open = section.id;
      draw();
    } }, icon(section.sign), section.title)));
    const isFound = row => typed.split(/\s+/).every(word => `${row.label} ${row.words}`.toLowerCase().includes(word));
    const shown = typed ? list.map(section => ({ ...section, rows: section.rows.filter(isFound) }))
      .filter(section => section.rows.length) : list.filter(section => section.id === open);
    rows.replaceChildren(...(shown.length ? shown.flatMap(section => [make("h3", { text: section.title }), ...section.rows.map(drawRow)])
      : [make("p", { class: "soft", text: "Такой настройки нет. Попробуйте другое слово." })]));
  }
  draw();
  // A setting that was changed elsewhere is shown at once. The row in which a person is typing or choosing stays as it is.
  stop = onSettings(() => drawn.forEach((entry, id) => {
    const { row, values, typed } = entry;
    const { activeElement } = document;
    const isTyping = values.contains(activeElement) && activeElement.matches("input:not([type=checkbox]), textarea");
    if (isTyping || typedIn(values) !== typed) {
      return;
    }
    const place = [...values.querySelectorAll("input, select, button")].indexOf(activeElement);
    values.replaceChildren(...[row.draw(close)].flat().filter(Boolean));
    drawn.set(id, { ...entry, typed: typedIn(values) });
    values.querySelectorAll("input, select, button")[place]?.focus();
  }));
  opened = openDialog("Настройки", make("div", { class: "dialog-body settings" }, field, tabs, rows),
    { wide: true, onclose: () => stop() });
  if (!isPhone()) {
    field.focus();
  }
}
