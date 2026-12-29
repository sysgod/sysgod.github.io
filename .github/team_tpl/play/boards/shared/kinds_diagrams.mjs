// Block "diagrams" (spec BD-03 §21): schemes linked with their text, tables of a base, pools, shapes of many kits and own ones.
import { DIAGRAM_KITS } from "./kit_labels.mjs";
import { outline } from "./svg_shape.mjs";
import { flag, identifier, key, oneOf, string, whole } from "./rules.mjs";

export const DIAGRAM_LANGUAGES = ["mermaid", "plantuml", "arrows", "sql", "csv", "cloud"];
export const SCRIPT_LETTERS = 60000;
export const WAY_LABEL = { down: "Вниз", up: "Вверх", right: "Вправо", left: "Влево" };

const theme = value => {
  if (typeof value !== "string" || value.length > 4000 || !/^(?:[a-z]{1,20}|\{[\s\S]*\})$/.test(value)) {
    throw new Error("имя темы или своя тема не длиннее 4000 букв");
  }
  return value;
};
const money = value => {
  if (typeof value !== "number" || !(value >= 0 && value <= 1e7)) {
    throw new Error("нужно число от 0 до 10 000 000");
  }
  return Math.round(value * 100) / 100;
};

export const DIAGRAMS_KINDS = {
  shapes: { ...DIAGRAM_KITS, own: { label: "Свои фигуры", isRare: true, isHidden: true, shapes: { own: "Своя фигура" } } },
  types: {
    diagram: { label: "схема", isWidget: true, isContainer: true, layer: 1, traits: ["nested"], defaults: { width: 900, height: 560,
      text: "" } },
    entity: { label: "таблица базы", isWidget: true, traits: ["votable"], defaults: { width: 180, height: 68, text: "", rows: [],
      columnsCount: 2 } },
    pool: { label: "бассейн с дорожками", isWidget: true, isContainer: true, layer: 1, traits: [],
      defaults: { width: 1100, height: 320, text: "Процесс", rows: [], direction: "right" } },
  },
  fields: {
    script: { rule: string(SCRIPT_LETTERS), label: "текст схемы" }, scriptBase: { rule: string(SCRIPT_LETTERS + 40),
      label: "с чего начата правка" },
    scriptKind: { rule: oneOf(DIAGRAM_LANGUAGES), label: "язык текста схемы" },
    way: { rule: oneOf(Object.keys(WAY_LABEL)), label: "куда идёт схема" },
    nodeGap: { rule: whole(16, 300), label: "промежуток между фигурами" },
    layerGap: { rule: whole(40, 400), label: "промежуток между рядами" },
    sameWidth: { rule: flag, label: "фигуры одной ширины" },
    oneLine: { rule: flag, label: "подпись связи в одну строку" },
    theme: { rule: theme, label: "тема схемы" },
    node: { rule: string(300), label: "имя в тексте схемы" },
    columnsCount: { rule: whole(1, 3), label: "сколько колонок у таблицы базы" },
    fromPart: { rule: key, label: "строка, от которой идёт связь" }, toPart: { rule: key, label: "строка, к которой идёт связь" },
    fromMiddle: { rule: flag, label: "связь от середины" }, toMiddle: { rule: flag, label: "связь к середине" },
    tailX: { rule: whole(-20000, 20000), label: "хвост выноски" }, tailY: { rule: whole(-20000, 20000), label: "хвост выноски" },
    tailTo: { rule: identifier, label: "на что смотрит хвост" },
    outline: { rule: outline, label: "контур своей фигуры" }, outlineLines: { rule: outline, label: "линии своей фигуры" },
    outlineMarks: { rule: outline, label: "знаки своей фигуры" },
    units: { rule: whole(0, 100000), label: "сколько штук" }, monthlyPrice: { rule: money, label: "своя цена за месяц, $" },
  },
};
