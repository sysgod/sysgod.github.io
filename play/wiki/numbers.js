// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// How a number is written (spec WK-02 «Виды числа»). Shared with the page: cells, formulas, totals and charts write numbers the same way.
// The form of a column is a line of words: "usd", "percent digits 1", "comma bar 100 color green", "ring 5 bare".

export const CURRENCIES = { usd: "Доллар США", eur: "Евро", rub: "Рубль", gbp: "Фунт", jpy: "Иена", cny: "Юань", inr: "Рупия", krw: "Вона",
  brl: "Реал", cad: "Канадский доллар", aud: "Австралийский доллар", nzd: "Новозеландский доллар", sgd: "Сингапурский доллар",
  hkd: "Гонконгский доллар", twd: "Тайваньский доллар", chf: "Франк", sek: "Шведская крона", nok: "Норвежская крона", dkk: "Датская крона",
  isk: "Исландская крона", pln: "Злотый", czk: "Чешская крона", huf: "Форинт", ron: "Румынский лей", bgn: "Болгарский лев", try: "Лира",
  uah: "Гривна", kzt: "Тенге", byn: "Белорусский рубль", gel: "Лари", amd: "Драм", azn: "Манат", uzs: "Узбекский сум",
    rsd: "Сербский динар",
  aed: "Дирхам ОАЭ", sar: "Саудовский риял", qar: "Катарский риал", ils: "Шекель", egp: "Египетский фунт", mad: "Марокканский дирхам",
  zar: "Рэнд", ngn: "Найра", kes: "Кенийский шиллинг", idr: "Индонезийская рупия", myr: "Ринггит", php: "Филиппинское песо", thb: "Бат",
  vnd: "Донг", pkr: "Пакистанская рупия", mxn: "Мексиканское песо", ars: "Аргентинское песо", clp: "Чилийское песо",
  cop: "Колумбийское песо", pen: "Соль", uyu: "Уругвайское песо" };
const FORM_ALIASES = { dollar: "usd", dollars: "usd", euro: "eur", ruble: "rub", pound: "gbp", yen: "jpy", yuan: "cny", rupee: "inr",
  won: "krw",
  real: "brl", commas: "comma", number_with_commas: "comma" };
const FORM_WORDS = ["comma", "percent", "digits", "bar", "ring", "color", "bare"];
const MOST_DIGITS = 8;

// { base: "" | "comma" | "percent" | currency, digits: null | 0..8, look: "" | "bar" | "ring", most, colour, isBare }
export function readNumberForm(text) {
  const words = String(text || "").toLowerCase().split(/\s+/).filter(Boolean).map(word => FORM_ALIASES[word] || word);
  const after = word => (words.includes(word) ? words[words.indexOf(word) + 1] : undefined);
  const digits = Number(after("digits"));
  const look = ["bar", "ring"].find(word => words.includes(word)) || "";
  return { base: words.find(word => ["comma", "percent"].includes(word) || Object.hasOwn(CURRENCIES, word)) || "",
    digits: after("digits") !== undefined && Number.isInteger(digits) && digits >= 0 && digits <= MOST_DIGITS ? digits : null,
    look, most: look ? Number(after(look)) || 100 : 100, colour: after("color") || "", isBare: words.includes("bare") };
}

export function writeNumberForm({ base = "", digits = null, look = "", most = 100, colour = "", isBare = false }) {
  return [base, digits === null || digits === "" ? "" : `digits ${digits}`, look ? `${look} ${most}` : "", look && colour
    ? `color ${colour}` : "",
    look && isBare ? "bare" : ""].filter(Boolean).join(" ");
}

export const isNumberForm = text => String(text).toLowerCase().split(/\s+/).filter(Boolean).every((word, index, words) =>
  Object.hasOwn(CURRENCIES, FORM_ALIASES[word] || word) || FORM_WORDS.includes(FORM_ALIASES[word] || word)
  || ["digits", "bar", "ring", "color"].includes(words[index - 1]));

export function numberText(value, form = "") {
  const { base, digits } = readNumberForm(form);
  const fixed = digits === null ? { maximumFractionDigits: 6 } : { minimumFractionDigits: digits, maximumFractionDigits: digits };
  if (Object.hasOwn(CURRENCIES, base)) {
    const cents = digits === null ? { minimumFractionDigits: 0, maximumFractionDigits: 2 } : fixed;
    return value.toLocaleString("ru-RU", { style: "currency", currency: base.toUpperCase(), ...cents });
  }
  if (base === "percent") {
    return `${(value * 100).toLocaleString("ru-RU", fixed)} %`;
  }
  return base === "comma" || digits !== null ? value.toLocaleString("ru-RU", fixed) : String(Math.round(value * 1e10) / 1e10);
}
