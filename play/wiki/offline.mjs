// What a page keeps on this device to work without a network, and what a person wrote meanwhile. Gate: Tools/ServiceKit/test/app_gate.mjs
// Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
//   const store = await openOffline({ service: "wiki", owner });         owner = a mark of the person; what another person read here is erased
//   await store.keep(key, data, { title, reason: "picked" | "auto" });   "picked" stays until it is dropped, "auto" makes room by itself
//   await store.read(key) -> { data, time, title } | null;   list();   drop(key);   dropAll();   room() -> { used, free }
//   await store.put(operation, body, words, key) -> id;                   waits in line; words = how the page names it to the person;
//                                                                         key = the number of a request that has already been tried
//   await store.attach(id, files);                                       pictures for a waiting row, call gets the row as the fourth
//   await store.send(call) -> { sent: [row], refused: [row], left };      call(operation, body, requestKey, row); an error with status 0 = no network
//   await store.waiting() -> rows, row.problem = why the service refused;   again(id);   remove(id)
const AUTO_MOST = 80;
const AUTO_BYTES = 40 * 1024 * 1024;
// The service remembers the number of a request for a week: after that a second try could write the same thing twice.
const SURE_MS = 6 * 86400000;
const TEMPORARY = new Set([0, 401, 408, 429]);

const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

function openBase(name) {
  const request = indexedDB.open(name, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("kept", { keyPath: "key" });
    request.result.createObjectStore("line", { keyPath: "id", autoIncrement: true });
  };
  return done(request);
}

const sizeOf = data => (data instanceof Blob ? data.size : new Blob([JSON.stringify(data)]).size);
const aboutKept = ({ data, ...about }) => about;

export async function openOffline({ service, owner }) {
  const base = await openBase(`studio-offline:${service}`);
  const table = (name, mode = "readonly") => base.transaction(name, mode).objectStore(name);
  const allKept = () => done(table("kept").getAll());

  // Unsent words of another person stay for that person; what was read is erased.
  for (const row of await allKept()) {
    if (row.owner !== owner) {
      await done(table("kept", "readwrite").delete(row.key));
    }
  }

  async function makeRoom() {
    const own = (await allKept()).filter(row => row.reason === "auto").sort((first, second) => second.time - first.time);
    let bytes = 0;
    for (const [place, row] of own.entries()) {
      bytes += row.bytes;
      if (place >= AUTO_MOST || bytes > AUTO_BYTES) {
        await done(table("kept", "readwrite").delete(row.key));
      }
    }
  }

  const ownLine = async () => (await done(table("line").getAll())).filter(row => row.owner === owner);
  const change = async (id, changes) => {
    const row = await done(table("line").get(id));
    return row && done(table("line", "readwrite").put({ ...row, ...changes }));
  };

  async function sendLine(call) {
    const answer = { sent: [], refused: [], left: 0 };
    for (const row of (await ownLine()).filter(entry => !entry.problem)) {
      if (row.tried && Date.now() - row.tried > SURE_MS) {
        const problem = "Неизвестно, дошло ли это неделю назад. Проверьте и отправьте ещё раз, если записи нет";
        await change(row.id, { problem });
        answer.refused.push({ ...row, problem });
        continue;
      }
      await change(row.id, { tried: row.tried || Date.now() });
      try {
        const result = await call(row.operation, row.body, row.key, row);
        await done(table("line", "readwrite").delete(row.id));
        answer.sent.push({ ...row, result });
      } catch (error) {
        const status = error.status ?? 0;
        if (TEMPORARY.has(status) || status >= 500) {
          break;
        }
        await change(row.id, { problem: error.message });
        answer.refused.push({ ...row, problem: error.message });
      }
    }
    answer.left = (await ownLine()).filter(row => !row.problem).length;
    return answer;
  }

  return {
    async keep(key, data, { title = "", reason = "auto" } = {}) {
      const before = await done(table("kept").get(key));
      const row = { key, owner, title: title || before?.title || "", reason: before?.reason === "picked" ? "picked" : reason, time: Date.now(),
        bytes: sizeOf(data), data };
      await done(table("kept", "readwrite").put(row));
      if (row.reason === "auto") {
        await makeRoom();
      } else if (before?.reason !== "picked") {
        navigator.storage?.persist?.().catch(() => {});   // without it a browser short of space may erase what the person has picked
      }
      return aboutKept(row);
    },
    async read(key) {
      const row = await done(table("kept").get(key));
      return row?.owner === owner ? row : null;
    },
    list: async () => (await allKept()).map(aboutKept).sort((first, second) => second.time - first.time),
    // Picked before, not any more: it stays as something seen lately and leaves by itself.
    async unpick(key) {
      const row = await done(table("kept").get(key));
      if (row) {
        await done(table("kept", "readwrite").put({ ...row, reason: "auto" }));
      }
    },
    drop: key => done(table("kept", "readwrite").delete(key)),
    dropAll: () => done(table("kept", "readwrite").clear()),
    async room() {
      const { usage = 0, quota = 0 } = await navigator.storage?.estimate?.() || {};
      return { used: (await allKept()).reduce((sum, row) => sum + row.bytes, 0), free: Math.max(0, quota - usage) };
    },
    put: (operation, body, words = "", key = "") => done(table("line", "readwrite").add({ owner, operation, body, words,
      key: key || crypto.randomUUID(), created: Date.now(), tried: key ? Date.now() : 0, problem: "" })),
    attach: (id, files) => change(id, { files }),
    waiting: ownLine,
    // A new number on purpose: the person has looked and says that it is not there.
    again: id => change(id, { problem: "", tried: 0, key: crypto.randomUUID() }),
    remove: id => done(table("line", "readwrite").delete(id)),
    // Two open tabs must not send one line twice at the same time.
    send: call => navigator.locks.request(`studio-offline:${service}`, { ifAvailable: true },
      lock => (lock ? sendLine(call) : { sent: [], refused: [], left: 0 })),
    close: () => base.close(),
  };
}
