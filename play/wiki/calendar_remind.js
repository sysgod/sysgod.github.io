// Reminders on every screen of the wiki: a card with a sound shortly before a meeting (spec WK-04 «Напоминание»), and the block of
// coming meetings on the first screen. The service is asked every two minutes, the clock looks every ten seconds.
import { button, icon, iconButton, make } from "./dom.js";
import { call } from "./api.js";
import { notifications } from "./install.mjs";
import { go, state } from "./state.js";

const ASK_MS = 120000;
const LOOK_MS = 10000;
const LATE_MS = 300000;
const TOLD = "cal_told";
let upcoming = null;
let shift = 0;
// The service sends the same reminders to a device where notifications are on: then this page only shows its card.
let isTold = false;

const readTold = () => {
  try {
    return JSON.parse(localStorage.getItem(TOLD)) || {};
  } catch {
    return {};
  }
};

export function beep() {
  try {
    const sound = new AudioContext();
    [0, 0.22].forEach((delay, index) => {
      const [tone, volume] = [sound.createOscillator(), sound.createGain()];
      tone.frequency.value = index ? 880 : 660;
      volume.gain.setValueAtTime(0.0001, sound.currentTime + delay);
      volume.gain.exponentialRampToValueAtTime(0.18, sound.currentTime + delay + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.0001, sound.currentTime + delay + 0.35);
      tone.connect(volume).connect(sound.destination);
      tone.start(sound.currentTime + delay);
      tone.stop(sound.currentTime + delay + 0.4);
    });
    setTimeout(() => sound.close(), 1500);
    document.documentElement.dataset.beeps = String(Number(document.documentElement.dataset.beeps || 0) + 1);
  } catch {
    // a browser without sound still shows the card
  }
}

const minutesLeft = entry => Math.max(0, Math.round((entry.from - Date.now() - shift) / 60000));
const leftWords = entry => (minutesLeft(entry) ? `через ${minutesLeft(entry)} мин` : "начинается");
export const addressOfEntry = entry => `#/calendar/event/${encodeURIComponent(entry.uid)}?start=${(entry.key || entry.start).slice(0, 10)}`;

export function joinButton(entry, options = {}) {
  if (entry.call === "studio") {
    return button("Войти в звонок",
      () => import("./calendar_call.js").then(({ openCall }) => openCall(entry.id, entry.title, state.me.name)),
      { class: "primary", icon: "video", data: { role: "join" }, ...options });
  }
  return entry.call_url ? make("a", { class: "primary", href: entry.call_url, target: "_blank", rel: "noopener noreferrer",
    data: { role: "join" }, ...options }, icon("video"), make("span", { text: "Войти в звонок" })) : null;
}

function showCard(entry) {
  const holder = document.querySelector(".cal-reminders")
    || document.body.appendChild(make("div", { class: "cal-reminders", role: "alert" }));
  const card = make("div", { class: "cal-reminder", data: { remind: entry.title } },
    make("a", { href: addressOfEntry(entry), onclick: () => card.remove() }, make("b", { text: entry.title }),
    make("small", { text: `${entry.start.slice(11)}, ${leftWords(entry)}${entry.place ? `, ${entry.place}` : ""}` })),
    joinButton(entry), iconButton("close", "Понятно", () => card.remove()));
  holder.append(card);
  setTimeout(() => card.remove(), 15 * 60000);
}

function look() {
  if (!upcoming) {
    return;
  }
  const now = Date.now() + shift;
  const told = readTold();
  let hasNew = false;
  for (const entry of upcoming.entries.filter(candidate => !candidate.all_day && candidate.answer !== "no")) {
    for (const minutes of entry.reminders || []) {
      const moment = entry.from - minutes * 60000;
      const name = `${entry.id}|${entry.from}|${minutes}`;
      if (now >= moment && now < moment + LATE_MS && !told[name]) {
        told[name] = now;
        hasNew = true;
        showCard(entry);
        if (upcoming.has_sound) {
          beep();
        }
        if (document.hidden && !isTold && globalThis.Notification?.permission === "granted") {
          new Notification(entry.title, { body: `${entry.start.slice(11)}, ${leftWords(entry)}`, tag: name }).onclick = () => {
            window.focus();
            go(addressOfEntry(entry));
          };
        }
      }
    }
  }
  if (hasNew) {
    localStorage.setItem(TOLD, JSON.stringify(Object.fromEntries(Object.entries(told).filter(([, time]) => time > now - 2 * 86400000))));
  }
}

export async function refreshReminders() {
  if (!state.me) {
    return;
  }
  const answer = await call("calendar_upcoming", { hours: 26, limit: 40 }).catch(() => null);
  if (answer) {
    upcoming = answer;
    shift = answer.now - Date.now();
    look();
  }
}

export async function lookAtNotifications() {
  isTold = await notifications.state().catch(() => "missing") === "on";
}

export function startReminders() {
  lookAtNotifications();
  refreshReminders();
  setInterval(refreshReminders, ASK_MS);
  setInterval(look, LOOK_MS);
}

// ---------------- the first screen ----------------
const DAY_WORDS = ["Сегодня", "Завтра"];
export async function homeMeetings() {
  const { entries, now, zone } = await call("calendar_upcoming", { hours: 72, limit: 5 });
  shift = now - Date.now();
  if (!entries.length) {
    return null;
  }
  const today = new Date(now).toLocaleDateString("sv-SE", { timeZone: zone });
  const dayOf = entry => {
    const days = Math.round((Date.parse(entry.start.slice(0, 10)) - Date.parse(today)) / 86400000);
    return DAY_WORDS[Math.max(0, days)] || new Date(entry.start.slice(0, 10)).toLocaleDateString("ru-RU",
      { weekday: "long", timeZone: "UTC" });
  };
  return make("section", { class: "cal-home" }, make("header", {}, make("h2", { text: "Ближайшие встречи" }),
    make("a", { href: "#/calendar", text: "Весь календарь" })),
    entries.map(entry => make("div", { class: "cal-home-row", data: { meeting: entry.title } },
    make("a", { class: "list-row", href: addressOfEntry(entry) }, make("b", { text: entry.title }),
      make("small", { text: `${dayOf(entry)}${entry.all_day ? "" : `, ${entry.start.slice(11)} - ${entry.end.slice(11)}`}${!entry.all_day && minutesLeft(entry) < 60 ? `, ${leftWords(entry)}` : ""}` })),
    !entry.all_day && minutesLeft(entry) <= 15 ? joinButton(entry) : null)));
}
