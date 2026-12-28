// HB-01: what the other tools of the studio know about a game. The snapshots come from Tools/Tracker/showcase.mjs, all in one shape,
// so a new tool appears here by itself. Every function returns safe HTML.
import { ago, fullTime, html, icon, raw } from "tracker/base";
import { label } from "tracker/api";

const ORDER = ["players", "errors", "store", "builds", "tests", "config", "docs", "boards"];
const OLD_MS = 24 * 3600000;

const placeOf = ({ source }) => (ORDER.includes(source) ? ORDER.indexOf(source) : ORDER.length);

function entryView(entry, source, index) {
  const name = entry.link ? html`<a href="${entry.link}">${entry.text}</a>` : html`<span>${entry.text}</span>`;
  const side = entry.item ? html`<a class="recorded" href="#/item/${entry.item.code}">${entry.item.code}, ${label(entry.item.status)}</a>`
    : entry.bug ? html`<button type="button" class="ghost" data-act="fact-bug" data-source="${source}" data-index="${index}">${icon("bug", 16)} Завести баг</button>` : "";
  return html`<li><div>${name}${entry.note ? html`<small>${entry.note}</small>` : ""}</div>${side}</li>`;
}

function chartView(chart, note) {
  const most = Math.max(1, ...chart);
  return html`<div class="factchart" role="img" aria-label="${note}: ${chart.join(", ")}">${chart.map(value =>
    html`<i style="height:${Math.round(value / most * 100)}%" title="${value}"></i>`)}</div><small>${note}, больше всего ${most}</small>`;
}

function toolView({ source, title, note, taken, rows, chart, chart_note: chartNote, list, link, link_text: linkText }) {
  const isOld = Date.now() - taken > OLD_MS;
  return html`<section class="panelbox fact" data-source="${source}"><h3>${title}</h3>${note ? html`<p class="muted">${note}</p>` : ""}
    <dl>${rows.map(row => html`<div class="${row.tone ? `tone-${row.tone}` : ""}"><dt>${row.name}</dt><dd><b>${row.value}</b>${row.note ? html`<small>${row.note}</small>` : ""}</dd></div>`)}</dl>
    ${chart.length > 1 ? chartView(chart, chartNote) : ""}
    ${list.length ? html`<ul>${list.map((entry, index) => entryView(entry, source, index))}</ul>` : ""}
    <footer>${link ? html`<a href="${link}">${linkText || "Открыть"} ${icon("link", 14)}</a>` : raw("<span></span>")}
    <small class="${isOld ? "late" : ""}" title="${fullTime(taken)}">снято ${ago(taken)}</small></footer></section>`;
}

export function gameView(facts, problem = "") {
  if (problem) {
    return html`<section class="panelbox"><h3>Что знают инструменты</h3><p class="late">Не загрузилось: ${problem}</p></section>`;
  }
  const sorted = [...facts].sort((first, second) => placeOf(first) - placeOf(second));
  return sorted.length ? html`<div class="facts">${sorted.map(toolView)}</div>` : "";
}

// One line for the tile of a project: the main number of the players and the errors.
export function gameLine(numbers) {
  const main = source => numbers.find(entry => entry.source === source)?.main;
  const parts = [main("players") ? html`играли вчера <b>${main("players").value}</b>` : null,
    main("errors") && main("errors").value !== "0" ? html`<span class="late">ошибок за неделю ${main("errors").value}</span>` : null,
    main("store") ? html`установок ${main("store").value}` : null].filter(Boolean);
  return parts.length ? html`<p class="muted">${parts.map((part, index) => html`${index ? " · " : ""}${part}`)}</p>` : "";
}

export function bugFrom(facts, { source, index }) {
  return facts.find(fact => fact.source === source)?.list[Number(index)]?.bug;
}

