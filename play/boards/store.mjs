// The state of one open board. Confirmed = what the service numbered; on top of it lie my unsent changes; on top of them the drag in
// progress.
// Changes of others are applied strictly by their numbers, so every page comes to the same board (spec BD-01 §4).
import { applySet, BOARD_RULES, changeFor } from "./shared/objects.mjs";
import { call, newKey } from "./api.mjs";

const UNSENT_KEY = "boards_unsent_";
const SEND_DELAY_MS = 250;
const RETRY_MS = [1500, 3000, 6000, 12000];
const POLL_LIVE_MS = 20000;   // the room says at once that something changed; this is only the safety net
const REMOTE_DRAFT_MS = 1500;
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
  }

  emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  get unsentCount() {
    return new Set(this.pending.filter(entry => !entry.ackedSeq).flatMap(entry => entry.changes.map(change => change.id))).size;
  }

  get canEdit() {
    return !this.shownVersion && ["edit", "manage"].includes(this.me?.level);
  }

  get canDiscuss() {
    return !this.shownVersion && !!this.me && this.me.level !== "view";
  }

  async open() {
    this.accept(await call("open", { board: this.boardId }));
    this.restoreUnsent();
    this.schedule(0);
  }

  accept(answer) {
    this.board = answer.board;
    this.me = answer.me;
    this.seq = answer.seq;
    this.setMeeting(answer);
    this.confirmed = new Map(answer.objects.map(object => [object.id, object]));
    this.rebuildAll();
    this.emit("board");
  }

  // ---------------------------------------------------------------- what is visible

  compose(id) {
    let object = this.confirmed.get(id);
    for (const { sets } of this.remoteDrafts.values()) {
      if (object && sets.has(id)) {
        object = applySet(object, sets.get(id));
      }
    }
    for (const entry of this.pending) {
      for (const change of entry.changes) {
        if (change.id === id) {
          object = applySet(object || { id }, change.set);
        }
      }
    }
    if (this.draft.has(id) && object) {
      object = applySet(object, this.draft.get(id));
    }
    return object && object.type && !object.deleted ? object : null;
  }

  rebuild(ids) {
    for (const id of ids) {
      const object = this.compose(id);
      if (object) {
        this.objects.set(id, object);
      } else {
        this.objects.delete(id);
      }
    }
    this.emit("objects", { ids });
  }

  rebuildAll() {
    if (this.shownVersion) {
      this.objects = new Map(this.shownVersion.objects.map(object => [object.id, object]));
      this.emit("objects", { ids: null });
      return;
    }
    this.objects = new Map();
    const ids = new Set(this.confirmed.keys());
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
  edit(changes, { isUndoable = true } = {}) {
    if (this.draft.size) {
      this.dropPreview();
    }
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
    this.pending.push({ changes: real, key: "", ackedSeq: 0 });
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
        const isMine = isLifeAndDeath ? !!current !== !value : current && (!(field in mine) || same(current[field], mine[field]));
        if (isMine) {
          wanted[field] = value;
          before[field] = isLifeAndDeath ? (value ? null : true) : (current[field] ?? null);
        }
      }
      if (Object.keys(wanted).length) {
        changes.push({ id, set: wanted });
        inverse.push({ id, set: before });
      }
    }
    if (!changes.length) {
      return this.step(from, to);
    }
    to.push({ changes, inverse });
    this.edit(changes, { isUndoable: false });
    return true;
  }

  undo() {
    return this.canDiscuss && this.step(this.undoSteps, this.redoSteps);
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
    return this.people.length ? BOARD_RULES.pollTogetherMs : BOARD_RULES.pollAloneMs;
  }

  // One exchange at a time: first mine go out, then the news come in.
  async exchange() {
    if (this.isExchanging || this.isClosed) {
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
      if (batch.length && (count + entry.changes.length > BOARD_RULES.sendObjects || entry.key !== batch[0].key)) {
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
    const cursor = this.cursor ? { x: Math.round(this.cursor[0]), y: Math.round(this.cursor[1]) } : {};
    const answer = await call("sync", { board: this.boardId, since: this.seq, client: this.client, ...cursor });
    // Covered words come back whole, and new rights mean another page: both ask for the board again.
    const isOtherView = !same(this.meeting.private, answer.meeting?.private) || (answer.level && answer.level !== this.me.level);
    if (answer.reload || isOtherView) {
      this.accept(await call("open", { board: this.boardId }));
      this.settle(new Set());
      return;
    }
    const touched = new Set();
    for (const change of answer.changes) {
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
  hurry() {
    this.isHurried = this.isExchanging;
    this.schedule(0);
  }

  close() {
    this.isClosed = true;
    clearTimeout(this.timer);
  }
}
