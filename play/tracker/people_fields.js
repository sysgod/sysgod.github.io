// People by the fields of their cards: finding them and filling the cards from a file. The cards themselves: «Люди».
import { changed } from "tracker/hooks";
import { html, toast } from "tracker/base";
import { api, isOwner } from "tracker/api";
import { ask } from "tracker/dialogs";

export const peoplePart = fields => html`<section class="panelbox"><h3>Поля людей</h3><p class="muted">Навыки, город, день прихода: стоят в карточке человека, заводят их в «Управлении».</p>
  <p>${fields.length ? fields.map(field => field.title).join(", ") : "Полей пока нет."}</p>${fields.length ?
    html`<div class="actions"><button type="button" class="ghost" data-act="people-find">Найти людей по полям</button>
  ${isOwner() ? html`<button type="button" class="ghost" data-act="people-fields-csv">Залить из CSV</button>` : ""}</div>` : ""}<div data-people-found></div></section>`;

const NUMERIC = ["number", "date"];

export const PEOPLE_FIELD_ACTIONS = {
  async "people-find"(_, { extra }) {
    const values = await ask({ title: "Кого ищем", button: "Найти",
      fields: extra.peopleFields.slice(0, 8).flatMap((field, index) => (NUMERIC.includes(field.type)
      ? [{ name: `from${index}`, title: `${field.title}, от`, type: field.type },
        { name: `to${index}`, title: `${field.title}, до`, type: field.type }]
      : [{ name: `is${index}`, title: field.title, placeholder: "слово" }])) });
    if (!values) {
      return;
    }
    const wanted = Object.fromEntries(extra.peopleFields.slice(0, 8).map((field, index) => [field.title, NUMERIC.includes(field.type)
      ? (values[`from${index}`] || values[`to${index}`] ? { from: values[`from${index}`],
        to: values[`to${index}`] } : "") : values[`is${index}`]]).filter(([, value]) => value));
    const { people } = await api("people_find", { fields: wanted });
    document.querySelector("[data-people-found]").innerHTML = html`<div class="fld-list">${people.map(person =>
      html`<div class="fld-row"><span class="fld-name">${person.name}</span>
      <span class="grow muted">${extra.peopleFields.filter(field => person.fields[field.id]).map(field =>
        `${field.title}: ${person.fields[field.id]}`).join(" · ")}</span></div>`)}</div>
      ${people.length ? "" : html`<p class="muted">Никто не подошёл.</p>`}`.text;
  },
  async "people-fields-csv"() {
    const given = await ask({ title: "Залить поля людей", button: "Проверить",
      text: "Первая строка: «Имя» и названия полей. Пока ничего не запишется.",
      fields: [{ name: "text", title: "Содержимое файла CSV", type: "area", required: true }] });
    if (!given) {
      return;
    }
    const checked = await api("people_load", { text: given.text });
    const problems = checked.failed.map(row => `${row.name}: ${row.error}`).join("; ");
    if (await ask({ title: `Подойдёт строк: ${checked.ready.length}`, button: "Записать",
      text: problems ? `Не лягут: ${problems}` : "Все строки понятны." })) {
      await api("people_load", { text: given.text, apply: true });
      toast("Поля людей записаны");
      changed();
    }
  },
};
