// Fonts of a board. A leaf. Nothing is loaded from other sites: a named font is taken from the computer, the rest of its row stands in for
// it where it is missing, and an own font of the studio is a file of the service ("f112_<file>", 112 = how wide its letters are).
// wide: how much wider than the common table of text.mjs the letters are (measured in Chrome, 2026-12-29), so no row leaves its box.
const font = (label, group, families, wide = 1) => ({ label, group, families, wide });

const LIST = {
  sans: font("Обычный", "Главные", "\"Segoe UI\", Arial, sans-serif"),
  serif: font("С засечками", "Главные", "Georgia, \"Times New Roman\", serif"),
  mono: font("Моноширинный", "Главные", "Consolas, Menlo, \"Courier New\", monospace", 1.05),
  hand: font("Рукописный", "Главные", "\"Segoe Print\", \"Comic Sans MS\", cursive", 1.2),
  arial: font("Arial", "Простые", "Arial, Helvetica, sans-serif"),
  verdana: font("Verdana", "Простые", "Verdana, \"DejaVu Sans\", sans-serif", 1.12),
  tahoma: font("Tahoma", "Простые", "Tahoma, Geneva, sans-serif"),
  trebuchet: font("Trebuchet MS", "Простые", "\"Trebuchet MS\", Tahoma, sans-serif"),
  calibri: font("Calibri", "Простые", "Calibri, Carlito, sans-serif"),
  candara: font("Candara", "Простые", "Candara, Optima, sans-serif"),
  corbel: font("Corbel", "Простые", "Corbel, \"Lucida Grande\", sans-serif"),
  bahnschrift: font("Bahnschrift", "Простые", "Bahnschrift, \"DIN Alternate\", \"Arial Narrow\", sans-serif"),
  franklin: font("Franklin Gothic", "Простые", "\"Franklin Gothic Medium\", \"Arial Narrow\", sans-serif", 1.02),
  lucida: font("Lucida Sans", "Простые", "\"Lucida Sans Unicode\", \"Lucida Grande\", sans-serif", 1.08),
  light: font("Segoe тонкий", "Простые", "\"Segoe UI Light\", \"Helvetica Neue\", sans-serif"),
  times: font("Times New Roman", "С засечками", "\"Times New Roman\", Times, serif", 1.04),
  cambria: font("Cambria", "С засечками", "Cambria, Caladea, serif"),
  constantia: font("Constantia", "С засечками", "Constantia, Charter, serif", 1.02),
  palatino: font("Palatino", "С засечками", "\"Palatino Linotype\", Palatino, serif", 1.08),
  sylfaen: font("Sylfaen", "С засечками", "Sylfaen, serif", 1.04),
  sitka: font("Sitka", "С засечками", "\"Sitka Text\", Charter, serif", 1.05),
  comic: font("Comic Sans", "Рукописные", "\"Comic Sans MS\", \"Comic Neue\", cursive", 1.05),
  script: font("Segoe Script", "Рукописные", "\"Segoe Script\", \"Segoe Print\", cursive", 1.25),
  gabriola: font("Gabriola", "Рукописные", "Gabriola, \"Segoe Script\", cursive"),
  impact: font("Impact", "Крупные", "Impact, \"Arial Narrow Bold\", sans-serif"),
  heavy: font("Arial Black", "Крупные", "\"Arial Black\", \"Segoe UI Black\", sans-serif", 1.22),
  black: font("Segoe чёрный", "Крупные", "\"Segoe UI Black\", \"Arial Black\", sans-serif", 1.12),
  courier: font("Courier New", "Одной ширины", "\"Courier New\", Courier, monospace", 1.18),
  console: font("Lucida Console", "Одной ширины", "\"Lucida Console\", Monaco, monospace", 1.18),
  japanese: font("日本語 Yu Gothic", "Восток", "\"Yu Gothic\", \"Hiragino Sans\", \"Noto Sans JP\", Meiryo, sans-serif", 1.02),
  korean: font("한국어 Malgun Gothic", "Восток", "\"Malgun Gothic\", \"Apple SD Gothic Neo\", \"Noto Sans KR\", sans-serif", 1.02),
  chinese: font("中文 YaHei", "Восток", "\"Microsoft YaHei\", \"PingFang SC\", \"Noto Sans SC\", sans-serif", 1.05),
  chinese_serif: font("中文 SimSun", "Восток", "SimSun, \"Songti SC\", \"Noto Serif SC\", serif", 1.05),
};

export const FONTS = Object.fromEntries(Object.entries(LIST).map(([name, { label }]) => [name, label]));
export const FONT_STACKS = Object.fromEntries(Object.entries(LIST).map(([name, { families }]) => [name, families]));
export const FONT_GROUPS = [...new Set(Object.values(LIST).map(({ group }) => group))].map(group => ({ group,
  fonts: Object.keys(LIST).filter(name => LIST[name].group === group) }));

const OWN_FONT = /^f(\d{2,3})_([0-9a-f]{16,64})$/;
export const ownFontFile = name => OWN_FONT.exec(name || "")?.[2] || "";
export const ownFontName = (file, wide) => `f${Math.min(250, Math.max(50, Math.round(wide * 100)))}_${file}`;
// The families for a canvas, a style or an SVG.
export const stackOf = name => FONT_STACKS[name] || (ownFontFile(name) ? `"${name}", ${FONT_STACKS.sans}` : FONT_STACKS.sans);
export const wideOf = name => LIST[name]?.wide || Number(OWN_FONT.exec(name || "")?.[1] || 100) / 100;

export function checkFont(value) {
  if (!Object.hasOwn(LIST, value) && !ownFontFile(value)) {
    throw new Error(`один из: ${Object.keys(LIST).join(", ")} или свой шрифт из операции fonts`);
  }
  return value;
}
