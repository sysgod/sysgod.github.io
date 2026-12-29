// The page's side of the AI assistant (server: Tools/ServiceKit/assistant.mjs). Shared file: change it in Tools/ServiceKit/page, then
// page_files.mjs copy.
//   const helper = createHelper({ call, openRoom, api, token, person });      call(operation, arguments) -> Promise of the answer
//   const job = await helper.ask("summary", { item: "B-12" }, { talk, pictures, onWait(seconds), signal });     job = { answer, sources }
//   helper.close();
const POLL_MS = 4000;
const TICK_MS = 1000;
const LONGEST_MS = 600000;

export function createHelper({ call, openRoom, api, token, person }) {
  const waiting = new Map();
  let room = null;

  function listen() {
    room ||= openRoom({ api, token, room: `person:${person}`,
      onMessage: message => message?.assistant && waiting.get(message.assistant)?.look() });
  }

  function waitFor(id, { onWait = () => {}, signal }) {
    const started = Date.now();
    return new Promise((resolve, reject) => {
      let lastLook = started;
      const finish = (settle, value) => {
        clearInterval(timer);
        waiting.delete(id);
        settle(value);
      };
      const look = async () => {
        lastLook = Date.now();
        try {
          const { job } = await call("assist_show", { id });
          if (job.status === "done") {
            finish(resolve, job);
          } else if (job.status === "failed" || job.status === "stopped") {
            finish(reject, new Error(job.problem || "Вопрос снят"));
          }
        } catch (error) {
          if (error.status === 404) {
            finish(reject, error);
          }
        }
      };
      const timer = setInterval(() => {
        const passed = Date.now() - started;
        onWait(Math.round(passed / 1000));
        if (passed > LONGEST_MS) {
          finish(reject,
            new Error("Мурка сейчас не отвечает: компьютер студии выключен или занят. Вопрос сохранён, ответ появится в списке"));
        } else if (Date.now() - lastLook > POLL_MS) {
          look();
        }
      }, TICK_MS);
      waiting.set(id, { look });
      signal?.addEventListener("abort", () => {
        call("assist_stop", { id }).catch(() => {});
        finish(reject, new Error("Вопрос снят"));
      }, { once: true });
    });
  }

  return {
    async ask(kind, input, options = {}) {
      listen();
      const { id } = await call("assist", { kind, input, ...(options.talk ? { talk: options.talk } : {}),
        ...(options.pictures?.length ? { pictures: options.pictures } : {}) });
      return waitFor(id, options);
    },
    close() {
      room?.close();
      room = null;
    },
  };
}
