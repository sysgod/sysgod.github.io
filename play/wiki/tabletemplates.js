// Templates of rows: values, the text of the page, a plan by the clock, which one is taken without asking (spec WK-03 «Шаблоны строк»).
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { fillChanges, readTemplates, writeTemplate } from "./actions.js";
import { everyWords } from "./schedule.js";
import { problemText } from "./state.js";
import { COMPUTED_TYPES, setExtra } from "./table.js";
import { scheduleFields } from "./tableschedule.js";
import { flat, pick } from "./tablesteps.js";
import { fieldFor } from "./tableform.js";

const OWN_TYPES = ["id", "created", "edited", "creator", "editor", "verification"];

function templateDialog(grid, template, done) {
  const { table } = grid;
  const name = make("input", { value: template?.name || "", "aria-label": "Название шаблона", required: true });
  // Words like today, me and {= …} do not fit into a field for a day or a number: such a value is shown as it is written.
  const hasWords = value => /[{}]|^(today|now|me|сегодня|сейчас|я)\b/i.test(value);
  const fields = table.columns.filter(column => !column.isDeleted && ![...COMPUTED_TYPES,
    ...OWN_TYPES].includes(column.type)).map(column => {
    const value = String(template?.values[column.name] || "");
    const isPlain = ["date", "number", "person"].includes(column.type) || hasWords(value);
    const input = isPlain ? make("input", { "aria-label": column.name, value, placeholder: { date: "today+7 или 2026-12-31",
      person: "me или имя", number: "" }[column.type] || "" }) : null;
    return { column, field: input ? { element: input, read: () => input.value.trim() } : fieldFor(grid, column, value) };
  });
  let page = template?.page || "";
  let every = template?.every || "";
  const pageButton = button(page ? page.split("/").pop().replace(/\.md$/, "").replace(/_/g, " ") : "Без текста", async () => {
    const chosen = await grid.options.pickPage("Чей текст взять для страницы строки?");
    if (chosen) {
      page = chosen.path;
      pageButton.querySelector("span").textContent = chosen.title;
    }
  }, { class: "quiet", icon: "page" });
  const place = make("div");
  const drawPlan = () => place.replaceChildren(every ? scheduleFields(every, words => {
    every = words;
  }) : "");
  const repeat = make("input", { type: "checkbox", checked: !!every, onchange: event => {
    every = event.target.checked ? "every week on Пн at 09:00" : "";
    drawPlan();
  } });
  drawPlan();
  const views = table.views.filter(view => !["form", "dashboard", "chart"].includes(view.kind));
  const main = pick("Брать без вопроса", [["", "Нет"], ["*", "Во всей таблице"], ...views.map(view => [view.name,
    `В виде «${view.name}»`])],
    template?.isDefault ? "*" : template?.views[0] || "");
  formDialog(template ? "Шаблон строки" : "Новый шаблон строки", [line("Название", name), ...fields.map(({ column,
    field }) => line(column.name, field.element)),
    line("Текст страницы строки", pageButton, "Вложенные страницы шаблона копируются вместе с ним"), line("Брать для новой строки", main),
    make("label", { class: "choice" }, repeat, make("span", { text: "Создавать строку по расписанию" })), place], "Сохранить", async () => {
    const values = Object.fromEntries(fields.map(({ column, field }) => [column.name, field.read()]).filter(([, value]) => value !== ""
      && value !== false)
      .map(([key, value]) => [key, value === true ? "да" : flat(value)]));
    const title = name.value.trim();
    // Only one template is taken without asking in the same place.
    const others = readTemplates(grid.fresh()).filter(entry => entry.name !== template?.name && main.value
      && (main.value === "*" ? entry.isDefault : entry.views.includes(main.value)));
    for (const entry of others) {
      grid.attempt(raw => setExtra(raw, "template", entry.name, { kind: "template", name: entry.name,
        text: writeTemplate({ ...entry, isDefault: main.value === "*" ? false : entry.isDefault,
          views: entry.views.filter(view => view !== main.value) }) }));
    }
    const text = writeTemplate({ values, page, every, isDefault: main.value === "*", views: main.value && main.value !== "*" ? [main.value]
      : [] });
    await grid.checkedLine(`template ${title}: ${text}`, template && template.name !== title ? ["template", template.name] : null);
    done();
  });
}

const wordsOf = template => [Object.entries(template.values).map(([name, value]) => `${name}: ${value}`).join(", "), template.page
  ? "со страницей" : "",
  template.every ? everyWords(template.every) : "", template.isDefault ? "по умолчанию" : template.views.length
    ? `по умолчанию в «${template.views.join(", ")}»` : ""]
  .filter(Boolean).join(" · ");

export function templatesDialog(grid) {
  const body = make("div", { class: "dialog-body" });
  const fill = () => {
    const templates = readTemplates(grid.fresh());
    const write = (name, template) => grid.attempt(raw => setExtra(raw, "template", name, template
      ? { kind: "template", name: template.name, text: writeTemplate(template) } : null));
    body.replaceChildren(...templates.map(template => make("div", { class: "extra-line", data: { template: template.name } }, make("button",
      { type: "button", class: "result",
      onclick: () => templateDialog(grid, template, fill) }, make("strong", { text: template.name }), make("small",
        { text: wordsOf(template) })),
    iconButton("more", `Ещё: ${template.name}`, event => openMenu(event.currentTarget, [
      { label: "Копия", icon: "copy", run: () => {
        const name = `${template.name} 2`;
        write(name, { ...template, name, every: "", isDefault: false, views: [] });
        fill();
      } },
      template.page ? { label: "Открыть страницу шаблона", icon: "page", run: () => grid.options.openPage(grid.resolve(template.page)) }
        : null,
      { label: "Удалить", icon: "trash", danger: true, run: async () => {
        if (await confirmDialog(`Удалить «${template.name}»?`, "Строки, сделанные по нему, останутся.", "Удалить", { danger: true })) {
          write(template.name, null);
          fill();
        }
      } }])))), templates.length ? "" : make("p", { class: "soft", text: "Шаблон заполняет новую строку и её страницу." }),
    button("Новый шаблон", () => templateDialog(grid, null, fill), { class: "primary", icon: "plus" }));
  };
  fill();
  openDialog("Шаблоны строк", body);
}

export const defaultTemplate = grid => {
  const templates = readTemplates(grid.table);
  return templates.find(template => template.views.some(name => name.toLowerCase() === grid.view.name.toLowerCase()))
    || templates.find(template => template.isDefault) || null;
};

export const templateValues = (grid, template) => fillChanges(Object.entries(template.values).map(([name,
  value]) => `${name}=${value}`).join(", "), grid.table,
  { row: 0, at: -1, cells: grid.table.columns.map(() => "") }, grid.read, grid.place);

export async function useTemplate(grid, template, more = {}) {
  const [title] = grid.table.columns;
  const values = { ...templateValues(grid, template), ...more };
  if (template.page && !grid.isLinkedTable) {
    try {
      const answer = await grid.options.change("row_from_template", { path: grid.options.path, name: grid.table.name,
        template: template.name,
        values: Object.fromEntries(Object.entries({ ...grid.valuesOfView(), ...more }).map(([name, value]) => [name, value])) });
      grid.options.openPage(answer.page);
    } catch (problem) {
      toast(problemText(problem));
    }
    return;
  }
  if (grid.addQuietly({ [title.name]: template.name, ...values })) {
    const { rows } = grid.fresh();
    grid.openRow(rows[rows.length - 1]);
  }
}
