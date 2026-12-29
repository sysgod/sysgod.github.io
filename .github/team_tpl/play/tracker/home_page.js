// «Главная» (block W): blocks a person chooses, moves and makes wide; the corner of the studio with its cards; «Мой год» with a picture to share.
import { changed } from "tracker/hooks";
import { ago, durationText, html, icon, markdown, shortDate, toast } from "tracker/base";
import { api, attempt, canEdit, isOwner, personName, projectTitle, state } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { avatar, HEALTH_LABEL } from "tracker/views";
import { prefOf, setPrefs } from "tracker/look";

const USUAL = ["soon", "late", "projects", "asked", "people", "news"];
const BACKGROUNDS = { "": "обычный", sky: "небо", mint: "мята", sand: "песок", rose: "заря", night: "ночь" };
const HELLO = [[5, "Доброе утро"], [12, "Добрый день"], [18, "Добрый вечер"], [23, "Доброй ночи"]];

const homeLook = () => ({ background: "", widgets: USUAL.map(name => ({ name, wide: false, thing: "" })), ...(prefOf("home") || {}) });
const widgets = () => homeLook().widgets.length ? homeLook().widgets : USUAL.map(name => ({ name, wide: false, thing: "" }));

export const loadHome = () => api("home", { blocks: widgets().map(widget => widget.name) });

const line = item => html`<a class="wk-homeline" href="#/item/${item.code}"><span class="code">${item.code}</span><span class="grow">${item.title}</span>${item.due_date ? html`<span class="muted">${shortDate(item.due_date)}</span>` : ""}</a>`;
const nothing = words => html`<p class="muted">${words}</p>`;

const DRAW = {
  projects: ({ projects }) => projects.length ? html`<div class="wk-projects">${projects.map(project => html`<a href="#/project/${encodeURIComponent(project.key)}"><i style="background:${/^#[0-9a-f]{6}$/i.test(project.color) ? project.color : "var(--line-strong)"}"></i>${
    state.start.project_looks?.[project.key]?.sign || ""} ${project.title}</a>`)}</div>` : nothing("Проектов нет."),
  people: ({ people }) => people.length ? people.map(person => html`<a class="wk-homeline" href="#/person/${person.id}">${avatar(person.id)}<span class="grow">${person.name}</span><span class="muted">вместе ${person.together}</span></a>`) : nothing("Здесь будут те, с кем у тебя общие записи."),
  goals: ({ goals }) => goals.length ? goals.map(goal => html`<a class="wk-homeline" href="#/goals?goal=${goal.id}"><span class="grow">${goal.title}</span><span class="muted">${HEALTH_LABEL[goal.health] || ""}</span></a>`) : nothing("Своих целей нет."),
  news: ({ news }) => news.length ? news.map(entry => html`<a class="wk-homeline" href="#/news/${entry.id}"><span class="grow"><b>${entry.project_title}</b>: ${entry.title || entry.text.replace(/[*#>`]/g, "").slice(0, 90)}</span><span class="muted">${ago(entry.created)}</span></a>`)
    : nothing("Новостей пока нет."),
  forms: ({ forms }) => forms.length ? forms.map(form => html`<a class="wk-homeline" href="#/form/${form.id}">${icon("form", 16)}<span class="grow">${form.title}</span></a>`) : nothing("Форм нет."),
  note: ({ note }) => html`<form data-form="home-note"><textarea name="text" rows="6" aria-label="Личные заметки" placeholder="Видишь только ты">${note?.body || ""}</textarea><button class="ghost">Сохранить</button></form>`,
  week: ({ done, open, late, minutes }) => html`<p><b>${done}</b> сделано за неделю, <b>${open}</b> открыто${late ? html`, <b class="late">${late}</b> просрочено` : ""}</p>${minutes ? html`<p class="muted">Записано времени: ${durationText(minutes)}</p>` : ""}`,
};

export function homeView({ blocks, known }) {
  const hour = new Date().getHours();
  const [, hello] = HELLO.filter(([from]) => hour >= from).at(-1) || HELLO.at(-1);
  const shown = widgets().filter(widget => blocks[widget.name]);
  return html`<div class="wk-home wk-bg-${homeLook().background}"><div class="wk-hello"><h2>${hello}, ${state.start.me.name}</h2><span class="grow"></span><a class="ghost" href="#/hub">Уголок студии</a><a class="ghost" href="#/year">Мой год</a>
      <button type="button" class="ghost" data-act="home-setup">Настроить</button></div>
    <div class="wk-widgets">${shown.map((widget, index) => html`<section class="panelbox ${widget.wide ? "wk-wideblock" : ""}" data-widget="${widget.name}" draggable="true"><h3>${blocks[widget.name].title || known[widget.name]}<button type="button"
      class="ghost small wk-groupmenu" data-act="home-block" data-name="${widget.name}" data-index="${index}" aria-label="Ещё: ${blocks[widget.name].title}"></button></h3>${DRAW[widget.name] ? DRAW[widget.name](blocks[widget.name])
      : blocks[widget.name].items?.length ? blocks[widget.name].items.map(line) : nothing("Пусто, и это хорошо.")}</section>`)}</div></div>`;
}

const saveWidgets = list => setPrefs({ home: { ...homeLook(), widgets: list } }).then(changed);

async function moveWidget(from, to) {
  const list = [...widgets()];
  list.splice(to, 0, ...list.splice(from, 1));
  await saveWidgets(list);
}

let carried = "";
document.addEventListener("dragstart", event => {
  carried = event.target.dataset?.widget || "";
  if (carried) {
    event.dataTransfer.setData("text/plain", carried);
  }
});
document.addEventListener("dragover", event => carried && event.target.closest?.("[data-widget]") && event.preventDefault());
document.addEventListener("drop", event => {
  const place = carried && event.target.closest?.("[data-widget]");
  if (place && place.dataset.widget !== carried) {
    event.preventDefault();
    const names = widgets().map(widget => widget.name);
    attempt(() => moveWidget(names.indexOf(carried), names.indexOf(place.dataset.widget)));
  }
  carried = "";
});

// ---------------------------------------------------------------- the corner of the studio

export const loadHub = async () => {
  const [hub, { groups }] = await Promise.all([api("hub"), canEdit() ? api("groups").catch(() => ({ groups: [] })) : { groups: [] }]);
  return { ...hub, groups };
};

export function hubView({ cards, can_edit: mayEdit, editors, groups }) {
  const groupName = id => groups.find(group => String(group.id) === String(id))?.name || "группа";
  return html`<div class="overview"><div class="actions">${mayEdit ? html`<button type="button" class="primary" data-act="hub-card">${icon("plus", 16)} Карточка</button>` : ""}
      ${isOwner() ? html`<button type="button" class="ghost" data-act="hub-editors">Кто пишет сюда: ${editors.length ? editors.map(personName).join(", ") : "только владелец"}</button>` : ""}</div>
    ${cards.length ? html`<div class="wk-hub">${cards.map((card, index) => html`<section class="panelbox ${card.state === "draft" ? "wk-draft" : ""}"><h3>${card.icon ? html`<span aria-hidden="true">${card.icon}</span> ` : ""}${card.title}</h3>
      ${card.state === "draft" ? html`<p class="muted">Черновик: видят только те, кто пишет сюда.</p>` : ""}${card.group_id ? html`<p class="muted">Для группы: ${groupName(card.group_id)}</p>` : ""}<div class="text">${markdown(card.text || "")}</div>
      ${card.links.map(link => html`<p><a href="${link.url}" target="_blank" rel="noopener noreferrer">${link.title}</a></p>`)}${mayEdit ? html`<div class="actions"><button type="button" class="ghost small" data-act="hub-card" data-id="${card.id}">Изменить</button>
        ${index ? html`<button type="button" class="ghost small" data-act="hub-up" data-id="${card.id}" aria-label="Выше: ${card.title}">↑</button>` : ""}<button type="button" class="ghost small" data-act="hub-remove" data-id="${card.id}">Убрать</button></div>` : ""}</section>`)}</div>`
    : html`<div class="empty"><h2>Уголок пока пуст</h2><p>Здесь правила, ссылки и слова, которые нужны всей студии.</p></div>`}</div>`;
}

async function saveCard({ cards, groups }, id) {
  const card = cards.find(entry => entry.id === Number(id)) || { links: [] };
  const values = await ask({ title: card.id ? "Карточка" : "Новая карточка", fields: [{ name: "title", title: "Заголовок", value: card.title || "", required: true }, { name: "icon", title: "Значок", value: card.icon || "" },
    { name: "text", title: "Слова", type: "area", rows: 6, value: card.text || "" }, { name: "links", title: "Ссылки", type: "area", value: card.links.map(link => `${link.title} | ${link.url}`).join("\n"), hint: "По одной на строке: Диск | https://…" },
    { name: "group", title: "Кому", value: card.group_id || "", options: [["", "всей студии"], ...groups.map(group => [group.id, group.name])] }, { name: "state", title: "Показать", value: card.state || "draft", options: [["draft", "пока черновик"], ["shown", "уже всем"]] }] });
  if (values) {
    const links = values.links.split("\n").map(entry => entry.split("|").map(part => part.trim())).filter(([, url]) => url).map(([title, url]) => ({ title, url }));
    await api("hub_save", { ...values, links, ...(card.id ? { id: card.id } : {}) });
    changed();
  }
}

// ---------------------------------------------------------------- my year

export const loadYear = ({ filter }) => api("my_year", filter.year ? { year: Number(filter.year) } : {});
const MONTH_LETTERS = ["Я", "Ф", "М", "А", "М", "И", "И", "А", "С", "О", "Н", "Д"];

export function yearView({ year, months, done, projects, people, made, words }) {
  const most = Math.max(1, ...months);
  return html`<div class="overview"><section class="panelbox wk-year"><h2>${year}: ${state.start.me.name}</h2><div class="numbers"><div class="number"><b>${done}</b> сделано</div><div class="number"><b>${made}</b> заведено</div><div class="number"><b>${words}</b> слов сказано</div></div>
      <div class="wk-days" role="img" aria-label="Сделано по месяцам: ${months.join(", ")}">${months.map((total, index) => html`<span title="${total}"><i style="height:${Math.round(total / most * 90)}px"></i>${MONTH_LETTERS[index]}</span>`)}</div>
      ${projects.length ? html`<p>Больше всего: ${projects.slice(0, 5).map(project => `${project.title || projectTitle(project.key || project.project)} (${project.total ?? project.done})`).join(", ")}</p>` : ""}
      ${people.length ? html`<p>Вместе с: ${people.slice(0, 6).map(person => person.name || personName(person.id || person.person)).join(", ")}</p>` : ""}
      <div class="actions"><button type="button" class="primary" data-act="year-picture">Сохранить картинкой</button><a class="ghost" href="#/year?year=${year - 1}">${year - 1}</a>${year < new Date().getFullYear() ? html`<a class="ghost" href="#/year?year=${year + 1}">${year + 1}</a>` : ""}</div></section></div>`;
}

// The picture is drawn here and saved on this device: nobody else gets it until the person sends it.
function drawYear({ year, months, done, projects, people }) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 1080, height: 1080 });
  const pen = canvas.getContext("2d");
  const sky = pen.createLinearGradient(0, 0, 1080, 1080);
  sky.addColorStop(0, "#1d3f8f");
  sky.addColorStop(1, "#7a3fb0");
  pen.fillStyle = sky;
  pen.fillRect(0, 0, 1080, 1080);
  pen.fillStyle = "#ffffff";
  const write = (text, x, y, size, weight = 600) => {
    pen.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
    pen.fillText(text, x, y, 920);
  };
  write(`${state.start.me.name}, ${year}`, 80, 140, 64, 700);
  write(String(done), 80, 370, 210, 800);
  write("сделано за год", 80, 440, 44);
  const most = Math.max(1, ...months);
  months.forEach((total, index) => {
    const height = Math.round(total / most * 260) + 4;
    pen.globalAlpha = 0.9;
    pen.fillRect(80 + index * 78, 780 - height, 52, height);
    pen.globalAlpha = 1;
    write(MONTH_LETTERS[index], 94 + index * 78, 825, 30);
  });
  write(projects.slice(0, 3).map(project => project.title || project.key).join(" · "), 80, 910, 40);
  write(people.length ? `Вместе с: ${people.slice(0, 4).map(person => person.name || personName(person.id || person.person)).join(", ")}` : "", 80, 980, 36, 400);
  return canvas;
}

// ---------------------------------------------------------------- presses

export const HOME_ACTIONS = {
  async "home-setup"(_, { extra }) {
    const now = homeLook();
    const values = await ask({ title: "Моя главная", fields: [{ name: "names", title: "Что показать", type: "checks", value: widgets().map(widget => widget.name), options: Object.entries(extra.known) },
      { name: "background", title: "Фон", value: now.background, options: Object.entries(BACKGROUNDS) }] });
    if (values) {
      const kept = widgets().filter(widget => values.names.includes(widget.name));
      await setPrefs({ home: { background: values.background, widgets: [...kept, ...values.names.filter(name => !kept.some(widget => widget.name === name)).map(name => ({ name, wide: false, thing: "" }))] } });
      changed();
    }
  },
  "home-block"({ name, index }) {
    const place = Number(index);
    const list = widgets();
    const at = list.findIndex(widget => widget.name === name);
    showActions("Блок", "", [
      [list[at].wide ? "Сделать обычным" : "Растянуть на две колонки", () => saveWidgets(list.map(widget => widget.name === name ? { ...widget, wide: !widget.wide } : widget))],
      place > 0 && ["Раньше", () => moveWidget(at, at - 1)], at < list.length - 1 && ["Позже", () => moveWidget(at, at + 1)],
      ["Убрать с главной", () => saveWidgets(list.filter(widget => widget.name !== name))]].filter(Boolean));
  },
  "hub-card": ({ id }, { extra }) => saveCard(extra, id),
  async "hub-up"({ id }, { extra }) {
    const index = extra.cards.findIndex(card => card.id === Number(id));
    const [above, card] = [extra.cards[index - 1], extra.cards[index]];
    const give = (entry, position) => api("hub_save", { id: entry.id, title: entry.title, icon: entry.icon, text: entry.text, links: entry.links, group: entry.group_id, state: entry.state, position });
    await give(card, above.position);
    await give(above, card.position === above.position ? above.position + 1 : card.position);
    changed();
  },
  async "hub-remove"({ id }) {
    if (await askSure("Убрать карточку?", "Она исчезнет у всех.", "Убрать")) {
      await api("hub_remove", { id: Number(id) });
      changed();
    }
  },
  async "hub-editors"(_, { extra }) {
    const values = await ask({ title: "Кто пишет в уголок", fields: [{ name: "people", title: "Люди", type: "checks", value: extra.editors, options: state.start.people.filter(person => person.active).map(person => [person.id, person.name]) }] });
    if (values) {
      await api("hub_editors_set", { people: values.people });
      changed();
    }
  },
  "year-picture": (_, { extra }) => new Promise(resolve => drawYear(extra).toBlob(blob => {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: `мой год ${extra.year}.png` }).click();
    toast("Картинка сохранена. Отправь её, кому хочешь");
    resolve();
  })),
};

export const HOME_FORMS = {
  async "home-note"(form, { extra }) {
    const { note } = extra.blocks.note;
    await (note ? api("page_save", { id: note.id, base: note.body, body: form.elements.text.value }) : api("page_add", { kind: "own", title: "Личные заметки", body: form.elements.text.value }));
    toast("Сохранено");
    document.activeElement?.blur();
    changed();
  },
};

