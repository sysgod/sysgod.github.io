// The assistant inside of a document: the chosen words are made better, shorter, turned into a table or another language. The new words are
// shown first; the person takes them instead of the old ones or puts them below. In the mode of proposals they become a proposal like any
// typing.
import { insertBlocks, removeBlocks } from "./shared/doc_blocks.mjs";
import { blocksFromMarkdown } from "./shared/doc_markdown.mjs";
import { element, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { LANGUAGES } from "./helper_make.mjs";
import { askBoard, mayMake, oops } from "./helper_work.mjs";
import { answerNode } from "./helper_windows.mjs";

const ONLY = "Верни только готовый текст, без пояснений.";
// isBelow: this usually goes under the old words, not instead of them.
const WISHES = [["fix", "check", "Исправить ошибки", `Исправь ошибки и опечатки, смысл и вид не меняй. ${ONLY}`],
  ["shorter", "text", "Короче", `Сделай короче, оставь главное. ${ONLY}`],
  ["clearer", "text", "Яснее", `Перепиши простыми и ясными словами. ${ONLY}`],
  ["longer", "text", "Подробнее", `Раскрой подробнее, фактов не придумывай. ${ONLY}`],
    ["business", "text", "Деловой тон", `Перепиши деловым тоном. ${ONLY}`],
  ["friendly", "smile", "Дружеский тон", `Перепиши тепло, по-дружески. ${ONLY}`],
    ["go_on", "plus", "Продолжить", `Напиши продолжение, сам текст не повторяй. ${ONLY}`, true],
  ["points", "rows", "Главное списком", `Выпиши главное списком Markdown. ${ONLY}`, true], ["tasks", "check", "Дела из текста",
    `Выпиши дела списком «- [ ] …»: что, кто, к какому сроку, если это сказано. ${ONLY}`, true],
    ["as_table", "table", "Таблицей", `Сделай из текста таблицу Markdown. ${ONLY}`, true]];

// The chosen letters, or the whole paragraphs the caret stands in.
function readPart(editor) {
  const pieces = editor.pieces.map(([key, from, until]) => {
    const letters = editor.lettersOf(key);
    const [start, end] = from === until && !editor.chosen.size ? [0, letters.length] : [from, until];
    return { key, start, end, text: letters.slice(start, end).map(letter => letter.text).join("") };
  }).filter(piece => piece.text);
  return { pieces, text: pieces.map(piece => piece.text).join("\n") };
}

const isSame = (editor, { pieces }) => pieces.every(({ key, start, end, text }) =>
  editor.lettersOf(key).slice(start, end).map(letter => letter.text).join("") === text);

function putInstead(editor, part, answer) {
  const [first] = part.pieces;
  if (part.pieces.length === 1 && !answer.includes("\n")) {
    editor.setCaret({ from: { key: first.key, place: first.start }, to: { key: first.key, place: first.end } });
    editor.insertText(answer);
    editor.save();
    return;
  }
  const keys = part.pieces.map(piece => piece.key);
  const { object } = editor;
  editor.apply({ ...removeBlocks(object, keys), ...insertBlocks(object, blocksFromMarkdown(answer), keys.at(-1)).set });
}
const putBelow = (editor, part, answer) => editor.apply(insertBlocks(editor.object, blocksFromMarkdown(answer),
  part.pieces.at(-1).key).set);

async function run(editor, part, title, wish, isBelow) {
  const { screen } = editor;
  editor.save();
  const { answer: given } = await askBoard(screen, "words", { wish, text: part.text }, { words: `Мурка: ${title.toLowerCase()}` });
  const answer = given.trim();
  const act = put => () => {
    if (!isSame(editor, part)) {
      navigator.clipboard?.writeText(answer).catch(() => {});
      toast("Этот текст уже поменяли. Ответ скопирован, вставьте его сами", { isBad: true });
    } else {
      put(editor, part, answer);
    }
    close();
  };
  const button = (label, name, onclick, isMain) => element("button",
    { type: "button", class: isMain ? "primary" : "ghost", "data-action": name, onclick }, label);
  const close = openDialog(title, element("div", { class: "stack", "data-part": "doc-words" }, answerNode(answer),
    element("div", { class: "actions" },
    button("Заменить", "words-replace", act(putInstead), !isBelow), button("Вставить ниже", "words-below", act(putBelow), isBelow),
    button("Ещё раз", "words-again", () => {
      close();
      run(editor, part, title, wish, isBelow).catch(oops);
    }), button("Отбросить", "words-drop", () => close()))), { wide: answer.length > 400 });
}

export function docParts(editor) {
  if (!mayMake(editor.screen)) {
    return [];
  }
  const start = (part, title, wish, isBelow = false) => () => run(editor, part, title, wish, isBelow).catch(oops);
  const node = iconButton("helper", "Мурка с выделенным текстом", () => {
    const part = readPart(editor);
    if (!part.text.trim()) {
      toast("Сначала поставьте курсор в текст или выделите его");
      return;
    }
    openMenu(node, [...WISHES.map(([name, icon, label, wish, isBelow]) =>
      ({ name: `words_${name}`, icon, label, run: start(part, label, wish, isBelow) })),
      { name: "words_translate", icon: "text", label: "Перевести…",
        run: () => openMenu(node, LANGUAGES.map(language => ({ name: `to_${language}`, icon: "text", label: language,
        run: start(part, `Перевод: ${language}`, `Переведи на ${language}, вид текста и ссылки сохрани. ${ONLY}`) })),
          { className: "languagemenu" }) }]);
  }, { "data-doc": "helper", class: "tool helpertool" });
  return [node];
}
