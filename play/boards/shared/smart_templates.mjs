// Templates that work: buttons, a question for everybody, a widget and steps of the assistant stand on them ready to be pressed (catalogue
// "templates-smart"). A sheet = { title, width, height, things: [{ key, at: [x, y], ...fields of the object }], lines: [[from, to]] }.
import { linesToCells, sizeOf } from "./activity_rules.mjs";
import { createObject } from "./objects.mjs";

const button = (key, x, y, text, act, more = {}) => ({ key, at: [x, y], type: "action", width: 280, height: 64, text, act, ...more });
const step = (key, x, y, text, stepMakes) => ({ key, at: [x, y], type: "aistep", width: 300, height: 190, text, stepMakes });
const note = (key, x, y, text, color) => ({ key, at: [x, y], type: "sticky", width: 200, height: 200, text, color });
const question = (key, x, y, activity, text, answers) => ({ key, at: [x, y], type: "activity", activity, text, answers });

// Days to a date everybody of the board can change: a widget of the board's own frame, without the net.
const DAYS_LEFT = `<style>body{display:grid;place-items:center;height:calc(100vh - `
  + `24px);text-align:center}b{font-size:56px}input{font:inherit;min-height:44px}</style>
<div><b id="left">?</b><div>дней до выпуска</div><input id="day" type="date" aria-label="День выпуска"></div>
<script>
const day = document.getElementById("day");
const show = value => {
  day.value = value;
  const left = Math.ceil((new Date(value) - new Date()) / 86400000);
  document.getElementById("left").textContent = value ? String(left) : "?";
};
board.onData(({ state, canEdit }) => { show(state || ""); day.disabled = !canEdit; });
day.onchange = () => { show(day.value); board.save(day.value); };
</` + "script>";

export const SMART = {
  smart_meeting: { topic: "meet", title: "Живая встреча", summary: "Кнопки ведут встречу, опрос собирает ответы, Мурка делает выводы",
      frames: [
    { title: "1. Начинаем", width: 640, height: 420,
      things: [note("goal", 40, 60, "Зачем собрались: …", "yellow"), note("end", 270, 60, "Встреча удалась, если: …", "green"),
      button("timer", 40, 310, "Пять минут на мысли", "timer", { actMinutes: 5, color: "green" }),
        button("hidden", 340, 310, "Пишем молча", "hidden", { color: "violet" })] },
    { title: "2. Мысли", width: 900, height: 640, things: [note("first", 40, 60, "Моя мысль: …", "blue"),
      button("ideas", 40, 540, "Ещё пять мыслей", "helper",
      { actWish: "Пять новых мыслей по теме этой доски, которых на ней ещё нет", actMakes: "notes", color: "violet" })] },
    { title: "3. Выбираем", width: 640, height: 640,
      things: [question("vote", 40, 60, "choice", "Что берём первым?", ["Первая мысль", "Вторая мысль", "Третья мысль"]),
      button("voting", 40, 540, "Голосуем стикерами", "voting", { actVotes: 3, color: "blue" })] },
    { title: "4. Итог", width: 420, height: 420,
      things: [step("total", 60, 60, "Собери итоги встречи по этой доске: что решили, кто что делает, что осталось открытым", "doc"),
      button("cheer", 60, 310, "Ура!", "reaction", { actEmoji: "🎉", color: "orange" })] }] },
  smart_idea: { topic: "game", title: "От идеи к экранам", summary: "Опишите игру, цепочка Мурки сделает документ, схему и экраны",
      frames: [
    { title: "Идея и цепочка", width: 1620, height: 420,
      things: [note("idea", 40, 110, "Игра: …\nКто играет: …\nЧем не похожа: …", "yellow"),
      step("doc", 340, 115, "Опиши игру на одной странице: обещание, действие, возврат, деньги", "doc"),
        step("loop", 740, 115, "Нарисуй главный цикл игры", "scheme"),
      step("screens", 1140, 115, "Собери экраны: лобби, уровень, победа", "screens")],
        lines: [["idea", "doc"], ["doc", "loop"], ["loop", "screens"]] },
    { title: "До выпуска", width: 440, height: 420,
      things: [{ key: "days", at: [40, 60], type: "ownwidget", width: 360, height: 280, text: "Дни до выпуска", body: DAYS_LEFT }] }] },
};

const LINE = { color: "violet", style: "elbow", fromEnd: "none", toEnd: "arrow" };

// at: { x, y, z, title } the place of the frame. -> { frame, objects }
export function buildSmart(sheet, { x, y, z, title }) {
  const frame = createObject("frame", { x, y, z, text: title, width: sheet.width, height: sheet.height });
  const made = new Map(sheet.things.map(({ key, at: [left, top], answers, ...set }, index) => {
    const cells = answers ? linesToCells(answers, [], "o").set : {};
    return [key, createObject(set.type, { ...set, ...cells, ...(answers ? sizeOf({ kind: set.activity, options: answers }) : {}),
      x: x + left, y: y + top, z: z + 1 + index,
      frame: frame.id })];
  }));
  const lines = (sheet.lines || []).map(([from, to], index) => createObject("connector",
    { ...LINE, fromId: made.get(from).id, toId: made.get(to).id, z: z + 50 + index }));
  return { frame, objects: [frame, ...made.values(), ...lines] };
}
