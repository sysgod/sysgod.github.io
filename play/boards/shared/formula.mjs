// A formula over the fields of one row: {c12ab} * 2, IF({cx} > 3; "много"; "мало"). No eval: a small reader of its own.
// Fields are written by their keys, so a renamed field stays in the formula; the page shows names (toNames, toKeys).
const LONGEST = 1000;
const DEEPEST = 60;
const DAY_MS = 86400000;
const isDayText = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const toNumber = value => {
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (value === "" || value === null || value === undefined) {
    return 0;
  }
  if (isDayText(value)) {
    return Math.round(Date.parse(`${value}T00:00:00Z`) / DAY_MS);
  }
  const number = typeof value === "number" ? value : Number(String(value).replace(",", ".").replace(/\s/g, ""));
  if (!Number.isFinite(number)) {
    throw new Error(`«${value}» не число`);
  }
  return number;
};
const round = (value, digits = 0) => Math.round(toNumber(value) * 10 ** toNumber(digits)) / 10 ** toNumber(digits);

const FUNCTIONS = {
  sum: (...given) => given.reduce((sum, value) => sum + toNumber(value), 0),
  avg: (...given) => given.reduce((sum, value) => sum + toNumber(value), 0) / given.length,
  min: (...given) => Math.min(...given.map(toNumber)), max: (...given) => Math.max(...given.map(toNumber)),
  round, abs: value => Math.abs(toNumber(value)), if: (test, yes, no = "") => (test ? yes : no),
  days: (from, until) => (from && until ? toNumber(until) - toNumber(from) : ""), length: value => String(value ?? "").length,
};
const RUSSIAN = { сумм: "sum", сумма: "sum", среднее: "avg", мин: "min", макс: "max", округл: "round", модуль: "abs", если: "if",
  дни: "days", дней: "days", длина: "length" };
export const FORMULA_WORDS = "СУММ, СРЕДНЕЕ, МИН, МАКС, ОКРУГЛ, МОДУЛЬ, ЕСЛИ, ДНИ, ДЛИНА";

const TOKEN = /\s*(?:(\d+(?:[.,]\d+)?)|"([^"]*)"|\{([a-z0-9]{1,12})\}|([A-Za-zА-Яа-яёЁ]+)|(<=|>=|<>|!=|[-+*/%^&=<>();]))/y;

function split(text) {
  if (text.length > LONGEST) {
    throw new Error("Формула слишком длинная");
  }
  const tokens = [];
  TOKEN.lastIndex = 0;
  const source = text.trimEnd();
  while (TOKEN.lastIndex < source.length) {
    const at = TOKEN.lastIndex;
    const found = TOKEN.exec(source);
    if (!found) {
      throw new Error(`Непонятно с места «${source.slice(at, at + 12).trim()}»`);
    }
    const [, number, words, key, name, sign] = found;
    tokens.push(number !== undefined ? { value: Number(number.replace(",", ".")) } : words !== undefined ? { value: words }
      : key ? { key } : name ? { name: name.toLowerCase() } : { sign });
  }
  return tokens;
}

const LEVELS = [["=", "<>", "!=", "<", ">", "<=", ">="], ["&"], ["+", "-"], ["*", "/", "%"], ["^"]];
const same = (first, second) => (typeof first === "string" && typeof second === "string" ? first === second
  : toNumber(first) === toNumber(second));
const SIGNS = {
  "=": same, "<>": (first, second) => !same(first, second), "!=": (first, second) => !same(first, second),
  "<": (first, second) => toNumber(first) < toNumber(second), ">": (first, second) => toNumber(first) > toNumber(second),
  "<=": (first, second) => toNumber(first) <= toNumber(second), ">=": (first, second) => toNumber(first) >= toNumber(second),
  "&": (first, second) => `${first ?? ""}${second ?? ""}`, "+": (first, second) => toNumber(first) + toNumber(second),
  "-": (first, second) => toNumber(first) - toNumber(second), "*": (first, second) => toNumber(first) * toNumber(second),
  "/": (first, second) => {
    if (!toNumber(second)) {
      throw new Error("Делить на ноль нельзя");
    }
    return toNumber(first) / toNumber(second);
  },
  "%": (first, second) => toNumber(first) % toNumber(second), "^": (first, second) => toNumber(first) ** toNumber(second),
};

// Returns a function (key -> value) -> value. Throws an Error with a sentence when the formula cannot be read.
export function readFormula(text) {
  const tokens = split(text);
  let place = 0;
  const isSign = sign => tokens[place]?.sign === sign;
  const take = sign => {
    if (!isSign(sign)) {
      throw new Error(`Не хватает «${sign}»`);
    }
    place += 1;
  };
  function level(depth, nesting) {
    if (nesting > DEEPEST) {
      throw new Error("Формула слишком сложная");
    }
    if (depth === LEVELS.length) {
      return unit(nesting + 1);
    }
    let left = level(depth + 1, nesting + 1);
    while (LEVELS[depth].includes(tokens[place]?.sign)) {
      const run = SIGNS[tokens[place].sign];
      place += 1;
      const [first, second] = [left, level(depth + 1, nesting + 1)];
      left = read => run(first(read), second(read));
    }
    return left;
  }
  function unit(nesting) {
    const token = tokens[place];
    if (!token) {
      throw new Error("Формула не закончена");
    }
    place += 1;
    if (token.sign === "-") {
      const inner = unit(nesting + 1);
      return read => -toNumber(inner(read));
    }
    if (token.sign === "(") {
      const inner = level(0, nesting + 1);
      take(")");
      return inner;
    }
    if (token.key) {
      return read => read(token.key);
    }
    if (token.name) {
      const run = FUNCTIONS[Object.hasOwn(RUSSIAN, token.name) ? RUSSIAN[token.name] : token.name];
      if (!run || !Object.values(FUNCTIONS).includes(run)) {
        throw new Error(`Нет такого слова: ${token.name}. Поле пишется в скобках {}. Есть: ${FORMULA_WORDS}`);
      }
      take("(");
      const given = [];
      while (!isSign(")")) {
        given.push(level(0, nesting + 1));
        if (!isSign(")")) {
          take(";");
        }
      }
      take(")");
      return read => run(...given.map(part => part(read)));
    }
    if (token.sign) {
      throw new Error(`Лишний знак «${token.sign}»`);
    }
    return () => token.value;
  }
  const whole = level(0, 0);
  if (place < tokens.length) {
    throw new Error("В конце формулы что-то лишнее");
  }
  return whole;
}

export const keysIn = text => [...text.matchAll(/\{([a-z0-9]{1,12})\}/g)].map(([, key]) => key);

export const toNames = (text, fields) => String(text || "").replace(/\{([a-z0-9]{1,12})\}/g, (whole, key) =>
  `{${fields.find(field => field.key === key)?.title ?? "нет поля"}}`);

export function toKeys(text, fields) {
  return text.replace(/\{([^{}]*)\}/g, (whole, title) => {
    const wanted = title.trim().toLowerCase();
    const found = fields.find(field => field.title.trim().toLowerCase() === wanted) || fields.find(field => field.key === wanted);
    if (!found) {
      throw new Error(`Нет поля «${title}»`);
    }
    return `{${found.key}}`;
  });
}
