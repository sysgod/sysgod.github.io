// Before something of a board goes to other people: how many closed frames stay behind, and an own tick for each that may go along.
// The service holds the same rule (core/leaving.mjs); here it is said in words and decided by the person.
import { closedAmong, leavingOf } from "./shared/frames.mjs";
import { call } from "./api.mjs";
import { element } from "./dom.mjs";
import { many, tick } from "./page_parts.mjs";

export const closedWords = count => many(count, "закрытая рамка", "закрытые рамки", "закрытых рамок");

// given: { frames: [{ id, title, board_title }], unseen }. -> { node or null, opened() -> numbers of the frames let out }
export function closedTicks({ frames = [], unseen = 0 }, onChange = () => {}) {
  const opened = new Set();
  if (!frames.length && !unseen) {
    return { node: null, opened: () => [] };
  }
  const isMany = new Set(frames.map(frame => frame.board)).size > 1;
  const node = element("fieldset", { class: "closedticks", "data-part": "closed-out", "data-count": frames.length + unseen },
    element("p", {}, `Останется здесь: ${closedWords(frames.length + unseen)} со всем, что внутри.`,
      frames.length ? " Отметьте, если какую-то нужно взять: её увидят другие." : ""),
    frames.map(frame => tick([frame.title, frame.inside ? `внутри «${frame.inside}», только вместе с ней` : "",
      isMany ? frame.board_title : ""].filter(Boolean).join(" · "), false, isOn => {
      isOn ? opened.add(frame.id) : opened.delete(frame.id);
      onChange();
    }, { "data-closed-frame": frame.id })),
    unseen && frames.length ? element("p", { class: "muted" }, `Из них закрыто и от вас: ${unseen}`) : null);
  return { node, opened: () => [...opened] };
}

// Of the board that is open now.
export function ticksOfBoard(objects, onChange) {
  const { closed, unseen } = closedAmong(objects);
  return closedTicks({ frames: closed, unseen }, onChange);
}

// Of a board, a space or a version that the page does not hold: the service is asked.
export const ticksFor = async given => closedTicks(await call("closed_frames", given));

// A named thing goes out by the hand of the person: the frame it lies in goes with it, others that are closed stay.
export function leavingFor(objects, chosen) {
  const around = [];
  for (const object of chosen) {
    for (let at = object, i = 0; at && i < 20; at = objects.get(at.frame || at.inDoc), i++) {
      around.push(at.id);
    }
  }
  return leavingOf(objects, around);
}
