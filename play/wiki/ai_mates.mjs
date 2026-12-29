// Helpers of the studio: the list with ready ones, the editor, plans, what they did. Shared file: Tools/ServiceKit/page, then
// page_files.mjs copy.
import { choice, el, field, input, lines, menu, money, note, press, row, tick, tool, when } from "./ai_kit.mjs";
import { showText } from "./ai_text.mjs";
import { sure } from "./ai_lists.mjs";

const EVERY = { hour: "каждый час", day: "каждый день", workday: "по будням", week: "раз в неделю", month: "раз в месяц" };
const DAYS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
const STATES = { waiting: "ждёт", starting: "начинает", working: "работает", delegated: "ждёт другого помощника", asks: "ждёт решения",
  outside: "ждёт внешнего агента",
  done: "готово", failed: "не вышло", stopped: "остановлен" };
export const planWords = plan => `${EVERY[plan.every]}${plan.every === "week" ? `, ${DAYS[plan.on - 1]}`
  : plan.every === "month" ? `, ${plan.on} числа` : ""}${plan.every === "hour" ? `, в ${plan.at.slice(3)} минут` : ` в ${plan.at}`}`;

const OUTSIDE = { "": "", claude: "Claude Code", codex: "Codex", any: "любой внешний агент" };

export async function matesScreen(panel) {
  const { call, guard, state } = panel;
  const { mates, gallery } = await call("ai_mates", {});
  const names = new Map((panel.people?.() || []).map(person => [person.id, person.name]));
  const list = el("div", { class: "ai-list" },
    ...mates.map(mate => el("div", { class: "ai-item" }, el("button", { type: "button", class: "ai-open",
      onclick: () => panel.show("talk", { mate: mate.id }) },
    el("b", { class: "ai-cut" }, `${mate.look} ${mate.name}`),
      el("small", {}, [mate.stopped || (mate.state === "paused" ? "на паузе" : ""),
        OUTSIDE[mate.outside] ? `отвечает ${OUTSIDE[mate.outside]}` : "",
        mate.role, mate.person === panel.person ? "" : names.get(mate.person) || mate.person,
          state.is_owner && mate.last_run ? `работал ${when(mate.last_run)}` : ""].filter(Boolean).join(" · "))),
  tool("more", `Действия: ${mate.name}`, event => menu(event.currentTarget, [["Поговорить", () => panel.show("talk", { mate: mate.id })],
    mate.level !== "ask" && ["Изменить", () => panel.show("mate", { id: mate.id })],
      ["Что делал", () => panel.show("runs", { mate: mate.id, name: mate.name })],
      mate.level !== "ask" && ["Сколько работал", () => panel.show("usage", { mate: mate.id, name: mate.name })],
    mate.level !== "ask" && ["Память", () => panel.show("memory", { mate: mate.id, name: mate.name })], !mate.hidden && state.may_make
      && ["Сделать копию", guard(async () => panel.show("mate", { id: (await call("ai_mate_copy", { id: mate.id })).id }))],
    mate.level !== "ask" && [mate.state === "on" ? "Пауза" : "Продолжить",
      guard(async () => (await call("ai_mate_state", { id: mate.id, state: mate.state === "on" ? "paused" : "on" }),
        panel.show("mates", {}, { isBack: true })))]])))),
  !mates.length && note("Своих помощников пока нет. Возьми готового или создай своего."));
  const ready = gallery.length ? [el("h3", {}, "Готовые"), el("div", { class: "ai-list" },
    ...gallery.map(mate => el("div", { class: "ai-item is-ready" },
      el("div", { class: "ai-open" }, el("b", {}, `${mate.look} ${mate.name}`), el("small", {}, mate.role)),
    state.may_make && press("Взять", guard(async () => panel.show("mate", { id: (await call("ai_mate_save", mate)).id })))))) ] : [];
  return { title: "Помощники", node: [state.may_make && press("Создать помощника", () => panel.show("mate", {}),
    { class: "ai-button is-main" }), list, ...ready].filter(Boolean) };
}

function planForm(plan = { every: "day", at: "09:00", on: 1 }) {
  const zone = -new Date().getTimezoneOffset();
  const at = el("input", { type: "time", value: plan.at, "aria-label": "Во сколько" });
  const day = el("span");
  const drawDay = every => day.replaceChildren(...(every === "week" ? [choice(DAYS.map((name, index) => [index + 1, name]), plan.on)]
    : every === "month" ? [el("input", { type: "number", min: 1, max: 31, value: plan.on, "aria-label": "Число" })] : []));
  const every = choice(Object.entries(EVERY), plan.every, value => drawDay(value));
  drawDay(plan.every);
  return { node: row(every, day, at), value: () => ({ every: every.value, at: at.value || "09:00", on: Number(day.firstChild?.value || 1),
    zone }) };
}

export async function mateScreen(panel, { id = 0 }) {
  const { call, guard, state } = panel;
  const found = id ? await call("ai_mate", { id }) : { mate: { look: "🤖", starters: [], sources: [], files: [], skills: [], auto: [],
    events: [], mates: [], only: [], pinned: [], model: "auto", access: {} }, versions: [], events: [], timers: [] };
  const mate = { ...found.mate, ...(found.mate.draft || {}) };
  const { skills } = await call("ai_skills", {});
  const others = (await call("ai_mates", {})).mates.filter(entry => entry.id !== id);
  const name = input(mate.name, { maxLength: 60, required: true });
  const look = input(mate.look, { maxLength: 4, class: "ai-short" });
  const role = input(mate.role, { maxLength: 300, placeholder: "Разбирает новые баги" });
  const task = lines(mate.task, { rows: 9, placeholder: "Что делать, на что смотреть, каким должен быть ответ" });
  const starters = lines(mate.starters.join("\n"), { rows: 3, placeholder: "Разбери новые баги" });
  const model = choice([["auto", "сама"], ...state.models.map(entry => [entry.id, entry.name])], mate.model);
  const limit = el("input", { type: "number", min: 0, step: "0.5", value: mate.limit ?? "", placeholder: "как у студии" });
  const web = tick("Может просить поиск в интернете", mate.web);
  const hide = tick("Задание видят только те, кто меняет помощника", mate.hide);
  const writes = tick("Может предлагать изменения", mate.operations === null || mate.operations === undefined
    || mate.operations.length > 0);
  const sources = [...mate.sources];
  const files = [...mate.files];
  const sourceList = el("div", { class: "ai-sources" });
  const drawSources = () => sourceList.replaceChildren(...[...sources,
    ...files].map(entry => el("span", { class: "ai-chip is-set" }, el("span", { class: "ai-cut" }, entry.title || entry.name || entry.id),
      tool("close", "Убрать", () => {
    const from = sources.includes(entry) ? sources : files;
    from.splice(from.indexOf(entry), 1);
    drawSources();
  }))));
  drawSources();
  const here = panel.place?.();
  const fileInput = el("input", { type: "file", accept: ".md,.txt,.csv,.json", hidden: true, onchange: guard(async () => {
    const [file] = fileInput.files;
    file && files.push({ name: file.name, text: (await file.text()).slice(0, 40000) });
    fileInput.value = "";
    drawSources();
  }) });
  const picked = (list, chosen, title) => (list.length ? el("fieldset", {}, el("legend", {}, title),
    ...list.map(entry => tick(entry.name, chosen.includes(entry.id), isOn => {
    const at = chosen.indexOf(entry.id);
    isOn && at < 0 && chosen.push(entry.id);
    !isOn && at >= 0 && chosen.splice(at, 1);
  }))) : null);
  const chosenSkills = [...mate.skills];
  const chosenMates = [...mate.mates];
  const events = found.events.map(entry => entry.event);
  const eventsBox = state.parts.alone && Object.keys(state.events).length
    ? picked(Object.entries(state.events).map(([event, title]) => ({ id: event, name: title })), events, "Начинать самому, когда") : null;
  const place = here ? `${here.kind}:${here.id}` : "";
  const eventPlace = found.events[0]?.place ?? place;
  const pin = here && tick(`Закрепить здесь: ${here.title}`, mate.pinned.includes(place));
  const auto = state.is_owner && state.studio?.auto.length
    ? picked(state.studio.auto.map(operation => ({ id: operation, name: operation })), mate.auto, "Делать без вопроса") : null;

  // Where the helper works and where it only reads: no place named means everywhere its owner may go.
  const places = [...(mate.only || []).map(key => ({ key, isLook: false })), ...(mate.looks || []).map(key => ({ key, isLook: true }))];
  const placeList = el("div", { class: "ai-list" });
  const drawPlaces = () => placeList.replaceChildren(...places.map(entry => row(el("span", { class: "ai-grow ai-cut", title: entry.key },
    panel.placeTitle?.(entry.key) || entry.key.replace(/^\w+:/, "")),
  state.has_looks && choice([["", "читает и меняет"], ["look", "только читает"]], entry.isLook ? "look" : "",
    value => (entry.isLook = value === "look")),
  tool("close", "Убрать это место", () => {
    places.splice(places.indexOf(entry), 1);
    drawPlaces();
  }))), ...(places.length ? [] : [note("Везде, где можно тебе")]));
  drawPlaces();
  const addPlace = key => {
    places.some(entry => entry.key === key) || places.push({ key, isLook: false });
    drawPlaces();
  };
  const near = (here ? [[place, here.title], ...(panel.scopes?.(here) || []).filter(([key]) => key !== place)] : [])
    .filter(([key]) => panel.isWorkPlace?.(key) ?? true);
  // What it may offer, in groups a person understands; everything ticked = everything, also what comes later.
  const groups = Object.entries(state.tool_groups || {});
  const isAll = !Array.isArray(mate.operations);
  const chosenGroups = groups.filter(([, names]) => isAll || names.some(name => mate.operations.includes(name))).map(([title]) => title);
  const toolBox = groups.length ? picked(groups.map(([title]) => ({ id: title, name: title })), chosenGroups, "Что может предлагать менять")
    : null;
  const wantedOperations = () => (!groups.length ? writes.box.checked ? mate.operations?.length ? mate.operations : null : []
    : chosenGroups.length === groups.length ? null : groups.filter(([title]) => chosenGroups.includes(title)).flatMap(([,
      names]) => names));
  const servers = state.parts.servers ? (await call("ai_servers", {})).servers : [];
  const chosenServers = [...(mate.servers || [])];
  const outside = choice(Object.entries(OUTSIDE).map(([id, title]) => [id, title || "компьютер студии"]), mate.outside || "");

  const collect = () => ({ look: look.value, role: role.value, task: task.value,
    starters: starters.value.split("\n").filter(line => line.trim()), model: model.value,
      limit: limit.value === "" ? null : Number(limit.value), web: web.box.checked,
    hide: hide.box.checked, operations: wantedOperations(),
      servers: chosenServers, only: places.filter(entry => !entry.isLook).map(entry => entry.key),
      ...(state.has_looks ? { looks: places.filter(entry => entry.isLook).map(entry => entry.key) } : {}), outside: outside.value,
      sources: sources.map(({ kind, id: thing, title }) => ({ kind, id: String(thing), title })), files, skills: chosenSkills,
        mates: chosenMates,
    ...(pin ? { pinned: [...mate.pinned.filter(entry => entry !== place), ...(pin.box.checked ? [place] : [])] } : {}),
      ...(auto ? { auto: mate.auto } : {}),
    ...(eventsBox ? { events: events.map(event => ({ event, place: eventPlace })) } : {}) });
  const store = async isDraft => {
    const saved = await call("ai_mate_save", { ...(id ? { id } : {}), name: name.value, ...collect(),
      ...(isDraft ? { draft: true } : {}) });
    return saved.id;
  };
  const form = el("form", { class: "ai-form", onsubmit: guard(async event => {
    event.preventDefault();
    const saved = await store(false);
    panel.goBack();
    id || panel.show("talk", { mate: saved });
  }) }, found.mate.draft && el("div", { class: "ai-banner" },
    "Это черновик, другие видят прежнего. ", press("Выбросить черновик",
      guard(async () => (await call("ai_mate_release", { id, drop: true }), panel.show("mate", { id }, { isBack: true }))))),
  row(look, name), field("Кто он", role), field("Что делает", task, "Это задание помощник читает перед каждым ответом"),
    field("С чего начать разговор", starters, "каждая строка станет кнопкой"),
  el("div", { class: "ai-field" }, el("span", {}, "Что читает всегда"), sourceList, row(here && press(`+ ${here.title}`, () => {
    sources.some(entry => entry.kind === here.kind && String(entry.id) === String(here.id))
      || sources.push({ kind: here.kind, id: here.id, title: here.title });
    drawSources();
  }), press("+ файл с образцом", () => fileInput.click())), fileInput), picked(skills, chosenSkills, "Умения"), picked(others, chosenMates,
    "Кому может поручать"), eventsBox, auto, field("Модель", model),
  field("Предел на месяц, $", limit), field("Кто отвечает", outside, "внешний агент берёт поручения сам, своим ключом"),
  el("div", { class: "ai-field" }, el("span", {}, "Где работает"), placeList, near.length > 0 && el("div", { class: "ai-sources" },
    ...near.map(([key, title]) => press(`+ ${title}`, () => addPlace(key))))),
  toolBox || writes, picked(servers, chosenServers, "Чужие программы"), state.parts.web && web, hide, pin,
  row(press(id ? "Сохранить" : "Создать", null, { type: "submit", class: "ai-button is-main" }),
    id && press("Черновик", guard(async () => (await store(true), panel.show("mate", { id }, { isBack: true })))),
      id && press("Проверить", guard(async () => {
    const run = await call("ai_run", { mate: id, test: true, words: starters.value.split("\n")[0] || "Проверка",
      ...(here ? { place: { kind: here.kind, id: String(here.id) } } : {}) });
    panel.show("run", { id: run.run });
  }), { title: "Показать, что он сделал бы, ничего не записывая" })));
  if (!id) {
    return { title: "Новый помощник", node: [form], shown: () => name.focus() };
  }
  const extras = [el("details", {}, el("summary", {}, "Кто может спрашивать и менять"), accessForm(panel, id, found.mate)),
    state.parts.alone && el("details", {}, el("summary", {}, `Расписание${found.timers.length ? `: ${found.timers.length}` : ""}`),
      timerList(panel, found.timers, { mate: id })),
    found.versions.length > 1 && el("details", {}, el("summary", {}, `Прежние версии: ${found.versions.length}`),
      ...found.versions.map(version => row(el("span", { class: "ai-grow" },
        `№ ${version.version}, ${when(version.created)}, ${version.person}`),
      version.version !== mate.version && press("Вернуть",
        guard(async () => (await call("ai_mate_release", { id, version: version.version }),
          panel.show("mate", { id }, { isBack: true }))))))),
    found.mate.level === "own" && press("Удалить помощника",
      () => sure(panel, `Удалить «${mate.name}»?`, "Удалить",
        async () => (await call("ai_mate_state", { id, state: "removed" }), panel.show("mates", {}, { isRoot: true }))))];
  return { title: mate.name, look: mate.look, node: [form, ...extras].filter(Boolean) };
}

function accessForm(panel, id, mate) {
  const { call, guard } = panel;
  if (mate.level !== "own") {
    return note("Это решает хозяин помощника.");
  }
  const levels = [["", "нет"], ["ask", "спрашивать"], ["edit", "менять"]];
  const people = (panel.people?.() || []).filter(person => person.id !== mate.person);
  const change = guard(given => call("ai_mate_access", { id, ...given }));
  return el("div", { class: "ai-form" }, field("Вся студия", choice(levels, mate.access.all || "", all => change({ all }))),
    ...people.map(person => field(person.name, choice(levels, mate.access.people?.[person.id] || "",
      level => change({ people: { [person.id]: level } })))),
    people.length && field("Передать помощника", choice([["", "никому"], ...people.map(person => [person.id, person.name])],
      "", next => next && sure(panel, "Передать помощника? Хозяином станет другой человек, расписания встанут на паузу.",
        "Передать", () => call("ai_mate_access", { id, person_owner: next })))));
}

function timerList(panel, timers, { mate = 0 } = {}) {
  const { call, guard } = panel;
  const box = el("div", { class: "ai-list" });
  const form = planForm();
  const words = lines("", { rows: 2, placeholder: "Собери сводку за день", "aria-label": "Что делать" });
  const draw = list => box.replaceChildren(...list.map(timer => el("div", { class: "ai-item" },
    el("div", { class: "ai-open" }, el("b", {}, timer.words || timer.mate_name || "Работа помощника"), el("small", {},
      `${planWords(timer.plan)}${timer.paused ? ", на паузе" : `, дальше ${when(timer.due)}`}`)),
    tool(timer.paused ? "play" : "pause", timer.paused ? "Продолжить" : "Пауза",
      guard(async () => (await call("ai_timer_save", { id: timer.id, paused: !timer.paused }), again()))), tool("trash",
        "Убрать", guard(async () => (await call("ai_timer_remove", { id: timer.id }), again()))))));
  const again = async () => draw((await call("ai_timers", {})).timers.filter(timer => !mate || timer.mate === mate));
  draw(timers);
  return el("div", { class: "ai-form" }, box, words, form.node, press("Добавить", guard(async () => {
    const place = panel.place?.();
    await call("ai_timer_save", { mate, plan: form.value(), words: words.value,
      ...(place ? { place: { kind: place.kind, id: String(place.id) } } : {}) });
    words.value = "";
    await again();
  })));
}

export async function timersScreen(panel) {
  const { timers } = await panel.call("ai_timers", {});
  return { title: "По расписанию", node: [
    note("Мурка или твой помощник сделает это и пришлёт ответ. Изменения будут только предложены."), timerList(panel, timers)] };
}

export async function runsScreen(panel, { mate = 0, name = "", state: wanted = "" }) {
  const { runs } = await panel.call("ai_runs", { ...(mate ? { mate } : {}), ...(wanted ? { state: wanted } : {}) });
  return { title: mate ? `Что делал: ${name}` : "Ждёт моего решения",
    node: [el("div", { class: "ai-list" }, ...runs.map(run => el("button", { type: "button", class: "ai-item ai-open",
      onclick: () => panel.show("run", { id: run.id }) },
    el("b", { class: "ai-cut" }, run.words || "Работа"), el("small", {},
      `${when(run.created)}, ${run.reason_words}: ${STATES[run.state] || run.state}${run.problem ? `, ${run.problem}` : ""}${run.dollars
        ? `, ${money(run.dollars)}` : ""}`))), !runs.length && note(wanted ? "Решать нечего" : "Пока ничего"))] };
}

export async function runScreen(panel, { id }) {
  const { call, guard } = panel;
  const box = el("div", { class: "ai-turns" });
  let timer = 0;
  async function draw() {
    const { run } = await call("ai_run_show", { id });
    const isOver = !["waiting", "starting", "working", "delegated", "outside"].includes(run.state);
    clearTimeout(timer);
    timer = isOver ? 0 : setTimeout(guard(draw), 4000);
    const ticks = run.proposals.map(proposal => ({ proposal,
      mark: tick("", !proposal.careful && !run.is_test, () => {}, { "aria-label": proposal.title, disabled: run.is_test }) }));
    box.replaceChildren(...[note(`${run.reason_words}, ${when(run.created)}: ${STATES[run.state]}${run.problem ? `. ${run.problem}` : ""}`),
      run.answer && el("div", { class: "ai-answer" }, showText(run.answer, { sources: run.sources, openLink: panel.openPlace })),
      run.log.length && el("section", { class: "ai-card" }, el("h3", {}, "Сделано"), el("ul", {},
        ...run.log.map(entry => el("li", {}, `${panel.describe?.(entry) || entry.title || entry.operation}${entry.ok ? ""
          : `, не вышло: ${entry.problem}`}`)))),
      ticks.length && el("section", { class: "ai-card" }, el("h3", {}, run.is_test ? "Сделал бы" : "Предлагает"),
        el("ul", { class: "ai-offers" }, ...ticks.map(({ proposal, mark }) => el("li", {},
          mark, el("div", { class: "ai-grow" }, el("b", {}, panel.describe?.(proposal) || proposal.title),
            proposal.why && el("small", {}, proposal.why),
        el("dl", {}, ...Object.entries(proposal.arguments).flatMap(([name,
          value]) => [el("dt", {}, proposal.labels?.[name] || name),
            el("dd", {}, typeof value === "string" ? (panel.sayValue?.(value) || value).slice(0, 400) : panel.sayValue?.(value) || JSON.stringify(value))])))))),
      !run.is_test && row(press("Сделать отмеченное", guard(async event => {
        event.target.disabled = true;
        const done = [];
        const answers = [];
        for (const [index, { proposal, mark }] of ticks.entries()) {
          if (mark.box.checked) {
            const wanted = Object.fromEntries(Object.entries(proposal.arguments).map(([name, value]) => {
              const [, number, key] = typeof value === "string" ? value.match(/^\$(\d+)\.(\w+)$/) || [] : [];
              return [name, number ? answers[number - 1]?.[key] : value];
            }));
            answers[index] = await call(proposal.operation, wanted).catch(error => ({ problem: error.message }));
            done.push({ index, ok: !answers[index].problem, problem: answers[index].problem || "" });
          }
        }
        await call("ai_run_decide", { id, done });
        panel.onDone?.();
        await draw();
      }), { class: "ai-button is-main" }), press("Ничего не делать",
        guard(async () => (await call("ai_run_decide", { id, stop: true }), draw()))))),
      !isOver && press("Остановить", guard(async () => (await call("ai_run_decide", { id, stop: true }), draw())))].filter(Boolean));
  }
  await draw();
  return { title: "Работа помощника", node: [box], leave: () => clearTimeout(timer) };
}
