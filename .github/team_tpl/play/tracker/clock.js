// Hours in time zones: a record keeps the hour as it was written and the zone of whoever wrote it; everybody sees it by their own clock.
// The server has the same function in Tools/Tracker/core/zones.mjs.
import { chosenZone } from "tracker/base";

export const myZone = () => chosenZone() || Intl.DateTimeFormat().resolvedOptions().timeZone;

export function momentOf(day, time, zone) {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  const wall = moment => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(moment).map(part => [part.type, part.value]));
    return Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  };
  // Twice: near the change of the clocks the first guess may stand on the other side of it.
  const guess = wanted - (wall(wanted) - wanted);
  return guess - (wall(guess) - wanted);
}

// {day, time} by the clock of whoever looks. Without an hour or without a zone it is what is written.
export function localOf(day, time, zone) {
  if (!day || !time || !zone || zone === myZone()) {
    return { day: day || "", time: time || "" };
  }
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: myZone(), hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(momentOf(day, time, zone)).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export const localDue = item => localOf(item.due_date, item.due_time, item.time_zone);
export const localStart = item => localOf(item.start_date, item.start_time, item.time_zone);

// A day and an hour some hours later.
export function shiftHours(day, time, hours) {
  const moment = new Date(Date.parse(`${day}T${time || "00:00"}:00Z`) + hours * 3600000).toISOString();
  return { day: moment.slice(0, 10), time: moment.slice(11, 16) };
}
