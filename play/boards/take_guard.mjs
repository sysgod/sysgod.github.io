// What may be taken out of the open board (spec BD-03 §7). The server refuses by itself; this is for what the browser could do without it:
// files made on the page, copying to the clipboard. A leaf, so any module may ask.
let may = { copy: true, export: true };
let tell = () => {};

export function setTaking(rights, onTaken) {
  may = { copy: true, export: true, ...rights };
  tell = onTaken;
}

export const mayTake = need => may[need] !== false;

// Throws with words for the person; otherwise the log of the studio learns that the board was taken.
export function assertTake(need, what = "") {
  if (!mayTake(need)) {
    throw new Error(need === "copy" ? "С этой доски нельзя копировать: так решил её владелец или её метка"
      : "Эту доску нельзя скачивать: так решил её владелец или её метка");
  }
  what && tell(what);
}
