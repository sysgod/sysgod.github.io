// The tab «Свой код» (spec WK-07): programs of the studio that run on the service, shut in without a login: when they start, what they
// spend, their log.
import { call } from "./api.js";
import { emojiMenu, formDialog, line } from "./asks.js";
import { choosePlaces, dayOf, drawTable, part, pick, say, tick } from "./deskparts.js";
import { button, confirmDialog, make, openDialog, timeText, toast } from "./dom.js";
import { soft } from "./screens.js";
import { drawSign } from "./signview.js";

const SAMPLE = `// Каждое утро пишет в план, сколько задач ещё открыто
const tasks = await rows("StudioDocs/Plan.md", "Задачи");
const open = tasks.filter(task => task["Статус"] !== "Готово");
await append("StudioDocs/Plan.md", "Открыто задач: " + open.length);
say("Готово:", open.length);`;
const WORDS = "page(путь), search(слова), rows(путь, таблица), addRow, setRow, createPage, append, comment, fetch(адрес), read(имя), "
  + "write(имя, значение), say(слова)";
const NEWS = { "page.created": "страница создана", "page.changed": "страница изменена", "page.removed": "страница в корзине",
  "comment.created": "новый комментарий", "row.created": "новая строка таблицы", "row.changed": "строка изменена",
  "row.removed": "строка удалена" };
const run = work => async () => {
  try {
    await work();
  } catch (error) {
    say(error);
  }
};

function editDialog(script, names, redraw) {
  const title = make("input", { "aria-label": "Имя программы", required: true, maxlength: 60, value: script?.title || "" });
  let sign = script?.icon || "";
  const icon = button(sign || "Значок", event => emojiMenu(event.currentTarget, value => {
    sign = value;
    icon.querySelector("span").textContent = value || "Значок";
  }, { canClear: true }), { class: "quiet", "aria-label": "Значок" });
  const code = make("textarea",
    { "aria-label": "Текст программы", rows: 14, class: "code-field", spellcheck: "false", value: script?.code ?? SAMPLE });
  const plan = make("input",
    { "aria-label": "Расписание", value: script?.plan || "every day at 09:00", placeholder: "every day at 09:00" });
  const planLine = line("Расписание", plan, "Например every 15 minutes, every 6 hours, every monday at 10:00");
  const news = Object.entries(NEWS).map(([event, words]) => ({ event, box: tick(words, (script?.events || []).includes(event)) }));
  const newsLine = make("fieldset", { class: "site-views" }, make("legend", { text: "Какие события" }), news.map(entry => entry.box));
  const show = value => {
    planLine.hidden = value !== "schedule";
    newsLine.hidden = value !== "event";
  };
  const starts = pick("Когда работает", names.starts, script?.starts || "press", show);
  show(starts.value);
  const sites = make("input", { "aria-label": "Сайты", value: (script?.sites || []).join(", "), placeholder: "api.example.com" });
  const places = choosePlaces(script?.places || [], "Везде, где можно автору");
  formDialog(script ? `Программа: ${script.title}` : "Новая программа",
    [line("Имя", title), make("div", { class: "form-line" }, make("span", { text: "Значок" }), icon), line("Текст программы", code, WORDS),
    line("Когда работает", starts), planLine, newsLine, places.element,
    line("Куда ей можно ходить", sites, "Сайты через запятую. Пусто: никуда")], "Сохранить", async () => {
    await call("script_save", { ...(script ? { id: script.id } : {}), title: title.value.trim(), icon: sign, code: code.value,
      starts: starts.value, ...(starts.value === "schedule" ? { plan: plan.value.trim() } : {}),
      ...(starts.value === "event" ? { events: news.filter(entry => entry.box.input.checked).map(entry => entry.event) } : {}),
        places: places.value(), sites: sites.value.split(/[\s,]+/).filter(Boolean) });
    toast("Программа сохранена");
    redraw();
  }, { wide: true });
}

function secretDialog(script, again) {
  const name = make("input", { "aria-label": "Имя значения", required: true, maxlength: 40, placeholder: "token", autocomplete: "off" });
  const value = make("input", { type: "password", "aria-label": "Значение", required: true, autocomplete: "off" });
  const host = make("input", { "aria-label": "Сайт", required: true, placeholder: "api.example.com" });
  formDialog("Тайное значение",
    [soft("Вики подставит его сама, когда программа обратится к этому сайту. Программа, журнал и люди его не видят."), line("Имя", name),
    line("Значение", value), line("Только для сайта", host)], "Сохранить", async () => {
    await call("script_secret", { id: script.id, name: name.value.trim(), value: value.value, host: host.value.trim() });
    toast("Значение сохранено");
    again();
  });
}

async function showScript(id, names, redraw) {
  const script = await call("script_show", { id });
  let opened = null;
  const again = () => {
    opened.close();
    redraw();
    showScript(id, names, redraw).catch(say);
  };
  const rows = script.runs.map(entry => [timeText(entry.started),
    entry.state === "ошибка" ? make("span", { class: "is-late-word", text: "остановлена" }) : entry.state, entry.steps, entry.said || ""]);
  opened = openDialog(script.title,
    make("div", { class: "dialog-body" }, soft(`Автор: ${script.author}. Работает от его имени. За сутки запусков: ${script.today}.`),
    make("div", { class: "actions chips" },
    script.isPaused ? null : button("Запустить", run(async () => {
      const result = await call("script_run", { id });
      toast(result.ok ? "Программа отработала" : result.said.split("\n").pop());
      again();
    }), { class: "primary", icon: "play", data: { role: "script-run" } }), script.mayEdit ? button("Изменить", () => {
      opened.close();
      editDialog(script, names, redraw);
    }, { class: "quiet", icon: "edit", data: { role: "script-edit" } }) : null),
  script.isMine ? line("Кому доступна",
    pick("Кому доступна", names.sharing, script.sharing, value => call("script_set", { id, sharing: value }).then(() => {
    toast("Сохранено");
    redraw();
  }, say))) : null, script.isMine
    ? part("Тайные значения", "",
    make("div", { class: "rows" },
    script.secrets.map(secret => make("div", { class: "list-row" },
    make("div", {}, make("b", { text: secret.name }), make("small", { text: `для ${secret.host}` })),
    button("Убрать", run(async () => {
      await call("script_secret", { id, name: secret.name });
      again();
    }), { class: "quiet small is-danger" })))),
      make("div", { class: "actions chips" },
      button("Добавить значение", () => secretDialog(script, again),
      { class: "quiet small", icon: "lock", data: { role: "script-secret" } }))) : null,
  part("Журнал запусков", "", drawTable([["Когда"], ["Итог"], ["Действий", true], ["Что сказала"]], rows, "Ещё не запускалась."))),
    { wide: true });
}

export async function drawScripts(box, redraw) {
  const { scripts, mayMake, limits, today, names } = await call("scripts");
  const row = script => make("div", { class: "list-row", data: { script: script.title } },
    make("span", { class: "desk-sign", "aria-hidden": "true" }, script.icon ? drawSign(script.icon) : "⚙️"),
    make("div", { class: "desk-words" }, make("b", { text: script.title }),
    make("small", { text: [script.words, script.starts === "schedule" ? script.plan : "", script.due && !script.isPaused
      ? `следующий раз ${timeText(script.due)}` : "", script.author].filter(Boolean).join(" · ") }),
    make("small", { class: script.last?.state === "ошибка" ? "is-late-word" : null, text: script.isPaused ? "на паузе" : script.last
      ? `последний раз ${dayOf(script.last.started)}: ${script.last.state === "ошибка" ? script.last.said.split("\n").pop()
      : "готово"}, за сутки ${script.today}` : "за сутки не работала" })),
  make("div", { class: "actions" },
    button("Открыть", run(() => showScript(script.id, names, redraw)), { class: "quiet small", data: { role: "script-open" } }),
    script.mayEdit ? button(script.isPaused ? "Продолжить" : "Пауза", run(async () => {
    await call("script_set", { id: script.id, paused: !script.isPaused });
    redraw();
  }), { class: "quiet small", data: { role: "script-pause" } }) : null, script.isMine ? button("Убрать", run(async () => {
    if (await confirmDialog("Убрать программу?", `«${script.title}» остановится, её тайные значения сотрутся.`, "Убрать",
      { danger: true })) {
      await call("script_remove", { id: script.id });
      redraw();
    }
  }), { class: "quiet small is-danger", data: { role: "script-remove" } }) : null));
  box.append(soft(`Короткая программа работает на сервисе вики, даже когда все компьютеры выключены: до ${limits.seconds} секунд и `
    + `${limits.actions} действий за раз, до ${limits.runsADay} запусков в сутки. Сегодня: ${today} из ${limits.studioRunsADay}.`), mayMake
    ? make("div", { class: "actions chips" },
      button("Новая программа", () => editDialog(null, names, redraw), { class: "primary", icon: "plus", data: { role: "script-new" } }))
      : soft("Свой код ставят те, кому разрешил владелец студии в «Управлении»."),
  make("div", { class: "rows" }, scripts.length ? scripts.map(row) : soft("Программ пока нет.")));
}
