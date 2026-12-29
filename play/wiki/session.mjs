// Several people in one page: who has which letters, who saves, what happens when a connection breaks. The letters are in cotext.mjs, the
// messages go through the live room (live.mjs), the text itself is kept by the service only. No page in here: the clock, the room and the
// service are given, so test/cotext_gate.mjs plays whole evenings of three writers in a second.
//
// Everybody in the room holds the same shared text ("session"). One of the writers saves it for all: the one with the smallest name.
// Whoever comes later takes the shared text over. Two groups that worked apart: the younger one saves, then takes over the older text.
// A version written past the room (an agent, a file, a rule of a table) is laid into the shared text by the one who saves.
// Every version made here has a mark: the session and the letters it holds. So a version is never laid in twice, and two texts that went
// apart always find the text they had in common. Letters that exist only inside a version (their writer is gone) cannot join the session:
// then it goes on as the next one ("fork"), and `from` tells which letters of the old one are in it.
import { createText } from "./cotext.mjs";
import { keepEndings } from "./lines.js";
import { applyText, mergeWords } from "./textdiff.mjs";

export const TIMES = { send: 40, save: 1500, longest: 5000, greet: 4000, greetSoon: 120, settle: 2000, grace: 5000, retry: 15000, join: 4000,
  takeOver: 6000,
  missing: 1500, missingLongest: 9000, meet: 5000 };
// A session of many hours is started afresh, so that what a newcomer has to fetch stays small.
const CHANGES_LIMIT = 6000;
const WRITERS_LIMIT = 40;
const FORKS_KEPT = 3;
const MESSAGE_SIZE = 14000;
const SEED_PART = 6000;
const JOIN_TRIES = 4;
const PACE_MS = 40;

const plain = text => text.replace(/\r\n/g, "\n");
export const randomName = () => [...crypto.getRandomValues(new Uint8Array(5))].map(byte => byte.toString(16).padStart(2, "0")).join("");

const joinCounts = (first, second, pick) => Object.fromEntries([...new Set([...Object.keys(first), ...Object.keys(second)])]
  .map(writer => [writer, pick(first[writer] || 0, second[writer] || 0)]));
const coversAll = (holds, wanted) => Object.entries(wanted).every(([writer, count]) => (holds[writer] || 0) >= count);

// options: { rev, text, canWrite, person, send(message) -> boolean, clock: { now(), after(ms, work), stop(number) },
//   server: { read(rev) -> { text }, fresh(knownRev) -> { rev, text, author } | null, write({ base, text, live }) -> { rev, text? } },
//   beforeText(), onText(text, { isTakenOver }), onState(name, error), onSaved(answer, text), onFresh(fresh), onBase(rev),
//   onSession(): the letters have other names now, choose(clash) -> { choice, text } | null }
export function createSession(options) {
  const { clock, server, random = Math.random, makeName = randomName } = options;
  let shared = createText(plain(options.text), makeName());
  const newSession = seedRev => {
    const id = makeName();
    return { id, root: id, epoch: 0, started: 0, seedRev, from: [] };
  };
  let session = newSession(options.rev);
  let base = { rev: options.rev, text: options.text, holds: {}, saved: {} };
  let topRev = options.rev;
  let joining = null;
  let older = [];             // shared texts of before, for the way back
  let parent = null;          // the session this one was forked from: { id, shared, common, ancestor }
  let isRoomOpen = false;
  let hasList = false;        // the room has told who is in it
  let wasRoomOpen = false;
  let roomChangedAt = clock.now();
  let running = null;
  let importing = null;
  let offered = null;
  let isAsking = false;
  let isClosed = false;
  let changedAt = 0;
  let dirtySince = 0;
  let problem = null;
  const others = new Map();   // connection -> { client, session, isWriter, person, holds }
  const persons = new Map();  // client -> person
  const laterBases = [];
  const timers = new Map();
  const outbox = [];

  // ---------------- small helpers ----------------
  function once(name, delay, work) {
    if (!timers.has(name) && !isClosed) {
      timers.set(name, clock.after(delay, () => {
        timers.delete(name);
        work();
      }));
    }
  }
  function again(name, delay, work) {
    clock.stop(timers.get(name));
    timers.delete(name);
    once(name, delay, work);
  }
  const say = message => isRoomOpen && options.send({ text: message });
  const hasUnsaved = () => Object.entries(shared.known()).some(([writer, count]) => count > (base.saved[writer] || 0));
  const isDirty = () => (base.text === null ? hasUnsaved() : shared.text() !== plain(base.text));
  const isMineSaved = () => (base.saved[shared.me] || 0) >= (shared.known()[shared.me] || 0);
  const mates = () => [...others.values()].filter(other => other.session === session.id);
  const writers = () => mates().filter(other => other.isWriter);
  const isPen = () => options.canWrite() && writers().every(other => shared.me < other.client);
  persons.set(shared.me, options.person);

  const hasOwnUnsaved = () => isDirty() && !isMineSaved();

  function tellState() {
    if (problem) {
      options.onState(problem.isOffline ? "offline" : "problem", problem);
    } else {
      options.onState(running ? "saving" : hasOwnUnsaved() ? "waiting" : "saved");
    }
  }

  // ---------------- letters out and in ----------------
  function packs(changes) {
    const result = [];
    let size = Infinity;
    for (const change of changes) {
      const length = JSON.stringify(change).length + 1;
      if (size + length > MESSAGE_SIZE) {
        result.push([]);
        size = 0;
      }
      result[result.length - 1].push(change);
      size += length;
    }
    return result;
  }

  function sendChanges(changes, id = session.id) {
    outbox.push(...packs(changes).map(list => ({ kind: "changes", id, list })));
    pump();
  }
  // A long text goes out in steps: the room takes so many messages a second and no more.
  function pump() {
    if (!isRoomOpen) {
      outbox.length = 0;
      return;
    }
    if (outbox.length && !timers.has("pump")) {
      say(outbox.shift());
      once("pump", PACE_MS, pump);
    }
  }

  function flush() {
    const news = shared.takeNews();
    if (news.length && options.canWrite()) {
      sendChanges(news);
    }
  }

  function noteChange() {
    const now = clock.now();
    changedAt = now;
    dirtySince ||= now;
    problem = problem?.isOffline ? problem : null;
    once("send", TIMES.send, flush);
    planSave();
    tellState();
  }

  // The one who saves waits for a pause in the typing, but not for ever. The others only when nobody does it.
  function planSave() {
    if (!options.canWrite() || isAsking) {
      return;
    }
    const now = clock.now();
    const delay = isPen() ? Math.min(changedAt + TIMES.save, dirtySince + TIMES.longest) - now : dirtySince + TIMES.takeOver - now;
    again("save", Math.max(0, delay), () => {
      if (!isPen() && isMineSaved()) {
        return;
      }
      save();
    });
  }

  function show(before, details = {}) {
    const text = shared.text();
    if (text !== before) {
      options.onText(text, details);
    }
  }

  // Words come from outside into the shared text. The place of the caret is remembered as a letter, so it stays where it was.
  function putText(text, versions = null) {
    shared.silently(() => applyText(shared, text), versions);
    flush();
  }

  // ---------------- the room ----------------
  function greet(delay = TIMES.greetSoon) {
    if (delay < TIMES.greet) {
      clock.stop(timers.get("greet"));
      timers.delete("greet");
    }
    once("greet", delay * (0.5 + random()), () => {
      sayHello();
      if (others.size) {
        greet(TIMES.greet);
      }
    });
  }
  function sayHello() {
    say({ kind: "hello", id: session.id, root: session.root, epoch: session.epoch, from: session.from, started: session.started,
      seed: session.seedRev, client: shared.me, holds: shared.known(),
      rev: base.rev, base: base.holds, saved: base.saved, top: topRev, isWriter: options.canWrite(), person: options.person });
  }

  // The older settled session wins, of one and the same the later fork: always the same one on every device.
  const isBetter = (theirs, mine) => {
    const [first, second] = [theirs, mine].map(entry => [entry.started || Infinity, entry.root, -entry.epoch, entry.id]);
    const at = first.findIndex((value, index) => value !== second[index]);
    return at >= 0 && first[at] < second[at];
  };

  function onHello(message, from, mayWrite) {
    const isWriter = message.isWriter && mayWrite;
    others.set(from, { client: message.client, session: message.isJoining ? "" : message.id, isWriter, holds: message.holds });
    persons.set(message.client, options.personOf?.(from) || message.person);
    if (message.top > topRev && isWriter) {
      topRev = message.top;
    }
    if (joining?.target.id === message.id && !message.isJoining) {
      joining.target = message;
    }
    if (message.id === session.id) {
      if (message.started && (!session.started || message.started < session.started)) {
        session.started = message.started;
      }
      const absent = writer => writer !== shared.me && ![...others.values()].some(other => other.client === writer);
      // The letters of those who are gone come from one of the others, not from everybody.
      const isHelper = writers().every(other => other.client === message.client || shared.me < other.client);
      const missing = options.canWrite() ? shared.changesSince(message.holds, writer => writer === shared.me || (isHelper && (message.isJoining || absent(writer))))
        : [];
      if (missing.length) {
        flush();
        sendChanges(missing);
      }
      if (!shared.covers(message.holds)) {
        greet();
      }
      if (isWriter) {
        noteBase(message.rev, message.base, message.saved);
      }
      keepBooks();
      checkTop();
    } else if (isWriter && !message.isJoining) {
      if (isBetter(message, session) || (!options.canWrite() && !writers().length)) {
        join(message);
      } else {
        greet();
      }
    }
  }

  function noteBase(rev, holds, saved) {
    // The same version, and later letters that have changed nothing in its text (a word typed and taken away again).
    if (rev === base.rev && base.text === null && shared.covers(holds)) {
      base = { ...base, holds: joinCounts(base.holds, holds, Math.max), saved: joinCounts(base.saved, saved, Math.max) };
    }
    if (rev > base.rev && !laterBases.some(entry => entry.rev === rev)) {
      laterBases.push({ rev, holds, saved });
    }
    topRev = Math.max(topRev, rev);
    settleBases();
  }
  // A version counts as known here only when all of its letters are here: else the next save would drop them.
  function settleBases() {
    const ready = laterBases.filter(entry => shared.covers(entry.holds)).sort((first, second) => second.rev - first.rev)[0];
    if (!ready || running || importing) {
      return;
    }
    laterBases.splice(0, laterBases.length, ...laterBases.filter(entry => entry.rev > ready.rev));
    if (ready.rev > base.rev) {
      base = { text: null, ...ready };
      if (isMineSaved()) {
        dirtySince = 0;
        problem = null;
      }
      options.onBase?.(base.rev);
      tellState();
    }
  }
  const tellBase = () => say({ kind: "base", id: session.id, rev: base.rev, holds: base.holds, saved: base.saved });

  function onChanges(message) {
    if (joining?.target.id === message.id) {
      joining.changes.push(...message.list);
      joining.shared?.receive(joining.changes.splice(0));
      return;
    }
    if (message.id !== session.id || joining) {
      return;   // whoever is on the way into another session leaves the letters of this one to the others
    }
    const before = shared.text();
    options.beforeText?.();
    if (shared.receive(message.list)) {
      show(before);
    }
    if (shared.isWaiting()) {
      greet();
    }
    settleBases();
    changedAt = clock.now();
    keepBooks();
    tellState();
  }

  // The one who saves tells the others that everything is saved, also when new letters have changed nothing in the text.
  function keepBooks() {
    if (!isPen() || !hasUnsaved()) {
      return;
    }
    if (isDirty()) {
      dirtySince ||= clock.now();
      planSave();
    } else {
      base = { ...base, holds: shared.known(), saved: shared.known() };
      tellBase();
    }
  }

  function receive({ text: message }, from, mayWrite = true) {
    if (!message || isClosed) {
      return;
    }
    if (message.kind === "hello") {
      onHello(message, from, mayWrite);
    } else if (!mayWrite) {
      return;
    } else if (message.kind === "changes") {
      onChanges(message);
    } else if (message.kind === "base" && message.id === session.id) {
      noteBase(message.rev, message.holds, message.saved);
    } else if (message.kind === "ask seed" && message.id === session.id && isPen()) {
      const seed = shared.seed;
      const count = Math.max(1, Math.ceil(seed.length / SEED_PART));
      outbox.push(...Array.from({ length: count }, (_, index) => ({ kind: "seed", id: session.id, index, count,
        part: seed.slice(index * SEED_PART, (index + 1) * SEED_PART) })));
      pump();
    } else if (message.kind === "seed" && joining?.target.id === message.id) {
      joining.seedParts[message.index] = message.part;
      if (Object.keys(joining.seedParts).length === message.count) {
        joining.onSeed(Array.from({ length: message.count }, (_, index) => joining.seedParts[index]).join(""));
      }
    }
  }

  // Right after the door opens nobody knows yet what the others have done: a version laid in now could be in letters on their way.
  const isMet = () => !isRoomOpen || clock.now() - roomChangedAt > TIMES.meet || (hasList && [...others.values()].every(other =>
    other.client && (other.session !== session.id || shared.covers(other.holds))));

  function people(connections) {
    [...others.keys()].filter(connection => !connections.includes(connection)).forEach(connection => others.delete(connection));
    if (!hasList) {
      hasList = true;
      connections.filter(connection => !others.has(connection)).forEach(connection => others.set(connection, { holds: {} }));
    }
    if (connections.length) {
      greet();
      if (!session.started && !timers.has("settle")) {
        once("settle", TIMES.settle, settleSession);
      }
    } else {
      settleSession();
    }
    if (isDirty()) {
      planSave();
    }
  }
  function settleSession() {
    if (isRoomOpen && !session.started && !joining && options.canWrite()) {
      session.started = clock.now();
    }
  }

  function room(isOpen) {
    if (isOpen === isRoomOpen) {
      return;
    }
    isRoomOpen = isOpen;
    wasRoomOpen ||= isOpen;
    roomChangedAt = clock.now();
    others.clear();
    hasList = false;
    if (isOpen) {
      flush();
      greet();
    } else {
      outbox.length = 0;
    }
    if (isDirty()) {
      planSave();
    }
  }

  // ---------------- taking over a shared text ----------------
  async function join(target) {
    if (joining || isAsking) {
      return;
    }
    const mine = { target, changes: [], seedParts: {}, shared: null, onSeed: () => {} };
    joining = mine;
    try {
      while (running || importing) {
        await (running || importing).catch(() => {});
      }
      const included = target.from.find(entry => entry.id === session.id)?.holds || {};
      const isIncluded = coversAll(included, shared.known());
      if (options.canWrite() && !isIncluded && isDirty()) {
        await save({ isForced: true });
        if (problem) {
          return;
        }
      }
      if (options.canWrite() && base.text === null && isDirty()) {
        await loadBase();
      }
      const own = shared;
      const kept = isIncluded || !isDirty() ? shared.text() : plain(base.text);
      const neededRev = isIncluded || !options.canWrite() ? 0 : base.rev;
      const seed = await server.read(target.seed).then(answer => answer.text).catch(() => askSeed(mine));
      if (isClosed || seed === null) {
        return;
      }
      mine.shared = createText(plain(seed), makeName());
      mine.shared.receive(mine.changes.splice(0));
      const isReady = () => mine.shared.covers(mine.target.holds) && mine.shared.covers(mine.target.base) && mine.target.rev >= neededRev;
      for (let attempt = 0; attempt < JOIN_TRIES && !isReady() && !isClosed; attempt++) {
        say({ kind: "hello", id: target.id, client: mine.shared.me, holds: mine.shared.known(), top: topRev, isJoining: true,
          isWriter: options.canWrite(), person: options.person, rev: 0, base: {}, saved: {} });
        await waitFor(() => isClosed || isReady(), TIMES.join / JOIN_TRIES);
      }
      if (!isClosed && isRoomOpen && isReady() && own === shared && mine.target.id === target.id) {
        takeOver(mine.target, mine.shared, kept);
      }
    } catch (error) {
      if (error.status === undefined) {
        throw error;
      }
      // The service did not answer: the next greeting tries again.
    } finally {
      joining = null;
      settleSession();
      if (isDirty()) {
        planSave();
      }
    }
  }

  function changeShared(next) {
    older = [...older, shared].filter(text => text.canUndo()).slice(-3);
    shared = next;
    parent = null;
    persons.set(shared.me, options.person);
    laterBases.length = 0;
  }

  // kept: the own text that is in the other session already. What was typed since then goes along.
  function takeOver(target, next, kept) {
    options.beforeText?.();
    const before = shared.text();
    const late = options.canWrite() && before !== kept ? mergeWords(kept, before, next.text()).text : null;
    changeShared(next);
    options.onTrace?.(`takes over ${target.id} from ${session.id}`);
    session = { id: target.id, root: target.root, epoch: target.epoch, from: target.from, started: target.started, seedRev: target.seed };
    base = { rev: target.rev, text: null, holds: target.base, saved: target.saved };
    dirtySince = 0;
    joining = null;
    if (late !== null) {
      putText(late);
      noteChange();
    }
    show(before, { isTakenOver: true });
    options.onSession?.();
    greet(1);
    checkTop();
    tellState();
  }

  // The session goes on as the next one: version `rev` is its first text, `text` is what is seen, `holds` the letters of the old one in it.
  function fork({ rev, text: seedText }, text, holds, common, ancestor) {
    const before = shared.text();
    const forked = { id: session.id, shared, common, ancestor };
    changeShared(createText(plain(seedText), makeName()));
    parent = forked;
    options.onTrace?.(`forks ${session.id}`);
    session = options.canWrite() ? { ...session, id: makeName(), epoch: session.epoch + 1, seedRev: rev,
      from: [{ id: session.id, holds }, ...session.from].slice(0, FORKS_KEPT) } : newSession(rev);
    putText(text);
    base = { rev, text: seedText, holds: {}, saved: {} };
    show(before, { isTakenOver: true });
    options.onSession?.();
    greet(1);
  }

  function askSeed(mine) {
    return new Promise(resolve => {
      mine.onSeed = resolve;
      say({ kind: "ask seed", id: mine.id });
      clock.after(TIMES.join, () => resolve(null));
    });
  }
  async function waitFor(isDone, limit) {
    for (const end = clock.now() + limit; !isDone() && clock.now() < end;) {
      await new Promise(resolve => clock.after(TIMES.send, resolve));
    }
  }

  // ---------------- the service ----------------
  async function loadBase() {
    if (base.text === null) {
      const { rev } = base;
      const answer = await server.read(rev);
      if (base.rev === rev) {
        base.text = answer.text;
      }
    }
  }

  async function save({ isForced = false } = {}) {
    clock.stop(timers.get("save"));
    timers.delete("save");
    while (running || importing) {
      await (running || importing).catch(() => {});
    }
    if (isAsking || !options.canWrite()) {
      return !isDirty();
    }
    if (!isMet()) {
      if (!isForced) {
        again("save", TIMES.greetSoon, () => save());
        return false;
      }
      await waitFor(isMet, TIMES.missing);
    }
    if (joining && !isForced) {
      again("save", TIMES.save, () => save());   // what is typed on the way into another session is saved there
      return false;
    }
    const isWaitingForRoom = wasRoomOpen && !isRoomOpen && clock.now() - roomChangedAt < TIMES.grace;
    if (isWaitingForRoom && !isForced) {
      again("save", TIMES.grace, () => save());
      return false;
    }
    running = send();
    let result = false;
    try {
      result = await running;
    } finally {
      running = null;
    }
    settleBases();
    tellState();
    if (result && isDirty() && !isMineSaved()) {
      dirtySince = clock.now();
      changedAt = clock.now();
      planSave();
    }
    return result;
  }

  async function send() {
    try {
      for (let attempt = 0; attempt < 6; attempt++) {
        await loadBase();
        const sent = shared.text();
        const holds = shared.known();
        if (sent === plain(base.text)) {
          base = { ...base, holds, saved: holds };
          dirtySince = 0;
          problem = null;
          tellBase();
          return true;
        }
        tellState();
        flush();
        const text = keepEndings(base.text, sent);
        const answer = await writeOrFresh(text, holds);
        if (answer.fresh) {
          await layIn(answer.fresh);
          continue;
        }
        const written = answer.text ?? text;
        base = { rev: answer.rev, text: written, holds, saved: holds };
        parent = null;
        topRev = Math.max(topRev, answer.rev);
        problem = null;
        dirtySince = 0;
        if (plain(written) !== sent) {
          options.beforeText?.();
          const before = shared.text();
          putText(mergeWords(sent, before, plain(written)).text, [answer.rev - 1, answer.rev]);
          base.holds = shared.known();
          show(before);
        }
        tellBase();
        options.onSaved(answer, written);
        startAfresh();
        return true;
      }
      return false;
    } catch (error) {
      if (error.isQuiet) {
        return false;
      }
      problem = error;
      if (error.isOffline) {
        again("save", TIMES.retry, () => save());
      }
      return false;
    }
  }

  // Which lines the others have typed since the last version: { name: [lines] }. The version is signed by the one who saves it.
  function linesOfOthers(text) {
    const lines = {};
    let at = 0;
    text.split("\n").forEach((line, index) => {
      const [most] = shared.writersOf(at, at + line.length, base.saved).filter(([client]) => client !== "@")
        .sort((first, second) => second[1] - first[1]);
      const person = most && most[0] !== shared.me ? persons.get(most[0]) : "";
      if (person && person !== options.person) {
        (lines[person] ||= []).push(index + 1);
      }
      at += line.length + 1;
    });
    return lines;
  }

  async function writeOrFresh(text, holds) {
    try {
      return await server.write({ base: base.rev, text, live: { id: session.id, client: shared.me, holds, from: session.from,
        writers: linesOfOthers(shared.text()) } });
    } catch (error) {
      if (error.status !== 409 || !error.details?.current) {
        throw error;
      }
      return { fresh: error.details.current };
    }
  }

  // Nothing is lost by it: all that was typed is in the version that was just saved.
  function startAfresh() {
    const known = shared.known();
    const isLong = Object.keys(known).length > WRITERS_LIMIT || Object.values(known).reduce((sum, count) => sum + count, 0) > CHANGES_LIMIT;
    if (isLong && isPen() && !joining && shared.text() === plain(base.text)) {
      fork(base, shared.text(), known, known, base.text);
    }
  }

  // A version that did not come out of what is here goes into it: what changed since the text both sides had in common, word by word.
  async function layIn(fresh) {
    const mark = fresh.live;
    const { id } = session;
    const isOurs = mark?.id === id;
    // The letters of this session that are in the version.
    const marked = isOurs ? mark.holds : mark?.from.find(entry => entry.id === id)?.holds || {};
    const isEnough = () => isClosed || session.id !== id || shared.covers(marked);
    for (const begun = clock.now(); !isEnough() && isRoomOpen && others.size;) {
      greet(1);   // they are on their way through the room, or somebody has them
      await waitFor(isEnough, TIMES.missing);
      if (clock.now() - begun > (mates().length ? TIMES.missingLongest : TIMES.missing)) {
        break;
      }
    }
    await loadBase();
    if (fresh.rev <= base.rev || session.id !== id) {
      return;
    }
    const hasAll = shared.covers(marked);
    if (isOurs && hasAll && !mark.isChanged) {
      base = { rev: fresh.rev, text: fresh.text, holds: mark.holds, saved: mark.holds };
      parent = null;
      topRev = Math.max(topRev, fresh.rev);
      options.onBase?.(base.rev);
      return;
    }
    const versions = [isOurs ? Math.min(mark.rev, fresh.rev - 1) : base.rev, fresh.rev];
    if (hasAll && shared.reachedFrom(versions[0]) >= fresh.rev) {
      const holds = shared.known();
      base = { rev: fresh.rev, text: fresh.text, holds,
        saved: shared.text() === plain(fresh.text) ? holds : joinCounts(marked, base.saved, Math.max) };
      topRev = Math.max(topRev, fresh.rev);
      tellBase();
      return;   // a mate has just laid it in
    }
    options.beforeText?.();
    const before = shared.text();
    const common = joinCounts(joinCounts(marked, shared.known(), Math.min), base.saved, Math.max);
    const ancestor = !coversAll(base.saved, common) ? shared.textAt(common) : isOurs ? base.text : withCousins(fresh);
    const { text, clashes } = mergeWords(ancestor, before, fresh.text);
    let next = text;
    if (clashes.length && !writers().length && options.choose && options.canWrite()) {
      isAsking = true;
      const chosen = await options.choose({ text: before, fresh, clashes });
      isAsking = false;
      if (!chosen) {
        problem = Object.assign(new Error("Выберите текст: нажмите «Сохранить»"), { status: 409 });
        throw problem;
      }
      next = chosen.choice === "theirs" ? plain(fresh.text) : chosen.text;
      // What was typed under the open window stays.
      next = shared.text() === before ? next : mergeWords(before, shared.text(), next).text;
    }
    topRev = Math.max(topRev, fresh.rev);
    if (!hasAll || !options.canWrite()) {
      fork(fresh, options.canWrite() ? next : plain(fresh.text), joinCounts(shared.known(), marked, Math.max), common, ancestor);
    } else {
      const now = shared.text();
      putText(next, versions);
      const holds = shared.known();
      base = { rev: fresh.rev, text: fresh.text, holds, saved: shared.text() === plain(fresh.text) ? holds : common };
      tellBase();
      show(now);
    }
    options.onFresh?.(fresh, clashes);
  }

  // Two sessions forked from one: letters that were not in any version then are in both of them.
  // Returns the text both have in common. From the first own version on every letter of the parent is in the versions.
  function withCousins(fresh) {
    const { live: mark } = fresh;
    const theirs = parent && (mark?.id === parent.id ? mark.holds : mark?.from.find(entry => entry.id === parent.id)?.holds);
    if (!theirs) {
      return base.text;
    }
    const both = joinCounts(joinCounts(theirs, parent.shared.known(), Math.min), parent.common, Math.max);
    const text = coversAll(parent.common, both) ? base.text
      : mergeWords(parent.ancestor, parent.shared.textAt(joinCounts(both, parent.shared.known(), Math.min)), base.text).text;
    parent.common = both;
    parent.ancestor = plain(fresh.text);
    return text;
  }

  // Somebody wrote a version. live: it came out of a shared text { id, holds }; without it, or with isChanged, it has to be laid in.
  function news({ rev, live }) {
    if (!rev || rev <= base.rev) {
      return;
    }
    if (live && live.id === session.id && !live.isChanged) {
      noteBase(rev, live.holds, live.holds);
      once("top", TIMES.join, checkTop);
      return;
    }
    topRev = Math.max(topRev, rev);
    if (live && live.id === session.id) {
      once("top", TIMES.join, checkTop);
    } else {
      checkTop();
    }
  }

  function checkTop() {
    if (topRev <= base.rev || joining || isClosed) {
      return;
    }
    if (isPen() || !writers().length) {
      importTop();
    } else {
      once("top", TIMES.takeOver, () => topRev > base.rev && importTop());
    }
  }

  async function importTop() {
    if (running || importing || isAsking || !isMet()) {
      once("top", TIMES.send * 5, checkTop);
      return;
    }
    let hasFailed = false;
    importing = (async () => {
      const fresh = offered?.rev >= topRev ? offered : await server.fresh(base.rev);
      offered = null;
      if (fresh && fresh.rev > base.rev && !isClosed) {
        await layIn(fresh);
      }
    })();
    try {
      await importing;
    } catch (error) {
      hasFailed = true;
      problem = error.status === 409 ? error : problem;
    } finally {
      importing = null;
    }
    settleBases();
    if (!hasFailed && isDirty()) {
      dirtySince ||= clock.now();
      planSave();
    }
    tellState();
  }

  // ---------------- what the page calls ----------------
  return {
    // The page was typed in: text is the whole text now, caret the place in it.
    typed(text, caret = -1) {
      if (text !== shared.text()) {
        applyText(shared, text, caret);
        noteChange();
      }
    },
    begin: (name, place) => shared.begin(name, place, clock.now()),
    travel(isBack, place) {
      const before = shared.text();
      let step = isBack ? shared.undo(place) : shared.redo(place);
      while (!step && isBack && older.length) {
        // Steps made before this shared text was taken over: they are laid over it as words.
        const last = older[older.length - 1];
        const from = last.text();
        const old = last.undo();
        if (!old) {
          older.pop();
          continue;
        }
        const next = mergeWords(from, before, old.text).text;
        if (next !== before) {
          shared.asUndone(() => applyText(shared, next));
          step = { text: shared.text(), place: old.place };
        }
      }
      if (step) {
        noteChange();
      }
      return step;
    },
    receive, people, room, news, save, isDirty, tellState,
    // Puts a changed text in from outside of the typing: a draft of this device.
    put(text) {
      const before = shared.text();
      putText(text);
      noteChange();
      show(before);
    },
    // A version that the page has read for a reason of its own.
    takeFresh(fresh) {
      if (fresh.rev > base.rev) {
        topRev = Math.max(topRev, fresh.rev);
        offered = fresh;
        checkTop();
      }
    },
    hasOwnUnsaved,
    // For the memory of this device: { rev, base, text }, or null when the service has every own letter.
    draft: () => (options.canWrite() && hasOwnUnsaved()
      ? { rev: base.rev, base: plain(base.text ?? shared.textAt(base.saved)), text: shared.text() } : null),
    idAt: place => shared.idAt(place - 1), placeAfter: id => shared.placeAfter(id || null),
    knows: id => shared.knows(id || null),
    sessionId: () => session.id, text: () => shared.text(), base: () => base, rev: () => base.rev,
    isBusy: () => !!running || !!importing || isAsking,
    isTogether: () => writers().length > 0,
    writersOf: (from, to) => shared.writersOf(from, to).map(([client, count]) => [persons.get(client) || "", count]),
    async close() {
      flush();
      const isUnsaved = isDirty() && (!isMineSaved() || isPen());
      const saving = isUnsaved ? save({ isForced: true }) : null;
      isClosed = true;
      timers.forEach(number => clock.stop(number));
      timers.clear();
      await saving;
      return isMineSaved() || !isDirty();
    },
  };
}
