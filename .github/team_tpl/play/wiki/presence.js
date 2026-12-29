// Who else is on the page, where their carets stand, the letters they type and the news that the page was saved. Through the live room when
// it answers (live.mjs), else by asking the service every few seconds.
import { readToken, serviceAddress } from "./api.js";
import { colourOf, createCursors } from "./cursors.js";
import { make, openMenu, toast } from "./dom.js";

const POLL_MS = 4000;
const CALM_POLL_MS = 60000;
const PLACE_MS = 120;
const TAKE_MS = 400;
const LETTERS = 60;
const FACES = innerWidth > 900 ? 5 : 2;
// The service names a visitor so when this person may read the page but not write in it (core/service.mjs).
const READER = "view:";
const initials = name => name.split(/\s+/).map(word => word[0]).join("").slice(0, 2).toUpperCase();

// options: { page, editor, holder, session, onNews({ rev, live, comments, access }) }
export async function joinPage({ page, editor, holder, session, onNews }) {
  const box = make("div", { class: "people-here", "aria-label": "Кто на странице" });
  const cursors = createCursors({ holder, editor, session });
  let room = null;
  let isOpen = false;
  let isClosed = false;
  let people = [];
  let sent = "";
  let placeTimer = 0;
  let pollTimer = 0;
  let takeTimer = 0;
  const places = new Map();
  const held = [];            // letters that came while a word is being put together from several keys

  const nameOf = person => person.name || "Гость";
  const mayWrite = from => !people.find(person => person.connection === from)?.id?.startsWith(READER);
  // One person in two windows has one face.
  const visitors = () => people.filter((person, index) => people.findIndex(one => nameOf(one) === nameOf(person)) === index);

  function rowAt(place) {
    const rows = editor.shownRows();
    return place && (rows.find(row => row.words && place.text && row.words.textContent.slice(0, LETTERS) === place.text)
      || rows[place.index]);
  }
  const rowOfPerson = person => {
    const place = places.get(person.connection);
    return place && (cursors.find(place)?.end.row || rowAt(place));
  };

  function jumpTo(person) {
    const same = people.filter(one => nameOf(one) === nameOf(person));
    const row = same.map(rowOfPerson).find(Boolean);
    if (!row?.element) {
      toast(`${nameOf(person)} на странице, но нигде не пишет`);
      return;
    }
    editor.reveal(row);
    row.element.scrollIntoView({ block: "center" });
    row.element.classList.remove("is-found");
    requestAnimationFrame(() => row.element.classList.add("is-found"));
  }

  function draw() {
    const all = visitors();
    const faces = all.slice(0, FACES).map(person => make("button", { type: "button", class: `face back-${colourOf(nameOf(person))}`,
      title: `${nameOf(person)} на странице. Нажмите, чтобы перейти к этому месту`, "aria-label": `Перейти к месту: ${nameOf(person)}`,
      onclick: () => jumpTo(person) }, initials(nameOf(person))));
    const rest = all.length > FACES ? make("button", { type: "button", class: "face is-more", "aria-label": `Ещё ${all.length - FACES}`,
      onclick: event => openMenu(event.currentTarget, all.map(person => ({ label: nameOf(person), icon: "person",
        run: () => jumpTo(person) })), { label: "Кто на странице" }) }, `+${all.length - FACES}`) : null;
    box.replaceChildren(...faces, ...(rest ? [rest] : []));
    drawPlaces();
  }

  function drawPlaces() {
    cursors.show(people.filter(person => places.get(person.connection)?.session).map(person => {
      const place = places.get(person.connection);
      return { connection: person.connection, name: nameOf(person), place, movedAt: place.movedAt };
    }));
    editor.root.querySelectorAll("[data-who]").forEach(element => {
      delete element.dataset.who;
      element.classList.remove("has-guest", "has-cursor");
    });
    for (const person of people) {
      const row = rowOfPerson(person);
      if (row?.element) {
        row.element.dataset.who = nameOf(person);
        row.element.classList.add("has-guest");
        row.element.classList.toggle("has-cursor", !!cursors.find(places.get(person.connection)));
      }
    }
  }

  // ---------------- the own place ----------------
  function placeNow() {
    const row = editor.rowOf(document.activeElement);
    if (!row) {
      return null;
    }
    const place = editor.readPlace();
    return { index: editor.shownRows().indexOf(row), text: (row.words?.textContent || "").slice(0, LETTERS),
      ...(place ? { start: place.start, end: place.end, session: session.sessionId() } : {}) };
  }
  function tellPlace() {
    placeTimer ||= setTimeout(() => {
      placeTimer = 0;
      const place = placeNow();
      if (JSON.stringify(place) !== sent && room?.send({ place })) {
        sent = JSON.stringify(place);
      }
    }, PLACE_MS);
  }
  document.addEventListener("selectionchange", tellPlace);
  editor.root.addEventListener("input", tellPlace);

  function poll() {
    clearTimeout(pollTimer);
    if (isClosed) {
      return;
    }
    pollTimer = setTimeout(async () => {
      if (!document.hidden) {
        await onNews({}).catch(() => {});
      }
      poll();
    }, isOpen ? CALM_POLL_MS : POLL_MS);
  }
  poll();

  // ---------------- the room ----------------
  function takeLetters(message, from) {
    if (editor.isComposing()) {
      held.push([message, from]);
    } else {
      session.receive(message, from, mayWrite(from));
    }
  }
  const onComposed = () => setTimeout(() => held.splice(0).forEach(([message, from]) => session.receive(message, from, mayWrite(from))));
  editor.root.addEventListener("compositionend", onComposed);

  function onMessage(message, from) {
    if (from && message.text) {
      takeLetters(message, from);
    } else if (from && "place" in message) {
      places.set(from, message.place && { ...message.place, movedAt: Date.now() });
      drawPlaces();
    } else if (!from && message.access) {
      onNews(message).catch(() => {});
    } else if (!from && message.rev) {
      onNews(message).catch(() => {});
    } else if (!from && message.comments) {
      clearTimeout(takeTimer);
      takeTimer = setTimeout(() => onNews(message).catch(() => {}), TAKE_MS);
    }
  }

  try {
    const { openRoom } = await import("./live.mjs");
    if (!isClosed) {
      room = openRoom({ api: serviceAddress(), token: readToken, room: page.room, onMessage,
        onPeople(list) {
          const isGrown = list.length > people.length;
          people = list;
          [...places.keys()].filter(key => !people.some(person => person.connection === key)).forEach(key => places.delete(key));
          session.people(people.map(person => person.connection));
          if (isGrown) {
            sent = "";
            tellPlace();
          }
          draw();
        },
        onState(state) {
          isOpen = state === "open";
          sent = "";
          session.room(isOpen);
          poll();
          if (isOpen) {
            // Something may have been saved while the room was closed.
            onNews({}).catch(() => {});
          }
        } });
    }
  } catch {
    // Without live.mjs the page asks every few seconds.
  }

  return { box, draw, tellPlace, nameOf: connection => people.find(person => person.connection === connection)?.name || "", names: () => people.map(nameOf), isLive: () => isOpen, send: message => room?.send(message) || false, close() {
    isClosed = true;
    clearTimeout(pollTimer);
    clearTimeout(placeTimer);
    clearTimeout(takeTimer);
    document.removeEventListener("selectionchange", tellPlace);
    editor.root.removeEventListener("input", tellPlace);
    editor.root.removeEventListener("compositionend", onComposed);
    cursors.close();
    room?.close();
  } };
}
