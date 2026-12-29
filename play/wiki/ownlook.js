// How the wiki looks for this person (spec WK-06): colours, contrast, the clock, the direction of the page. It is applied
// from the kept copy at the start and again whenever a setting changes, also one that was changed on another device.
import { toast } from "./dom.js";
import { deviceZone, setOwnZone } from "./ownclock.js";
import { onSettings, setOwn, settings } from "./settings.js";
import { readTheme, setTheme } from "./theme.js";

export const cityOf = zone => zone.split("/").pop().replace(/_/g, " ");

function apply() {
  const { own } = settings;
  const page = document.documentElement;
  page.classList.toggle("is-contrast", !!own.contrast);
  page.dir = own.mirror ? "rtl" : "ltr";
  if (own.theme !== undefined && own.theme !== readTheme()) {
    setTheme(own.theme);
  }
  setOwnZone(own.zone || "");
}

export function startOwnLook() {
  apply();
  onSettings(apply);
}

// The service needs the clock of a person for the quiet hours. On a journey the device changes its zone and the wiki follows by itself.
export function noteJourney() {
  const { zone, zone_seen: seen } = settings.own;
  const here = deviceZone();
  if (!zone && seen !== here) {
    setOwn({ zone_seen: here }).then(() => seen && toast(`Время теперь: ${cityOf(here)}`), () => {});
  }
}
