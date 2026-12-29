// «План, оценка, факт» (spec TR-06): three numbers side by side for a person or a project; a tap on a number shows what it is made of.
import { redraw } from "tracker/hooks";
import { durationText, html, raw, shortDate } from "tracker/base";
import { api, personName, projectTitle, state } from "tracker/api";
import { avatar } from "tracker/views";
import { columnTitle, countFor, headCells, rangeHead, scaleSelect, settingSelect } from "tracker/scale_parts";

const SIDE_LABEL = { plan: "План", estimate: "Оценка", actual: "Факт" };

let opened = null;

const queryOf = filter =>
  ({ scale: filter.scale || "week", count: countFor(filter.scale || "week"),
  ...Object.fromEntries(["from", "by", "unit", "project"].filter(name => filter[name])
  .map(name => [name, filter[name]])), ...(filter.portfolio ? { portfolio: Number(filter.portfolio) } : {}) });

export const loadCompare = async ({ filter }) => {
  const [compare, { portfolios }] = await Promise.all([api("load_compare", queryOf(filter)),
    api("portfolios").catch(() => ({ portfolios: [] }))]);
  return { compare, portfolios };
};

const moneyText = (value, currency) => new Intl.NumberFormat("ru", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

function cellText({ value, shown }, { unit, currency }) {
  if (!value) {
    return "0";
  }
  return unit === "money" ? moneyText(shown, currency) : unit === "percent" ? shown === null ? "нет часов" : `${shown} %` : `${shown} ч`;
}

const nameOf = (compare, name) => compare.by === "project" ? projectTitle(name) || "Без проекта"
  : name.startsWith("place:") ? compare.places.find(place => `place:${place.id}` === name)?.title || "Место" : name ? personName(name)
    : "Никто";

function threeRows({ row, compare, title, isTotal }) {
  const sides = Object.keys(SIDE_LABEL).filter(side => row[side]);
  // The three bars of one cell share one scale: the greatest number of the row.
  const most = Math.max(1, ...sides.flatMap(side => row[side].map(cell => cell.value)));
  return html`<tr class="${isTotal ? "plangroup" : ""}"><th>${compare.by === "person" && !isTotal && !row.name.startsWith("place:")
    && row.name ? avatar(row.name) : ""} ${title}</th>
    ${compare.columns.map((column, index) => html`<td class="threecell">${sides.map(side => {
      const cell = row[side][index];
      const key = JSON.stringify([isTotal ? null : row.name, side, index]);
      return html`<button type="button" class="side-${side} ${opened?.key === key ? "open"
        : ""}" data-act="compare-open" data-key="${key}" ${cell.value ? "" : raw("disabled")}
        title="${title}, ${columnTitle(column, compare.scale)}. ${SIDE_LABEL[side]}: ${cellText(cell, compare)}"><i
          style="width:${cell.value / most * 100}%"></i><span>${cellText(cell, compare)}</span></button>`;
    })}</td>`)}</tr>`;
}

const settingsOf = filter => JSON.stringify(queryOf(filter));

function openedPanel(compare, filter) {
  // The numbers of another week or unit are not explained by the lines that were opened before.
  if (!opened?.answer || opened.settings !== settingsOf(filter)) {
    return "";
  }
  const { answer, row, side, column } = opened;
  const valueOf = value => compare.unit === "money" ? moneyText(value / 100, compare.currency) : durationText(Math.round(value)) || "0";
  const wordsOf = { plan: part => html`${projectTitle(part.project)}${part.person ? `, ${personName(part.person)}`
    : ""}: ${shortDate(part.start_date)} – ${shortDate(part.end_date)} ${part.title}`,
    estimate: part => html`<a href="#/item/${part.code}">${part.code} ${part.title}</a>`,
    actual: part => html`${shortDate(part.day)} ${personName(part.person)}: ${part.code
      ? html`<a href="#/item/${part.code}">${part.code}</a>` : projectTitle(part.project)} ${part.title}` };
  return html`<section class="panelbox compareparts"><h3>${SIDE_LABEL[side]}, ${row === null ? "все вместе" : nameOf(compare, row)},
    ${columnTitle(compare.columns[column], compare.scale)}: ${valueOf(answer.total)}</h3>
    <table class="table"><tbody>${answer.parts.map(part =>
      html`<tr><td>${wordsOf[side](part)}</td><td>${valueOf(part.value)}</td></tr>`)}</tbody></table></section>`;
}

export function compareView({ compare, portfolios }, filter) {
  const page = "workload";
  const rows = compare.rows.filter(row => Object.keys(SIDE_LABEL).some(side => row[side]?.some(cell => cell.value)));
  return html`<div class="overview wide"><div class="scalebar">${scaleSelect(page, filter, "week")}
      ${settingSelect({ page, filter, name: "by", title: "Строки", options: [["", "по людям"], ["project", "по проектам"]] })}
      ${settingSelect({ page, filter, name: "unit", title: "Единицы",
        options: [["", "в часах"], ["percent", "в процентах от возможного"], ...(state.start.money ? [["money", "в деньгах"]] : [])] })}
      ${settingSelect({ page, filter, name: "project", title: "Проект",
        options: [["", "все проекты"], ...state.start.projects.filter(project => project.status === "active")
        .map(project => [project.key, project.title])] })}
      ${settingSelect({ page, filter, name: "portfolio", title: "Портфель",
        options: [["", "все портфели"], ...portfolios.map(entry => [entry.id, entry.title])] })}</div>
    ${rangeHead(page, filter, compare)}
    <div class="legend">${Object.entries(SIDE_LABEL).filter(([side]) => side !== "plan" || compare.sees_plan)
      .map(([side, title]) => html`<span><i class="side-${side}"></i>${title}</span>`)}</div>
    ${rows.length ? html`<div class="sheetbox"><table class="workload"><thead><tr><th>${compare.by === "person" ? "Кто"
      : "Проект"}</th>${headCells(compare)}</tr></thead>
      <tbody>${rows.map(row => threeRows({ row, compare, title: nameOf(compare, row.name) }))}</tbody><tfoot>${threeRows(
        { row: compare.total, compare, title: "Все вместе", isTotal: true })}</tfoot></table></div>`
    : html`<p class="muted">За это время нет ни плана, ни оценок, ни записанного времени.</p>`}
    ${openedPanel(compare, filter)}
    <details class="muted hintline"><summary>Что сравнивается</summary><p>План: занятость из «Плана людей». Оценка: оценки записей по их
      дням. Факт: записанное время.</p></details></div>`;
}

export const COMPARE_ACTIONS = {
  async "compare-open"({ key }, { route }) {
    if (opened?.key === key) {
      opened = null;
      redraw();
      return;
    }
    const [row, side, column] = JSON.parse(key);
    opened = { key, row, side, column, settings: settingsOf(route.filter),
      answer: await api("load_compare_parts", { ...queryOf(route.filter), ...(row === null ? {} : { row }), side, column }) };
    redraw();
  },
};
