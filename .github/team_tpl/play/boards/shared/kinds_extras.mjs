// Block "extras": its types and fields.
import { WIRE_LABELS } from "./wire_labels.mjs";
import { color, flag, key, matching, oneOf, string, whole } from "./rules.mjs";

export const EXTRAS_KINDS = {
  shapes: { wireframe_more: { label: "Экраны: ещё", shapes: WIRE_LABELS } },
  types: {
    grid: { label: "сетка", isWidget: true, isContainer: true, layer: 1, traits: ["uncolored"],
      defaults: { width: 850, height: 516, rows: [], columns: [], header: true } },
    dates: { label: "сетка дат", isWidget: true, isContainer: true, layer: 1, traits: ["uncolored"],
      defaults: { width: 2240, height: 298, rows: [], dateUnit: "day", dateCount: 14 } },
    people: { label: "схема подчинения", isWidget: true, traits: ["uncolored"], defaults: { width: 256, height: 100 } },
  },
  fields: {
    dateUnit: { rule: oneOf(["hour", "day", "week", "month", "year"]), label: "шаг сетки дат" },
    dateCount: { rule: whole(1, 120), label: "сколько шагов в сетке дат" },
    dateHour: { rule: whole(0, 23), label: "первый час сетки" },
    peopleColors: { rule: oneOf(["branch", "team", "none"]), label: "цвет людей: по веткам, по отделам, без цвета" },
    peopleFilter: { rule: string(200), label: "кого выделить на схеме: open, team=Арт или слова" },
    cardColor: { rule: color, label: "цвет карточек на схеме" },
    noTitle: { rule: flag, label: "график без названия" },
    noLegend: { rule: flag, label: "график без подписей рядов" },
    chartLabels: { rule: oneOf(["on", "off"]), label: "числа на графике" },
    freeNodes: { rule: flag, label: "мысли стоят, где их поставили" },
    mindLines: { rule: oneOf(["curve", "straight", "elbow"]), label: "линии карты мыслей" },
    plainLines: { rule: flag, label: "линии карты мыслей без цвета" },
    part: { rule: key, label: "место внутри объекта, о котором комментарий" },
    inCell: { rule: matching(/^r[a-z0-9]{1,11}\.c[a-z0-9]{1,11}$/, "r12ab.c34cd"), label: "ячейка сетки, в которой лежит объект" },
    fixedSize: { rule: flag, label: "высота строк не растёт от текста" },
  },
};
