// Rows of a table written as text: commas, semicolons or tabs, words in quotes with any letters inside.
const LIMITS = { rows: 20000, columns: 200 };

export function delimiterOf(text) {
  const head = String(text).replace(/"[^"]*"/g, "").split("\n", 1)[0];
  const [best] = [",", ";", "\t"].map(letter => ({ letter, count: head.split(letter).length })).sort((first, second) => second.count - first.count);
  return best.letter;
}

export function parseCsv(given, delimiter = delimiterOf(given)) {
  const text = String(given).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const rows = [[]];
  let cell = "";
  let isQuoted = false;
  const close = () => {
    const row = rows[rows.length - 1];
    row.length < LIMITS.columns && row.push(cell);
    cell = "";
  };
  for (let at = 0; at < text.length; at++) {
    const letter = text[at];
    if (isQuoted) {
      if (letter !== "\"") {
        cell += letter;
      } else if (text[at + 1] === "\"") {
        cell += letter;
        at += 1;
      } else {
        isQuoted = false;
      }
    } else if (letter === "\"" && !cell) {
      isQuoted = true;
    } else if (letter === delimiter) {
      close();
    } else if (letter === "\n") {
      close();
      if (rows.length >= LIMITS.rows) {
        throw new Error(`Строк больше ${LIMITS.rows}`);
      }
      rows.push([]);
    } else {
      cell += letter;
    }
  }
  close();
  return rows.filter(row => row.length > 1 || row[0]);
}
