// Light, dark or as the system: the colours stand in the style sheets under "prefers-color-scheme: dark". The choice of a person turns
// these rules on or off, so every sheet follows, also one that is loaded later.
const NAME = "wiki_theme";
const LOOK_AGAIN_MS = [0, 300, 1500];
export const THEMES = { "": "Как в системе", light: "Светлая", dark: "Тёмная" };
const darkRules = [];

export const readTheme = () => (Object.hasOwn(THEMES, localStorage.getItem(NAME)) ? localStorage.getItem(NAME) : "");

function findDarkRules() {
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules || []) {
      if (rule.media && /prefers-color-scheme:\s*dark/.test(rule.media.mediaText) && !darkRules.some(known => known.rule === rule)) {
        darkRules.push({ rule, system: rule.media.mediaText });
      }
    }
  }
}

export function applyTheme(theme = readTheme()) {
  findDarkRules();
  darkRules.forEach(({ rule, system }) => {
    rule.media.mediaText = { dark: "all", light: "not all" }[theme] || system;
  });
  document.documentElement.style.colorScheme = theme || "";
}

export function setTheme(theme) {
  localStorage.setItem(NAME, theme);
  applyTheme(theme);
}

const isDark = () => (readTheme() ? readTheme() === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
export const switchTheme = () => setTheme(isDark() ? "light" : "dark");

export function startTheme() {
  LOOK_AGAIN_MS.forEach(delayMs => setTimeout(applyTheme, delayMs));
}
