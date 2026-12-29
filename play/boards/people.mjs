// Who can be named on a board: the team of the tracker, the people the board is open to, everybody who has written something on it.
// Read once per board and kept for some minutes: the list is asked for at every «@».
import { call, hasService, isGuest } from "./api.mjs";

const FRESH_MS = 5 * 60000;
const known = new Map();

async function ask(screen) {
  const [board, team] = await Promise.all([
    isGuest() ? {} : call("board_people", { board: screen.boardId }).catch(() => ({})),
    hasService("tracker") ? call("people", {}, { service: "tracker" }).catch(() => ({})) : {},
  ]);
  return [...(team.people || []), ...(board.people || [])].map(entry => ({ id: entry.id || entry.person, name: entry.name }));
}

// -> [{ id, name }] by name. What stands on the board itself is always there, whatever the services answered.
export async function boardPeople(screen) {
  const { store, boardId } = screen;
  const kept = known.get(boardId);
  if (!kept || Date.now() - kept.at > FRESH_MS) {
    known.set(boardId, { at: Date.now(), people: ask(screen) });
  }
  const asked = await known.get(boardId).people;
  const written = [...store.objects.values()].map(object => ({ id: object.author, name: object.authorName }));
  const here = store.people.map(person => ({ id: person.person, name: person.name }));
  const all = new Map();
  for (const { id, name } of [{ id: store.me.id, name: store.me.name }, ...asked, ...here, ...written]) {
    if (id && name && !all.has(id) && !/^(claude|codex)\//.test(id)) {
      all.set(id, { id, name });
    }
  }
  return [...all.values()].sort((first, second) => first.name.localeCompare(second.name, "ru"));
}
