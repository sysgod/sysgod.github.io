// Who else is on the page and in which block, and the news that the page was saved. Through the live room when it answers (live.mjs), else
// by
// asking the service every few seconds.
import { readToken, serviceAddress } from "./api.js";
import { make } from "./dom.js";

const POLL_MS = 4000;
const CALM_POLL_MS = 60000;
const PLACE_MS = 250;
const TAKE_MS = 400;
const LETTERS = 60;
const COLOURS = ["blue", "green", "purple", "orange", "pink", "red"];
const colourOf = name => COLOURS[[...name].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % COLOURS.length];
const initials = name => name.split(/\s+/).map(word => word[0]).join("").slice(0, 2).toUpperCase();

// options: { page, editor, onNews({ rev, comments }) }
export async function joinPage({ page, editor, onNews }) {
  const box = make("div", { class: "people-here", "aria-label": "Кто на странице" });
  let room = null;
  let isOpen = false;
  let isClosed = false;
  let people = [];
  let sent = "";
  let placeTimer = 0;
  let pollTimer = 0;
  let takeTimer = 0;
  const places = new Map();

  const keyOf = row => (row ? { index: editor.shownRows().indexOf(row), text: (row.words?.textContent || "").slice(0, LETTERS) } : null);
  const rowAt = place => {
    const rows = editor.shownRows();
    return place && (rows.find(row => row.words && place.text && row.words.textContent.slice(0, LETTERS) === place.text)
      || rows[place.index]);
  };

  function draw() {
    box.replaceChildren(...people.filter((person, index) => people.findIndex(one => one.name === person.name) === index).slice(0, 5)
      .map(person =>
      make("span", { class: `face back-${colourOf(person.name)}`, title: `${person.name} на странице`, text: initials(person.name) })));
    editor.root.querySelectorAll("[data-who]").forEach(element => {
      delete element.dataset.who;
      element.classList.remove("has-guest");
    });
    for (const person of people) {
      const row = rowAt(places.get(person.connection));
      if (row?.element) {
        row.element.dataset.who = person.name;
        row.element.classList.add("has-guest");
      }
    }
  }

  function tellPlace() {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => {
      const row = editor.activeRow();
      const place = row && editor.root.contains(document.activeElement) ? keyOf(row) : null;
      if (JSON.stringify(place) !== sent && room?.send({ place })) {
        sent = JSON.stringify(place);
      }
    }, PLACE_MS);
  }
  document.addEventListener("selectionchange", tellPlace);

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

  try {
    const { openRoom } = await import("./live.mjs");
    if (!isClosed) {
      room = openRoom({ api: serviceAddress(), token: readToken, room: `page:${page.id}`,
        onMessage(message, from) {
          if (!from && (message.rev || message.comments)) {
            clearTimeout(takeTimer);
            takeTimer = setTimeout(() => onNews(message).catch(() => {}), message.rev ? TAKE_MS / 4 : TAKE_MS);
          } else if (from && "place" in message) {
            places.set(from, message.place);
            draw();
          }
        },
        onPeople(list) {
          const isGrown = list.length > people.length;
          people = list;
          [...places.keys()].filter(key => !people.some(person => person.connection === key)).forEach(key => places.delete(key));
          if (isGrown) {
            sent = "";
            tellPlace();
          }
          draw();
        },
        onState(state) {
          isOpen = state === "open";
          sent = "";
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

  return { box, draw, isLive: () => isOpen, close() {
    isClosed = true;
    clearTimeout(pollTimer);
    clearTimeout(placeTimer);
    clearTimeout(takeTimer);
    document.removeEventListener("selectionchange", tellPlace);
    room?.close();
  } };
}
