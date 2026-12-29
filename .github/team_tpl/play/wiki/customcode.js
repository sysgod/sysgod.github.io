// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A block written by the studio (spec WK-05, block B1 «Свои блоки»), read by the service and by the page. The text stays the only truth:
//   ```custom height=300
//   name: Счётчик                          block: [Счётчик](../Blocks/Счётчик.md)     a block of the library instead of own code
//   about: Сколько дел осталось
//   table: Дела / Доска                    a table of this page, a view of it; [План](План.md) Дела is a table of another page
//   page: [План](План.md)
//   network: api.site.com
//
//   <div id="count"></div><script>...</script>
//   ```
// Everything it may read and every site it may ask stands in these lines: what is not named is refused by the page.
export const BLOCK_FOLDER = "StudioDocs/Blocks/";
export const MOST_CODE = 200000;
const SETTING = /^(name|about|block|table|page|network):[ \t]*(.*)$/;
const LINKED = /^\[([^\]\n]*)\]\(<?([^)>\n]+)>?\)[ \t]*(.*)$/;
const HOST = /^(?:\*\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}$/;
const MOST_READ = 10;

const readPlace = words => {
  const linked = words.match(LINKED);
  return linked ? { title: linked[1], page: linked[2].trim(), rest: linked[3] } : { title: "", page: "", rest: words };
};

export function readCustom(value) {
  const lines = String(value || "").split("\n");
  const start = lines.findIndex(line => /^\s*</.test(line));
  const head = start < 0 ? lines : lines.slice(0, start);
  const found = { name: "", about: "", source: "", tables: [], pages: [], hosts: [], code: start < 0
    ? "" : lines.slice(start).join("\n").trimEnd() };
  for (const line of head) {
    const [, word, words = ""] = line.trim().match(SETTING) || [];
    const text = words.trim();
    if (!text) {
      continue;
    }
    if (word === "name" || word === "about") {
      found[word] = text.slice(0, 200);
    } else if (word === "block") {
      found.source = readPlace(text).page;
      found.name ||= readPlace(text).title;
    } else if (word === "table" && found.tables.length < MOST_READ) {
      const { title, page, rest } = readPlace(text);
      const [name, view = ""] = rest.split(" / ").map(part => part.trim());
      found.tables.push({ title, page, name, view });
    } else if (word === "page" && found.pages.length < MOST_READ) {
      const { title, page, rest } = readPlace(text);
      found.pages.push({ title, page: page || rest });
    } else if (word === "network") {
      found.hosts.push(...text.toLowerCase().split(/[\s,]+/).map(host => host.replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(
        host => HOST.test(host)));
    }
  }
  found.hosts = [...new Set(found.hosts)].slice(0, MOST_READ);
  return found;
}

const target = page => (/[\s()]/.test(page) ? `<${page}>` : page);
const place = ({ title, page }) => (page ? `[${title || page.split("/").pop().replace(/\.md$/i, "")}](${target(page)})` : "");
export function writeCustom({ name, about, source, tables = [], pages = [], hosts = [], code = "" }) {
  const clean = words => String(words || "").replace(/\s+/g, " ").trim();
  const head = [source ? `block: ${place({ title: clean(name), page: source })}` : name && `name: ${clean(name)}`,
    about && !source && `about: ${clean(about)}`,
    ...tables.map(
    entry => `table: ${[place(entry), clean(entry.name)].filter(Boolean).join(" ")}${entry.view ? ` / ${clean(entry.view)}` : ""}`),
    ...pages.map(entry => `page: ${place(entry)}`), hosts.length > 0 && !source && `network: ${hosts.join(", ")}`].filter(Boolean).join(
    "\n");
  return [head, code].filter(Boolean).join("\n\n");
}

export async function codeMark(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].slice(0, 16).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

// What a person agrees to: this very code, these tables and pages, these sites. Any change asks again.
export const agreementOf = (mark, { tables, pages }, hosts) => codeMark(
  JSON.stringify([mark, tables.map(({ page, name, view }) => [page, name, view]),
  pages.map(({ page }) => page), hosts]));
