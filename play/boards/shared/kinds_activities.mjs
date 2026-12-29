// Block "activities": questions with answers of everybody, things that are put on other things (points, sizes, people), a wheel, cards with
// two
// sides, a widget somebody wrote. Pure data, the server and the page both take it.
import { color, flag, identifier, list, oneOf, string, whole } from "./rules.mjs";

const KINDS = ["choice", "open", "cloud", "scales", "ranking", "matrix", "quiz", "estimate", "align"];
const TOKENS = ["dot", "person", "points", "size"];

export const ACTIVITIES_KINDS = {
  types: {
    activity: { label: "занятие", isWidget: true, traits: ["uncolored"], defaults: { width: 460, height: 400, activity: "choice",
      text: "" } },
    tray: { label: "набор фишек", isWidget: true, traits: ["uncolored"], defaults: { width: 300, height: 120, tray: "dot",
      trayValues: [] } },
    token: { label: "фишка", isWidget: true, layer: 3, traits: ["uncolored"], defaults: { width: 40, height: 40, token: "dot", text: "" } },
    wheel: { label: "колесо выбора", isWidget: true, traits: ["uncolored"], defaults: { width: 420, height: 500, text: "" } },
    flipcard: { label: "карточка с двумя сторонами", isWidget: true, defaults: { width: 240, height: 320, text: "", body: "",
      color: "blue" } },
    ownwidget: { label: "свой виджет", isWidget: true, traits: ["uncolored"], defaults: { width: 480, height: 360, text: "Виджет",
      body: "" } },
  },
  fields: {
    activity: { rule: oneOf(KINDS), label: "вид занятия" },
    isMany: { rule: flag, label: "можно выбрать несколько ответов" },
    isAnonymous: { rule: flag, label: "ответы без имён" },
    hidesAnswers: { rule: flag, label: "ответы скрыты, пока их не откроет ведущий" },
    stepSeconds: { rule: whole(0, 3600), label: "секунд на ответ, 0 = без времени" },
    scaleMost: { rule: whole(2, 10), label: "до скольки шкала" },
    sideLabels: { rule: list(4, string(40)), label: "подписи краёв: слева, справа, снизу, сверху" },
    tray: { rule: oneOf(TOKENS), label: "какие фишки в наборе" },
    trayValues: { rule: list(60, string(120)), label: "фишки набора: слова, цвета точек, люди «номер|имя»" },
    trayLimit: { rule: whole(0, 50), label: "сколько точек у каждого, 0 = без счёта" },
    token: { rule: oneOf(TOKENS), label: "что за фишка" },
    tokenColor: { rule: color, label: "цвет точки" },
    tokenPerson: { rule: string(60), label: "номер человека на фишке" },
    estimate: { rule: string(20), label: "оценка: число или размер" },
    wheelWords: { rule: list(60, string(80)), label: "что на колесе" },
    wheelTurn: { rule: whole(0, 1000000), label: "на сколько градусов повёрнуто колесо" },
    wheelPick: { rule: string(80), label: "что выпало" },
    wheelBy: { rule: string(60), label: "кто крутил" },
    wheelAt: { rule: whole(0, 9e15), label: "когда крутили" },
    isFlipped: { rule: flag, label: "карточка повёрнута обратной стороной" },
    backColor: { rule: color, label: "цвет обратной стороны" },
    widgetState: { rule: string(5000), label: "что виджет помнит для всех" },
    widgetTable: { rule: identifier, label: "таблица, с которой работает виджет" },
  },
};
