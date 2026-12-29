// A scheme of a cloud: which parts to look at and what all of it costs a month (spec BD-03 §21). The prices are ready numbers of one
// day for an estimate; every one of them can be replaced by an own price.
import { cloudCost, isCloudPart, showMoney } from "./shared/cloud_prices.mjs";
import { factsOf } from "./shared/shape_facts.mjs";
import { SHAPE_LABEL } from "./shared/objects.mjs";
import { toCsv } from "./shared/widget_table.mjs";
import { element, saveFile } from "./dom.mjs";
import { button, choose } from "./page_parts.mjs";

const FACT_FILTERS = 6;
const VALUES = 40;
const cloudOf = object => object.shape.split("_")[0];
const CLOUDS = { aws: "AWS", azure: "Azure", gcp: "Google Cloud", k8s: "Kubernetes", edge: "Cloudflare и VMware" };

export const cloudParts = store => [...store.objects.values()].filter(isCloudPart);

// Kinds of filters: the cloud, the service and every fact that repeats (region, team, account).
function filtersOf(parts) {
  const found = new Map();
  const put = (name, label, value, shown) => {
    if (!found.has(name)) {
      found.set(name, { name, label, values: new Map() });
    }
    const { values } = found.get(name);
    values.has(value) || values.size < VALUES && values.set(value, shown);
  };
  for (const part of parts) {
    put("cloud", "Облако", cloudOf(part), CLOUDS[cloudOf(part)]);
    put("shape", "Служба", part.shape, SHAPE_LABEL[part.shape] || part.shape);
    factsOf(part).forEach(({ name, value }) => value && put(`fact:${name}`, name, value, value));
  }
  const all = [...found.values()].filter(({ values }) => values.size > 1);
  return [...all.filter(({ name }) => !name.startsWith("fact:")), ...all.filter(({ name }) => name.startsWith("fact:"))
    .slice(0, FACT_FILTERS)];
}

const valueOf = (part, name) => (name === "cloud" ? cloudOf(part) : name === "shape" ? part.shape
  : factsOf(part).find(fact => `fact:${fact.name}` === name)?.value || "");

export class CloudView {
  constructor(screen) {
    this.screen = screen;
    this.chosen = {};
    screen.cloud = this;
  }

  isShown(part) {
    return Object.entries(this.chosen).every(([name, value]) => !value || valueOf(part, name) === value);
  }

  set(name, value) {
    this.chosen[name] = value;
    const { view } = this.screen;
    const isOn = Object.values(this.chosen).some(Boolean);
    // Everything that does not fit goes pale, also the lines that have no bright end.
    view.fades = !isOn ? null : object => {
      const { objects } = this.screen.store;
      if (object.type !== "connector") {
        return isCloudPart(object) && !this.isShown(object);
      }
      const ends = [objects.get(object.fromId), objects.get(object.toId)].filter(Boolean);
      return ends.some(end => isCloudPart(end) && !this.isShown(end));
    };
    view.invalidate();
  }

  close() {
    this.chosen = {};
    this.screen.view.fades = null;
  }
}

function costRow(side, row, mayEdit) {
  const { store, screen } = side;
  const number = (name, value, label) => element("input", { type: "number", min: 0, step: "any", inputmode: "decimal", value: value ?? "",
    readonly: !mayEdit,
    "aria-label": label, "data-cost": name, placeholder: name === "monthlyPrice" ? String(row.price ?? "") : "", onchange: ({ target }) => {
      const given = Number(target.value);
      const isFit = target.value !== "" && Number.isFinite(given) && given >= 0;
      store.edit([{ id: row.id, set: { [name]: isFit ? (name === "units" ? Math.round(given) : given) : null } }]);
    } });
  return element("li", { class: "costrow", "data-part-id": row.id }, element("button", { type: "button", class: "row", onclick: () => {
    const part = store.objects.get(row.id);
    part && screen.showObject(part);
  } }, element("b", {}, row.name), element("span", { class: "muted" }, `${row.shape}. ${row.isOwn ? "своя цена" : row.about}`)),
  element("label", {}, element("span", {}, "Штук"), number("units", row.units, `Сколько штук: ${row.name}`)),
  element("label", {}, element("span", {}, "$ в месяц за штуку"), number("monthlyPrice", row.isOwn ? row.price : null,
    `Цена: ${row.name}`)),
  element("b", { class: "costsum" }, row.sum === null ? "?" : showMoney(row.sum)));
}

export const cloudPanel = {
  title: "Облако: что и почём",
  follows: true,
  build(side) {
  const { screen, store } = side;
  const view = screen.cloud;
  const parts = cloudParts(store);
  if (!parts.length) {
    return [element("p", { class: "empty" },
      "На доске нет частей облака. Они лежат в наборах фигур AWS, Azure, Google Cloud, Kubernetes.")];
  }
  const shown = parts.filter(part => view.isShown(part));
  const { rows, total, unknown, date } = cloudCost(shown);
  const file = () => saveFile(screen.nameFor("csv"), new Blob([toCsv([["Что", "Служба", "Штук", "$ за штуку", "$ в месяц"],
    ...rows.map(row => [row.name, row.shape, String(row.units), String(row.price ?? ""), String(row.sum ?? "")]),
      ["Всего", "", "", "", String(total)]])],
  { type: "text/csv" }));
  return [
    element("section", { class: "stack", "data-part": "cloud-filters" }, element("h3", {}, "Показать"), filtersOf(parts)
      .map(({ name, label, values }) =>
      element("label", { class: "field" }, element("span", {}, label), choose([["", "Все"], ...values], view.chosen[name] || "", value => {
        view.set(name, value);
        side.fill();
      }, { "data-cloud": name }))), element("p", { class: "muted", "data-part": "cloud-shown" },
        `Видно частей: ${shown.length} из ${parts.length}`)),
    element("section", { class: "stack", "data-part": "cloud-cost" }, element("h3", {}, "Стоимость в месяц"),
      element("p", { class: "costtotal", "data-part": "cloud-total" }, showMoney(total), unknown ? element("span", { class: "muted" },
        ` и ещё ${unknown} без цены`) : null),
      element("p", { class: "muted" }, `Прикидка по обычным ценам на ${date}, без скидок и трафика. Точную цену назовёт счёт облака, свою `
        + `можно вписать.`),
      element("ul", { class: "rows" }, rows.map(row => costRow(side, row, store.canEdit))), button("Скачать таблицей", "cloud-csv", file))];
} };
