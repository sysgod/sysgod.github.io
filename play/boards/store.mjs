// The state of one open board. Confirmed = what the service numbered; on top of it lie my unsent changes; on top of them the drag in
// progress.
// Changes of others are applied strictly by their numbers, so every page comes to the same board (spec BD-01 §4).
import { applySet, BOARD_RULES, changeFor, joinChanges } from "./shared/objects.mjs";
import { hasBase, isBase, joinTexts, undoWords } from "./shared/doc_sync.mjs";
import { call, newKey } from "./api.mjs";

const UNSENT_KEY = "boards_unsent_";
const SEND_DELAY_MS = 250;
const RETRY_MS = [1500, 3000, 6000, 12000];
const POLL_LIVE_MS = 20000;   // the room says at once that something changed; this is only the safety net
const REMOTE_DRAFT_MS = 1500;
const POLL_FOR_EACH_MS = 60;   // who did not get into a full room asks the rarer, the more people there are
const LONGEST_POLL_MS = 15000;
const CROWD = 20;
const RARE = ["layer", "settings"];
// The service keeps three digits of a number: a place between two others comes back as 0.333 and is still mine. Without this Ctrl+Z after a
// saving left empty paragraphs of a document behind.
const isKept = (now, mine) => same(now, mine) || (typeof now === "number" && typeof mine === "number" && Math.abs(now - mine) < 0.001);
// Words of a document go on top of what others have written meanwhile exactly as the service will join them; laid over it, an unsent edit
// hid the words of the others, and what was typed next stood in the wrong paragraph.
const withMine = (object, set) => applySet(object, hasBase(set) ? joinTexts(object, set).set : set);
// The service joins the edits of one message from the start of the first one. An edit made after news had come starts from a text that
// holds the words of others already: in one message with the earlier ones these words came out twice.
const isFromOtherView = (first, next) => (first.seen ?? 0) !== (next.seen ?? 0) && next.changes.some(change => hasBase(change.set));
const same = (first, second) => first === second || JSON.stringify(first ?? null) === JSON.stringify(second ?? null);

export class BoardStore extends EventTarget {
  constructor(boardId) {
    super();
    this.boardId = boardId;
    this.client = newKey();
    this.objects = new Map();
    this.confirmed = new Map();
    this.pending = [];
    this.draft = new Map();
    this.people = [];
    this.undoSteps = [];
    this.redoSteps = [];
    this.seq = 0;
    this.cursor = null;
    this.isOffline = false;
    this.failures = 0;
    this.isClosed = false;
    this.shownVersion = null;
    this.meeting = {};
    this.clockShift = 0;
    this.isLive = false;
    this.roomPeople = null;
    this.polledPeople = [];
    this.remoteDrafts = new Map();
    this.linked = null;     // rows that live on another board and are seen here: { get(id), ids(), take(changes) -> what stays } (home_data.mjs)
    this.companions = [];   // (changes, objects) -> more changes that belong to the same step: what lies in a grid makes room for a new thing
  }

  emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  get unsentCount() {
    return new Set(this.pending.filter(entry => !entry.ackedSeq).flatMap(entry => entry.changes.map(change => change.id))).size;
  }

  // isViewing: the person only looks for now (a phone opens a board so); mayEdit: what the board allows.
  get mayEdit() {
    return ["edit", "manage"].includes(this.me?.level);
  }

  get canEdit() {
    return !this.shownVersion && !this.isViewing && this.mayEdit;
  }

  get canDiscuss() {
    return !this.shownVersion && !!this.me && this.me.level !== "view";
  }

  async open() {
    const answer = await call("open", { board: this.boardId, parts: true });
    this.accept(answer);
    this.restoreUnsent();
    if (answer.more) {
      this.readRest(answer.more);
    } else {
      this.schedule(0);
    }
  }

  // A large board shows its first part at once; the rest comes behind it. Changes go out and news come in only when everything is here: the
  // news are asked from the number of the first part, so nothing that changed meanwhile is lost.
  async readRest(after) {
    this.isReading = true;
    let failures = 0;
    for (let more = after; more && !this.isClosed;) {
      this.emit("reading", { count: this.confirmed.size });
      try {
        const part = await call("open_more", { board: this.boardId, after: more });
        part.objects.forEach(object => this.confirmed.set(object.id, object));
        this.rebuild(new Set(part.objects.map(object => object.id)));
        more = part.more;
        failures = 0;
      } catch (error) {
        if (!error.isOffline) {
          this.isReading = false;
          this.fail(error);
          return;
        }
        failures += 1;
        await new Promise(done => setTimeout(done, RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]));
      }
    }
    this.isReading = false;
    this.emit("reading", { count: this.confirmed.size, isOver: true });
    this.schedule(0);
  }

  // The board once more, whole before anything of it is shown.
  async readAgain() {
    const answer = await call("open", { board: this.boardId, parts: true });
    for (let { more } = answer; more;) {
      const part = await call("open_more", { board: this.boardId, after: more });
      part.objects.forEach(object => answer.objects.push(object));
      more = part.more;
    }
    this.accept(answer);
  }

  accept(answer) {
    this.board = answer.board;
    this.me = answer.me;
    this.seq = answer.seq;
    this.may = answer.may || {};
    this.about = answer.about || {};
    this.signs = answer.signs || {};
    this.start = answer.start || null;
    this.format = answer.format || null;
    this.talk = answer.talk || null;
    this.care = answer.care || {};
    this.apps = answer.apps || [];
    this.mayRestore = answer.may_restore !== false;
    this.setMeeting(answer);
    this.confirmed = new Map(answer.objects.map(object => [object.id, object]));
    this.rebuildAll();
    this.emit("board");
  }

  // ---------------------------------------------------------------- what is visible

  compose(id) {
    let object = this.confirmed.get(id) || this.linked?.get(id);
    for (const { sets } of this.remoteDrafts.values()) {
      if (object && sets.has(id)) {
        object = applySet(object, sets.get(id));
      }
    }
    for (const entry of this.pending) {
      for (const change of entry.changes) {
        if (change.id === id) {
          object = withMine(object || { id }, change.set);
        }
      }
    }
    // A draft with a type is a thing that is not there yet: the pieces of a stroke under the eraser.
    if (this.draft.has(id) && (object || this.draft.get(id).type)) {
      object = applySet(object || { id }, this.draft.get(id));
    }
    return object && object.type && !object.deleted ? object : null;
  }

  rebuild(ids) {
    let isRare = false;
    for (const id of ids) {
      const object = this.compose(id);
      isRare = isRare || RARE.includes(object?.type) || RARE.includes(this.objects.get(id)?.type);
      if (object) {
        this.objects.set(id, object);
      } else {
        this.objects.delete(id);
      }
    }
    // Layers and settings are looked for in the whole board: again only when one of them has changed (shared/board_settings.mjs).
    this.objects.rareRevision = (this.objects.rareRevision || 0) + (isRare ? 1 : 0);
    // The map changes in place; whoever keeps something counted from it looks at this number.
    this.objects.revision = (this.objects.revision || 0) + 1;
    this.emit("objects", { ids });
  }

  rebuildAll() {
    if (this.shownVersion) {
      this.objects = new Map(this.shownVersion.objects.map(object => [object.id, object]));
      this.emit("objects", { ids: null });
      return;
    }
    this.objects = new Map();
    const ids = new Set([...this.confirmed.keys(), ...(this.linked?.ids() || [])]);
    this.pending.forEach(entry => entry.changes.forEach(change => ids.add(change.id)));
    for (const id of ids) {
      const object = this.compose(id);
      if (object) {
        this.objects.set(id, object);
      }
    }
    this.emit("objects", { ids: null });
  }

  showVersion(version) {
    this.shownVersion = version;
    this.draft.clear();
    this.rebuildAll();
    this.emit("board");
  }

  // ---------------------------------------------------------------- the meeting and other people (live_board.mjs, workshop.mjs)

  setMeeting({ meeting = {}, now }) {
    this.clockShift = now ? now - Date.now() : this.clockShift;
    if (!same(this.meeting, meeting)) {
      this.meeting = meeting;
      this.emit("meeting");
    }
  }

  // null: the room is closed, the people come from sync again.
  setRoomPeople(people) {
    this.roomPeople = people;
    this.showPeople();
  }

  showPeople() {
    const live = new Set((this.roomPeople || []).map(person => person.person));
    this.people = [...(this.roomPeople || []), ...this.polledPeople.filter(person => !this.roomPeople || !live.has(person.person))];
    this.emit("people");
  }

  // What another person drags right now. When they let go, the draft stays until the saved change arrives, so nothing jumps back.
  setRemoteDraft(connection, changes) {
    const known = this.remoteDrafts.get(connection);
    if (!changes && !known) {
      return;
    }
    if (!changes) {
      known.isOver = true;
      setTimeout(() => this.dropRemoteDraft(connection, known), REMOTE_DRAFT_MS);
      return;
    }
    const sets = new Map(changes.filter(change => Array.isArray(change) && this.confirmed.has(change[0]) && change[1]
      && typeof change[1] === "object"));
    this.remoteDrafts.set(connection, { sets, isOver: false });
    this.rebuild(new Set([...sets.keys(), ...(known ? known.sets.keys() : [])]));
  }

  dropRemoteDraft(connection, draft) {
    if (this.remoteDrafts.get(connection) === draft) {
      this.remoteDrafts.delete(connection);
      this.rebuild(new Set(draft.sets.keys()));
    }
  }

  // ---------------------------------------------------------------- my changes

  // A drag shows itself at once and is saved once, when the finger goes up.
  preview(changes) {
    const touched = new Set(this.draft.keys());
    this.draft.clear();
    for (const { id, set } of changes) {
      this.draft.set(id, set);
      touched.add(id);
    }
    this.rebuild(touched);
  }

  dropPreview() {
    this.preview([]);
  }

  // changes: [{ id, set }]. Fields that already have this value are left out, so nobody's newer value is written over by an old one.
  edit(given, { isUndoable = true, isStep = false } = {}) {
    if (this.draft.size) {
      this.dropPreview();
    }
    const more = isStep ? [] : this.companions.flatMap(follow => follow(given, this.objects));
    // Joined first: a companion may put back a field that the hand has just changed.
    const changes = more.length ? joinChanges([...given, ...more]) : given;
    const inverse = [];
    const real = [];
    for (const { id, set } of changes) {
      const current = this.objects.get(id);
      const wanted = {};
      const before = {};
      for (const [field, value] of Object.entries(set)) {
        if (!current || !same(current[field], value)) {
          wanted[field] = value;
          before[field] = current && current[field] !== undefined ? current[field] : null;
        }
      }
      if (!Object.keys(wanted).length) {
        continue;
      }
      real.push({ id, set: wanted });
      inverse.push({ id, set: current ? before : { deleted: true } });
    }
    if (!real.length) {
      return false;
    }
    if (isUndoable) {
      this.undoSteps.push({ changes: real, inverse });
      this.undoSteps.splice(0, Math.max(0, this.undoSteps.length - BOARD_RULES.undoSteps));
      this.redoSteps = [];
    }
    const own = this.linked ? this.linked.take(real) : real;
    if (own.length) {
      this.pending.push({ changes: own, key: "", ackedSeq: 0, seen: this.seq });
    }
    this.rebuild(real.map(change => change.id));
    this.saveUnsent();
    this.schedule(SEND_DELAY_MS);
    this.emit("status");
    return true;
  }

  add(objects, options) {
    return this.edit(objects.map(changeFor), options);
  }

  // Undo touches only my own fields that nobody has changed since.
  step(from, to) {
    const last = from.pop();
    if (!last) {
      return false;
    }
    const changes = [];
    const inverse = [];
    for (const [index, { id, set }] of last.inverse.entries()) {
      const mine = last.changes[index].set;
      const current = this.objects.get(id);
      const wanted = {};
      const before = {};
      for (const [field, value] of Object.entries(set)) {
        const isLifeAndDeath = field === "deleted";
        const isMine = isLifeAndDeath ? !!current !== !value : current && (!(field in mine) || isKept(current[field], mine[field]));
        if (isMine) {
          wanted[field] = value;
          before[field] = isLifeAndDeath ? (value ? null : true) : (current[field] ?? null);
        }
      }
      // The words of a document: my edit goes, what others have typed around it stays.
      const { set: words, keys } = current ? undoWords(current, mine, set) : { set: {}, keys: [] };
      Object.keys(wanted).filter(field => isBase(field) || field === "scriptBase" || keys.includes(field.split(".")[1]))
        .forEach(field => delete wanted[field]);
      Object.assign(wanted, words);
      Object.keys(words).forEach(field => before[field] = current[field] ?? null);
      if (Object.keys(wanted).length) {
        changes.push({ id, set: wanted });
        inverse.push({ id, set: before });
      }
    }
    if (!changes.length) {
      return this.step(from, to);
    }
    to.push({ changes, inverse });
    this.edit(changes, { isUndoable: false, isStep: true });
    return true;
  }

  undo() {
    return this.canDiscuss && this.step(this.undoSteps, this.redoSteps);
  }

  // Two edits of one movement of the hand (a copy is made, then let go) are one step back.
  joinSteps(before) {
    const [first, ...others] = this.undoSteps.splice(before);
    if (!first) {
      return;
    }
    const joined = new Map(first.changes.map(({ id, set }, index) => [id, { set: { ...set }, back: { ...first.inverse[index].set } }]));
    for (const { changes, inverse } of others) {
      changes.forEach(({ id, set }, index) => {
        const known = joined.get(id) || { set: {}, back: {} };
        // What the first edit made goes whole; of the rest the oldest value comes back.
        const back = known.back.deleted ? known.back : { ...inverse[index].set, ...known.back };
        joined.set(id, { set: { ...known.set, ...set }, back });
      });
    }
    this.undoSteps.push({ changes: [...joined].map(([id, { set }]) => ({ id, set })),
      inverse: [...joined].map(([id, { back }]) => ({ id, set: back })) });
  }

  // A message "deleted, undo" undoes exactly that deletion, whatever was done after it.
  undoOnly(wanted) {
    const index = this.undoSteps.indexOf(wanted);
    if (index >= 0) {
      this.undoSteps.push(...this.undoSteps.splice(index, 1));
      this.undo();
    }
  }

  redo() {
    return this.canDiscuss && this.step(this.redoSteps, this.undoSteps);
  }

  // ---------------------------------------------------------------- unsent changes live through a closed page

  saveUnsent() {
    const unsent = this.pending.filter(entry => !entry.ackedSeq);
    try {
      if (unsent.length) {
        localStorage.setItem(UNSENT_KEY + this.boardId, JSON.stringify({ person: this.me.id, entries: unsent }));
      } else {
        localStorage.removeItem(UNSENT_KEY + this.boardId);
      }
    } catch (error) { /* the storage is full or closed: the changes still go out while the page is open */ }
  }

  restoreUnsent() {
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem(UNSENT_KEY + this.boardId));
    } catch (error) { /* a broken record is the same as none */ }
    if (stored && stored.person === this.me.id && Array.isArray(stored.entries) && stored.entries.length) {
      this.pending.push(...stored.entries);
      this.rebuildAll();
      this.emit("restored", { count: this.unsentCount });
    }
  }

  // ---------------------------------------------------------------- talking to the service

  schedule(delay) {
    if (this.isClosed) {
      return;
    }
    const at = Date.now() + delay;
    if (this.timer && this.timerAt <= at) {
      return;
    }
    clearTimeout(this.timer);
    this.timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.exchange();
    }, delay);
  }

  pollDelay() {
    if (this.isOffline) {
      return RETRY_MS[Math.min(this.failures, RETRY_MS.length) - 1] || RETRY_MS[0];
    }
    if (document.hidden) {
      return BOARD_RULES.pollHiddenMs;
    }
    if (this.isLive) {
      return POLL_LIVE_MS;
    }
    return this.people.length ? Math.min(LONGEST_POLL_MS, Math.max(BOARD_RULES.pollTogetherMs, this.people.length * POLL_FOR_EACH_MS))
      : BOARD_RULES.pollAloneMs;
  }

  // One exchange at a time: first mine go out, then the news come in.
  async exchange() {
    if (this.isExchanging || this.isClosed || this.isReading) {
      this.isHurried = this.isExchanging;
      return;
    }
    this.isExchanging = true;
    try {
      while (this.pending.some(entry => !entry.ackedSeq) && !this.isClosed) {
        await this.send();
      }
      await this.receive();
      this.failures = 0;
      this.setOffline(false);
    } catch (error) {
      this.fail(error);
    }
    this.isExchanging = false;
    this.emit("status");
    const isUrgent = this.isHurried || this.pending.some(entry => !entry.ackedSeq);
    this.isHurried = false;
    this.schedule(isUrgent && !this.isOffline ? 0 : this.pollDelay());
  }

  async send() {
    const batch = [];
    let count = 0;
    for (const entry of this.pending.filter(waiting => !waiting.ackedSeq)) {
      const isFull = count + entry.changes.length > BOARD_RULES.sendObjects;
      if (batch.length && (isFull || entry.key !== batch[0].key || isFromOtherView(batch[0], entry))) {
        break;
      }
      batch.push(entry);
      count += entry.changes.length;
    }
    // A batch that was sent and got no answer keeps its key, so the service does not write it twice.
    const key = batch[0].key || newKey();
    batch.forEach(entry => {
      entry.key = key;
    });
    this.saveUnsent();
    this.emit("status");
    try {
      const { seq } = await call("change", { board: this.boardId, client: this.client, changes: batch.flatMap(entry => entry.changes) },
        { key });
      batch.forEach(entry => {
        entry.ackedSeq = seq;
      });
    } catch (error) {
      if (error.isOffline || error.status === 401 || error.status === 410) {
        throw error;
      }
      this.pending = this.pending.filter(entry => !batch.includes(entry));
      this.rebuildAll();
      this.emit("refused", { message: error.message });
    }
    this.saveUnsent();
  }

  async receive() {
    // In a room the cursors travel by themselves; with many people they are not written into the database as well.
    const isToldAnyway = this.isLive && this.people.length > CROWD;
    const cursor = this.cursor && !isToldAnyway ? { x: Math.round(this.cursor[0]), y: Math.round(this.cursor[1]) } : {};
    const answer = await call("sync", { board: this.boardId, since: this.seq, client: this.client, ...cursor });
    // Covered words come back whole, and new rights mean another page: both ask for the board again.
    const isOtherView = !same(this.meeting.private, answer.meeting?.private) || (answer.level && answer.level !== this.me.level);
    if (answer.reload || isOtherView) {
      await this.readAgain();
      this.settle(new Set());
      return;
    }
    const touched = new Set();
    const others = { created: 0, deleted: 0 };
    for (const change of answer.changes) {
      if (change.client !== this.client) {
        others.created += this.confirmed.has(change.id) || change.set.deleted ? 0 : 1;
        others.deleted += change.set.deleted ? 1 : 0;
      }
      this.confirmed.set(change.id, applySet(this.confirmed.get(change.id) || { id: change.id }, change.set));
      touched.add(change.id);
    }
    this.remoteDrafts.forEach((draft, connection) => draft.isOver && [...draft.sets.keys()].some(id => touched.has(id))
      && this.dropRemoteDraft(connection, draft));
    this.seq = Math.max(this.seq, answer.seq);
    this.setMeeting(answer);
    this.settle(touched);
    if (["title", "project", "folder"].some(field => this.board[field] !== answer[field])) {
      Object.assign(this.board, { title: answer.title, project: answer.project, folder: answer.folder });
      this.emit("board");
    }
    this.polledPeople = answer.people;
    this.showPeople();
    this.emit("synced");
    if (others.created || others.deleted) {
      this.emit("others", others);
    }
  }

  // My change leaves the pile only when it came back with its number, in the same order as everybody sees it.
  settle(touched) {
    for (const entry of this.pending.filter(candidate => candidate.ackedSeq && candidate.ackedSeq <= this.seq)) {
      entry.changes.forEach(change => touched.add(change.id));
    }
    this.pending = this.pending.filter(entry => !entry.ackedSeq || entry.ackedSeq > this.seq);
    if (touched.size && !this.shownVersion) {
      this.rebuild(touched);
    }
  }

  fail(error) {
    if (error.isOffline) {
      this.failures += 1;
      this.setOffline(true);
      return;
    }
    if (error.status) {
      this.close();
      this.emit("lost", { status: error.status, message: error.message });
      return;
    }
    console.error(error);
  }

  setOffline(isOffline) {
    if (this.isOffline !== isOffline) {
      this.isOffline = isOffline;
      this.emit("status");
    }
  }

  // Asked in the middle of an exchange, the news may already have missed it: one more follows right after.
  // delay: in a full room everybody comes a little later than the others (live_board.mjs).
  hurry(delay = 0) {
    this.isHurried = this.isExchanging && !delay;
    this.schedule(delay);
  }

  close() {
    this.isClosed = true;
    clearTimeout(this.timer);
  }
}
