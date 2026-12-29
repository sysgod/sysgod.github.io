// The studio tracker from JavaScript (Node 18+, a browser, a Worker). One file, nothing to install.
//   import { Tracker } from "./studio_tracker.mjs";
//   const tracker = new Tracker("https://<address of the tracker>", process.env.TRACKER_KEY);
//   const { item } = await tracker.call("add", { type: "bug", project: "Rail", title: "The train stands" });
//   for await (const record of tracker.all("list", { project: "Rail" })) { ... }
// A key with chosen rights comes from the page: «Настройки», «Программы». Never put it into a page or into git.
const MOST_TRIES = 4;
const PAGE = 100;
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export class TrackerError extends Error {
  constructor(status, answer) {
    super(answer?.error || `HTTP ${status}`);
    this.status = status;
    this.answer = answer;
  }
}

export class Tracker {
  constructor(address, key, { fetch: ownFetch = globalThis.fetch, wait = pause } = {}) {
    this.address = address.replace(/\/+$/, "");
    this.key = key;
    this.fetch = (...given) => ownFetch(...given);
    this.wait = wait;
  }

  // One operation. The request key stays the same in every try, so a repeated question never makes a second record.
  async call(operation, args = {}, { requestKey = globalThis.crypto.randomUUID() } = {}) {
    for (let attempt = 1; ; attempt += 1) {
      let answer = null;
      let status = 0;
      try {
        const response = await this.fetch(`${this.address}/v1/${operation}`, { method: "POST", body: JSON.stringify(args),
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.key}`, "X-Request-Key": requestKey } });
        status = response.status;
        answer = await response.json().catch(() => null);
        if (response.ok) {
          return answer;
        }
      } catch (error) {
        answer = { error: `No connection: ${error.message}` };
      }
      if (attempt >= MOST_TRIES || (status && status !== 429 && status < 500)) {
        throw new TrackerError(status, answer);
      }
      await this.wait(Math.min(60, answer?.retry_after || 2 ** attempt) * 1000);
    }
  }

  // Up to twenty operations in one request: [{operation, with}] -> [answers in the same order].
  batch(calls, options = {}) {
    return this.call("batch", { calls, ...options }).then(answer => answer.answers);
  }

  // Every record of a long list, page after page.
  async* all(operation = "list", args = {}, list = "items") {
    for (let offset = 0; ;) {
      const answer = await this.call(operation, { ...args, limit: PAGE, offset });
      yield* answer[list];
      offset += answer[list].length;
      if (!answer[list].length || offset >= (answer.total ?? 0)) {
        return;
      }
    }
  }

  // A long job of up to 500 operations: starts it and waits for its end.
  async job(calls, title = "", { every = 3000 } = {}) {
    const { id } = await this.call("job_start", { calls, title });
    for (;;) {
      const { job } = await this.call("job", { id });
      if (job.state === "done" || job.state === "stopped") {
        return job;
      }
      await this.wait(every);
    }
  }
}
