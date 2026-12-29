// Many lines from the clipboard (block W): a list copied from a letter, a table or notes becomes titles without its bullets and numbers.
const MOST_LINES = 200;
const BULLET = /^\s*(?:[-*•–—▪◦]\s+|\d{1,3}[.)]\s+|\[[ xXх]\]\s*|☐\s*|☑\s*)+/;

export const splitLines = text => String(text).split(/\r?\n/).map(line => line.replace(BULLET, "").replace(/\t+/g, " ").trim().slice(0, 300)).filter(Boolean).slice(0, MOST_LINES);
