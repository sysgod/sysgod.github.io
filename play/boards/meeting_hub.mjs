// The meeting of an open board on the page: one place where the parts meet the live room, the row of pills and the menu «Встреча».
// A part = { said() -> { name: value } | null, heard(message, person), told(message), changed(meeting), pills() -> [node], people(person)
// -> [menu entry], place(), close() }, every one of them may be left out.
//   said     what I say of myself while it is true (a raised hand, a frame I show): whoever comes later hears it too
//   heard    a word of another page of this board; person = { connection, id, name, isGuest }
//   told     a word of the service itself: the rights were asked there
import { call, isGuest } from "./api.mjs";
import { collect, joinGroups } from "./blocks.mjs";
import { element, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

export class Meeting {
  constructor(screen) {
    this.screen = screen;
    this.parts = [];
    screen.store.addEventListener("meeting", () => this.changed(), { signal: screen.stop.signal });
  }

  use(...parts) {
    this.parts.push(...parts);
    this.changed();
  }

  get state() {
    return this.screen.store.meeting || {};
  }

  get me() {
    return this.screen.store.me;
  }

  now() {
    return Date.now() + this.screen.store.clockShift;
  }

  // The service asks the same; here a button that would only be refused is not shown.
  may(tool) {
    const { store } = this.screen;
    return !isGuest() && store.mayEdit && (this.state.rights?.[tool] !== "manage" || store.me.level === "manage");
  }

  // A question to the service about this board. null = it said no, the person has read why.
  async ask(operation, given = {}) {
    try {
      const answer = await call(operation, { board: this.screen.boardId, ...given });
      this.screen.store.hurry();
      return answer;
    } catch (error) {
      toast(error.message, { isBad: true });
      return null;
    }
  }

  // Somebody of the room by the number of the connection or of the person.
  inRoom(wanted) {
    const { others } = this.screen.live;
    const found = [...others].find(([connection, person]) => connection === wanted || person.id === wanted);
    return found && { ...found[1], connection: found[0] };
  }

  get isAlone() {
    return !this.screen.live.others.size;
  }

  send(message) {
    return this.screen.live.room.send(message);
  }

  // ---------------------------------------------------------------- the parts

  each(name, ...given) {
    return this.parts.flatMap(part => part[name]?.(...given) || []);
  }

  said() {
    return Object.assign({}, ...this.parts.map(part => part.said?.() || {}));
  }

  heard(message, person) {
    this.parts.forEach(part => part.heard?.(message, { ...person, isGuest: String(person.id).startsWith("guest_") }));
  }

  told(message) {
    this.parts.forEach(part => part.told?.(message));
  }

  // Everybody who is in the room now: Map(connection -> { id, name }).
  met(others) {
    this.parts.forEach(part => part.met?.(others));
  }

  gone(connection) {
    this.parts.forEach(part => part.gone?.(connection));
  }

  changed() {
    this.parts.forEach(part => part.changed?.(this.state));
    this.show();
  }

  show() {
    this.screen.workshop?.show();
  }

  pills() {
    return this.each("pills");
  }

  personEntries(person) {
    return this.each("people", person);
  }

  place() {
    this.parts.forEach(part => part.place?.());
  }

  close() {
    this.parts.forEach(part => part.close?.());
  }

  // ---------------------------------------------------------------- the menu «Встреча»: what to say, what to lead, what is kept

  open(anchor, own) {
    const groups = joinGroups(own, [...this.each("entries"), ...collect("meetingMenu", this.screen)])
      .map(([title, tiles]) => [title, tiles.filter(Boolean)]).filter(([, tiles]) => tiles.length);
    let close = () => {};
    const tile = ({ name, sign = name, label, isOn = false, run }) => element("button", { type: "button", class: "tile", role: "menuitem",
      "data-menu": name, "aria-pressed": isOn ? "true" : null, onclick: () => {
        close();
        run();
      } }, icon(sign, 24), element("span", {}, label));
    close = openMenu(anchor, [element("div", { class: "insertpanel meetingmenu" }, groups.flatMap(([title, tiles]) => [
      element("h3", {}, title), element("div", { class: "tiles" }, tiles.map(tile))]))]);
  }
}
