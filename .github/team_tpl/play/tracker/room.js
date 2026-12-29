// The live room (TR-04): news at once, and who looks at the same card.
import { debounce } from "tracker/base";
import { state, token } from "tracker/api";
import { openRoom } from "tracker/live";

const NEWS_DELAY_MS = 300;

const MIN_NEWS_GAP_MS = 2500;

let room = null;

let myCard = "";

let present = [];

const cardOf = new Map();
const typingOf = new Map();
const placeOf = new Map();
let myTyping = "";

function showLookers() {
  const place = document.getElementById("lookers");
  if (place) {
    const names = [...new Set(present.filter(person => cardOf.get(person.connection) === myCard).map(person => person.name))];
    const writers = [...new Set(present.filter(person => typingOf.get(person.connection)?.code === myCard).map(person => `${person.name}${typingOf.get(person.connection).line ? `, строка ${typingOf.get(person.connection).line}` : ""}`))];
    place.textContent = [names.length ? `Сейчас эту карточку смотрит: ${names.join(", ")}` : "", writers.length ? `Описание пишет: ${writers.join("; ")}` : ""].filter(Boolean).join(". ");
    place.hidden = !names.length;
  }
}

export function startRoom(onNews) {
  let last = 0;
  let timer = 0;
  const announce = () => {
    timer ||= setTimeout(() => {
      timer = 0;
      last = Date.now();
      onNews();
    }, Math.max(NEWS_DELAY_MS, last + MIN_NEWS_GAP_MS - Date.now()));
  };
  room?.close();
  room = openRoom({ api: state.config.api || location.origin, token: () => token.get(), room: "studio",
    onMessage(message, from) {
      if (message.news) {
        announce();
      } else if (typeof message.card === "string") {
        cardOf.set(from, message.card);
        typingOf.set(from, message.typing || null);
        placeOf[message.place ? "set" : "delete"](from, message.place);
        tellWatch();
        showLookers();
      }
    },
    onPeople(people) {
      const isNewcomer = people.some(person => !present.some(known => known.connection === person.connection));
      present = people;
      if (isNewcomer && myCard) {
        room.send({ card: myCard });
      }
      showLookers();
    },
    onState(name) {
      document.body.classList.toggle("live", name === "open");
      if (name === "open") {
        room.send({ card: myCard });
        announce();
      }
    } });
}

// Any other place where several people write: who stands where. `watchPlaces(run)` gets [{name, place, line}] of the others.
let placeWatch = () => {};
let myPlace = null;
export const watchPlaces = run => { placeWatch = run; };
const tellWatch = () => placeWatch(present.filter(person => placeOf.has(person.connection)).map(person => ({ name: person.name, ...placeOf.get(person.connection) })));
export function tellPlace(place, line = 0) {
  if (myPlace?.place !== place || myPlace?.line !== line) {
    myPlace = place ? { place, line } : null;
    tellCard();
  }
}

// Who writes the description now, and in which line: another one sees it above the same card.
export function tellTyping(code, line = 0) {
  myTyping = code ? { code, line } : "";
  tellCard();
}

document.addEventListener("selectionchange", () => {
  const box = document.activeElement;
  if (myTyping && box?.matches?.("[data-body]")) {
    const line = box.value.slice(0, box.selectionStart).split("\n").length;
    if (line !== myTyping.line) {
      tellTyping(myTyping.code, line);
    }
  }
});

const tellCard = debounce(() => room?.send({ card: myCard, ...(myTyping ? { typing: myTyping } : {}), ...(myPlace ? { place: myPlace } : {}) }), 150);

window.addEventListener("tracker:card", event => {
  if (myCard !== event.detail) {
    myCard = event.detail;
    tellCard();
  }
  showLookers();
});
