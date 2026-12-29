// Whom «@» offers: the people of the board, those called lately first, then whole audiences: the board, its space, the groups of the
// studio.
import { call, isGuest } from "./api.mjs";
import { boardPeople } from "./people.mjs";
import { EVERYONE } from "./shared/meeting_words.mjs";

const LATELY = "boards.called";
const KEPT = 12;
const FRESH_MS = 5 * 60000;
let groups = { until: 0, list: [] };

const readLately = () => JSON.parse(localStorage.getItem(LATELY) || "[]");

export function noteCalled({ id }) {
  localStorage.setItem(LATELY, JSON.stringify([id, ...readLately().filter(other => other !== id)].slice(0, KEPT)));
}

async function studioGroups() {
  if (groups.until < Date.now()) {
    const answer = isGuest() ? {} : await call("groups").catch(() => ({}));
    groups = { until: Date.now() + FRESH_MS, list: (answer.groups || []).map(({ id, name }) => ({ id, name })) };
  }
  return groups.list;
}

// Helpers of the studio answer in a talk when they are named in it (ServiceKit/ai/runs.mjs, mentioned).
let mates = { until: 0, list: [] };
async function studioMates() {
  if (mates.until < Date.now()) {
    const answer = isGuest() ? {} : await call("ai_mates", {}).catch(() => ({}));
    mates = { until: Date.now() + FRESH_MS, list: (answer.mates || []).filter(mate => !mate.stopped && mate.state === "on")
      .map(({ id, name }) => ({ id: `helper_${id}`, name, isMate: true })) };
  }
  return mates.list;
}

const audiences = screen => Object.entries(EVERYONE).filter(([id]) => id !== "everyone_space" || screen.store.about?.space)
  .map(([id, name]) => ({ id, name }));

export async function callablePeople(screen) {
  const lately = readLately();
  const [people, teams, helpers] = await Promise.all([boardPeople(screen), studioGroups(), studioMates()]);
  const all = [...people, ...audiences(screen), ...teams, ...helpers];
  const rank = ({ id }) => (lately.includes(id) ? lately.indexOf(id) : KEPT);
  return all.map((person, index) => ({ person, index })).sort((first, second) => rank(first.person) - rank(second.person)
    || first.index - second.index).map(({ person }) => person);
}

// The names of the audiences are shown in what was written long ago too.
export async function learnAudiences(screen) {
  [...audiences(screen), ...await studioGroups()].forEach(({ id, name }) => screen.talk?.names.set(id, name));
}
