// The assistant of the studio on this page: one helper, one way to wait for it (Tools/ServiceKit/page/assistant.mjs).
import { call, readToken, serviceAddress } from "./api.js";
import { button, make, toast } from "./dom.js";
import { state } from "./state.js";

const SLOW_SECONDS = 25;
let helper = null;

async function openHelper() {
  if (!helper) {
    const [{ createHelper }, { openRoom }] = await Promise.all([import("./assistant.mjs"), import("./live.mjs")]);
    helper = createHelper({ call, openRoom, api: serviceAddress(), token: readToken, person: state.me.person });
  }
  return helper;
}

// Resolves with the answer { answer, sources }. The strip under the question tells how long it takes and can be stopped.
// pictures: up to four { type, data } that go with the question.
export async function askHelper(kind, input, place, pictures = []) {
  const stop = new AbortController();
  const words = make("span", { text: "Мурка думает" });
  const strip = make("div", { class: "helper-wait", role: "status" }, make("span", { class: "helper-dots", "aria-hidden": "true" }), words,
    button("Не ждать", () => stop.abort(), { class: "quiet small" }));
  place?.replaceChildren(strip);
  try {
    return await (await openHelper()).ask(kind, input, { signal: stop.signal, pictures, onWait(seconds) {
      words.textContent = seconds < SLOW_SECONDS ? `Мурка думает, ${seconds} с`
        : `Мурка думает, ${seconds} с. Если компьютер студии выключен, ответа не будет`;
    } });
  } finally {
    strip.remove();
  }
}

const TAKE_MS = 3000;
const LONGEST_TAKES = 200;
// Jobs of a column: the service writes the answers into the table as they come (fill_take).
export async function followFill(jobs, onDone) {
  let waiting = jobs;
  const sum = { filled: 0, skipped: 0, problems: [] };
  for (let count = 0; waiting.length && count < LONGEST_TAKES; count++) {
    await new Promise(done => setTimeout(done, TAKE_MS));
    try {
      const answer = await call("fill_take", { jobs: waiting });
      sum.filled += answer.filled;
      sum.skipped += answer.skipped;
      sum.problems.push(...answer.problems);
      ({ waiting } = answer);
    } catch (error) {
      if (!error.isOffline) {
        sum.problems.push(error.message);
        break;
      }
    }
  }
  toast(sum.problems.length ? `Мурка не справилась: ${sum.problems[0]}` : waiting.length
    ? "Мурка ещё думает. Ответ запишется сам, когда будет готов"
    : `Мурка заполнила ячеек: ${sum.filled}${sum.skipped ? `, без ответа: ${sum.skipped}` : ""}`);
  onDone?.();
}
