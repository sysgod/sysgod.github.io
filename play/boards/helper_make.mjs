// Wishes in words become things of the board, and things of the board change by words: which question to ask for what is chosen, what to
// show while it goes, where the answer stands.
import { boundsOf, centerOf, uniteBounds } from "./shared/geometry.mjs";
import { CHANGE_STEPS, FORMATS, makeKind, stepsOf } from "./shared/helper_formats.mjs";
import { MAKES, makesInWords } from "./shared/helper_words.mjs";
import { isWidget } from "./shared/objects.mjs";
import { call, readPicture, uploadBlob } from "./api.mjs";
import { element, openMenu, pickFiles, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { askBoard, offerSteps, oops, pictureOf, putSteps, runSteps, sendable, showMade, until, working } from "./helper_work.mjs";

export const LANGUAGES = ["английский", "русский", "немецкий", "португальский", "бразильский португальский", "испанский", "французский",
  "итальянский",
  "польский", "турецкий", "украинский", "японский", "корейский", "китайский", "арабский", "хинди", "индонезийский", "вьетнамский",
    "тайский", "чешский",
  "нидерландский", "шведский", "румынский", "венгерский", "греческий", "финский", "датский", "норвежский", "казахский", "узбекский"];
const MOST_PICTURES = 4;

const placeOf = objects => (objects.length ? centerOf(uniteBounds(objects.map(boundsOf))) : null);
const idsOf = objects => objects.map(object => object.id);
const picturesAmong = async objects => Promise.all(objects.filter(object => object.type === "picture" && object.file).slice(0,
  MOST_PICTURES).map(pictureOf));
// Where the result stands: beside the last chosen thing, or on free room.
const besideOf = chosen => ({ beside: [...chosen].sort((first, second) => second.x + second.width - first.x - first.width)[0]?.id || "" });

// ---------------------------------------------------------------- something new

// The show a chosen slide or deck belongs to, and after which slide the next one goes.
function deckOf({ store }, [first]) {
  const holder = first?.type === "deck" ? first : store.objects.get(first?.frame);
  return holder?.type === "deck" ? { id: holder.id, after: first === holder ? "end" : first.text || "end" } : null;
}

// format: a name of FORMATS or "picture". chosen: the things it is made of; their pictures go along as pictures.
export async function make(screen, format, wish, { chosen = [] } = {}) {
  if (format === "picture") {
    return drawPicture(screen, wish, { chosen });
  }
  const table = chosen.find(object => ["table", "dataview"].includes(object.type))?.id || "";
  const { answer } = await askBoard(screen, makeKind(format), { wish, objects: idsOf(chosen) },
    { words: `Мурка делает: ${makesInWords(format)}`, pictures: await picturesAmong(chosen), at: placeOf(chosen) });
  const deck = format === "activity" ? deckOf(screen, chosen) : null;
  if (deck) {
    // A question of a show stands on a slide of its own.
    const [step] = stepsOf(format, answer);
    return putSteps(screen, [{ operation: "slide_add",
      arguments: { deck: deck.id, layout: "blank", title: answer.question, after: deck.after } },
      { ...step, arguments: { ...step.arguments, frame: "$1.id" } }], { words: "Вопрос стоит на новом слайде" });
  }
  return putSteps(screen, stepsOf(format, answer, { table }),
    { ...besideOf(chosen), isPacked: format === "board", words: `Готово: ${makesInWords(format)}` });
}

// ---------------------------------------------------------------- what is chosen, changed by words

function wholeOf(objects, chosen, type) {
  const [first] = chosen;
  const holder = first?.type === type ? first : objects.get(first?.frame);
  return holder?.type === type && chosen.every(object => object === holder || object.frame === holder.id) ? holder : null;
}

// What the words of a person mean for these things: { kind, input, at, words } of CHANGE_STEPS, or null: then the talk at the side takes
// it.
export function changeFor(screen, chosen) {
  const { objects } = screen.store;
  const [first] = chosen;
  if (!first) {
    return null;
  }
  const scheme = wholeOf(objects, chosen, "diagram");
  if (scheme?.script) {
    return { kind: "edit_scheme", input: { object: scheme.id }, at: { object: scheme.id }, words: "схему" };
  }
  const shown = chosen.length === 1 ? first.type === "part" ? objects.get(first.frame) : first : null;
  if (shown?.type === "screen") {
    return { kind: "edit_screen", input: { prototype: shown.frame, screen: shown.id }, at: { prototype: shown.frame, screen: shown.id },
      words: "экран" };
  }
  if (chosen.length === 1) {
    const one = { doc: ["edit_doc", "документ"], table: ["edit_table", "таблицу"] }[first.type];
    if (one) {
      return { kind: one[0], input: { object: first.id }, at: { object: first.id }, words: one[1] };
    }
    if (first.type === "deck") {
      return { kind: "add_slide", input: { deck: first.id }, at: { deck: first.id }, words: "слайд", isNew: true };
    }
    if (first.type === "ownwidget") {
      return { kind: "make_widget", input: { objects: [first.id], earlier_code: String(first.body || "").slice(0, 15000) }, words: "виджет",
        steps: answer => FORMATS.widget.steps(answer, { object: first.id }) };
    }
  }
  return chosen.some(object => !isWidget(object) || object.type === "mindmap")
    ? { kind: "edit_texts", input: { objects: idsOf(chosen) }, at: {}, words: "слова" } : null;
}

export async function change(screen, wish, chosen) {
  const found = changeFor(screen, chosen);
  if (!found) {
    return false;
  }
  const { kind, input, at, words, isNew, steps = answer => CHANGE_STEPS[kind](answer, at) } = found;
  const { answer } = await askBoard(screen, kind, { wish, ...input }, { words: `Мурка правит ${words}`, at: placeOf(chosen) });
  if (isNew) {
    await putSteps(screen, steps(answer), { words: "Слайд добавлен" });
  } else {
    await offerSteps(screen, steps(answer), { again: () => change(screen, wish, chosen).catch(oops) });
  }
  return true;
}

export async function translate(screen, language, chosen) {
  const { answer } = await askBoard(screen, "translate", { wish: `Переведи на ${language}`, objects: idsOf(chosen) },
    { words: `Мурка переводит на ${language}`, at: placeOf(chosen) });
  await offerSteps(screen, CHANGE_STEPS.translate(answer),
    { words: `Перевод: ${language}`, again: () => translate(screen, language, chosen).catch(oops) });
}

export const languageMenu = (anchor, run) => openMenu(anchor,
  LANGUAGES.map(language => ({ name: `to_${language}`, icon: "text", label: language,
  run: () => run(language) })), { className: "languagemenu" });

// Thoughts, topics or questions grow out of one branch of a map.
export async function growBranch(screen, map, words, wish) {
  const { answer } = await askBoard(screen, "mind_more", { object: map.id, words, wish },
    { words: "Мурка продолжает ветку", at: placeOf([map]) });
  const made = await runSteps(screen, CHANGE_STEPS.mind_more(answer, { object: map.id, parent: words }));
  toast("Ветка продолжена", { action: "Отменить", onAction: made.undo });
}

export async function groupNotes(screen, chosen, by) {
  const frames = new Set(chosen.map(object => object.frame || ""));
  const [frame] = frames;
  const wish = by === "mood" ? "Разложи по настроению: хорошее, спокойное, плохое" : "Разложи по смыслу";
  const { answer } = await askBoard(screen, "group_notes", { objects: idsOf(chosen), wish },
    { words: "Мурка раскладывает стикеры", at: placeOf(chosen) });
  await offerSteps(screen, CHANGE_STEPS.group_notes(answer,
    { frame: frames.size === 1 && screen.store.objects.get(frame)?.type === "frame" ? frame : "" }),
    { words: "Разложено", again: () => groupNotes(screen, chosen, by).catch(oops) });
}

export async function summarize(screen, chosen, { makes = "sticky" } = {}) {
  const { answer } = await askBoard(screen, "summary", { objects: idsOf(chosen) }, { words: "Мурка делает вывод", at: placeOf(chosen) });
  const steps = makes === "sticky" && answer.length < 420
    ? [{ operation: "add", arguments: { type: "sticky", text: answer.replace(/[*#`]/g, ""), color: "violet", width: 300, height: 300 } }]
    : [{ operation: "doc", arguments: { title: "Вывод", text: answer } }];
  await putSteps(screen, steps, { ...besideOf(chosen), words: "Вывод готов" });
}

// Stickies -> a process with lanes, a table where every step came from, a note about what does not fit together.
export async function mapProcess(screen, chosen) {
  const { answer } = await askBoard(screen, "process_map", { objects: idsOf(chosen) },
    { words: "Мурка собирает процесс", at: placeOf(chosen) });
  await putSteps(screen, [...FORMATS.process.steps(answer.process), ...FORMATS.table.steps({ rows: answer.sources }),
    ...FORMATS.doc.steps(answer.note)],
    { words: "Процесс, таблица источников и записка на доске" });
}

// Small talks at the things: was, will be, why. The person takes each with one press.
export async function offerEdits(screen, chosen = []) {
  const { answer } = await askBoard(screen, "offers", { objects: idsOf(chosen) }, { words: "Мурка читает доску", at: placeOf(chosen) });
  if (!answer.offers.length) {
    toast("Мурка прочитала: поправлять нечего");
    return;
  }
  const { ids } = await runSteps(screen, [{ operation: "offer_add", arguments: { offers: answer.offers } }]);
  toast(`Предложено правок: ${ids.length}`);
  screen.side.open("comments");
}

// ---------------------------------------------------------------- pictures

const fileOf = async (blob, name) => new File([blob], name, { type: blob.type });

// The bytes go up as they are: the mark «сделано ИИ» lies inside of the file (ServiceKit/ai/files.mjs) and must stay there.
async function keepDrawn(screen, id) {
  const file = await call("ai_file", { id });
  const bytes = Uint8Array.from(atob(file.data), letter => letter.charCodeAt(0));
  const blob = new Blob([bytes], { type: file.type });
  const bitmap = await createImageBitmap(blob);
  return { ...await uploadBlob(screen.boardId, await fileOf(blob, file.name), file.name), width: bitmap.width, height: bitmap.height };
}

// Codex of the studio PC draws for minutes, sometimes for half an hour: the page may be closed meanwhile, the picture waits in the panel.
async function drawn(screen, wish, { words = "Рисую картинку, это несколько минут", at = null } = {}) {
  const panel = await screen.helperPanel();
  const { id } = await call("ai_draw", { ...wish, place: { kind: "board", id: screen.boardId } });
  return working(screen, words, async ({ signal, onWait }) => {
    const turn = await panel.wait(id, { signal, onWait });
    if (turn.status !== "done") {
      throw new Error(turn.problem || "Картинка не нарисована");
    }
    return keepDrawn(screen, turn.answer.file);
  }, { at });
}

export async function drawPicture(screen, wish, { chosen = [] } = {}) {
  const words = chosen.filter(object => object.text).map(object => object.text).join("; ").slice(0, 800);
  const picture = await drawn(screen, { words: [wish, words && `Опирайся на это: ${words}`].filter(Boolean).join(". ") },
    { at: placeOf(chosen) });
  const made = await runSteps(screen, [{ operation: "add", arguments: { type: "picture", file: picture.file, name: picture.name, width: 480,
    height: Math.round(480 * picture.height / picture.width) } }], besideOf(chosen));
  showMade(screen, made.ids);
  toast("Картинка на доске", { action: "Отменить", onAction: made.undo });
  return made;
}

// The picture of a step of a chain: what the step takes becomes words of the wish.
export async function stepPicture(screen, step, at) {
  const { steps } = await call("chain_read", { board: screen.boardId });
  const taken = (steps.find(entry => entry.id === step.id)?.takes || []).map(thing => thing.text).filter(Boolean).join("; ").slice(0, 800);
  const picture = await drawn(screen, { words: [step.text, taken && `Опирайся на это: ${taken}`].filter(Boolean).join(". ") }, { at });
  return call("chain_picture", { board: screen.boardId, step: step.id, file: picture.file, width: picture.width, height: picture.height });
}

export async function changePicture(screen, object, wish, { isTransparent = false } = {}) {
  const picture = await drawn(screen, { words: wish, picture: await pictureOf(object), ...(isTransparent ? { transparent: true } : {}) },
    { at: placeOf([object]) });
  replaceFile(screen, object, picture);
}

function replaceFile({ store }, object, { file, name, width, height }) {
  const now = store.objects.get(object.id);
  if (!now) {
    throw new Error("Этой картинки на доске уже нет, новая лежит в «Картинках» Мурки");
  }
  const step = store.edit([{ id: object.id, set: { file, name, crop: null, height: Math.round(now.width * height / width),
    helpedAt: Date.now() } }]) && store.undoSteps.at(-1);
  toast("Картинка заменена", { action: "Вернуть прежнюю", onAction: () => step && store.undoOnly(step) });
}

const NEAR = 34;
// The ground of a picture that is even at its edges goes away on this computer, in a moment: from the edges inwards, as far as the colour
// stays alike. -> the share of the picture that has gone
export function clearGround(picture) {
  const { width, height, data } = picture;
  const corners = [0, width - 1, (height - 1) * width, height * width - 1]
    .map(at => [data[at * 4], data[at * 4 + 1], data[at * 4 + 2], data[at * 4 + 3]]);
  const far = (at, [red, green, blue]) => Math.max(Math.abs(data[at * 4] - red), Math.abs(data[at * 4 + 1] - green),
    Math.abs(data[at * 4 + 2] - blue));
  const isGround = at => data[at * 4 + 3] < 8 || corners.some(corner => far(at, corner) < NEAR);
  const seen = new Uint8Array(width * height);
  const edge = [];
  for (let x = 0; x < width; x++) {
    edge.push(x, (height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    edge.push(y * width, y * width + width - 1);
  }
  const open = edge.filter(at => isGround(at) && !seen[at] && (seen[at] = 1));
  let gone = open.length;
  while (open.length) {
    const at = open.pop();
    const x = at % width;
    for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
      if (next >= 0 && next < seen.length && !seen[next] && isGround(next)) {
        seen[next] = 1;
        gone += 1;
        open.push(next);
      }
    }
  }
  for (let at = 0; at < seen.length; at++) {
    if (seen[at]) {
      data[at * 4 + 3] = 0;
    } else if ([at - 1, at + 1, at - width, at + width].some(next => seen[next])) {
      // The rim is half ground: it is made thinner, or a pale line stays around the thing.
      data[at * 4 + 3] = Math.min(data[at * 4 + 3], 140);
    }
  }
  return gone / seen.length;
}

export async function removeGround(screen, object) {
  const bitmap = await createImageBitmap(await readPicture(object.file));
  const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
  const pen = canvas.getContext("2d");
  pen.drawImage(bitmap, 0, 0);
  const picture = pen.getImageData(0, 0, canvas.width, canvas.height);
  const share = clearGround(picture);
  if (share < 0.02 || share > 0.98) {
    toast("Фон неровный, сам он не отделяется. Мурка может перерисовать картинку без фона, это несколько минут",
      { action: "Перерисовать",
      onAction: () => changePicture(screen, object, "Убери фон, сам предмет оставь точно таким же", { isTransparent: true }).catch(oops) });
    return;
  }
  pen.putImageData(picture, 0, 0);
  const blob = await new Promise(done => canvas.toBlob(done, "image/webp", 0.92));
  replaceFile(screen, object, { ...await uploadBlob(screen.boardId, blob, object.name || "без фона"), width: canvas.width,
    height: canvas.height });
}

// ---------------------------------------------------------------- a photo or a picture becomes things

// kind: photo_scheme (a scheme drawn by hand) or photo_screens (a screen of a game). given: a picture of the board, or a file is asked for.
export async function readPhoto(screen, kind, given = null) {
  const file = given ? null : (await pickFiles("image/*"))[0];
  if (!given && !file) {
    return;
  }
  const picture = given ? await pictureOf(given) : await sendable(file);
  const isScheme = kind === "photo_scheme";
  const { answer } = await askBoard(screen, kind, {},
    { words: isScheme ? "Мурка перерисовывает схему" : "Мурка собирает экраны", pictures: [picture],
    at: given ? placeOf([given]) : null });
  await putSteps(screen, stepsOf(isScheme ? "scheme" : "screens", answer),
    { ...(given ? { beside: given.id } : {}), words: isScheme ? "Схема на доске"
    : "Прототип на доске" });
}

// Another look of the same screen beside it: the first one stays.
export async function varyScreen(screen, shown, count = 2) {
  const { store } = screen;
  for (let number = 1; number <= count; number++) {
    const { answer } = await askBoard(screen, "edit_screen", { prototype: shown.frame, screen: shown.id,
      wish: `Сделай другой вариант этого экрана, номер ${number}: то же содержание, но иначе расположи и выбери другие части` },
    { words: `Мурка делает вариант ${number} из ${count}`, at: placeOf([shown]) });
    const [{ arguments: { screen: _, ...given } }] = CHANGE_STEPS.edit_screen(answer, { prototype: shown.frame, screen: shown.id });
    await runSteps(screen, [{ operation: "screen_put",
      arguments: { ...given, title: `${shown.text || "Экран"}, вариант ${number}`, after: shown.id } }]);
    await until(() => !store.unsentCount);
  }
  toast(`Вариантов рядом: ${count}. Лишние можно удалить`);
}

// ---------------------------------------------------------------- the things to choose from

// What to make, as tiles of a menu. run(format)
export function formatMenu(anchor, run, { hasBoard = true, title = "Что сделать" } = {}) {
  const names = Object.keys(MAKES).filter(name => hasBoard || name !== "board");
  const sign = name => FORMATS[name]?.sign || "picture";
  const close = openMenu(anchor,
    [element("div", { class: "insertpanel helperformats" }, element("h3", {}, title), element("div", { class: "tiles" },
    names.map(name => element("button", { type: "button", class: "tile", role: "menuitem", "data-format": name, onclick: () => {
      close();
      run(name);
    } }, icon(sign(name), 24), element("span", {}, MAKES[name])))))]);
}
