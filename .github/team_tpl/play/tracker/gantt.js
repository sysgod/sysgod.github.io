// «Сроки»: a table on the left, bars on a time scale on the right. How it looks is chosen in plan_view.js, how it is dragged is in
// gantt_drag.js, work
// days, links and the critical chain come from the server (operation plan).
import { addDays, dayNumber, fromIso, html, isoDate, raw, shortDate } from "tracker/base";
import { canEdit, isClosed, personName, state } from "tracker/api";
import { avatar, empty, PRIORITY_LABEL, typeMark } from "tracker/views";
import { localDue, localStart } from "tracker/clock";
import { listFields, orderedValues, SCALES, scaleName, tonesOf, valueOf, valueTitle, viewOf, viewPanel } from "tracker/plan_view";

export const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const MOST_DAYS = 4000;
const MOST_HOUR_DAYS = 120;
const MOST_WIDTH = 60;
const FIELD_WIDTH = { assignee: 44, days: 62, start_date: 74, due_date: 74, status: 104, priority: 92, slack: 62, late: 86 };
const isFinger = () => matchMedia("(pointer: coarse)").matches;
export const lineHeight = () => isFinger() ? 44 : 34;

// What is on the screen now: the drag and the buttons read it.
export const shownPlan = { items: new Map(), project: "", plan: null, lines: [], begin: "", width: 28, scale: "days", view: null,
  isOutside: false };

let isPanelOpen = false;
document.addEventListener("toggle", event => {
  if (event.target.matches?.(".planview")) {
    isPanelOpen = event.target.open;
  }
}, true);

const hourShare = time => time ? (Number(time.slice(0, 2)) + Number(time.slice(3)) / 60) / 24 : 0;

// A record stands on whole days; with hours it stands on its hours, by the clock of whoever looks.
function placed(item) {
  const [start, due] = [localStart(item), localDue(item)];
  const from = start.day || due.day;
  const to = due.day && due.day >= from ? due.day : from;
  const isTimed = !!(due.time || start.time);
  const first = dayNumber(from) + hourShare(start.day ? start.time : "");
  const last = due.time && due.day ? dayNumber(to) + hourShare(due.time) : dayNumber(to) + 1;
  // Only an hour of the end and no start: one hour before it.
  const open = !start.day && due.time ? last - 1 / 24 : first;
  return { ...item, from, to, first: Math.min(open, last - 1 / 48), last, isTimed };
}

function headOf(days, width, today) {
  const cell = (index, text, title, more = "") => html`<span class="${more}" style="left:${index * width}px;width:${Math.max(width,
    18)}px">${title
    ? html`<b>${title}</b>` : ""}${text}</span>`;
  if (width > 200) {
    return days.map((day, index) => html`${cell(index, "", `${WEEKDAYS[fromIso(day).getDay()]}, ${shortDate(day)}`, "day")}${[0, 3, 6, 9,
      12, 15, 18, 21].map(hour =>
      html`<span class="hour" style="left:${(index + hour / 24) * width}px;width:${width / 8}px">${String(hour).padStart(2,
        "0")}</span>`)}`);
  }
  if (width < 2.5) {
    const isYears = width < 1;
    const isStart = day => day.endsWith("-01") && (isYears ? day.slice(5, 7) === "01" : Number(day.slice(5, 7)) % 3 === 1);
    // The name of the first, cut piece only when it does not run into the next one.
    const isFirstNamed = !days.slice(0, Math.ceil(95 / width)).some(isStart);
    return days.map((day, index) => {
      const monthNumber = Number(day.slice(5, 7));
      return isStart(day) || (index === 0 && isFirstNamed) ? cell(index, "", isYears ? day.slice(0, 4)
        : `${Math.ceil(monthNumber / 3)} кв. ${day.slice(0, 4)}`) : "";
    });
  }
  return days.map((day, index) => {
    const isMonth = day.endsWith("-01") || index === 0;
    const isNumber = width > 20 || (width > 8 && fromIso(day).getDay() === 1);
    return isMonth || isNumber ? cell(index, isNumber ? Number(day.slice(8)) : "", isMonth
      ? `${MONTHS[Number(day.slice(5, 7)) - 1]}${width < 20
      ? ` ${day.slice(2, 4)}` : ""}` : "", `${day === today && isNumber ? "today" : ""} ${width > 20 && isOff(day) ? "weekend" : ""}`) : "";
  });
}

// ---------------------------------------------------------------- days off

const covers = (row, day) => row.start_date <= day && day <= row.end_date;

export function isOff(day) {
  const { plan } = shownPlan;
  if (!plan) {
    return [0, 6].includes(fromIso(day).getDay());
  }
  const rows = plan.days_off.filter(row => covers(row, day));
  return !rows.some(row => row.kind === "work") && (rows.length > 0 || !plan.settings.workdays.includes(fromIso(day).getDay() || 7));
}

function offStripes(days, width) {
  if (width < 4 || !shownPlan.plan) {
    return "";
  }
  const stripes = [];
  days.forEach((day, index) => {
    if (isOff(day)) {
      const last = stripes[stripes.length - 1];
      if (last && last.start + last.count === index) {
        last.count += 1;
      } else {
        stripes.push({ start: index, count: 1 });
      }
    }
  });
  return stripes.map(stripe => html`<i class="offday" style="left:${stripe.start * width}px;width:${stripe.count * width}px"></i>`);
}

// Days when the one who does the record is away: a stripe in its row.
function awayStripes(item, index, { left, height }) {
  const rows = (shownPlan.plan?.away || []).filter(row => row.person === item.assignee && item.assignee);
  return rows.map(row => html`<i class="awayday" title="${personName(row.person)}: отпуск"
    style="top:${index * height}px;height:${height}px;left:${left(dayNumber(row.start_date))}px;width:${
    left(dayNumber(row.end_date) + 1) - left(dayNumber(row.start_date))}px"></i>`);
}

// ---------------------------------------------------------------- rows

const RANK = { blocker: 0, high: 1, normal: 2, low: 3 };
const SORTS = {
  start: (left, right) => left.first - right.first || left.last - right.last,
  due: (left, right) => left.last - right.last || left.first - right.first,
  title: (left, right) => left.title.localeCompare(right.title, "ru"),
  priority: (left, right) => RANK[left.priority] - RANK[right.priority] || left.first - right.first,
  position: () => 0,
};

// Subtasks stand under their record when it is in the same row group.
function nested(items) {
  const inside = new Set(items.map(item => item.code));
  const below = parent => items.filter(item => item.parent === parent);
  const walk = (item, depth) => [{ item, depth }, ...(depth < 5 ? below(item.code) : []).flatMap(child => walk(child, depth + 1))];
  return items.filter(item => !item.parent || !inside.has(item.parent)).flatMap(item => walk(item, 0));
}

function linesOf(items, view, options) {
  const shown = view.subtasks === "hide" ? items.filter(item => !item.parent) : items;
  const sorted = [...shown].sort(SORTS[view.sort] || SORTS.start);
  const flat = list => view.subtasks === "nested" ? nested(list) : list.map(item => ({ item, depth: 0 }));
  if (view.rows === "none") {
    return flat(sorted);
  }
  // A subtask without a section of its own stands with its record.
  const known = new Map(sorted.map(item => [item.code, item]));
  const laneValue = (item, depth = 0) => valueOf(item, view.rows) === "" && view.subtasks === "nested" && known.has(item.parent)
    && depth < 5
    ? laneValue(known.get(item.parent), depth + 1) : valueOf(item, view.rows);
  const values = new Set(sorted.map(item => laneValue(item)));
  return orderedValues(view.rows, sorted, options).filter(value => values.has(value)).flatMap(value => {
    const own = sorted.filter(item => laneValue(item) === value);
    return [{ group: valueTitle(view.rows, value, options), value, count: own.length, first: Math.min(...own.map(item => item.first)),
      last: Math.max(...own.map(item => item.last)) }, ...flat(own)];
  });
}

// ---------------------------------------------------------------- links

const SAFE = /^[\w.-]+$/;

function arrowsOf(place, view) {
  const { plan } = shownPlan;
  const links = plan ? plan.links : [...place.values()].flatMap(({ item }) => (item.waits_for || []).map(code => ({ blocker: code,
    blocked: item.code, kind: "fs" })));
  return links.filter(link => place.has(link.blocker) && place.has(link.blocked) && SAFE.test(link.blocker)
    && SAFE.test(link.blocked)).map(link => {
    const [source, target] = [place.get(link.blocker), place.get(link.blocked)];
    const kind = link.kind || "fs";
    const isFromEnd = kind === "fs" || kind === "ff";
    const isToEnd = kind === "ff" || kind === "sf";
    const startX = isFromEnd ? source.stop : source.start;
    const stopX = isToEnd ? target.stop + 2 : target.start - 2;
    const firstX = startX + (isFromEnd ? 8 : -8);
    const lastX = stopX + (isToEnd ? 8 : -8);
    const middleY = target.y + (source.y < target.y ? -1 : 1) * lineHeight() / 2;
    const isDirect = isToEnd ? firstX >= lastX : firstX <= lastX;
    const path = isDirect ? `M${startX} ${source.y} H${firstX} V${target.y} H${stopX}`
      : `M${startX} ${source.y} H${firstX} V${middleY} H${lastX} V${target.y} H${stopX}`;
    const isBad = plan ? link.broken : source.stop > target.start;
    const isMain = view.critical && link.critical;
    const names = `${isBad ? "bad" : ""} ${isMain ? "critical" : ""}`;
    return `<path d="${path}" marker-end="url(#${isMain ? "arrowmain" : isBad ? "arrowbad" : "arrow"})" class="${names}"/>${canEditPlan()
      ? `<path d="${path}" class="hit" data-link="${link.blocker} ${link.blocked}"><title>${link.blocker} → ${link.blocked}</title></path>`
      : ""}`;
  });
}

const canEditPlan = () => !shownPlan.isOutside && canEdit();
const isDone = item => shownPlan.isOutside ? !!item.is_done : isClosed(item.status);
const canDrag = item => canEditPlan() && !isDone(item);

// ---------------------------------------------------------------- the table on the left

// Work days between the due date of the snapshot and the due date now, as the server counts them (operation baseline).
function lateDays(item) {
  const planned = shownPlan.plan?.snapshot?.items[item.code];
  if (!planned) {
    return null;
  }
  const [was, now] = [planned[1] || planned[0], item.due_date || item.start_date];
  const [first, last] = was <= now ? [was, now] : [now, was];
  const count = Array.from({ length: dayNumber(last) - dayNumber(first) }, (_, index) => addDays(first,
    index)).filter(day => !isOff(day)).length;
  return was <= now ? count : -count;
}

function fieldCell(item, name, options) {
  const { plan } = shownPlan;
  const days = plan?.days[item.code] ?? Math.max(1, dayNumber(item.to) - dayNumber(item.from) + 1);
  const late = name === "late" ? lateDays(item) : null;
  const readers = {
    assignee: () => item.assignee ? avatar(item.assignee) : "",
    days: () => canDrag(item) ? html`<input type="number" min="1" max="1000" value="${days}" data-plan-days="${item.code}"
      aria-label="Дней, ${item.code}">` : days,
    start_date: () => item.start_date ? shortDate(item.start_date) : "", due_date: () => item.due_date ? shortDate(item.due_date) : "",
    priority: () => PRIORITY_LABEL[item.priority], slack: () => plan?.slack[item.code] ?? "",
    late: () => late === null ? "" : late > 0 ? html`<b class="late">+${late} дн.</b>` : late < 0 ? html`<b class="early">${late} дн.</b>`
      : "в срок",
  };
  const text = readers[name] ? readers[name]() : valueOf(item, name) === "" ? "" : valueTitle(name, valueOf(item, name), options);
  return html`<span class="plancell" style="width:${FIELD_WIDTH[name] || 96}px">${text}</span>`;
}

const titleWidth = () => innerWidth <= 860 ? 150 : 250;
const listWidth = view => view.list ? titleWidth() + view.fields.reduce((sum, name) => sum + (FIELD_WIDTH[name] || 96), 0) : 0;

function planList(lines, view, options) {
  const names = Object.fromEntries(options.fieldTitles);
  const height = lineHeight();
  return html`<div class="planlist" style="width:${listWidth(view)}px"><div class="planhead"><span
    class="plantitle">Запись</span>${view.fields.map(name =>
    html`<span class="plancell" style="width:${FIELD_WIDTH[name] || 96}px">${names[name] || ""}</span>`)}</div>
    ${lines.map(line => line.group !== undefined ? html`<div class="planrow lanetitle" style="height:${height}px"><b
      class="plantitle">${line.group}</b>
      <span class="muted">${line.count}</span></div>`
    : html`<div class="planrow ${isDone(line.item) ? "closed" : ""}" data-code="${line.item.code}" style="height:${height}px"><span
    class="plantitle"
      style="padding-left:${6 + line.depth * 14}px">${canDrag(line.item) ? html`<label class="planpick"><input type="checkbox"
        data-pick="${line.item.code}"
        ${state.selected.has(line.item.code) ? raw("checked") : ""} aria-label="Выбрать ${line.item.code}"></label>`
          : ""}${!shownPlan.isOutside ? html`<a href="#/item/${line.item.code}"
        title="${line.item.title}">${line.depth ? "" : typeMark(line.item.type)}<span>${line.item.title}</span></a>`
          : html`<span>${line.item.title}</span>`}</span>
      ${view.fields.map(name => fieldCell(line.item, name, options))}</div>`)}</div>`;
}

// ---------------------------------------------------------------- the bars

function barOf(line, index, { left, view, tones, critical, height }) {
  const { item } = line;
  const isMilestone = item.subtype === "milestone";
  const start = left(item.first);
  const size = Math.max(6, left(item.last) - start - 2);
  const names = `${isDone(item) ? "closed" : ""} ${isMilestone ? "milestone" : ""} ${view.critical && critical.has(item.code) ? "critical"
    : ""} ${
    state.selected.has(item.code) ? "chosen" : ""}`;
  const attributes = canDrag(item)
    ? raw(`data-bar="${item.code}" data-from="${item.from}" data-to="${item.to}" data-started="${item.start_date ? 1 : ""}"`) : "";
  const hours = [localStart(item).time, localDue(item).time].filter(Boolean).join("–");
  const words = `${item.title}: ${shortDate(item.from)} – ${shortDate(item.to)}${hours ? `, ${hours}` : ""}${item.assignee
    ? `, ${personName(item.assignee)}` : ""}${item.subtasks ? `, подзадачи ${item.subtasks}` : ""}`;
  const inside = html`<span>${item.title}</span>${canDrag(item) && !isMilestone ? html`<i class="edge first" data-edge="first"></i><i
    class="edge last" data-edge="last"></i>` : ""}
    ${canDrag(item) ? html`<i class="joint before" data-edge="joint" data-from-end=""></i><i class="joint" data-edge="joint"
      data-from-end="1"></i>` : ""}`;
  const style = `--tone:${tones.get(valueOf(item, view.color)) || "var(--accent)"};top:${index * height
    + (height - 26) / 2}px;left:${start}px;width:${size}px`;
  return !shownPlan.isOutside ? html`<a class="bar ${names}" href="#/item/${item.code}" title="${words}" ${attributes}
    ${item.subtasks ? html`data-below="${item.subtasks}"` : ""} style="${style}">${inside}</a>`
    : html`<div class="bar ${names}" title="${words}" style="${style}">${inside}</div>`;
}

function plannedBar(item, index, { left, height }) {
  const planned = shownPlan.plan?.snapshot?.items[item.code];
  if (!planned) {
    return "";
  }
  const from = dayNumber(planned[0] || planned[1]);
  const to = dayNumber(planned[1] || planned[0]) + 1;
  return html`<i class="planned" title="По снимку: ${shortDate(planned[0] || planned[1])} – ${shortDate(planned[1] || planned[0])}"
    style="top:${index * height + height - 6}px;left:${left(from)}px;width:${Math.max(4, left(to) - left(from) - 2)}px"></i>`;
}

function criticalLine(plan, titles) {
  const chain = plan.links.filter(link => link.critical);
  const inChain = [...new Set(chain.flatMap(link => [link.blocker, link.blocked]))].sort((left, right) => (titles.get(left)?.first
    || 0) - (titles.get(right)?.first || 0));
  return html`<p class="planline">${plan.end ? html`Конец плана <b>${shortDate(plan.end)}</b> ` : ""}${inChain.length
    ? html`держится на записях: ${inChain.map((code, index) => html`${index ? " → " : ""}<a href="#/item/${code}">${code}</a>`)}`
    : "и ни от каких связей не зависит"}</p>`;
}

function snapshotLine(plan, items) {
  const late = items.map(lateDays).filter(days => days !== null);
  const added = items.filter(item => !plan.snapshot.items[item.code]).length;
  return html`<p class="planline">Снимок «${plan.snapshot.title}»: позже ${late.filter(days => days > 0).length}, раньше
    ${late.filter(days => days < 0).length},
    в срок ${late.filter(days => days === 0).length}${added ? `, добавлено ${added}` : ""}.</p>`;
}

function brokenLine(plan, isOutside) {
  const broken = (plan?.links || []).filter(link => link.broken);
  return broken.length && !isOutside ? html`<p class="planline late">Даты спорят со связями:
    ${broken.slice(0, 5).map((link, index) => html`${index ? ", " : ""}<a
    href="#/item/${link.blocked}">${link.blocked}</a> ждёт ${link.blocker}`)}${broken.length > 5 ? ` и ещё ${broken.length - 5}` : ""}.
      ${canEditPlan()
    ? html`<button type="button" class="ghost small" data-act="plan-settle">Сдвинуть ждущие</button>` : ""}</p>` : "";
}

function legend(view, values, tones, options) {
  return view.color === "type" ? "" : html`<p class="planline planlegend">${values.map(value => html`<span><i
    style="background:${tones.get(value)}"></i>${valueTitle(view.color, value, options)}</span>`)}</p>`;
}

function tray(items) {
  return html`<aside class="plantray" aria-label="Записи без дат"><b>Без дат: ${items.length}</b><p class="muted">${items.length
    ? "Перетащи на шкалу, запись получит день." : "У всех записей есть даты."}</p>
    ${items.slice(0, 200).map(item => html`<a class="trayitem t-${item.type}" href="#/item/${item.code}" ${canDrag(item)
      ? raw(`data-tray="${item.code}"`) : ""}>
    <span class="code">${item.code}</span> ${item.title}</a>`)}</aside>`;
}

function widthOf(scale, count, listSize, hasTray) {
  if (scale !== "all") {
    return SCALES[scale][1];
  }
  const room = (document.getElementById("content")?.clientWidth || innerWidth) - listSize - (hasTray && innerWidth > 860 ? 260 : 0) - 30;
  return Math.min(MOST_WIDTH, Math.max(0.3, Math.floor(room / count * 100) / 100));
}

// `count` days from `begin`. The view of the hours is a window around today, or the scale would be kilometres long.
function spanOf(dated, scale, today, listSize, hasTray) {
  const firstDay = [today, ...dated.map(item => item.from)].sort()[0];
  const lastDay = [today, ...dated.map(item => item.to)].sort().at(-1);
  if (scale === "all") {
    const count = Math.min(dayNumber(lastDay) - dayNumber(firstDay) + 5, MOST_DAYS);
    return { begin: addDays(firstDay, -2), count, width: widthOf(scale, count, listSize, hasTray) };
  }
  const width = widthOf(scale);
  const begin = scale === "hours" ? [addDays(today, -14), addDays(firstDay, -1)].sort().at(-1) : addDays(firstDay, scale === "years" ? -90
    : -3);
  const end = addDays(lastDay, Math.round(400 / width));
  const count = Math.max(dayNumber(end) - dayNumber(begin) + 1, Math.ceil(innerWidth / width));
  return { begin, count: Math.min(count, scale === "hours" ? MOST_HOUR_DAYS : MOST_DAYS), width };
}

export function drawPlan(items, { project = "", sections = [], plan = null, isOutside = false }) {
  const saved = viewOf(isOutside ? "outside" : project);
  const fieldTitles = isOutside ? [] : listFields(project);
  const view = { ...saved, rows: saved.rows || (sections.length ? "section" : "none"), ...(isOutside ? { fields: [], color: "type",
    tray: false } : {}) };
  Object.assign(shownPlan, { project, plan, isOutside });
  const options = { sections, project, fieldTitles };
  const scale = scaleName();
  const today = isoDate(new Date());
  const dated = items.filter(item => item.due_date || item.start_date).map(placed);
  const undated = items.filter(item => !item.due_date && !item.start_date);
  const { begin, count, width } = spanOf(dated, scale, today, listWidth(view), view.tray);
  const lines = linesOf(dated, view, options);
  Object.assign(shownPlan, { items: new Map(items.map(item => [item.code, item])), lines, begin, width, scale, view });
  const height = lineHeight();
  const left = number => (number - dayNumber(begin)) * width;
  const place = new Map(lines.flatMap((line, index) => line.item ? [[line.item.code, { item: line.item, y: index * height + height / 2,
    start: left(line.item.first),
    stop: left(line.item.last) }]] : []));
  const days = Array.from({ length: count }, (_, index) => addDays(begin, index));
  const values = orderedValues(view.color, dated, options);
  const tones = tonesOf(view.color, values);
  const critical = new Set((plan?.links || []).filter(link => link.critical).flatMap(link => [link.blocker, link.blocked]));
  const draw = { left, view, tones, critical, height };
  const size = Math.max(lines.length * height + 20, 200);
  const now = left(dayNumber(today) + hourShare(new Date().toTimeString().slice(0, 5)));
  const pressed = name => raw(isOutside ? `data-outside="${name}"` : name === "today" ? "data-act=\"plan-today\""
    : `data-act="scale" data-scale="${name}"`);
  return html`<div class="scalebar">${Object.entries(SCALES).map(([name, [title]]) => html`<button type="button"
    class="chipbutton ${name === scale ? "on" : ""}"
      ${pressed(name)}>${title}</button>`)}<button type="button" class="chipbutton" ${pressed("today")}>Сегодня</button>
    ${plan?.links.length && !isOutside ? html`<button type="button" class="chipbutton ${view.critical ? "on" : ""}"
      data-act="plan-critical">Критический путь</button>` : ""}
    ${!isOutside && (undated.length || view.tray) ? html`<button type="button" class="chipbutton ${view.tray ? "on" : ""}"
      data-act="plan-tray">Без дат · ${undated.length}</button>` : ""}
    ${!isOutside ? viewPanel({ project, view, plan, isOpen: isPanelOpen, canEdit: canEditPlan() }) : ""}</div>
    ${canEditPlan() && dated.length ? html`<p class="planline muted"><span class="finehint">Тяни полосу или её край. Кружок сбоку: протяни к
      другой полосе, получится связь. По пустому месту: новая запись.</span>
      <span class="fingerhint">Подержи полосу или пустое место и веди пальцем.</span></p>` : ""}
    ${view.critical && plan ? criticalLine(plan, new Map(dated.map(item => [item.code, item]))) : ""}
    ${plan?.snapshot ? snapshotLine(plan, dated) : ""}
    ${plan?.circles.length ? html`<p class="planline late">Ждут друг друга по кругу:
      ${plan.circles.map(codes => codes.join(" → ")).join("; ")}. Сдвиг эти связи не держит, убери одну.</p>` : ""}
    ${brokenLine(plan, isOutside)}
    ${legend(view, values, tones, options)}
    ${!dated.length && !view.tray ? empty("Нет записей со сроками",
      "Поставь в карточке «Начало» и «Срок»: запись появится полосой на этой шкале.")
    : html`<div class="planbox">${view.tray ? tray(undated) : ""}<div class="timeline" data-today="${scale === "hours" ? now
    : left(dayNumber(today))}" data-day-width="${width}"
      style="scroll-padding-left:${dated.length ? listWidth(view) : 0}px">${view.list && dated.length ? planList(lines, view, options) : ""}
    <div class="timebody" style="width:${count * width}px"><div class="timehead">${headOf(days, width, today)}</div>
    <div class="timelines" style="height:${size}px" ${canEditPlan() ? raw("data-canvas") : ""}>${offStripes(days, width)}
      ${lines.map((line, index) => line.group === undefined ? "" : html`<div class="planlane"
        style="top:${index * height}px;height:${height}px">${view.list ? "" : html`<b>${line.group}</b>`}</div>
        <i class="lanespan" style="top:${index * height + height - 9}px;left:${left(line.first)}px;width:${Math.max(4,
          left(line.last) - left(line.first) - 2)}px"></i>`)}
      <i class="now" style="left:${now}px"></i>
      <svg width="${count * width}" height="${size}" aria-hidden="true"><defs>${["arrow", "arrowbad", "arrowmain"].map(name => html`<marker
        id="${name}" viewBox="0 0 8 8" refX="7" refY="4"
        markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto"><path
          d="M0 0L8 4L0 8z"/></marker>`)}</defs>${raw(arrowsOf(place, view).join(""))}</svg>
      ${lines.map((line, index) => line.item ? html`${awayStripes(line.item, index, draw)}${plannedBar(line.item, index, draw)}${barOf(line,
        index, draw)}` : "")}</div></div></div>
      </div>`}`;
}
