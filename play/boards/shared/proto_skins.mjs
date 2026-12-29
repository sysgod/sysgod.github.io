// The look of a prototype: a few colours, a font and how round the corners are. It lies on the prototype, every part takes it from there,
// so one press changes all screens. A colour chosen for one part stays with that part.
import { DARK_LETTERS, LIGHT_LETTERS } from "./colors.mjs";

export const SKINS = {
  plain: { label: "Светлый", accent: "#1c6fd6", ground: "#ffffff", plate: "#f1f3f6", ink: "#1f2329", line: "#ccd2da", font: "sans", round: 12 },
  night: { label: "Тёмный", accent: "#4c9ff0", ground: "#15171c", plate: "#262a33", ink: "#f2f4f7", line: "#434a57", font: "sans", round: 12 },
  game: { label: "Игровой", accent: "#2f9e44", ground: "#30479c", plate: "#fff3d9", ink: "#43301c", line: "#d8a24a", font: "black", round: 22 },
  candy: { label: "Конфетный", accent: "#d6336c", ground: "#ffe3ee", plate: "#ffffff", ink: "#5a2140", line: "#f5a8c5", font: "trebuchet",
    round: 26 },
  sketch: { label: "Набросок", accent: "#6c757d", ground: "#ffffff", plate: "#f8f9fa", ink: "#343a40", line: "#868e96", font: "sans",
    round: 4, isSketch: true },
};
export const SKIN_FIELDS = { accent: "skinAccent", ground: "skinGround", plate: "skinPlate", ink: "skinInk", line: "skinLine",
  font: "skinFont", round: "skinRound" };
export const SKIN_WORDS = { accent: "Главный цвет", ground: "Фон экрана", plate: "Плашки", ink: "Буквы", line: "Линии", font: "Шрифт",
  round: "Скругление" };
const HEX = /^#[0-9a-f]{6}$/i;

export const lightOf = color => {
  const [red, green, blue] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16) / 255)
    .map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
};
export function contrast(first, second) {
  const [light, dark] = [lightOf(first), lightOf(second)].sort((one, other) => other - one);
  return (light + 0.05) / (dark + 0.05);
}
const LEAST = 4.6;   // 4.5 to 1 is the least for small words (WCAG); a little more, because colours are rounded
// The wanted letters where they can be read, otherwise dark or white ones, whichever are seen better.
export function readable(letters, ground) {
  if (contrast(letters, ground) >= LEAST) {
    return letters;
  }
  const [best] = [DARK_LETTERS, LIGHT_LETTERS].sort((first, second) => contrast(second, ground) - contrast(first, ground));
  return contrast(best, ground) >= LEAST ? best : contrast("#000000", ground) > contrast("#ffffff", ground) ? "#000000" : "#ffffff";
}

// The words of a hint: quieter than what is written, but never so quiet that they cannot be read.
export function quiet(letters, ground, share = 0.38) {
  const color = mix(letters, ground, share);
  return share <= 0.02 || contrast(color, ground) >= LEAST ? color : quiet(letters, ground, share - 0.04);
}

export function mix(first, second, share) {
  const parts = [1, 3, 5].map(start => {
    const [from, to] = [first, second].map(color => parseInt(color.slice(start, start + 2), 16));
    return Math.round(from + (to - from) * share).toString(16).padStart(2, "0");
  });
  return `#${parts.join("")}`;
}

export function skinOf(prototype) {
  const skin = { ...(SKINS[prototype?.skin] || SKINS.plain) };
  for (const [name, field] of Object.entries(SKIN_FIELDS)) {
    if (prototype?.[field] !== undefined) {
      skin[name] = prototype[field];
    }
  }
  return skin;
}

export function screenHolding(part, objects) {
  const holder = part.frame && objects?.get(part.frame);
  return holder?.type === "screen" ? holder : null;
}

export function prototypeOf(object, objects) {
  const screen = object?.type === "part" ? screenHolding(object, objects) : object;
  const holder = screen?.type === "prototype" ? screen : screen?.frame && objects?.get(screen.frame);
  return holder?.type === "prototype" ? holder : null;
}

// Another value as soon as the look of this thing may be another one.
export const skinMark = (object, objects) => {
  const prototype = prototypeOf(object, objects);
  return prototype ? [prototype.skin, ...Object.values(SKIN_FIELDS).map(field => prototype[field])].join("|") : "";
};

// { accent, ground, … } as given by somebody -> fields of the prototype. Only colours, a font of ours and a number get through.
export function skinSet(look, fonts) {
  const set = {};
  for (const [name, field] of Object.entries(SKIN_FIELDS)) {
    const value = look[name];
    if (value === undefined) {
      continue;
    }
    if (value === null || value === "") {
      set[field] = null;
    } else if (name === "font") {
      if (!Object.hasOwn(fonts, value)) {
        throw new Error(`font: ${Object.keys(fonts).join(", ")}`);
      }
      set[field] = value;
    } else if (name === "round") {
      if (!Number.isFinite(value)) {
        throw new Error("round: число от 0 до 60");
      }
      set[field] = Math.max(0, Math.min(60, Math.round(value)));
    } else if (typeof value !== "string" || !HEX.test(value)) {
      throw new Error(`${name}: цвет вида #1c6fd6`);
    } else {
      set[field] = value.toLowerCase();
    }
  }
  return set;
}
