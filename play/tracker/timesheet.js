// «Мой табель» and «Табели» (spec TR-06): a week as a grid, handing it in, accepting. The server: Tools/Tracker/core/timesheets.mjs.
import { changed, redraw } from "tracker/hooks";
import { addDays, csvLine, durationText, html, icon, isoDate, parseDuration, saveFile, shortDate, toast } from "tracker/base";
import { api, attempt, isOwner, personName, projectTitle, state } from "tracker/api";
import { avatar } from "tracker/views";
import { ask, askSure } from "tracker/dialogs";
import { isNarrow, placeWith } from "tracker/scale_parts";

const WEEK = 7;
const STATE_LABEL = { open: "не сдан", sent: "ждёт проверки", returned: "возвращён", approved: "принят" };
const DAY_NAME = new Intl.DateTimeFormat("ru", { weekday: "short", day: "numeric", month: "numeric" });
const BILLABLE_MARK = { yes: "да", no: "нет", part: "частично", "": "как у проекта" };

let chosenDay = "";

export const loadSheet = ({ filter }) => api("timesheet",
  { ...(filter.week ? { week: filter.week } : {}), ...(filter.person ? { person: filter.person } : {}) });

const isMine = sheet => sheet.person === state.start.me.person;
const canWrite = sheet => isMine(sheet) && ["open", "returned"].includes(sheet.state);
const cellText = minutes => minutes ? String(Math.round(minutes / 0.6) / 100) : "";
const dayTitle = day => DAY_NAME.format(new Date(`${day}T12:00`));
const lineTitle = (line, sheet) => html`${line.code ? html`<a href="#/item/${line.code}">${line.code}</a> ${line.title}`
  : html`<b>${projectTitle(line.project)}</b> <span class="muted">без записи</span>`}${line.kind
  ? html` <span class="mark">${sheet.kinds.find(kind => kind.id === line.kind)?.title || "другой вид"}</span>` : ""}`;

function sheetCell(sheet, line, index) {
  const day = sheet.days[index];
  if (!canWrite(sheet)) {
    return durationText(line.days[index]) || "–";
  }
  return html`<input name="cell ${line.target} ${line.kind} ${day}" data-sheet-cell="${line.target}" data-kind="${line.kind}"
    data-day="${day}" value="${cellText(line.days[index])}" inputmode="decimal"
    autocomplete="off" aria-label="${line.code || projectTitle(line.project)}, ${dayTitle(day)}, часов">`;
}

const lineTools = (sheet, line) => canWrite(sheet)
  ? html`<button type="button" class="ghost small" data-act="sheet-line" data-target="${line.target}" data-kind="${line.kind}"
  title="Слова, «оплачивается», убрать строку">⋯</button>` : "";
const lineNote = line => html`${line.is_suggested ? html`<small class="muted">была на прошлой неделе</small>` : ""}${line.note
  || line.entry_notes.length
  ? html`<small class="muted">${line.note || line.entry_notes.join("; ")}</small>` : ""}<small class="muted">оплачивается:
    ${BILLABLE_MARK[line.billable]}</small>`;

function weekTable(sheet) {
  return html`<div class="sheetbox"><table class="timesheet"><thead><tr><th>На
    что</th>${sheet.days.map(day => html`<th class="${day === isoDate(new Date()) ? "nowcolumn"
    : ""}">${dayTitle(day)}</th>`)}<th>Всего</th><th></th></tr></thead>
    <tbody>${sheet.lines.map(line => html`<tr class="${line.is_suggested ? "suggested"
      : ""}"><th>${lineTitle(line,
      sheet)}${lineNote(line)}</th>${sheet.days.map((_, index) => html`<td>${sheetCell(sheet, line, index)}</td>`)}
      <td class="linetotal">${durationText(line.total) || "0"}</td><td>${lineTools(sheet, line)}</td></tr>`)}</tbody>
    <tfoot><tr><th>За день</th>${sheet.total.map((minutes, index) => html`<td class="${sheet.limits[index] && minutes > sheet.limits[index]
      ? "late" : ""}">${durationText(minutes) || "0"}
      <small class="muted">${sheet.limits[index] ? `из ${durationText(sheet.limits[index])}`
        : "выходной"}</small></td>`)}<td><b>${durationText(sheet.total.reduce((sum, minutes) => sum + minutes, 0))
        || "0"}</b></td><td></td></tr></tfoot></table></div>`;
}

// On a phone seven columns do not fit: one day at a time.
function dayList(sheet) {
  const today = isoDate(new Date());
  const day = sheet.days.includes(chosenDay) ? chosenDay : sheet.days.includes(today) ? today : sheet.days[0];
  const index = sheet.days.indexOf(day);
  return html`<div class="filters flat">${sheet.days.map((name, place) => html`<button type="button" class="chipbutton ${name === day ? "on"
    : ""}" data-act="sheet-day" data-day="${name}">${dayTitle(name)}
      ${sheet.total[place] ? html`<small>${durationText(sheet.total[place])}</small>` : ""}</button>`)}</div>
    ${sheet.lines.map(line => html`<div class="sheetline"><div>${lineTitle(line, sheet)}${lineNote(line)}</div>${sheetCell(sheet, line,
      index)}${lineTools(sheet, line)}</div>`)}
    <p>За день: <b>${durationText(sheet.total[index]) || "0"}</b> <span class="muted">${sheet.limits[index]
      ? `из ${durationText(sheet.limits[index])}` : "выходной"}</span>.
      За неделю: <b>${durationText(sheet.total.reduce((sum, minutes) => sum + minutes, 0)) || "0"}</b></p>`;
}

function stateLine(sheet) {
  const who = sheet.reviewers.map(personName).join(", ");
  const words = { open: who ? `Проверяет: ${who}` : "Проверять некому: сдавать не обязательно",
    sent: `Сдан${who ? `, проверяет ${who}` : ""}. Время этой недели закрыто`,
    returned: `Вернул ${personName(sheet.reviewer)}: ${sheet.words}`, approved: `Принял ${personName(sheet.reviewer)}` }[sheet.state];
  return html`<p class="sheetstate state-${sheet.state}"><b>${STATE_LABEL[sheet.state]}</b> <span>${words}</span></p>`;
}

export function sheetView(sheet, filter) {
  const week = step => placeWith("time", filter, { week: addDays(sheet.week, step * WEEK) });
  return html`<div class="overview wide"><div class="calendarhead"><a class="ghost" href="${week(-1)}"
    aria-label="Прошлая неделя">‹</a><h2>${shortDate(sheet.week)} – ${shortDate(sheet.days[WEEK - 1])}</h2>
      <a class="ghost" href="${week(1)}" aria-label="Следующая неделя">›</a><a class="ghost" href="${placeWith("time", filter,
        { week: "" })}">Эта неделя</a></div>
    ${isMine(sheet) ? "" : html`<h3>${avatar(sheet.person)} ${personName(sheet.person)}</h3>`}${stateLine(sheet)}
    ${sheet.running.map(entry => html`<p class="muted">Счётчик идёт: ${entry.code || projectTitle(entry.project)}. Время встанет в табель,
      когда остановишь.
      ${isMine(sheet) ? html`<button type="button" class="ghost small" data-act="timer-stop">Остановить</button>` : ""}</p>`)}
    <form data-form="sheet">${sheet.lines.length ? isNarrow() ? dayList(sheet) : weekTable(sheet)
      : html`<p class="muted">Строк пока нет. Добавь проект или запись: дальше просто пиши часы в клетки.</p>`}</form>
    <div class="actions">${canWrite(sheet)
      ? html`<button type="button" class="ghost" data-act="sheet-add">${icon("plus", 16)} Строка</button>
      <button type="button" class="ghost" data-act="sheet-prefill">Взять часы прошлой недели</button><button type="button" class="primary"
        data-act="sheet-submit">Сдать табель</button>` : ""}
      ${isMine(sheet) && sheet.state === "sent" ? html`<button type="button" class="ghost" data-act="sheet-recall">Отозвать</button>` : ""}
      ${sheet.can_review && sheet.state === "sent"
        ? html`<button type="button" class="primary" data-act="sheet-review" data-decision="approved">Принять</button>
        <button type="button" class="ghost" data-act="sheet-review" data-decision="returned">Вернуть…</button>` : ""}
      ${sheet.can_review && sheet.state === "approved"
        ? html`<button type="button" class="ghost" data-act="sheet-review" data-decision="open">Открыть снова</button>` : ""}</div></div>`;
}

// ---------------------------------------------------------------- all sheets

export async function loadSheets({ filter }) {
  const [sheets, reviewers] = await Promise.all(
    [api("timesheets", { weeks: isNarrow() ? 2 : 5, ...(filter.week ? { week: filter.week } : {}),
    ...(filter.state ? { state: filter.state } : {}) }), api("time_reviewers")]);
  return { ...sheets, reviewers };
}

export function sheetsView({ weeks, people, rows, reviewers }, filter) {
  const page = "time";
  const chip = (value, title) => html`<a class="chipbutton ${(filter.state || "") === value ? "on"
    : ""}" href="${placeWith(page, filter, { state: value })}">${title}</a>`;
  const cell = (person, week) => {
    const row = rows.find(entry => entry.person === person && entry.week === week);
    return html`<td>${row ? html`<a class="sheetcell state-${row.state}" href="${placeWith(page, { part: "sheet" },
      { person, week })}"><b>${durationText(row.minutes) || "0"}</b> <span class="muted">из ${durationText(row.limit) || "0"}</span>
      <span class="sheetword">${STATE_LABEL[row.state]}</span></a>` : ""}</td>`;
  };
  return html`<div class="overview wide"><div class="filters flat">${chip("", "Все")}${Object.entries(STATE_LABEL)
    .map(([value, title]) => chip(value, title))}
      <button type="button" class="ghost" data-act="sheets-csv">Скачать CSV</button>${isOwner()
        ? html`<button type="button" class="ghost" data-act="sheet-reviewers">Кто проверяет…</button>` : ""}</div>
    ${reviewers.common.length || reviewers.people.length ? ""
      : html`<p class="muted">Проверяющих нет: табели можно вести, сдавать их не просят.</p>`}
    ${people.length ? html`<div class="sheetbox"><table
      class="timesheet"><thead><tr><th>Кто</th>${weeks.map(week => html`<th>${shortDate(week)}</th>`)}</tr></thead>
      <tbody>${people.filter(person => rows.some(row => row.person === person))
        .map(person => html`<tr><th>${avatar(person)}
        ${personName(person)}</th>${weeks.map(week => cell(person, week))}</tr>`)}</tbody></table></div>` : ""}</div>`;
}

const LINE_FIELDS = line => [{ name: "note", title: "Слова", value: line.note, type: "area", rows: 2 },
  { name: "billable", title: "Оплачивается", value: ["yes", "no"].includes(line.billable) ? line.billable : "",
    options: [["", "как есть"], ["yes", "да"], ["no", "нет"]] },
  { name: "remove", title: "Убрать строку вместе с её временем", type: "flag" }];

export const SHEET_ACTIONS = {
  "sheet-day"({ day }) {
    chosenDay = day;
    redraw();
  },
  async "sheet-add"(_, { extra }) {
    const live = extra.kinds.filter(kind => !kind.archived);
    const values = await ask({ title: "Строка табеля", button: "Добавить",
      fields: [{ name: "project", title: "Проект",
      options: [["", "–"], ...state.start.projects.filter(project => project.status === "active")
      .map(project => [project.key, project.title])] }, { name: "code", title: "Или номер записи", hint: "T-12" },
      ...(live.length ? [{ name: "kind", title: "Вид", options: [["", "работа"], ...live.map(kind => [kind.id, kind.title])] }] : [])] });
    if (values && (values.code || values.project)) {
      await api("timesheet_line", { week: extra.week, target: values.code ? values.code.toUpperCase() : `project:${values.project}`,
        kind: Number(values.kind) || 0 });
      changed();
    }
  },
  async "sheet-line"({ target, kind }, { extra }) {
    const line = extra.lines.find(entry => entry.target === target && entry.kind === Number(kind));
    const values = await ask({ title: line.title || projectTitle(line.project), fields: LINE_FIELDS(line) });
    if (values) {
      await api("timesheet_line", { week: extra.week, target, kind: line.kind, ...(values.remove ? { remove: true }
        : { note: values.note, ...(values.billable ? { billable: values.billable === "yes" } : {}) }) });
      changed();
    }
  },
  async "sheet-prefill"(_, { extra }) {
    const { cells } = await api("timesheet_prefill", { week: extra.week, hours: true });
    toast(cells ? `Заполнено клеток: ${cells}` : "Брать нечего: на прошлой неделе часов нет или эти дни уже заполнены");
    changed();
  },
  async "sheet-submit"(_, { extra }) {
    const { reviewers } = await api("timesheet_submit", { week: extra.week });
    toast(reviewers?.length ? `Сдан. Проверит ${reviewers.map(personName).join(", ")}` : "Сдан");
    changed();
  },
  async "sheet-recall"(_, { extra }) {
    await api("timesheet_recall", { week: extra.week });
    changed();
  },
  async "sheet-review"({ decision }, { extra }) {
    const values = decision === "returned"
      ? await ask({ title: "Вернуть табель", fields: [{ name: "words", title: "Что поправить", type: "area", required: true }],
      button: "Вернуть" })
      : decision === "open" ? await askSure("Открыть неделю снова?", "Человек сможет менять время и сдать табель ещё раз.", "Открыть") : {};
    if (values) {
      await api("timesheet_review", { person: extra.person, week: extra.week, decision, ...(values.words ? { words: values.words } : {}) });
      changed();
    }
  },
  async "sheet-reviewers"(_, { extra }) {
    const people = state.start.people.filter(person => person.active && person.role !== "guest");
    const pairs = people.map(person => [person.id, person.name]);
    const { reviewers } = extra;
    const values = await ask({ title: "Кто проверяет табели",
      text: "Кому не выбрано своё, тех проверяют общие. Никого не выбрано: табели сдавать не просят.", fields: [
      { name: "common", title: "Проверяют всех", type: "checks", options: pairs, value: reviewers.common },
      ...people.map(person => ({ name: `person:${person.id}`, title: `Проверяет: ${person.name}`,
        options: [["", "общие"], ...pairs.filter(([id]) => id !== person.id)],
        value: reviewers.people.find(row => row.person === person.id)?.reviewer || "" }))] });
    if (!values) {
      return;
    }
    await api("time_reviewers_set", { reviewers: values.common });
    for (const person of people) {
      const now = values[`person:${person.id}`];
      if (now !== (reviewers.people.find(row => row.person === person.id)?.reviewer || "")) {
        await api("time_reviewers_set", { person: person.id, reviewers: now ? [now] : [] });
      }
    }
    changed();
  },
  "sheets-csv"(_, { extra }) {
    const lines = [["Кто", "Неделя с", "Состояние", "Часы", "Оплачивается, ч", "Может, ч", "Проверил", "Слова"],
      ...extra.rows.map(row => [personName(row.person), row.week, STATE_LABEL[row.state],
      ...[row.minutes, row.billable, row.limit].map(minutes => Math.round(minutes / 0.6) / 100), row.reviewer ? personName(row.reviewer)
        : "", row.words])];
    saveFile(`табели ${extra.weeks[0]}.csv`, `\uFEFF${lines.map(csvLine).join("\r\n")}`, "text/csv");
  },
};

export const SHEET_FORMS = { sheet: () => {} };

// A cell says how much in all went on that day.
export function sheetCellChanged(target) {
  const { sheetCell: line, kind, day } = target.dataset;
  if (!line) {
    return false;
  }
  attempt(async () => {
    await api("timesheet_set", { target: line, kind: Number(kind), day, minutes: parseDuration(target.value) });
    changed();
  });
  return true;
}
