// Ready boards. A template is a list of frames: notes, a diagram from text, or empty places for pictures.
import { createObject } from "./objects.mjs";
import { buildDiagram } from "./diagram.mjs";
import { buildNotes } from "./layout.mjs";
import { buildSmart, SMART } from "./smart_templates.mjs";
import { PIECES, SHELF } from "./template_shelf.mjs";
import { tableFromRows } from "./widget_table.mjs";

const FRAME_GAP = 100;
const HINT_WIDTH = 520;
const PIECE_STEP = 380;

const FIRST = {
  brainstorm: {
    title: "Мозговой штурм", summary: "Вопрос, идеи всех, выбор голосами",
    frames: [
      { notes: ["Как сделать … лучше?"], title: "Вопрос", color: "blue" },
      { notes: ["Идея 1", "Идея 2", "Идея 3", "Идея 4", "Идея 5", "Идея 6", "Идея 7", "Идея 8"], title: "Идеи: по одной на стикер",
        color: "yellow", columns: 4 },
      { notes: ["Берём", "Проверим", "Не сейчас"], title: "Итог", color: "green", columns: 1 },
    ],
  },
  core_loop: {
    title: "Петля игры", summary: "Что игрок делает, что получает, зачем возвращается",
    frames: [
      { diagram: "Действие игрока -> Награда: за успех\nНаграда -> Улучшение: тратит\nУлучшение -> Действие игрока: играет сильнее\n"
        + "Улучшение -> {Новое открыто?}\n"
        + "{Новое открыто?} -> Новая цель: да\nНовая цель -> Действие игрока", title: "Петля" },
      { notes: ["Что игрок делает каждые 10 секунд?", "Что он получает за минуту?", "На что тратит?", "Почему вернётся завтра?"],
        title: "Вопросы к петле", color: "yellow", columns: 2 },
      { notes: ["Валюта: откуда приходит", "Валюта: куда уходит"], title: "Экономика", color: "green", columns: 1 },
    ],
  },
  level_flow: {
    title: "Ход уровня", summary: "Старт, обучение, пик, передышка, финал",
    frames: [
      { diagram: "(Старт) -> Знакомство: одна механика\nЗнакомство -> Повтор: увереннее\n"
        + "Повтор -> Сочетание: две механики\nСочетание -> {Пик}\n"
        + "{Пик} -> Финал: прошёл\n"
        + "{Пик} -> Повтор: проиграл\nФинал -> (Награда)", title: "Ход уровня", direction: "right" },
      { notes: ["Чему учит уровень?", "Где можно ошибиться?", "Сколько секунд до первой ошибки?", "Что игрок запомнит?"], title: "Проверка",
        color: "orange", columns: 4 },
    ],
  },
  screen_flow: {
    title: "Экраны", summary: "Какие экраны есть и как между ними ходят",
    frames: [
      { diagram: "[Загрузка] -> [Главный экран]\n[Главный экран] -> [Игра]: Играть\n[Главный экран] -> [Магазин]\n"
        + "[Главный экран] -> [Настройки]\n[Игра] -> {Результат}\n"
        + "{Результат} -> [Победа]\n{Результат} -> [Поражение]\n[Победа] -> [Награда]\n[Поражение] -> [Ещё раз за видео]",
          title: "Экраны" },
      { notes: ["До любой функции не больше 2 касаний", "Что видно в первые 5 секунд?", "Где реклама за награду?"], title: "Правила",
        color: "pink", columns: 1 },
    ],
  },
  retro: {
    title: "Ретро", summary: "Что получилось, что мешало, что меняем",
    frames: [
      { notes: ["Получилось 1", "Получилось 2", "Получилось 3", "Получилось 4"], title: "Получилось", color: "green", columns: 2 },
      { notes: ["Мешало 1", "Мешало 2", "Мешало 3", "Мешало 4"], title: "Мешало", color: "red", columns: 2 },
      { notes: ["Попробуем 1", "Попробуем 2", "Попробуем 3", "Попробуем 4"], title: "Попробуем", color: "blue", columns: 2 },
      { notes: ["Кто и до какого дня"], title: "Договорились", color: "violet", columns: 1 },
    ],
  },
  roadmap: {
    title: "План версий", summary: "Сейчас, дальше, потом",
    frames: [
      { notes: ["Главное этой версии", "Исправить", "Проверить на телефоне"], title: "Сейчас", color: "green", columns: 1 },
      { notes: ["Следующая большая вещь", "Долг прошлой версии", "Проверка цифрами"], title: "Дальше", color: "yellow", columns: 1 },
      { notes: ["Идея на потом", "Что должно случиться, чтобы начать?"], title: "Потом", color: "gray", columns: 1 },
      { notes: ["Чего ждём от других", "Что может сорвать срок"], title: "Риски", color: "red", columns: 1 },
    ],
  },
  moodboard: {
    title: "Мудборд", summary: "Референсы по ролям: стиль, цвет, интерфейс",
    frames: [
      { empty: true, title: "Стиль: брось сюда картинки", width: 900, height: 700 },
      { empty: true, title: "Цвет и свет", width: 600, height: 700 },
      { empty: true, title: "Интерфейс", width: 600, height: 700 },
      { notes: ["Берём: …", "Не берём: …", "Чем отличаемся: …"], title: "Решение", color: "teal", columns: 1 },
    ],
  },
};

const TOPIC_OF_FIRST = { brainstorm: "meet", core_loop: "game", level_flow: "game", screen_flow: "game", retro: "meet", roadmap: "plan",
  moodboard: "art" };
const TEMPLATES = { ...Object.fromEntries(Object.entries(FIRST).map(([id, template]) => [id, { topic: TOPIC_OF_FIRST[id], ...template }])),
  ...SHELF, ...SMART };

const hasExample = ({ frames }) => frames.some(frame => frame.example);

export function listTemplates() {
  return Object.entries(TEMPLATES).map(([id, template]) => ({ id, title: template.title, summary: template.summary, topic: template.topic,
    has_example: hasExample(template) }));
}

export function hasTemplate(id) {
  return Object.hasOwn(TEMPLATES, id);
}

// filled: with an example of how others filled it in; otherwise every note says what to write there.
export function buildTemplate(id, { x = 0, y = 0, z = 0, filled = false } = {}) {
  const { title, summary, frames } = TEMPLATES[id];
  const objects = [createObject("text", { x, y, z: z + 1, width: HINT_WIDTH, height: 62, text: title, textSize: 48, bold: true }),
    createObject("text", { x, y: y + 72, z: z + 2, width: 700, height: 31, text: summary, textSize: 24, color: "gray" })];
  let left = x;
  for (const [index, sheet] of frames.entries()) {
    const at = { x: left, y: y + 190, z: z + 10 + index * 100, title: sheet.title };
    let built;
    if (sheet.diagram) {
      built = buildDiagram({ ...at, text: sheet.diagram, direction: sheet.direction });
    } else if (sheet.things) {
      built = buildSmart(sheet, at);
    } else if (sheet.empty) {
      const frame = createObject("frame", { x: at.x, y: at.y, z: at.z, text: sheet.title, width: sheet.width, height: sheet.height });
      built = { frame, objects: [frame] };
    } else {
      built = buildNotes({ ...at, notes: (filled && sheet.example) || sheet.notes, color: sheet.color, columns: sheet.columns });
    }
    built.frame.order = index + 1;
    objects.push(...built.objects);
    left += built.frame.width + FRAME_GAP;
  }
  return objects;
}

// ---------------------------------------------------------------- small pieces for an open board

export const listPieces = () => Object.entries(PIECES).map(([id, { title, type }]) => ({ id, title, type }));
export const hasPiece = id => Object.hasOwn(PIECES, id);

export function buildPiece(id, { x = 0, y = 0, z = 0 } = {}) {
  const { type, set, titles, color, rows } = PIECES[id];
  if (type === "frames") {
    return titles.flatMap((title, index) => {
      const { frame, objects } = buildNotes({ x: x + index * PIECE_STEP, y, z: z + 10 + index * 100, title, notes: ["", "", ""], color,
        columns: 1 });
      return objects.map(object => (object.id === frame.id ? { ...frame } : object));
    });
  }
  return [createObject(type, { x, y, z: z + 1, ...(type === "table" ? tableFromRows(rows) : set) })];
}
