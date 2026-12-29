// «Графики»: the page of the studio and pages of reports: one's own, shared, common, favourite; live addresses for tables.
import { changed } from "tracker/hooks";
import { html, icon } from "tracker/base";
import { api, canEdit, isOwner, personName, state } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { nameOf, showActions, workers } from "tracker/access_kit";
import { chartsView } from "tracker/charts";
import { liveLinksView } from "tracker/live_links";

export async function loadSheets({ filter }) {
  const [{ sheets }, board] = await Promise.all([api("sheets"), filter.part === "live" ? api("export_links") : filter.id
    ? api("sheet", { id: Number(filter.id) }) : api("charts")]);
  return { sheets, ...board };
}

const tab = (href, title, isOn) => html`<a role="tab" aria-selected="${isOn}" class="${isOn ? "on" : ""}" href="${href}">${title}</a>`;

function sheetHead(sheet) {
  const isMine = sheet.level === "manage";
  const named = [...(sheet.people || []).map(entry => personName(entry.person)), ...(sheet.groups || []).map(() => "группа")];
  const who = sheet.audience === "studio" ? "видит вся студия" : named.length ? `видят: ${named.join(", ")}` : isMine ? "видишь только ты"
    : `открыл: ${nameOf(sheet.person)}`;
  return html`<div class="sheethead"><button type="button" class="ghost icon starred ${sheet.is_starred ? "on"
    : ""}" data-act="sheet-star" data-id="${sheet.id}"
      aria-pressed="${!!sheet.is_starred}" aria-label="В избранное" title="${sheet.is_starred ? "Убрать из избранного"
        : "В избранное"}">${sheet.is_starred ? "★" : "☆"}</button>
    <span class="muted grow">${who}</span>${isMine
      ? html`<button type="button" class="ghost" data-act="sheet-share" data-id="${sheet.id}">${icon("lock", 16)} Кому видно</button>
    <button type="button" class="ghost" data-act="sheet-menu" data-id="${sheet.id}" aria-label="Что сделать с листом">⋯</button>`
      : ""}</div>`;
}

export function sheetsView({ sheets, sheet, charts, own, links }, { filter }) {
  const isLive = filter.part === "live";
  return html`<div class="sheetpage"><div class="pageparts" role="tablist">${tab("#/sheets", "Студия",
    !sheet && !isLive)}${sheets.map(entry =>
    tab(`#/sheets?id=${entry.id}`, html`${entry.is_starred ? "★ " : ""}${entry.title}`, sheet?.id === entry.id))}${tab("#/sheets?part=live",
      "Адреса для таблиц", isLive)}
    ${canEdit() ? html`<button type="button" class="ghost" data-act="sheet-new">${icon("plus", 16)} Лист</button>` : ""}
    ${isOwner() ? html`<button type="button" class="ghost" data-act="sheets-off">Кому закрыты</button>` : ""}</div>
    ${isLive ? liveLinksView({ links })
      : html`${sheet ? sheetHead(sheet) : ""}${chartsView({ charts, own, sheet })}${sheet && !charts.length
      ? html`<p class="muted">На листе пока пусто. Возьми готовый график или сделай свой.</p>` : ""}`}</div>`;
}

async function askShare(sheet) {
  const { teams } = await api("teams");
  const levels = [["", "не видит"], ["view", "смотрит"], ["edit", "меняет графики"]];
  const values = await ask({ title: `Кому виден «${sheet.title}»`, fields: [{ name: "audience", title: "Кто видит", value: sheet.audience,
    options: [["own", "я и те, кого назову"], ["studio", "вся студия"]] },
  ...workers().filter(person => person.id !== state.start.me.person)
    .map(person => ({ name: `person ${person.id}`, title: person.name, options: levels,
    value: sheet.people.find(entry => entry.person === person.id)?.level })),
  ...teams.map(team => ({ name: `group ${team.id}`, title: `Группа «${team.name}»`, options: levels,
    value: sheet.groups.find(entry => entry.group === team.id)?.level }))] });
  if (!values) {
    return false;
  }
  const named = what => Object.entries(values).filter(([name, level]) => name.startsWith(`${what} `) && level)
    .map(([name, level]) => ({ [what]: name.slice(what.length + 1), level }));
  await api("sheet_save", { id: sheet.id, audience: values.audience, people: named("person"), groups: named("group") });
  return true;
}

export const SHEET_PAGE_ACTIONS = {
  async "sheet-new"() {
    const values = await ask({ title: "Новый лист отчётов", button: "Завести",
      fields: [{ name: "title", title: "Название", required: true },
      { name: "audience", title: "Кто видит", options: [["own", "только я"], ["studio", "вся студия"]] }] });
    if (values) {
      location.hash = `#/sheets?id=${(await api("sheet_save", values)).id}`;
    }
  },
  async "sheet-star"({ id }, { extra }) {
    await api("sheet_star", { id: Number(id), on: !extra.sheet.is_starred });
    changed();
  },
  async "sheet-share"(_, { extra }) {
    if (await askShare(extra.sheet)) {
      changed();
    }
  },
  "sheet-menu"(_, { extra: { sheet } }) {
    showActions(sheet.title, "", [["Переименовать", async () => {
      const values = await ask({ title: "Как назвать лист",
        fields: [{ name: "title", title: "Название", required: true, value: sheet.title }] });
      return values ? api("sheet_save", { id: sheet.id, ...values }) : false;
    }], ["Напечатать или сохранить в PDF", () => window.print() || false], ["Убрать лист", async () => {
      if (await askSure(`Убрать лист «${sheet.title}»?`, "Его графики уйдут вместе с ним, записи останутся.", "Убрать")) {
        await api("sheet_remove", { id: sheet.id });
        location.hash = "#/sheets";
      }
      return false;
    }, true]]);
  },
  async "sheets-off"() {
    const { people } = await api("reports_closed");
    const values = await ask({ title: "Кому закрыты общие отчёты",
      text: "Отмеченные не видят графиков студии и листов отчётов. Графики внутри своих проектов у них остаются.", fields: [
      { name: "people", title: "Люди", type: "checks", value: people,
        options: workers().filter(person => person.role !== "owner").map(person => [person.id, person.name]) }] });
    if (values) {
      await api("reports_close", { people: values.people });
      changed();
    }
  },
};
