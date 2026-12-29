// The clock of one person (spec WK-06): by the device, or by the time zone they have chosen.
const nameOfDevice = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
let chosenZone = "";

export const deviceZone = nameOfDevice;
export const ownZone = () => chosenZone || nameOfDevice();
export const setOwnZone = zone => {
  chosenZone = zone === nameOfDevice() ? "" : zone || "";
};

// A date whose own hours and minutes read as the clock of the chosen zone, so every place that prints a date prints the right one.
export function ownDate(moment) {
  const date = new Date(moment);
  if (!chosenZone || Number.isNaN(date.getTime())) {
    return date;
  }
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB",
    { timeZone: chosenZone, hourCycle: "h23", year: "numeric", month: "numeric",
    day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(date)
    .map(part => [part.type, Number(part.value)]));
  return new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}
