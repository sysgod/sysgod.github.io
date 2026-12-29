// The tabs of a project (block W): an own set with names, signs and order, a tab with a filter of its own, a page of another site inside a tab, notes;
// the first view everybody gets; what the tiles of the board show. Who may change it is the rule «кто меняет виды» of the project.
import { changed } from "tracker/hooks";
import { html, icon, raw, toast } from "tracker/base";
import { api, attempt, canEdit, isOwner, state } from "tracker/api";
import { ask } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { TILE_FIELDS } from "tracker/views";
import { chosenColumns, setColumns, tableFields } from "tracker/table";

export const signOf = key => state.start.project_looks?.[key]?.sign || "";
const VIEW_WORDS = { list: "Список", board: "Доска", table: "Таблица", calendar: "Календарь", timeline: "Сроки", gallery: "Картинки", charts: "Графики", embed: "Чужая страница", notes: "Заметки" };
const SEEN = ["list", "board", "table", "calendar", "timeline", "gallery"];

// The address of a project everywhere in the page: the view chosen for all, or the list.
export function projectHash(key) {
  const first = state.start.project_looks?.[key]?.first_view || "list";
  return `#/project/${encodeURIComponent(key)}/${first}`;
}

const tabHash = (project, tab) => `#/project/${encodeURIComponent(project)}/${tab.view}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(tab.filter || {}).filter(([name]) => !["columns", "url"].includes(name))), tab: tab.id })}`;

// ---------------------------------------------------------------- the line of tabs

// `usual`: [name, {title}] of the tracker itself. The set of the project hides and moves them, own tabs stand among them.
export function tabLine(usual, route, extra, hashOf) {
  const kept = extra?.settings?.tabs || [];
  const own = extra?.tabs || [];
  const all = [...usual.map(([name, tab]) => ({ name, title: tab.title, hash: hashOf(name), isOn: name === route.view && !route.filter.tab, look: icon(name, 16) })),
    ...own.map(tab => ({ name: `tab-${tab.id}`, title: tab.title, hash: tabHash(route.project, tab), isOn: String(tab.id) === route.filter.tab, look: tab.icon ? html`<span aria-hidden="true">${tab.icon}</span>` : icon(tab.view === "embed" ? "link" : tab.view === "notes" ? "report" : tab.view, 16) }))];
  const place = name => { const index = kept.findIndex(entry => entry.name === name); return index < 0 ? kept.length : index; };
  const shown = all.map((tab, index) => ({ ...tab, index })).filter(tab => tab.isOn || !kept.find(entry => entry.name === tab.name)?.off).sort((first, second) => place(first.name) - place(second.name) || first.index - second.index);
  return html`${shown.map(tab => html`<a role="tab" aria-selected="${tab.isOn}" class="${tab.isOn ? "on" : ""}" href="${tab.hash}">${tab.look} ${tab.title}</a>`)}
    ${route.project && canEdit() && state.start.has_work ? html`<button type="button" class="ghost wk-tabmenu" data-act="tabs-menu" title="Вкладки проекта" aria-label="Вкладки проекта">+</button>` : ""}`;
}

export const chosenTab = (route, extra) => (extra?.tabs || []).find(tab => String(tab.id) === route.filter.tab);

// ---------------------------------------------------------------- a page of another site, notes

export const EMBED_TAB = { title: "Чужая страница", isHidden: true, order: 200, onlyProject: true, isWhole: true, load: ({ project }) => api("project", { key: project }),
  view: (_, options, extra) => embedView(chosenTab({ filter: options.filter }, extra)) };

// The page of another site stands in a frame that can do nothing to the tracker around it.
function embedView(tab) {
  if (!tab) {
    return html`<div class="empty"><h2>Нет такой вкладки</h2></div>`;
  }
  const url = tab.filter.url;
  return html`<div class="wk-embed"><p class="muted">Страница сайта ${new URL(url).hostname}. <a href="${url}" target="_blank" rel="noopener noreferrer">Открыть отдельно</a></p>
    <iframe src="${url}" title="${tab.title}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer" loading="lazy" allowfullscreen></iframe></div>`;
}

// ---------------------------------------------------------------- the window of tabs

async function newTab({ route }, tab = null) {
  const now = tab?.view || (SEEN.includes(route.view) ? route.view : "list");
  const values = await ask({ title: tab ? "Вкладка" : "Новая вкладка", button: tab ? "Сохранить" : "Добавить", text: tab ? "" : "Вид запомнит нынешние фильтры, группы и порядок. Её увидят все, кому открыт проект.", fields: [
    { name: "title", title: "Название", value: tab?.title || "", required: true }, { name: "icon", title: "Значок", value: tab?.icon || "", hint: "Один значок, например 🚂" },
    { name: "view", title: "Что на ней", value: now, options: Object.entries(VIEW_WORDS) }, { name: "url", title: "Адрес, если это чужая страница", value: tab?.filter.url || "", hint: "Таблица Google, макет Figma, видео, карта" }] });
  if (!values) {
    return;
  }
  const { tab: _, ...seen } = route.filter;
  const filter = values.view === "embed" ? { url: values.url } : tab ? tab.filter : values.view === "notes" ? {} : { ...seen, ...(values.view === "table" ? { columns: chosenColumns(route.project).join("|") } : {}) };
  const { id } = await api("tab_save", { project: route.project, title: values.title, icon: values.icon, view: values.view, filter, ...(tab ? { id: tab.id } : {}) });
  changed();
  location.hash = tabHash(route.project, { id, view: values.view, filter });
}

async function chooseTabs({ route, extra }, usual) {
  const kept = extra.settings?.tabs || [];
  const names = [...usual.map(([name, { title }]) => [name, title]), ...extra.tabs.map(tab => [`tab-${tab.id}`, tab.title])];
  const place = name => { const index = kept.findIndex(entry => entry.name === name); return index < 0 ? kept.length : index; };
  let order = names.map(([name, title], index) => ({ name, title, index, off: !!kept.find(entry => entry.name === name)?.off })).sort((first, second) => place(first.name) - place(second.name) || first.index - second.index);
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
  const draw = () => {
    window_.innerHTML = html`<form method="dialog"><header><h2>Набор вкладок</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      <p class="muted">Так проект увидят все. Скрытое не удаляется.</p>${order.map((entry, index) => html`<div class="linkline"><label class="flag grow"><input type="checkbox" data-index="${index}" ${entry.off ? "" : raw("checked")}> ${entry.title}</label>
        <button type="button" class="ghost small" data-up="${index}" ${index ? "" : raw("disabled")} aria-label="Левее: ${entry.title}">↑</button></div>`)}
      <footer><button type="button" class="ghost" data-usual>Как обычно</button><button class="primary">Сохранить</button></footer></form>`.text;
  };
  window_.addEventListener("change", event => { order[Number(event.target.dataset.index)].off = !event.target.checked; });
  window_.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (button?.dataset.up) {
      const index = Number(button.dataset.up);
      order.splice(index - 1, 0, ...order.splice(index, 1));
      draw();
    } else if (button?.dataset.close !== undefined) {
      window_.close();
    } else if (button?.dataset.usual !== undefined) {
      order = null;
      window_.close("save");
    }
  });
  const isKept = await new Promise(resolve => {
    window_.addEventListener("submit", () => resolve(true));
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(order === null);
    });
    draw();
    document.body.append(window_);
    window_.showModal();
  });
  if (isKept) {
    await api("project_settings_set", { key: route.project, values: { tabs: order && order.map(({ name, off }) => ({ name, off })) } });
    changed();
  }
}

export const TAB_ACTIONS = {
  "tabs-menu"(_, shown) {
    const { route, extra, usual } = shown;
    const { project } = route;
    const whole = extra?.tabs ? Promise.resolve(extra) : api("project", { key: project });
    attempt(async () => {
      const given = { route, extra: await whole };
      const tab = chosenTab(route, given.extra);
      const name = tab ? `tab-${tab.id}` : route.view;
      const { tab: __, ...filter } = route.filter;
      const isSeen = SEEN.includes(route.view);
      showActions("Вкладки проекта", "", [
        ["Новая вкладка: вид, фильтр или чужая страница", () => newTab(given).then(() => false)],
        tab && isSeen && [`Сохранить нынешний вид во вкладку «${tab.title}» для всех`, async () => {
          await api("tab_save", { project, id: tab.id, title: tab.title, icon: tab.icon, view: route.view, filter: { ...filter, ...(route.view === "table" ? { columns: chosenColumns(project).join("|") } : {}) } });
          toast("Вкладка запомнила вид");
        }],
        tab && ["Название, значок, адрес", () => newTab(given, tab).then(() => false)],
        [`Открывать проект с этой вкладки у всех`, async () => {
          await api("project_settings_set", { key: project, values: { first_view: tab ? `${tab.view}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(tab.filter).filter(([key]) => key !== "columns" && key !== "url")), tab: tab.id })}` : name } });
          toast("Проект открывается отсюда");
        }],
        ["Набор и порядок вкладок", () => chooseTabs(given, usual).then(() => false)],
        ["Что показать на карточках доски", () => tileFields(given)],
        isOwner() && ["Какие сайты можно вставлять", embedHosts],
        tab && [`Удалить вкладку «${tab.title}»`, async () => {
          await api("tab_remove", { project, id: tab.id });
          location.hash = `#/project/${encodeURIComponent(project)}/list`;
        }, true],
      ].filter(Boolean));
    });
  },
};

async function tileFields({ route, extra }) {
  const own = tableFields(route.project).map(field => [`own.${field.name}`, field.name]);
  const values = await ask({ title: "На карточках доски", text: "Номер, вид и название видны всегда.", fields: [{ name: "fields", title: "Показать", type: "checks", value: extra.settings?.card_fields || Object.keys(TILE_FIELDS), options: [...Object.entries(TILE_FIELDS), ...own] }] });
  if (!values) {
    return false;
  }
  await api("project_settings_set", { key: route.project, values: { card_fields: values.fields } });
  return true;
}

async function embedHosts() {
  const { hosts } = await api("embed_hosts");
  const values = await ask({ title: "Чужие страницы во вкладках", text: "Только эти сайты можно вставить. Пусто = никакие.", fields: [{ name: "hosts", title: "По одному на строке", type: "area", value: hosts.join("\n") }] });
  if (values) {
    await api("embed_hosts_set", { hosts: values.hosts.split(/[\n,]/).map(host => host.trim()).filter(Boolean) });
    toast("Список сохранён");
  }
  return false;
}

// A tab with a table remembers its columns: they are put in place once, when the tab opens.
let lastTab = "";
export function takeColumns(route, extra) {
  const tab = chosenTab(route, extra);
  const mark = tab ? `${tab.id}:${tab.filter.columns || ""}` : "";
  if (mark !== lastTab) {
    lastTab = mark;
    if (tab?.filter.columns) {
      setColumns(route.project, tab.filter.columns.split("|"));
    }
  }
}
