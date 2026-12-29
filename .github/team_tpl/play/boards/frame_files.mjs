// Several frames as pictures in one archive.
import { boundsOf } from "./shared/geometry.mjs";
import { shortText } from "./shared/objects.mjs";
import { zip } from "./shared/zip.mjs";
import { leavingOf } from "./shared/frames.mjs";
import { closedWords } from "./closed_ticks.mjs";
import { saveFile, toast } from "./dom.mjs";
import { assertTake } from "./take_guard.mjs";

const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]/g;

export async function framesArchive(screen, frames) {
  try {
    assertTake("export", "png");
    const files = [];
    const { objects: left } = leavingOf(screen.store.objects);
    const open = frames.filter(frame => left.has(frame.id));
    const shut = frames.length - open.length;
    if (!open.length) {
      throw new Error("эти рамки закрыты. Взять закрытую: «Скачать», там её можно отметить");
    }
    for (const [index, frame] of open.entries()) {
      screen.say(`Готовлю картинки: ${index + 1} из ${open.length}`, true);
      const picture = await screen.view.toPicture(boundsOf(frame));
      files.push([`${String(index + 1).padStart(2, "0")} ${shortText(frame, 50).replace(FORBIDDEN, " ").trim()}.png`,
        new Uint8Array(await picture.arrayBuffer())]);
    }
    screen.hint.hidden = true;
    saveFile(screen.nameFor("zip"), new Blob([await zip(files)], { type: "application/zip" }));
    shut && toast(`Не вошло: ${closedWords(shut)}`);
  } catch (error) {
    screen.hint.hidden = true;
    toast(`Не получилось: ${error.message}`, { isBad: true });
  }
}
