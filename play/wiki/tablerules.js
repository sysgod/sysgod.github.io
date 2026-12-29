// Rules of a table, the addresses they send data to, and what they did (spec WK-03 «Правила»). grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, iconButton, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { ACTION_KINDS, parseRule, writeRule } from "./actions.js";
import { problemText, state } from "./state.js";
import { everyWords } from "./schedule.js";
import { COMPUTED_TYPES, setExtra } from "./table.js";
import { scheduleFields } from "./tableschedule.js";
import { actionList, cardList, flat, pick, typed } from "./tablesteps.js";

const TRIGGER_KINDS = { added: "Добавлена строка", any: "Изменилось что угодно", changed: "Изменилась колонка", test: "Колонка стала",
  gets: "В колонку добавили",
  loses: "Из колонки убрали", arrives: "Наступила дата", form: "Пришёл ответ формы", every: "По расписанию" };
const LIST_TYPES = ["person", "multi", "relation"];
const SIGNS = [["=", "равна"], ["!=", "не равна"], [">", "больше"], ["<", "меньше"], ["~", "содержит"], ["!~", "не содержит"]];

// What a list of actions needs to know about its table.
export const stepsPlace = (grid, more = {}) => ({ table: grid.table, tables: () => grid.ownTables(),
  tablesOf: path => grid.options.tablesOf(path),
  pickPage: grid.options.pickPage, path: grid.options.path, call: grid.options.call, hooks: done => hooksDialog(grid.options, done),
    isButton: false, ...more });

const wordsOfTrigger = trigger => ({ added: "добавлена строка", any: "изменилось что угодно", changed: `изменилась «${trigger.column}»`,
  test: `«${trigger.column}» ${trigger.sign} ${trigger.value || "пусто"}`,
    gets: `в «${trigger.column}» добавили ${trigger.value || "что-то"}`,
  loses: `из «${trigger.column}» убрали ${trigger.value || "что-то"}`, arrives: `наступила дата «${trigger.column}»`,
  form: "пришёл ответ формы", every: trigger.words ? everyWords(trigger.words) : "" }[trigger.kind]);

export function ruleWords(text) {
  try {
    const rule = parseRule(text);
    return `${rule.triggers.map(wordsOfTrigger).join(rule.joint === "or" ? " или " : " и ")}${rule.view ? `, вид «${rule.view}»` : ""} → ${
      rule.actions.map(action => ACTION_KINDS[action.kind].toLowerCase()).join(", ")}`;
  } catch (error) {
    return error.message;
  }
}

function triggerFields(grid, trigger, redraw) {
  const { table } = grid;
  const fitting = table.columns.filter(column => !column.isDeleted && (trigger.kind === "arrives" ? column.type === "date"
    : ["gets", "loses"].includes(trigger.kind) ? LIST_TYPES.includes(column.type) : ![...COMPUTED_TYPES, "id"].includes(column.type)));
  const kind = pick("Когда", Object.entries(TRIGGER_KINDS), trigger.kind, value => {
    Object.keys(trigger).forEach(name => delete trigger[name]);
    Object.assign(trigger, { kind: value, ...(value === "test" ? { sign: "=", value: "" } : value === "arrives" ? { at: "09:00" } : {}) });
    redraw();
  });
  if (["added", "any"].includes(trigger.kind)) {
    return [kind];
  }
  if (trigger.kind === "every") {
    return [kind, scheduleFields(trigger.words, words => {
      trigger.words = words;
    })];
  }
  if (trigger.kind === "form") {
    const forms = table.views.filter(view => view.kind === "form");
    return [kind, pick("Форма", [["", "Любая форма"], ...forms.map(view => [view.name, view.name])], trigger.view || "", value => {
      trigger.view = value;
    })];
  }
  if (!fitting.length) {
    return [kind, make("small", { class: "problem", text: "В таблице нет подходящей колонки" })];
  }
  trigger.column = fitting.some(column => column.name === trigger.column) ? trigger.column : fitting[0].name;
  const column = fitting.find(entry => entry.name === trigger.column);
  const columnField = pick("Колонка", fitting.map(entry => [entry.name, entry.name]), trigger.column, value => {
    Object.assign(trigger, { column: value, ...(trigger.kind === "test" ? { value: "" } : {}) });
    redraw();
  });
  if (trigger.kind === "changed") {
    return [kind, columnField];
  }
  if (trigger.kind === "arrives") {
    return [kind, make("div", { class: "date-pair" }, columnField, typed("Во сколько", trigger.at, value => {
      trigger.at = value;
    }, { type: "time", required: true }))];
  }
  const setValue = value => {
    trigger.value = flat(value);
  };
  const names = column.type === "person" ? ["me", ...[...state.people, ...state.groups].map(entry => entry.name)]
    : column.type === "relation" ? grid.knownNames(column)
    : column.type === "checkbox" ? ["да", "нет"] : column.options;
  const value = names?.length ? pick("Значение", [["", trigger.kind === "test" ? "Пусто" : "Любое"], ...names.map(name => [name,
    name === "me" ? "я" : name])],
    trigger.value || "", setValue) : typed("Значение", trigger.value, setValue, { placeholder: "today, число или слово" });
  return [kind, make("div", { class: "test-line" }, columnField, trigger.kind === "test" ? pick("Условие", SIGNS, trigger.sign, sign => {
    trigger.sign = sign;
  }) : null, make("span", { class: "test-value" }, value))];
}

function ruleDialog(grid, extra, done) {
  let rule = { isOff: false, triggers: [{ kind: "added" }], joint: "and", view: "", values: [], actions: [] };
  try {
    rule = extra ? parseRule(extra.text) : rule;
  } catch (error) {
    toast(error.message);
  }
  const name = make("input", { value: extra?.name || "", "aria-label": "Название правила", required: true,
    placeholder: "Например: Готово" });
  const joint = pick("Как считать поводы", [["and", "Все сразу"], ["or", "Любой из них"]], rule.joint);
  const jointLine = line("Поводов несколько", joint);
  const triggers = cardList(rule.triggers, { name: "Повод", least: 1, addLabel: "Ещё повод", add: () => ({ kind: "changed" }),
    draw: (trigger, redraw) => {
    jointLine.hidden = rule.triggers.length < 2;
    return triggerFields(grid, trigger, redraw);
  } });
  triggers.element.addEventListener("click", () => {
    jointLine.hidden = rule.triggers.length < 2;
  });
  const view = pick("Где", [["", "Во всей таблице"], ...grid.table.views.filter(entry => !["form", "dashboard"].includes(entry.kind))
    .map(entry => [entry.name, `Только вид «${entry.name}»`])], rule.view);
  const text = extra ? writeRule({ ...rule, triggers: [{ kind: "any" }], view: "", isOff: false }).replace(/^when any\s*/, "") : "";
  const actions = actionList(stepsPlace(grid), rule.actions.length ? text : "");
  formDialog(extra ? "Правило" : "Новое правило", [line("Название", name), make("strong", { text: "Когда" }), triggers.element, jointLine,
    line("Где", view), make("strong", { text: "Что сделать" }), actions.element], "Сохранить", async () => {
    if (!actions.hasActions()) {
      throw new Error("Заполните хотя бы одно действие");
    }
    const written = writeRule({ ...rule, joint: joint.value, view: view.value, values: [], actions: [] }).trim();
    const title = name.value.trim();
    await grid.checkedLine(`rule ${title}: ${written} ${actions.read()}`, extra && extra.name !== title ? ["rule", extra.name] : null);
    done();
  });
}

const saveExtra = (grid, extra, text) => grid.attempt(raw => setExtra(raw, extra.kind, extra.name, { ...extra, text }));

export function rulesDialog(grid) {
  const body = make("div", { class: "dialog-body" });
  const fill = () => {
    const rules = grid.fresh().extras.filter(extra => extra.kind === "rule");
    body.replaceChildren(...rules.map(rule => {
      const isOff = /^off\s/i.test(rule.text);
      const bare = rule.text.replace(/^off\s+/i, "");
      return make("div", { class: "extra-line", data: { rule: rule.name } }, make("label", { class: "rule-switch", title: isOff ? "Включить"
        : "Выключить" },
        make("input", { type: "checkbox", role: "switch", checked: !isOff, "aria-label": `Правило «${rule.name}» включено`,
          onchange: event => {
          saveExtra(grid, rule, `${event.target.checked ? "" : "off "}${bare}`);
          fill();
        } })), make("button", { type: "button", class: "result", onclick: () => ruleDialog(grid, rule, fill) }, make("strong",
          { text: rule.name }),
        make("small", { text: `${isOff ? "Выключено. " : ""}${ruleWords(bare)}` })), iconButton("more", `Ещё: ${rule.name}`, event =>
        openMenu(event.currentTarget, [{ label: "Копия", icon: "copy", run: () => {
          grid.attempt(raw => setExtra(raw, "rule", `${rule.name} 2`, { ...rule, name: `${rule.name} 2`, text: `off ${bare}` }));
          fill();
        } }, { label: "Удалить", icon: "trash", danger: true, run: async () => {
          if (await confirmDialog(`Удалить «${rule.name}»?`, "", "Удалить", { danger: true })) {
            grid.attempt(raw => setExtra(raw, "rule", rule.name, null));
            fill();
          }
        } }])));
    }), rules.length ? "" : make("p", { class: "soft", text: "Правило само делает работу, когда строку меняет человек, агент или часы." }),
    make("div", { class: "actions is-start" }, button("Новое правило", () => ruleDialog(grid, null, fill), { class: "primary",
      icon: "plus" }),
      button("Что сделано", () => logDialog(grid), { class: "quiet", icon: "clock" }),
      button("Адреса для отправки", () => hooksDialog(grid.options), { class: "quiet", icon: "globe" })));
  };
  fill();
  openDialog("Правила таблицы", body);
}

const STATES = { ok: ["Сделано", "check"], paused: ["Остановлено", "warning"], failed: ["Не вышло", "warning"], waiting: ["Повторим",
  "clock"], lost: ["Не дошло", "warning"] };
const logLine = (kind, title, note, tail) => make("div", { class: `log-line is-${kind}` }, make("strong", { text: title }),
  make("small", { text: [STATES[kind]?.[0], note].filter(Boolean).join(": ") }), tail || null);

async function logDialog(grid) {
  const body = make("div", { class: "dialog-body" }, make("p", { class: "soft", text: "Загружаю…" }));
  openDialog("Что сделали правила", body);
  try {
    const { runs } = await grid.options.call("rule_log", { path: grid.options.path, name: grid.table.name });
    body.replaceChildren(...(runs.length ? runs.map(run => logLine(run.state, run.rule, run.note, make("small", { class: "soft",
      text: `${timeText(run.created)} · ${run.author}` }))) : [make("p", { class: "soft", text: "Правила ещё ничего не делали." })]));
  } catch (error) {
    body.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
  }
}

// ---------------- addresses for data ----------------
function hookForm(options, hook, done) {
  const name = make("input", { "aria-label": "Имя адреса", value: hook?.name || "", required: true, disabled: !!hook,
    placeholder: "Например: Счета" });
  const url = make("input", { type: "url", "aria-label": "Адрес", required: !hook, placeholder: hook ? "Оставить прежний"
    : "https://example.com/hook", autocomplete: "off" });
  const headers = make("textarea", { rows: 2, "aria-label": "Заголовки", placeholder: "X-Key: значение", autocomplete: "off" });
  formDialog(hook ? `Адрес «${hook.name}»` : "Новый адрес", [line("Имя", name, "Его видно в правиле, сам адрес и ключи нет"), line("Адрес",
    url, "Только https и открытый сайт"),
    line("Свои заголовки", headers, hook?.headers.length ? `Сейчас: ${hook.headers.join(", ")}` : "По одному в строке")], "Сохранить",
      async () => {
    const given = Object.fromEntries(headers.value.split("\n").filter(text => text.includes(":")).map(text => [text.slice(0,
      text.indexOf(":")).trim(),
      text.slice(text.indexOf(":") + 1).trim()]));
    const answer = await options.call("hook_set", { path: options.path, name: name.value.trim(), ...(url.value.trim()
      ? { url: url.value.trim() } : {}),
      ...(headers.value.trim() ? { headers: given } : {}) });
    done();
    if (answer.secret) {
      openDialog("Ключ подписи", make("div", { class: "dialog-body" }, make("p",
        { text: "Скопируйте сейчас: больше он не покажется. Им подписан заголовок X-Studio-Signature." }),
        make("code", { class: "hook-secret", text: answer.secret })));
    }
  });
}

export function hooksDialog(options, onDone) {
  const body = make("div", { class: "dialog-body" }, make("p", { class: "soft", text: "Загружаю…" }));
  const fill = async () => {
    try {
      const { hooks, deliveries, isOff, mayChange } = await options.call("hooks", { path: options.path });
      const again = work => async () => {
        try {
          await work();
          await fill();
        } catch (error) {
          toast(problemText(error));
        }
      };
      body.replaceChildren(...[isOff ? make("p", { class: "problem", text: "Владелец выключил отправку данных на другие сайты." }) : null,
        ...hooks.map(hook => make("div", { class: "extra-line", data: { hook: hook.name } }, make("button", { type: "button",
          class: "result", disabled: !mayChange,
          onclick: () => hookForm(options, hook, fill) }, make("strong", { text: hook.name }), make("small",
            { text: `${hook.site}${hook.isPaused ? " · на паузе" : ""}` })),
        mayChange ? button(hook.isPaused ? "Включить" : "Пауза", again(() => options.call("hook_set", { path: options.path, name: hook.name,
          paused: !hook.isPaused })),
          { class: "quiet small" }) : null, mayChange ? iconButton("trash", `Удалить адрес «${hook.name}»`, async () => {
          if (await confirmDialog(`Удалить адрес «${hook.name}»?`, "Правила с ним остановятся.", "Удалить", { danger: true })) {
            await again(() => options.call("hook_delete", { path: options.path, name: hook.name }))();
          }
        }) : null)), hooks.length ? null : make("p", { class: "soft",
          text: "Адресов пока нет. Сюда правила и кнопки отправляют данные строки." }),
        mayChange ? button("Новый адрес", () => hookForm(options, null, fill), { class: "primary", icon: "plus" }) : make("small",
          { class: "soft",
          text: "Добавлять адреса может тот, у кого полный доступ к странице" }),
        state.me?.role === "owner" ? button(isOff ? "Разрешить отправку" : "Запретить отправку во всей студии",
          again(() => options.call("hooks_switch", { on: isOff })),
          { class: "quiet small", data: { role: "hooks-switch" } }) : null, deliveries.length ? make("strong",
            { text: "Последние отправки" }) : null,
        ...deliveries.slice(0, 20).map(entry => logLine(entry.state, `${entry.name}${entry.rule ? ` · ${entry.rule}` : ""}`, entry.note
          || (entry.status ? String(entry.status) : ""),
          make("small", { class: "soft" }, timeText(entry.created), entry.state === "lost" && mayChange ? button("Отправить ещё раз",
            again(() => options.call("hook_repeat", { path: options.path, id: entry.id })), { class: "quiet small" })
              : null)))].filter(Boolean));
    } catch (error) {
      body.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
    }
  };
  fill();
  openDialog("Адреса для отправки", body, { onclose: () => onDone?.() });
}
