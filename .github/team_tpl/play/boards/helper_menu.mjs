// What the assistant can do with the chosen things, by their kind; what it offers in the menus of the board.
import { element, field, formDialog, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { changePicture, drawPicture, formatMenu, groupNotes, growBranch, languageMenu, mapProcess, offerEdits, readPhoto, removeGround,
  summarize, translate,
  varyScreen } from "./helper_make.mjs";
import { oops } from "./helper_work.mjs";
import { hasSound, hearThing } from "./helper_sounds.mjs";
import { allWords } from "./shared/contents.mjs";

const BRANCH = [["branch_ideas", "Ветка: ещё мысли", "Продолжи мыслями"],
  ["branch_topics", "Ветка: темы внутрь", "Разбей на темы и подтемы"],
  ["branch_questions", "Ветка: вопросы", "Продолжи вопросами, на которые стоит ответить"]];

const go = run => () => Promise.resolve(run()).catch(oops);

export function helperMenu(screen, chosen, anchor) {
  const [first] = chosen;
  const isOne = chosen.length === 1;
  const all = (...types) => chosen.every(object => types.includes(object.type));
  const hasWords = chosen.some(object => allWords(object).trim());
  const notes = chosen.filter(object => ["sticky", "text", "shape"].includes(object.type) && object.text?.trim());
  const spot = isOne && first.type === "mindmap" ? screen.tools.partSpot : null;
  const line = (words, more = {}) => () => screen.helperLine.open({ words, ...more });
  return [
    { name: "ai_edit", icon: "edit", label: "Поправить словами…", hint: "Alt A", run: line("") },
    { name: "ai_make", icon: "plus", label: "Сделать из выбранного…",
      run: () => formatMenu(anchor, format => line("", { format })(), { hasBoard: false, title: "Сделать из выбранного" }) },
    hasWords ? { name: "ai_summary", icon: "text", label: "Краткий вывод", run: go(() => summarize(screen, chosen)) } : null,
    notes.length > 1 ? { name: "ai_group", icon: "group", label: "Разложить по смыслу",
      run: go(() => groupNotes(screen, notes, "sense")) } : null,
    notes.length > 1 ? { name: "ai_mood", icon: "smile", label: "Разложить по настроению",
      run: go(() => groupNotes(screen, notes, "mood")) } : null,
    notes.length > 1 ? { name: "ai_process", icon: "lanes", label: "Собрать процесс из стикеров",
      run: go(() => mapProcess(screen, notes)) } : null,
    ...(isOne && first.type === "mindmap" ? BRANCH.map(([name, label, wish]) => ({ name, icon: "mindmap", label, run: () => (spot
      ? growBranch(screen, first, spot.text, wish).catch(oops) : toast("Сначала нажмите на ветку, которую продолжить")) })) : []),
    isOne && first.type === "screen" ? { name: "ai_variants", icon: "copy", label: "Два других варианта",
      run: go(() => varyScreen(screen, first)) } : null,
    isOne && (first.type === "deck" || screen.store.objects.get(first.frame)?.type === "deck")
      ? { name: "ai_slide_activity", icon: "aivote", label: "Вопрос или тест слайдом…",
      run: line("", { format: "activity" }) } : null,
    isOne && first.type === "diagram" ? { name: "ai_look", icon: "painter", label: "Цвета и вид словами…", run: line("Покрась: ") } : null,
    ...(isOne && first.type === "picture" ? [
      { name: "ai_picture", icon: "picture", label: "Изменить картинку словами…",
      run: () => askWords("Что изменить в картинке", "например: добавь снег",
        wish => changePicture(screen, first, wish)) },
      { name: "ai_ground", icon: "crop", label: "Убрать фон", run: go(() => removeGround(screen, first)) },
      { name: "ai_scheme", icon: "scheme", label: "Нарисованную схему в объекты", run: go(() => readPhoto(screen, "photo_scheme", first)) },
      { name: "ai_screens", icon: "aiphone", label: "Экран на картинке в прототип",
        run: go(() => readPhoto(screen, "photo_screens", first)) }] : []),
    isOne && hasSound(first) ? { name: "ai_words", icon: "text", label: first.soundWords ? "Слова записи" : "Записать словами",
      run: go(() => hearThing(screen, first)) } : null,
    hasWords ? { name: "ai_translate", icon: "text", label: "Перевести…",
      run: () => languageMenu(anchor, language => translate(screen, language, chosen).catch(oops)) } : null,
    hasWords ? { name: "ai_offers", icon: "comment", label: "Предложить правки обсуждениями",
      run: go(() => offerEdits(screen, chosen)) } : null,
    { name: "ai_ask", icon: "helper", label: "Спросить об этом…", run: () => screen.openHelper({ screen: "talk" }) },
  ].filter(entry => entry && !(all("connector", "pen") && !["ai_ask", "ai_edit"].includes(entry.name)));
}

function askWords(title, hint, run) {
  formDialog("Картинка", [field(title,
    element("input", { name: "wish", required: true, maxlength: 1000, placeholder: hint, autocomplete: "off" })),
    element("p", { class: "muted" }, "Рисует Codex на компьютере студии, это несколько минут. Можно работать дальше.")], "Нарисовать",
        ({ wish }) => {
    run(wish).catch(oops);
  });
}

export const helperButton = (bar, chosen) => {
  const button = element("button", { type: "button", class: "tool helpertool", title: "Мурка", "aria-label": "Мурка",
    "aria-haspopup": "menu", "data-action": "helper",
    onclick: () => openMenu(button, helperMenu(bar.screen, chosen, button)) }, icon("helper"));
  return button;
};

// The tiles of «+».
export const helperTiles = (screen, anchor) => ["Мурка", [
  { name: "board_whole", label: "Доска по описанию", run: () => screen.helperLine.open({ format: "board" }) },
  { name: "helper", label: "Сделать словами…", run: () => screen.helperLine.open() },
  { name: "chain", label: "Шаг цепочки", run: () => screen.chains.addStep() },
  { name: "mate", label: "Помощник на доску", run: () => screen.chains.addMate(anchor) },
  { name: "drawn", label: "Картинка словами", run: () => askWords("Что нарисовать", "например: поезд на мосту, рисунок",
    wish => drawPicture(screen, wish)) },
  { name: "photo_scheme", label: "Схема с фото", run: () => readPhoto(screen, "photo_scheme").catch(oops) },
  { name: "photo_screens", label: "Экран с картинки", run: () => readPhoto(screen, "photo_screens").catch(oops) }]];

