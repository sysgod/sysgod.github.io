// The window «Настройки сайта» of a published page (spec WK-07 «Сайты»): address, look, words for search, what a visitor may do, their
// comments, own
// domain, with a live picture beside it. The site is drawn by the service at /p/…, the frame shows exactly what a visitor will get.
import { call, serviceAddress } from "./api.js";
import { emojiMenu, formDialog, line } from "./asks.js";
import { pick, say, tick } from "./deskparts.js";
import { button, confirmDialog, iconButton, make, openDialog, timeText, toast } from "./dom.js";
import { soft } from "./screens.js";
import { copyText, go, problemText } from "./state.js";
import { pageAddress } from "./render.js";

const TYPED_MS = 500;
const SWITCHES = [["index", "Показывать в поиске Google и Яндекса"], ["crumbs", "Путь наверху страницы"], ["search", "Поиск по сайту"],
  ["copy", "Можно взять копию себе"],
  ["embed", "Можно вставить на чужой сайт"], ["comments", "Посетители оставляют комментарии"],
    ["signature", "Подпись «Сделано в вики студии»"]];
const siteAddress = site => `${serviceAddress()}${site.address}`;
const group = (title, isOpen, ...children) => make("details", { class: "more-settings", open: isOpen }, make("summary", { text: title }),
  make("div", { class: "form-lines" }, ...children));

export async function siteDialog(page, onDone = () => {}) {
  let site = await call("site", { path: page.path });
  let changes = {};
  let timer = 0;
  let shownPage = 0;
  const frame = make("iframe", { title: "Как увидит посетитель", class: "site-frame", sandbox: "", referrerpolicy: "no-referrer",
    data: { role: "site-frame" } });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const form = make("div", { class: "form-lines site-form" });
  const save = button("Сохранить", async () => {
    save.disabled = true;
    try {
      site = await call("site_set", { path: page.path, changes });
      changes = {};
      toast("Сайт обновлён");
      onDone();
      draw();
    } catch (error) {
      tell(error);
      save.disabled = false;
    }
  }, { class: "primary", disabled: true, data: { role: "site-save" } });
  const tell = error => {
    problem.textContent = error ? problemText(error) : "";
    problem.hidden = !error;
  };

  async function look() {
    try {
      const { slug, ...seen } = changes;
      const { address } = await call("site_preview", { path: page.path, changes: seen, ...(shownPage ? { page: shownPage } : {}) });
      tell();
      frame.src = `${serviceAddress()}${address}`;
    } catch (error) {
      tell(error);
    }
  }
  const set = (name, value) => {
    changes = { ...changes, [name]: value };
    save.disabled = false;
    clearTimeout(timer);
    timer = setTimeout(look, TYPED_MS);
  };
  const now = name => changes[name] ?? site.setup[name];
  const field = (name, label, note, options = {}) => {
    const input = make(options.isLong ? "textarea" : "input",
      { "aria-label": label, value: now(name), rows: options.isLong ? 2 : null, placeholder: options.placeholder,
      oninput: () => set(name, input.value.trim()) });
    return line(label, input, note);
  };

  function linksPart() {
    const list = make("div", { class: "rows" });
    const show = () => list.replaceChildren(...now("links")
      .map((link, index) => make("div", { class: "list-row" },
      make("div", {}, make("b", { text: link.title }), make("small", { text: link.url })),
      iconButton("close", `Убрать ссылку ${link.title}`, () => {
        set("links", now("links").filter((entry, at) => at !== index));
        show();
      }))));
    show();
    return make("div", {}, make("span", { class: "soft", text: "Ссылки наверху" }), list, button("Добавить ссылку", () => {
      const title = make("input", { "aria-label": "Название ссылки", required: true, maxlength: 40 });
      const url = make("input", { type: "url", "aria-label": "Адрес ссылки", required: true, placeholder: "https://…" });
      formDialog("Ссылка наверху сайта", [line("Название", title), line("Адрес", url)], "Добавить", () => {
        set("links", [...now("links"), { title: title.value.trim(), url: url.value.trim() }]);
        show();
      });
    }, { class: "quiet small", icon: "plus", data: { role: "site-link" } }));
  }
  const viewsPart = () => site.tables.map(table => make("fieldset", { class: "site-views" },
    make("legend", { text: `Таблица «${table.name}»: какие виды видны` }),
    table.views.map(view => tick(view, !(now("views")[table.name]?.length) || now("views")[table.name].includes(view), (isOn, input) => {
      const chosen = [...input.closest("fieldset").querySelectorAll("input")]
        .map((entry, index) => (entry.checked ? table.views[index] : null)).filter(Boolean);
      if (!chosen.length) {
        input.checked = true;
        toast("Хотя бы один вид остаётся");
        return;
      }
      set("views", { ...now("views"), [table.name]: chosen.length === table.views.length ? [] : chosen });
    }, `view-${view}`))));
  const namesPart = () => site.pages.slice(1, 60).map(entry => {
    const input = make("input",
      { "aria-label": `Имя в адресе: ${entry.title}`, value: now("names")[entry.id] || "", placeholder: String(entry.id),
      onchange: () => set("names", { ...now("names"), [entry.id]: input.value.trim().toLowerCase() }) });
    return line(entry.title, input);
  });

  function wordsPart() {
    const decide = (word, state, answer) => async () => {
      try {
        await call("site_word", { id: word.id, state, ...(answer === undefined ? {} : { answer }) });
        site = await call("site", { path: page.path });
        draw();
      } catch (error) {
        say(error);
      }
    };
    const reply = word => {
      const text = make("textarea", { "aria-label": "Ответ посетителю", rows: 3, required: true, maxlength: 2000 });
      formDialog("Ответить посетителю", [line("Ответ", text, "Он встанет под комментарием, его увидят все.")], "Ответить",
        () => decide(word, "shown", text.value.trim())());
    };
    const live = site.words.filter(word => word.state !== "removed");
    return live.map(word => make("div", { class: "list-row", data: { word: word.id } },
      make("div", {}, make("b", { text: word.kind === "report" ? "Жалоба на страницу" : word.name || "Посетитель" }),
      make("p", { text: word.text }),
      word.answer ? make("small", { text: `Ответ: ${word.answer}` }) : null,
        make("small", { text: `${timeText(word.created)}${word.state === "shown" ? "" : word.kind === "report" ? ""
        : ". Ждёт вашего решения, посетители не видят"}` })),
    make("div", { class: "actions" }, word.kind === "report" || word.state === "shown" ? null
      : button("Показать", decide(word, "shown"), { class: "quiet small", data: { role: "word-show" } }),
      word.kind === "report" ? null : button("Ответить", () => reply(word), { class: "quiet small", data: { role: "word-answer" } }),
        button("Убрать", decide(word, "removed"), { class: "quiet small is-danger", data: { role: "word-remove" } }))));
  }

  function domainPart() {
    const name = make("input",
      { "aria-label": "Свой домен", placeholder: "docs.studio.com", value: site.domain.name, autocomplete: "off" });
    const run = given => async () => {
      try {
        site = await call("site_domain", { path: page.path, ...given() });
        draw();
      } catch (error) {
        say(error);
      }
    };
    const records = (site.domain.records || [])
      .map(record => make("div", { class: "list-row" },
      make("div", {}, make("b", { text: `${record.type} ${record.name}` }), make("small", { text: record.value })),
      button("Скопировать", () => copyText(record.value, "Скопировано"), { class: "quiet small", icon: "copy" })));
    return [soft("Домен покупает студия. Добавьте у регистратора эти записи и нажмите «Проверить». Последний шаг: владелец добавляет домен "
      + "к сервису вики в Cloudflare."), line("Домен", name), ...records,
      site.domain.name ? make("small",
        { class: site.domain.state === "ok" ? "soft" : "problem", text: site.domain.state === "ok" ? "Записи на месте" : site.domain.note
        || "Записи ещё не проверены" }) : null,
      make("div", { class: "actions chips" }, button(site.domain.name ? "Сменить" : "Подключить", run(() => ({ name: name.value.trim() })),
        { class: "quiet small", data: { role: "domain-save" } }),
        site.domain.name ? button("Проверить", run(() => ({})), { class: "quiet small", data: { role: "domain-check" } }) : null,
        site.domain.name ? button("Отключить", run(() => ({ name: "" })), { class: "quiet small is-danger" }) : null)].filter(Boolean);
  }

  function draw() {
    save.disabled = !Object.keys(changes).length;
    const slug = make("input", { "aria-label": "Имя сайта в адресе", value: changes.slug ?? site.slug, placeholder: "game-guide",
      autocomplete: "off", spellcheck: "false", oninput: () => {
      changes = { ...changes, slug: slug.value.trim().toLowerCase() };
      save.disabled = false;
    } });
    const sign = button(now("icon") || "Выбрать", event => emojiMenu(event.currentTarget, value => {
      set("icon", value);
      draw();
    }, { canClear: true }), { class: "quiet", data: { role: "site-icon" } });
    const home = pick("Главная страница", Object.fromEntries(site.pages.map((entry, index) => [index ? entry.id : 0, entry.title])),
      now("home"), value => set("home", Number(value)));
    const seen = pick("Какую страницу показать справа", Object.fromEntries(site.pages.map(entry => [entry.id, entry.title])),
      shownPage || site.pages[0]?.id, value => {
      shownPage = Number(value);
      look();
    });
    const code = `<iframe src="${siteAddress(site)}?embed=1" width="100%" height="600" title="${(now("title") || page.title)
      .replaceAll('"', "&quot;")}"></iframe>`;
    const waiting = site.words.filter(word => word.state !== "removed" && word.state !== "shown").length;
    form.replaceChildren(...[
      make("div", { class: "share-link" },
        make("a", { href: siteAddress(site), target: "_blank", rel: "noopener", text: siteAddress(site).replace(/^https?:\/\//, ""),
        data: { role: "site-open" } }),
        button("Скопировать", () => copyText(siteAddress(site), "Адрес скопирован"), { class: "quiet small", icon: "link" })),
      group("Адрес и вид", true,
        line("Имя в адресе", slug, site.former.length ? `Прежние имена тоже ведут сюда: ${site.former.join(", ")}`
        : "Латинские буквы, цифры и дефис"),
        line("Цвета", pick("Цвета", site.themes, now("theme"), value => set("theme", value))),
          make("div", { class: "form-line" }, make("span", { text: "Значок вкладки" }), sign),
        site.pages.length > 1 ? line("Главная страница", home, "Она открывается первой") : null),
      group("Название и карточка", false, field("title", "Название сайта", "Пусто: название страницы", { placeholder: page.title }),
        field("description", "Описание", "Его покажет поиск и карточка ссылки в чате", { isLong: true }),
        line("Картинка карточки",
          pick("Картинка карточки", { "": "Без картинки", ...Object.fromEntries(site.pictures.map(path => [path, path.split("/").pop()])) },
          now("picture"), value => set("picture", value)))),
      group("Что можно посетителю", false,
        ...SWITCHES.map(([name, label]) => tick(label, now(name), isOn => set(name, isOn), `site-${name}`)), linksPart(), ...viewsPart(),
        now("embed") ? line("Код для чужого сайта",
          make("input", { readonly: true, value: code, "aria-label": "Код для чужого сайта", onfocus: event => event.target.select() }))
          : null),
      site.pages.length > 1 ? group("Имена вложенных страниц", false, ...namesPart()) : null,
      group(`Комментарии и жалобы${waiting ? `: ждут ${waiting}` : ""}`, waiting > 0,
        ...(site.words.some(word => word.state !== "removed") ? wordsPart() : [soft("Пока никто ничего не написал.")])),
      group("Счётчик посещений", false,
        field("analytics", "Номер Google Аналитики", "Например G-ABC123XYZ. Без номера никаких счётчиков нет", { placeholder: "G-" })),
      group("Свой домен", false, ...domainPart()),
      site.pages.length > 1 ? line("Показать справа", seen) : null].filter(Boolean));
  }
  draw();
  openDialog(`Сайт: ${page.title}`, make("div", { class: "dialog-body site-settings" }, form, make("div", { class: "site-side" }, frame),
    problem, make("div", { class: "actions" }, save)), { wide: true, onclose: () => clearTimeout(timer) });
  look();
}

// The line in the window «Доступ».
export const siteLine = (page, onDone) => button("Настройки сайта", () => siteDialog(page, onDone).catch(say),
  { class: "quiet small", icon: "globe", data: { role: "site-settings" } });

// ---------------- a copy for oneself: #/copy/<site>/<page> ----------------
export async function openCopy(value, isCurrent) {
  const [id, number] = value.split("/");
  const { startAddress } = await import("./homepage.js");
  if (!isCurrent()) {
    return;
  }
  const name = make("input", { "aria-label": "Имя новой страницы", required: true, value: "Копия с сайта", maxlength: 120 });
  go(startAddress() || "#/");
  formDialog("Взять копию страницы", [soft("Копия ляжет в вашу вики и не будет меняться вместе с сайтом."), line("Имя", name)],
    "Взять копию", async () => {
    const stem = name.value.replace(/[\\/:*?"<>|#%.]+/g, " ").trim().replace(/\s+/g, "_");
    const made = await call("public_copy", { id, ...(number ? { page: Number(number) } : {}), path: `StudioDocs/${stem || "Copy"}.md` });
    toast("Копия готова");
    go(pageAddress(made.path));
  });
}
