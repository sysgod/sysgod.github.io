// Rows out of a file: into the table that is open, or as a new table of data. Columns are found by their names, unknown ones become fields.
import { factsNow } from "./shared/draw_records.mjs";
import { changeFor } from "./shared/objects.mjs";
import { NAME, newField, readSet, RECORD_LIMITS } from "./shared/records.mjs";
import { guessFields, makeRows, makeSet } from "./shared/records_make.mjs";
import { peopleIn, putData, rowWords } from "./data_actions.mjs";
import { pickFiles, toast } from "./dom.mjs";
import { sheetsOf } from "./extras_sheets.mjs";

const FILES = ".csv,.tsv,.xlsx";
const STORY = "описание";
const plain = text => String(text ?? "").trim().toLowerCase();

async function askRows() {
  const [file] = await pickFiles(FILES);
  if (!file) {
    return null;
  }
  const [sheet] = await sheetsOf(file);
  const rows = (sheet?.rows || []).filter(row => row.some(cell => String(cell).trim()));
  if (rows.length < 2) {
    throw new Error(`в «${file.name}» нет строк под заголовком`);
  }
  return { rows, title: file.name.replace(/\.\w+$/, "") };
}

const careful = run => async (...given) => {
  try {
    return await run(...given);
  } catch (error) {
    toast(`Файл не взят: ${error.message}`, { isBad: true });
    return null;
  }
};

const tellProblems = (count, problems) => toast(problems.length ? `Взято: ${rowWords(count)}. Не всё понятно: ${problems[0]}`
  : `Взято: ${rowWords(count)}`, { isBad: problems.length > 0 });

export const importRows = careful(async place => {
  const given = await askRows();
  if (!given) {
    return;
  }
  const { set, records } = place.data;
  const [head, ...body] = given.rows;
  let known = set;
  const add = {};
  const guessed = guessFields(given.rows, factsNow().today);
  const columns = head.map((title, index) => {
    const own = readSet(known);
    if (index === 0 || plain(title) === plain(own.name)) {
      return NAME;
    }
    if (plain(title) === STORY) {
      return STORY;
    }
    const field = own.fields.find(entry => plain(entry.title) === plain(title));
    if (field) {
      return field.key;
    }
    if (own.fields.length >= RECORD_LIMITS.fields) {
      throw new Error(`в таблице не больше ${RECORD_LIMITS.fields} полей`);
    }
    const made = newField(known, guessed[index - 1]);
    Object.assign(add, made.set);
    known = { ...known, ...made.set };
    return made.key;
  });
  const rows = body.map(cells => ({ name: String(cells[0] ?? ""), body: cells[columns.indexOf(STORY)] || "",
    values: Object.fromEntries(columns.map((key, index) => [key, cells[index]]).filter(([key, words]) => key !== NAME && key !== STORY
      && String(words ?? "").trim())) }));
  const made = makeRows(known, records, rows, { today: factsNow().today, people: peopleIn(place.store) });
  Object.assign(add, made.add);
  place.store.edit([...(Object.keys(add).length ? [{ id: set.id, set: add }] : []), ...made.records.map(changeFor)]);
  tellProblems(made.records.length, made.problems);
});

export const dataFromFile = careful(async screen => {
  const given = await askRows();
  if (!given) {
    return null;
  }
  const { today } = factsNow();
  const hasStory = plain(given.rows[0].at(-1)) === STORY;
  const cut = hasStory ? given.rows.map(row => row.slice(0, -1)) : given.rows;
  const set = makeSet({ title: given.title, name: String(cut[0][0] || "Название"), fields: guessFields(cut, today) });
  const { fields } = readSet(set);
  const rows = given.rows.slice(1).map(cells => ({ name: String(cells[0] ?? ""), ...(hasStory ? { body: cells.at(-1) } : {}),
    values: Object.fromEntries(fields.map((field, index) => [field.key, cells[index + 1]]).filter(([,
      words]) => String(words ?? "").trim())) }));
  const made = makeRows(set, [], rows, { today, people: peopleIn(screen.store) });
  const view = putData(screen, { source: set.id, text: given.title, view: "table" }, [{ ...set, ...made.add }, ...made.records]);
  tellProblems(made.records.length, made.problems);
  return view;
});
