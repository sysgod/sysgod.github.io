// What the buttons of «Сроки» do: moves with a look before and a way back, links and their kinds, dates by the plan, snapshots, an address
// for outsiders.
import { changed, redraw } from "tracker/hooks";
import { dayNumber, html, icon, isoDate, plural, raw, shortDate, toast } from "tracker/base";
import { api, attempt, state } from "tracker/api";
import { ask, option } from "tracker/dialogs";
import { shownPlan } from "tracker/gantt";
import { setScale, setView, viewOf } from "tracker/plan_view";

export const KIND_LABEL = { fs: "начнётся после конца", ss: "начинают вместе", ff: "кончают вместе", sf: "начало одной кончает другую" };
export const MODE_LABEL = { consume: "Только если даты спорят", keep: "Всегда, запас сохранить", off: "Никого не двигать" };
export const lagText = lag => lag ? `${lag > 0 ? "+" : "−"}${Math.abs(lag)} дн.` : "";
const records = count => plural(count, "запись", "записи", "записей");

// ---------------------------------------------------------------- a move, seen before it is made

const dateWords = ({ start_date: start, due_date: due }) => [start, due].filter(Boolean).map(shortDate).join(" – ") || "без дат";

function movedLine(row, skipped) {
  return html`<label class="flag moved"><input type="checkbox" name="moved" value="${row.code}" ${skipped.has(row.code) ? ""
    : raw("checked")}> <span><span class="code">${row.code}</span>
    ${row.title}<br><small>${dateWords(row.before)} → ${dateWords({ ...row.before, ...row })}</small></span></label>`;
}

// Shows whose dates change; the box off = that one stays. `load({skip, mode, both})` asks the server anew, so what follows a record that
// stays is right too.
function lookFirst({ title, load, hasMode = true }) {
  return new Promise(resolve => {
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
    const chosen = { skip: [] };
    let known = [];
    let result = null;
    const render = async () => {
      const answer = await attempt(() => load({ ...chosen, preview: true }));
      if (!answer) {
        window_.remove();
        resolve(null);
        return;
      }
      known = [...known.filter(row => chosen.skip.includes(row.code) && !answer.moved.some(moved => moved.code === row.code)),
        ...answer.moved];
      const conflicts = answer.conflicts || [];
      window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2><button type="button" class="icon ghost" data-close
        aria-label="Закрыть">${icon("close")}</button></header>
        ${hasMode ? html`<label class="fieldline"><span>Двигать связанные</span><select name="mode">${Object.entries(MODE_LABEL).map(([name,
          words]) =>
          option(name, words, answer.mode))}</select></label><label class="flag"><input type="checkbox" name="both" ${chosen.both
            ? raw("checked") : ""}> И тех, кого она ждёт</label>` : ""}
        <p>${known.length ? "Сменятся даты. Сними отметку у тех, кого не трогать:" : hasMode ? "Другие записи не сдвинутся."
          : "Даты уже стоят по плану, менять нечего."}</p>
        <div class="movedlist">${known.slice(0, 200).map(row => movedLine(row, new Set(chosen.skip)))}</div>
        ${conflicts.length ? html`<p class="late">Останутся спорить с датами:
          ${conflicts.map(link => `${link.blocked} ждёт ${link.blocker}`).join(", ")}</p>` : ""}
        <footer><button type="button" class="ghost" data-close>Отмена</button>${hasMode || known.length
          ? html`<button class="primary">${hasMode ? "Перенести" : "Поставить даты"}</button>` : ""}</footer></form>`.text;
      if (!window_.open) {
        document.body.append(window_);
        window_.showModal();
      }
    };
    window_.addEventListener("click", event => event.target.closest("[data-close]") && window_.close());
    window_.addEventListener("change", ({ target }) => {
      if (target.name === "moved") {
        chosen.skip = [...window_.querySelectorAll("[name=moved]:not(:checked)")].map(box => box.value);
      } else {
        chosen[target.name] = target.name === "both" ? target.checked : target.value;
      }
      render();
    });
    window_.addEventListener("submit", () => {
      result = { ...chosen };
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(result);
    });
    render();
  });
}

// Gives everything back: the dates of all in one go, the hours of the dragged one after them.
async function putBack(item, moved) {
  await attempt(async () => {
    const before = [{ code: item.code, start_date: item.start_date || "", due_date: item.due_date || "" },
      ...moved.map(row => ({ code: row.code, ...row.before }))];
    for (let first = 0; first < before.length; first += 200) {
      await api("dates_set", { items: before.slice(first, first + 200) });
    }
    if (item.start_time || item.due_time) {
      await api("set", { code: item.code, changes: { start_time: item.start_time || "", due_time: item.due_time || "" } });
    }
  });
  changed();
}

export async function moveRecord(item, dates, more = {}) {
  const given = { code: item.code, ...dates, ...(more.with?.length ? { with: more.with } : {}), ...(more.keep_length ? { keep_length: true }
    : {}) };
  const load = chosen => api("reschedule", { ...given, ...chosen });
  const chosen = viewOf(shownPlan.project).ask ? await lookFirst({ title: `Перенести ${item.code}`, load }) : {};
  if (!chosen) {
    return;
  }
  const { item: now, moved, conflicts, late = [] } = await load(chosen);
  const words = [moved.length ? `${item.code} перенесена, за ней сдвинуто: ${records(moved.length)}`
    : `${item.code}: срок ${shortDate(now.due_date)}`,
    ...(conflicts.length ? [`спорят с датами: ${conflicts.map(link => link.blocked).join(", ")}`] : []), ...(late.length
      ? [`не сдвинуты, их сейчас меняли: ${late.join(", ")}`] : [])];
  toast(words.join("; "), { action: "Вернуть", onAction: () => putBack(item, moved) });
}

export async function changeDays(code, days) {
  const item = shownPlan.items.get(code);
  const { item: now, moved } = await api("duration_set", { code, days: Number(days) });
  toast(moved.length ? `${code}: срок ${shortDate(now.due_date)}, за ней сдвинуто: ${records(moved.length)}`
    : `${code}: срок ${shortDate(now.due_date)}`,
    { action: "Вернуть", onAction: () => putBack(item, moved) });
  changed();
}

// ---------------------------------------------------------------- links

// The record that is waited for keeps its dates and whoever argues with them goes after it.
async function settle(blockers) {
  const moved = [];
  for (const code of blockers) {
    const item = shownPlan.items.get(code) || (await api("show", { code })).item;
    const answer = await api("reschedule", { code, due_date: item.due_date || item.start_date, mode: "consume" });
    moved.push(...answer.moved);
  }
  const first = new Map();
  moved.forEach(row => first.set(row.code, { ...row, before: { ...row.before, ...first.get(row.code)?.before } }));
  toast(first.size ? `Сдвинуто: ${records(first.size)}` : "Двигать нечего", first.size ? { action: "Вернуть", onAction: async () => {
    await attempt(() => api("dates_set", { items: [...first.values()].map(row => ({ code: row.code, ...row.before })) }));
    changed();
  } } : {});
  changed();
}

const isBroken = async (blocker, blocked, project) => {
  const { links } = await api("plan", project ? { project } : {});
  return links.some(link => link.blocker === blocker && link.blocked === blocked && link.broken);
};

async function sayLink(text, blocker, blocked, project) {
  const isLate = await isBroken(blocker, blocked, project);
  toast(isLate ? `${text}. Даты с этим спорят` : text, isLate ? { action: "Сдвинуть", onAction: () => attempt(() => settle([blocker])) }
    : {});
}

export async function linkMade(blocker, blocked, kind, { lag = 0, project = shownPlan.project } = {}) {
  await api("link_set", { blocker, blocked, kind, lag });
  await sayLink(kind === "fs" ? `${blocked} ждёт ${blocker}` : `${blocked} и ${blocker}: ${KIND_LABEL[kind]}`, blocker, blocked, project);
}

export const linkFields = ({ kind = "fs", lag = 0 } = {}) => [{ name: "kind", title: "Как связаны", options: Object.entries(KIND_LABEL),
  value: kind },
  { name: "lag", title: "Запас, рабочих дней", type: "number", value: lag, hint: "С минусом: нахлёст, может начаться раньше" }];

export const lagOf = values => Math.round(Number(values.lag) || 0);

// From the line on the scale or from the card, which knows the link itself.
export async function editLink(blocker, blocked, { project = shownPlan.project, ...known } = {}) {
  const link = known.kind ? known : shownPlan.plan?.links.find(entry => entry.blocker === blocker && entry.blocked === blocked) || {};
  const values = await ask({ title: `${blocked} ждёт ${blocker}`, fields: [...linkFields(link), { name: "remove", title: "Убрать связь",
    type: "flag" }] });
  if (!values) {
    return;
  }
  if (values.remove) {
    await api("link_set", { blocker, blocked, remove: true });
    toast(`${blocked} больше не ждёт ${blocker}`, { action: "Вернуть", onAction: async () => {
      await attempt(() => api("link_set", { blocker, blocked, kind: link.kind || "fs", lag: link.lag || 0 }));
      changed();
    } });
  } else {
    await linkMade(blocker, blocked, values.kind, { lag: lagOf(values), project });
  }
  changed();
}

async function chainChosen() {
  const codes = [...state.selected];
  const values = codes.length > 1 && await ask({ title: "Связать цепочкой", button: "Связать",
    text: `Каждая ждёт предыдущую: ${codes.join(" → ")}. Порядок как выбирали.`,
    fields: linkFields() });
  if (codes.length < 2) {
    toast("Для цепочки выбери хотя бы две записи");
  }
  if (values) {
    await api("link_chain", { codes, kind: values.kind, lag: lagOf(values) });
    state.selected.clear();
    toast(`Связано цепочкой: ${records(codes.length)}`);
    changed();
  }
}

// ---------------------------------------------------------------- the plan as a whole

async function arrange() {
  const { project } = shownPlan;
  const values = await ask({ title: "Расставить даты", button: "Показать",
    text: "Каждая запись встанет сразу после тех, кого ждёт, по своей длительности. Начатые остаются на месте.",
    fields: [{ name: "start", title: "Начать с", type: "date", value: isoDate(new Date()), required: true }] });
  if (!values) {
    return;
  }
  const load = chosen => api("auto_schedule", { project, start: values.start, ...chosen });
  const chosen = await lookFirst({ title: "Новые даты", load, hasMode: false });
  if (chosen) {
    const { moved } = await load(chosen);
    toast(`Даты поставлены: ${records(moved.length)}`, { action: "Вернуть", onAction: async () => {
      await attempt(() => api("dates_set", { items: moved.map(row => ({ code: row.code, ...row.before })) }));
      changed();
    } });
    changed();
  }
}

async function takeSnapshot() {
  const { project } = shownPlan;
  const values = await ask({ title: "Снимок плана", button: "Запомнить",
    text: "Даты запомнятся как есть. Потом будет видно, что ушло позже, а что раньше.",
    fields: [{ name: "title", title: "Название", value: `План на ${shortDate(isoDate(new Date()))}`, required: true }] });
  if (values) {
    const { id } = await api("baseline_save", { project, title: values.title });
    setView(project, { snapshot: id, fields: [...new Set([...viewOf(project).fields, "late"])] });
    toast("Снимок готов, полоски под записями показывают его");
    changed();
  }
}

async function removeSnapshot() {
  const { project, plan } = shownPlan;
  const { snapshot: id } = viewOf(project);
  const title = plan.snapshots.find(row => row.id === id)?.title;
  if (await ask({ title: `Удалить снимок «${title}»?`, button: "Удалить", danger: true })) {
    await api("baseline_remove", { id });
    setView(project, { snapshot: 0 });
    changed();
  }
}

// ---------------------------------------------------------------- an address for somebody outside

function shareLines(links) {
  return links.length ? links.map(link => html`<div class="accessrow"><span>${link.label || "Без имени"}
    <span class="muted">${link.last_used
    ? `смотрели ${shortDate(isoDate(new Date(link.last_used)))}` : "ещё не смотрели"}</span></span>
    <button type="button" class="ghost small" data-close-link="${link.id}">Закрыть доступ</button></div>`) : html`<p class="muted">Наружу
      план никому не открыт.</p>`;
}

async function share() {
  const { project } = shownPlan;
  const { links } = await api("plan_links", { project });
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
  window_.innerHTML = html`<form method="dialog"><header><h2>Показать план наружу</h2><button type="button" class="icon ghost" data-close
    aria-label="Закрыть">${icon("close")}</button></header>
    <p>По ссылке без входа видны названия, даты и связи. Людей, номеров и описаний там нет.</p><div
      class="accesslist">${shareLines(links)}</div>
    <label class="fieldline"><span>Кому новая ссылка</span><input name="label" placeholder="издатель, художник" maxlength="60"
      autocomplete="off"></label><div class="newlink"></div>
    <footer><button type="button" class="ghost" data-close>Готово</button><button class="primary">Сделать
      ссылку</button></footer></form>`.text;
  window_.addEventListener("click", ({ target }) => {
    const id = target.closest("[data-close-link]")?.dataset.closeLink;
    if (id) {
      attempt(async () => {
        await api("plan_link_remove", { project, id: Number(id) });
        window_.querySelector(".accesslist").innerHTML = html`${shareLines((await api("plan_links", { project })).links)}`.text;
      });
    } else if (target.closest("[data-close]")) {
      window_.close();
    }
  });
  window_.addEventListener("submit", event => {
    event.preventDefault();
    attempt(async () => {
      const { key } = await api("plan_link", { project, label: event.target.elements.label.value });
      const address = `${location.origin}${location.pathname}#/plan/${key}`;
      window_.querySelector(".newlink").innerHTML = html`<p>Скопируй сейчас, второй раз ссылка не показывается:</p><input class="secret"
        readonly value="${address}" aria-label="Ссылка">`.text;
      window_.querySelector(".newlink input").select();
      event.target.elements.label.value = "";
      window_.querySelector(".accesslist").innerHTML = html`${shareLines((await api("plan_links", { project })).links)}`.text;
    });
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

// ---------------------------------------------------------------- buttons

const timelineNow = () => document.querySelector(".timeline");

function toToday() {
  const timeline = timelineNow();
  timeline?.scrollTo({ left: Math.max(0, Number(timeline.dataset.today) - 160), behavior: "smooth" });
}

// The day that was under the eyes stays there in another scale.
function changeScale({ scale }) {
  const eyes = 160;
  const timeline = timelineNow();
  const day = timeline ? dayNumber(shownPlan.begin) + (timeline.scrollLeft + eyes) / shownPlan.width : 0;
  setScale(scale);
  redraw();
  if (timeline && timelineNow()) {
    timelineNow().scrollLeft = (day - dayNumber(shownPlan.begin)) * shownPlan.width - eyes;
  }
}

export const PLAN_ACTIONS = {
  scale: changeScale,
  "plan-today": toToday,
  "plan-critical"() {
    setView(shownPlan.project, { critical: !viewOf(shownPlan.project).critical });
    redraw();
  },
  "plan-tray"() {
    setView(shownPlan.project, { tray: !viewOf(shownPlan.project).tray });
    redraw();
  },
  "plan-settle": () => settle([...new Set(shownPlan.plan.links.filter(link => link.broken).map(link => link.blocker))]),
  "plan-chain": chainChosen,
  "plan-auto": arrange,
  "plan-snapshot": takeSnapshot,
  "plan-snapshot-remove": removeSnapshot,
  "plan-share": share,
};

// The boxes and lists of «Вид и план», the number of days in the table on the left.
export function changePlan(target) {
  const { planView, planField, planDays } = target.dataset;
  const { project } = shownPlan;
  if (planView) {
    const value = target.type === "checkbox" ? target.checked : planView === "snapshot" ? Number(target.value) : target.value;
    setView(project, { [planView]: value });
    planView === "snapshot" ? changed() : redraw();
  } else if (planField) {
    const { fields } = viewOf(project);
    setView(project, { fields: target.checked ? [...fields, planField] : fields.filter(name => name !== planField) });
    redraw();
  } else if (planDays) {
    attempt(() => changeDays(planDays, target.value)).then(answer => answer === null && changed());
  }
  return !!(planView || planField || planDays);
}
