// Live addresses of numbers (spec TR-06): a table of Google or Excel, Power BI, Tableau take fresh data by themselves.
import { changed } from "tracker/hooks";
import { ago, html, icon } from "tracker/base";
import { api, serviceAddress } from "tracker/api";
import { ask, askSure, showOnce } from "tracker/dialogs";
import { lineOf } from "tracker/access_kit";
import { secure } from "tracker/account";
import { activeProjects } from "tracker/health";

const WHAT = { items: "записи", time: "время", projects: "проекты", goals: "цели", chart: "график" };
const FORMAT = [["csv", "таблица Google или Excel (CSV)"], ["json", "Power BI, Tableau (JSON)"]];

const FORMULA = { csv: address => `=IMPORTDATA("${address}")`, json: address => address };
const HOW = { csv: "Вставь в первую клетку таблицы Google. В Excel: «Данные», «Из интернета», адрес внутри кавычек. Адрес виден один раз: "
  + "кто его знает, тот видит эти числа.",
  json: "Power BI: «Получить данные», «Интернет». Tableau: веб-соединитель JSON. Адрес виден один раз: кто его знает, тот видит "
    + "эти числа." };

async function makeAddress({ what, format, query, label }) {
  const { path } = await secure("export_link", { what, format, query, label });
  showOnce("Адрес с живыми числами", HOW[format], FORMULA[format](serviceAddress(path)));
}

export async function liveAddressOf(what, query, label) {
  const values = await ask({ title: "Постоянный адрес", button: "Сделать адрес",
    text: "По нему таблица сама берёт свежие числа. Показывает то, что видишь ты.",
    fields: [{ name: "format", title: "Кто будет читать", options: FORMAT }] });
  if (values) {
    await makeAddress({ what, format: values.format, query, label });
  }
  return false;
}

export const liveLinksView = ({ links }) => html`<section class="panelbox"><h3>Числа для таблиц и Power BI</h3>
  <p class="muted">Таблица или программа сама берёт свежие числа по адресу. Показывает то, что видишь ты; ставок и денег людей в нём нет.
    Закрыть адрес можно в любой момент.</p>
  ${links.map(link => lineOf(html`<b>${link.label || WHAT[link.what]}</b> <span class="muted">${WHAT[link.what]},
    ${link.format.toUpperCase()},
    ${link.last_used ? `читали ${ago(link.last_used)}` : "ещё не читали"}</span>`, [["live-remove", "Закрыть", { id: link.id }]]))}
  <button type="button" class="primary" data-act="live-new">${icon("link", 16)} Новый адрес</button></section>`;

export const LIVE_ACTIONS = {
  async "live-new"() {
    const values = await ask({ title: "Новый адрес", button: "Сделать адрес", fields: [
      { name: "what", title: "Что отдавать", options: Object.entries(WHAT).filter(([name]) => name !== "chart") },
        { name: "format", title: "Кто будет читать", options: FORMAT },
      { name: "project", title: "Записи какого проекта", options: [["", "все"], ...activeProjects()] },
        { name: "label", title: "Где он будет стоять", required: true }] });
    if (values) {
      await makeAddress({ ...values, query: values.what === "items" && values.project ? { project: values.project } : {} });
      changed();
    }
  },
  async "live-remove"({ id }) {
    if (await askSure("Закрыть адрес?", "Таблица, которая его читает, перестанет обновляться.", "Закрыть")) {
      await api("export_link_remove", { id: Number(id) });
      changed();
    }
  },
};
