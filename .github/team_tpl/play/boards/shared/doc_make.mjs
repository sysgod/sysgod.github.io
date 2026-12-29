// New documents: ready ones, one from a list of blocks with tables and pictures in it, things of the board that go into a document and out.
import { blocksOf, insertBlocks, NOT_IN_DOC, removeBlocks } from "./doc_blocks.mjs";
import { blocksFromMarkdown } from "./doc_markdown.mjs";
import { boundsOf } from "./geometry.mjs";
import { createObject, topLayer } from "./objects.mjs";
import { tableFromRows } from "./widget_table.mjs";
import { widgetChange } from "./widgets.mjs";

const PICTURE_WIDTH = 460;

export const DOC_TEMPLATES = {
  product: { title: "Описание продукта", summary: "Для кого, какую задачу решает, что входит, как поймём, что получилось",
    text: `# Описание продукта
> [!🎯] Одной фразой: что это и для кого

## Кому это нужно
- Кто этот человек и что он делает сейчас
- Что ему мешает

## Что мы делаем
1. Главное, без чего продукта нет
2. Что добавим следом

## Чего мы не делаем
- Что сознательно оставили за бортом

## Как поймём, что получилось
- [ ] Число, которое должно измениться, и на сколько
- [ ] Когда посмотрим

## Открытые вопросы
- Вопрос, кто отвечает и к какому дню` },
  meeting: { title: "Итог встречи", summary: "Кто был, что решили, кто что делает и к какому дню",
    text: `# Итог встречи
Тема, день и кто был

## Что решили
> [!✅] Главное решение одной фразой

- Решение и почему так

## Кто что делает
- [ ] Дело, кто делает, к какому дню
- [ ] Дело, кто делает, к какому дню

## Что осталось обсудить
- Вопрос, к которому вернёмся` },
  review: { title: "Разбор", summary: "Что случилось, почему, что меняем, чтобы не повторилось",
    text: `# Разбор
> [!🔎] Что случилось одной фразой и кого это задело

## Как это было
1. Когда заметили
2. Что сделали сначала
3. Когда всё снова заработало

## Почему так вышло
- Причина, а не виноватый
- Что могло поймать это раньше

## Что меняем
- [ ] Правка, кто делает, к какому дню
- [ ] Проверка, которая не даст повториться

---
Что сработало хорошо и что стоит сохранить` },
};

export function embedOf(thing) {
  const box = boundsOf({ ...thing, inDoc: undefined }) || thing;
  return { kind: "embed", text: "", ref: thing.id, wide: Math.round(box.width), high: Math.round(box.height) };
}

// blocks of a file: a table and a picture become things of the board that lie in the document. files: Map block -> number of the file.
export function withThings(docId, blocks, files = new Map()) {
  const things = [];
  const ready = blocks.map(block => {
    if (block.kind === "table") {
      const empty = createObject("table", { x: 0, y: 0 });
      things.push({ ...empty, ...widgetChange(empty, tableFromRows(block.rows)), inDoc: docId });
    } else if (block.kind === "picture") {
      const file = files.get(block);
      if (!file) {
        return null;
      }
      const wide = Math.min(PICTURE_WIDTH, block.wide || PICTURE_WIDTH);
      const share = block.wide && block.high ? block.high / block.wide : 0.6;
      things.push(createObject("picture", { file, x: 0, y: 0, width: wide, height: Math.max(20, Math.round(wide * share)), inDoc: docId }));
    } else {
      return block;
    }
    return embedOf(things[things.length - 1]);
  }).filter(Boolean);
  return { blocks: ready, things };
}

export function makeDoc({ blocks, title = "", files, ...more }) {
  const empty = createObject("doc", { x: 0, y: 0, text: title, ...more });
  const { blocks: ready, things } = withThings(empty.id, blocks, files);
  return { doc: { ...empty, ...widgetChange(empty, insertBlocks({}, ready).set) }, things };
}

export const docFromTemplate = name => makeDoc({ blocks: blocksFromMarkdown(DOC_TEMPLATES[name].text) });

// ---------------------------------------------------------------- things into a document and out

export const mayEmbed = thing => !!thing && !NOT_IN_DOC.includes(thing.type) && !thing.inDoc && !thing.locked;

// Changes for the board: the things leave their places, the document gets a block for each. In the notes of a board things are only shown.
export function embedChanges(doc, things, afterKey = "end") {
  const { set, keys } = insertBlocks(doc, things.map(embedOf), afterKey);
  return { keys, changes: [{ id: doc.id, set }, ...(doc.isNotes ? [] : things).map(thing => ({ id: thing.id,
    set: { inDoc: doc.id, frame: null, group: null } }))] };
}

// A thing goes back to the board, beside the document.
export function takeOutChanges(doc, key, objects) {
  const block = blocksOf(doc).find(entry => entry.key === key);
  const thing = !doc.isNotes && block && objects.get(block.ref);
  const outside = [...objects.values()].filter(object => object.x === doc.x + doc.width + 40 && !object.inDoc);
  const top = Math.max(doc.y, ...outside.map(object => object.y + (object.height || 0) + 24));
  return [{ id: doc.id, set: removeBlocks(doc, [key]) }, ...(thing
    ? [{ id: thing.id, set: { inDoc: null, x: Math.round(doc.x + doc.width + 40),
    y: Math.round(top), z: topLayer(objects.values()) + 1, frame: doc.frame || null } }] : [])];
}
