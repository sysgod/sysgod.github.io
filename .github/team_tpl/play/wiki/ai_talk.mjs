// A talk with the assistant: the question, the answer with its sources, the offered changes with ticks. Shared file: Tools/ServiceKit/page,
// then page_files.mjs copy.
import { bytesOf, chip, choice, clock, el, icon, lines, menu, money, note, press, row, save, tick, tool } from "./ai_kit.mjs";
import { showText, tablesOf } from "./ai_text.mjs";
import { record, voiceProblem } from "./ai_voice.mjs";

const REASONS = ["неверно", "не о том", "непонятно", "слишком длинно", "опасно", "другое"];
const PICTURE_SIDE = 1600;
const MOST_FILES = 5;

export async function talkScreen(panel, given) {
  const { call, state, guard } = panel;
  let talk = given.talk || "";
  let mate = given.mate || 0;
  let place = given.place === undefined ? panel.place?.() || null : given.place;
  let model = "";
  let isPlan = false;
  // Where the assistant looks for the answer: "" everywhere, "here" only in what is attached, "web" in the internet, "folder:…" a part of
  // the service.
  let scope = given.scope || null;
  const attached = [];
  const files = [];
  const pictures = [];
  let skill = given.skill || null;
  let stop = null;
  let voice = null;
  let known = null;

  if (talk) {
    known = await call("ai_talk", { id: talk }).catch(error => (error.status === 404 ? null : Promise.reject(error)));
    talk = known ? talk : "";
    mate = known?.talk.mate || mate;
  }
  const helper = mate ? (await call("ai_mate", { id: mate })).mate : null;
  panel.remember(talk);

  const list = el("div", { class: "ai-turns", role: "log", "aria-live": "polite" });
  const chips = el("div", { class: "ai-chips" });
  const words = lines(given.question || "", { rows: 1, placeholder: "Спроси или попроси сделать", "aria-label": "Вопрос Мурке",
    class: "ai-words" });
  const sendButton = tool("send", "Отправить", guard(() => send()), { class: "ai-tool ai-send" });
  const voiceButton = tool("mic", "Сказать голосом", guard(() => dictate()));
  const addButton = tool("clip", "Добавить файл, картинку, запись", () => openAdd());
  const modelList = choice([["", "Модель сама"], ...state.models.map(entry => [entry.id, entry.name])], "", value => (model = value));
  modelList.title = "Какая модель отвечает";
  modelList.setAttribute("aria-label", "Модель");
  const fileInput = el("input", { type: "file", multiple: true, hidden: true, onchange: guard(async () => {
    await takeFiles([...fileInput.files]);
    fileInput.value = "";
  }) });
  const composer = el("form", { class: "ai-composer", onsubmit: event => event.preventDefault() }, chips,
    words, row(addButton, state.parts.sounds && navigator.mediaDevices && voiceButton,
    helper || state.models.length < 2 ? null : modelList, el("span", { class: "ai-grow" }), sendButton), fileInput);

  const grow = () => {
    words.style.height = "auto";
    words.style.height = `${Math.min(words.scrollHeight, 220)}px`;
  };
  words.addEventListener("input", grow);
  words.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      stop || guard(send)();
    }
  });
  words.addEventListener("paste", guard(async event => {
    const pasted = [...event.clipboardData.files];
    if (pasted.length) {
      event.preventDefault();
      await takeFiles(pasted);
    }
  }));
  composer.addEventListener("dragover", event => event.preventDefault());
  composer.addEventListener("drop", guard(event => {
    event.preventDefault();
    return takeFiles([...event.dataTransfer.files]);
  }));

  function drawChips() {
    const removable = (label, remove, look = "") => el("span", { class: "ai-chip is-set" }, look, el("span", { class: "ai-cut" }, label),
      tool("close", `Убрать: ${label}`, () => {
      remove();
      drawChips();
      words.focus();
    }));
    const drop = (from, entry) => from.splice(from.indexOf(entry), 1);
    chips.replaceChildren(...[
      place && removable(place.picked ? `Выделено: ${(place.picked_title || place.picked).slice(0, 40)}` : place.title || "Открытое здесь", () => (place = null)),
      ...attached.map(entry => removable(entry.title, () => drop(attached, entry))),
      ...files.map(entry => removable(entry.name, () => drop(files, entry), icon("file"))),
      ...pictures.map(entry => removable(entry.name, () => drop(pictures, entry), el("img", { src: entry.address, alt: "" }))),
      skill && removable(`Умение: ${skill.name}`, () => (skill = null)),
      isPlan && removable("Сначала план", () => (isPlan = false)),
      scope && removable(`Где искать: ${scope[1]}`, () => (scope = null)),
    ].filter(Boolean));
  }

  async function takeFiles(chosen) {
    for (const file of chosen.slice(0, MOST_FILES)) {
      if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
        if (pictures.length >= 4) {
          throw new Error("Не больше четырёх картинок");
        }
        pictures.push(await shrink(file));
        continue;
      }
      if (files.length >= MOST_FILES) {
        throw new Error(`Не больше ${MOST_FILES} файлов`);
      }
      // A service may read a file better than the quick reader of words: a sheet with its numbers, the pages of a scan as pictures.
      const own = await panel.readFile?.(file);
      if (own?.pictures?.length) {
        for (const page of own.pictures.slice(0, 4 - pictures.length)) {
          pictures.push({ ...await shrink(page), name: file.name });
        }
        continue;
      }
      if (own?.text) {
        files.push({ name: file.name, text: own.text.slice(0, 200000) });
        continue;
      }
      const { wordsOfFile } = await import("./ai_filewords.mjs");
      const type = file.type || (/\.(md|txt|csv|json|srt|vtt|html?|js|mjs|cs|py|css)$/i.test(file.name) ? "text/plain" : "");
      // The whole ending of the type: «vnd.openxmlformats-…» of Word and PowerPoint has «xml» inside and is a zip, not a text.
      const isPlain = /^text\/|[/+](json|xml|javascript)$/.test(type);
      const text = isPlain ? await file.text() : await wordsOfFile(new Uint8Array(await file.arrayBuffer()), type);
      if (!text?.trim()) {
        throw new Error(`В файле «${file.name}» не нашлось слов: это скан или незнакомый вид. Картинку можно приложить как картинку`);
      }
      files.push({ name: file.name, text: text.slice(0, 200000) });
    }
    drawChips();
  }

  async function shrink(file) {
    const bitmap = await createImageBitmap(file);
    const share = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
    const sheet = el("canvas", { width: Math.round(bitmap.width * share), height: Math.round(bitmap.height * share) });
    const pen = sheet.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, sheet.width, sheet.height);
    pen.drawImage(bitmap, 0, 0, sheet.width, sheet.height);
    const [, data] = sheet.toDataURL("image/jpeg", 0.86).split(",");
    return { name: file.name || "картинка", type: "image/jpeg", data,
      address: URL.createObjectURL(file instanceof Blob ? file : await new Promise(done => sheet.toBlob(done, "image/jpeg", 0.86))) };
  }

  function openAdd() {
    menu(addButton, [["Файл или картинка", () => fileInput.click()], panel.pick && ["Запись отсюда", () => pickThing()],
      ["Умение", guard(() => pickSkill())],
      !isPlan && ["Сначала показать план", () => {
        isPlan = true;
        drawChips();
      }], ["Где искать…", () => pickScope()], !place && panel.place?.() && ["То, что открыто", () => {
        place = panel.place();
        drawChips();
      }]]);
  }
  function pickScope() {
    const choices = [place && ["here", "только в открытом"], ...panel.scopes?.(place) || [], state.parts.web && ["web", "в интернете"]]
      .filter(Boolean);
    menu(addButton, [["Везде, что мне открыто", null], ...choices.map(entry => [entry[1][0].toUpperCase() + entry[1].slice(1), entry])]
      .map(([label, entry]) => [label, () => {
        scope = entry;
        drawChips();
        words.focus();
      }]));
  }
  function pickThing() {
    const found = el("div", { class: "ai-found" });
    let turn = 0;
    const search = el("input", { type: "search", placeholder: "Найти", "aria-label": "Что добавить", oninput: guard(async () => {
      const mine = ++turn;
      const things = search.value.trim() ? await panel.pick(search.value.trim()) : [];
      if (mine === turn) {
        found.replaceChildren(...things.slice(0, 8).map(thing => chip(thing.title, () => {
          attached.push(thing);
          box.remove();
          drawChips();
          words.focus();
        })));
      }
    }) });
    const box = el("div", { class: "ai-card" }, row(search, tool("close", "Не добавлять", () => box.remove())), found);
    composer.before(box);
    search.focus();
  }
  async function pickSkill() {
    const { skills } = await call("ai_skills", {});
    if (!skills.length) {
      throw new Error("Умений пока нет. Их создают в меню «Умения»");
    }
    menu(addButton, skills.slice(0, 12).map(entry => [entry.name, () => {
      skill = entry;
      drawChips();
    }]));
  }

  async function dictate() {
    if (voice) {
      const { recording, id } = voice;
      voice = null;
      voiceButton.classList.remove("is-on");
      voiceButton.title = "Слушаю тебя…";
      await recording.stop();
      const { state: next } = await call("ai_sound_stop", { id });
      if (next !== "hearing") {
        throw new Error("Звука не было. Проверь микрофон");
      }
      panel.setTitle("Записываю словами…");
      const text = await heardWords(panel, id);
      panel.setTitle(helper?.name || state.name);
      words.value = [words.value.trim(), text].filter(Boolean).join(" ");
      voiceButton.title = "Сказать голосом";
      grow();
      words.focus();
      return;
    }
    const { id } = await call("ai_sound_start", { kind: "voice" });
    try {
      const recording = await record({ call, id, onProblem: error => panel.problem(error.message),
        onLevel: (level, seconds) => (voiceButton.title = `Говори, ${clock(seconds)}. Нажми, когда закончишь`) });
      voice = { recording, id };
      voiceButton.classList.add("is-on");
    } catch (error) {
      await call("ai_sound_remove", { id, what: "all" }).catch(() => {});
      throw voiceProblem(error);
    }
  }

  // ---------------------------------------------------------------- asking
  async function send(question = words.value.trim(), more = {}) {
    if (!question && !skill) {
      return;
    }
    if (scope?.[0] === "web") {
      // The person sees the words here and sends them: nothing else goes out (rule 4).
      words.value = "";
      list.querySelector(".ai-empty")?.remove();
      await goOutside("ai_web", { query: question }, question);
      return;
    }
    if (helper?.outside) {
      await call("ai_run", { mate, words: question, ...(place ? { place: { kind: place.kind, id: String(place.id) } } : {}) });
      words.value = "";
      list.append(el("div", { class: "ai-turn" }, el("div", { class: "ai-question" }, question),
        note(`Поручение ждёт: ${helper.name} возьмёт его, когда заработает. Ответ придёт ${place ? "в обсуждение здесь"
          : "во входящие"}.`)));
      return;
    }
    const asked = { question, ...(talk ? { talk } : {}),
      ...(place ? { place: { kind: place.kind, id: String(place.id), ...(place.picked ? { picked: place.picked } : {}) } } : {}),
        ...(mate ? { mate } : {}),
      ...(attached.length ? { attach: attached.map(({ kind, id }) => ({ kind, id: String(id) })) } : {}),
        ...(files.length ? { files } : {}),
      ...(pictures.length ? { pictures: pictures.map(({ type, data }) => ({ type, data })) } : {}),
        ...(skill ? { skills: [skill.id] } : {}), ...(model ? { model } : {}), ...(isPlan ? { plan: true } : {}),
          ...(scope ? { scope: scope[0] } : {}), ...more };
    sendButton.disabled = true;
    try {
      const answer = await call("ai_say", asked);
      talk = answer.talk;
      panel.remember(talk);
      list.querySelector(".ai-empty")?.remove();
      words.value = "";
      // The page and the picked piece stay with the talk; what was brought for one question goes with it.
      [attached, files, pictures].forEach(things => (things.length = 0));
      skill = null;
      isPlan = false;
      place = place ? { ...place, picked: "" } : null;
      drawChips();
      grow();
      follow(answer.id, question, answer.awake);
    } finally {
      sendButton.disabled = false;
    }
  }

  function follow(id, question, isAwake) {
    const status = el("span", {}, isAwake ? "Думаю…" : "Компьютер студии сейчас спит. Вопрос подождёт, страницу можно закрыть");
    const controller = new AbortController();
    const wait = el("div", { class: "ai-waiting" }, el("i", { class: isAwake ? "ai-dots" : "", "aria-hidden": "true" }),
      status, press("Стоп", guard(async () => {
      await call("assist_stop", { id });
      controller.abort();
    })));
    const box = el("div", { class: "ai-turn" }, el("div", { class: "ai-question" }, question || "Умение"), wait);
    list.append(box);
    box.scrollIntoView({ block: "end" });
    stop = controller;
    panel.wait(id, { signal: controller.signal, onWait: seconds => isAwake && seconds > 8 && (status.textContent = `Думаю… ${seconds} с`) })
      .then(turn => {
      box.replaceWith(drawTurn(turn, true));
      isAwake || banner?.remove();
      share.hidden && drawAbout({ title: turn.answer?.title || turn.question.slice(0, 80) || "Разговор" });
      list.lastElementChild.scrollIntoView({ block: "nearest" });
    }).catch(error => wait.replaceChildren(el("span", {}, error.message))).finally(() => (stop = null));
  }

  // ---------------------------------------------------------------- the answer
  function drawTurn(turn, isFresh = false) {
    const box = el("article", { class: "ai-turn", "data-turn": turn.id });
    const { answer } = turn;
    box.append(el("div", { class: "ai-question" }, turn.question || "Умение"));
    if (turn.status !== "done") {
      const isWaiting = turn.status === "waiting" || turn.status === "working";
      box.append(el("p", { class: "ai-note" }, isWaiting ? "Ответ ещё не готов" : turn.problem || "Вопрос снят"),
        ...(isWaiting ? [] : [press("Спросить снова", guard(() => send(turn.question)))]));
      return box;
    }
    const openLink = link => panel.openPlace(link);
    const shown = el("div", { class: "ai-answer" });
    box.append(shown);
    if (turn.kind === "picture") {
      drawPicture(shown, turn);
      return box;
    }
    answer.answer && shown.append(showText(answer.answer, { sources: turn.sources, openLink }));
    if (turn.kind === "web" || turn.kind === "page") {
      shown.prepend(el("p", { class: "ai-note" }, "Из интернета. Это слова чужих сайтов"));
      shown.append(...answer.links.slice(0, 12).map(link => el("div", { class: "ai-link-row" },
        el("button", { type: "button", class: "ai-link", title: link.link, onclick: () => openLink(link.link) }, link.title),
        press("Прочитать", guard(() => goOutside("ai_web_page", { address: link.link }, link.title)),
          { title: "Мурка прочитает эту страницу" }))));
    } else if (turn.sources.length) {
      shown.append(el("div", { class: "ai-sources" },
        ...turn.sources.map((source, index) => chip(`${index + 1}. ${source.title}`, () => openLink(source.link),
          { title: source.link }))));
    }
    answer.plan?.length && shown.append(el("ol", { class: "ai-plan" }, ...answer.plan.map(step => el("li", {}, step))),
      press("Делай по плану", guard(() => send("Делай по плану")), { class: "ai-button is-main" }));
    answer.proposals?.length && shown.append(offers(turn, isFresh));
    answer.file && shown.append(row(icon("file"), el("span", { class: "ai-cut" }, answer.file.name),
      press("Скачать", () => save(answer.file.name, answer.file.text))));
    answer.picture && state.parts.pictures && shown.append(offerPicture(answer.picture));
    (answer.open || []).filter(() => state.parts.web).forEach(address => shown.append(offerSite(address)));
    (answer.search || []).filter(() => state.parts.web).forEach(query => shown.append(offerSearch(query)));
    (answer.remember || []).forEach(text => shown.append(el("div", { class: "ai-row" }, el("span", { class: "ai-grow" },
      `Запомнить: ${text}`), press("Да", guard(async event => {
      await call("ai_memory_set", { text, ...(mate ? { mate } : {}) });
      event.target.closest(".ai-row").replaceChildren("Запомнил");
    })))));
    const wishes = [...answer.questions || [], ...answer.next || []];
    wishes.length && shown.append(el("div", { class: "ai-sources" },
      ...wishes.map(text => chip(text, guard(() => send(text)), { class: "ai-chip is-next" }))));
    shown.append(foot(turn));
    return box;
  }

  // What an answer can be taken away as. A service that writes Word or PDF adds its own ways (options.papers).
  function filesOf(turn) {
    const { answer } = turn.answer;
    const name = (turn.question.split("\n")[0].replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60)) || "Ответ";
    const table = tablesOf(answer);
    return [["Текст", () => save(`${name}.md`, answer)], table
      && ["Таблица для Excel", () => save(`${name}.csv`, table, "text/csv;charset=utf-8")],
      ...Object.entries(panel.papers || {}).map(([label, make]) => [label, guard(() => make(name, answer))])];
  }

  function foot(turn) {
    const line = el("div", { class: "ai-foot" });
    const good = tool("good", "Помогло", guard(() => rate(true)), { "aria-pressed": String(turn.rating?.good === true) });
    const bad = tool("bad", "Не помогло", guard(() => rate(false)), { "aria-pressed": String(turn.rating?.good === false) });
    async function rate(isGood, reason = "") {
      await call("ai_rate", { id: turn.id, good: isGood, ...(reason ? { reason } : {}) });
      good.setAttribute("aria-pressed", String(isGood));
      bad.setAttribute("aria-pressed", String(!isGood));
      line.nextElementSibling?.remove();
      if (!isGood && !reason) {
        line.after(el("div", { class: "ai-sources" }, ...REASONS.map(why => chip(why, guard(() => rate(false, why))))));
      }
    }
    const read = turn.reads.filter(entry => entry.ok).length;
    line.append(...[tool("copy", "Скопировать ответ", guard(async () => {
      await navigator.clipboard.writeText(turn.answer.answer);
      panel.setTitle("Скопировано");
      setTimeout(() => panel.setTitle(helper?.name || state.name), 1500);
    })), panel.insert && tool("insert", "Вставить сюда", guard(async () => {
      await panel.insert(turn.answer.answer) || panel.problem("Поставь курсор туда, куда вставить");
    })), tool("load", "Скачать", event => menu(event.currentTarget, filesOf(turn))),
    panel.keepAnswer && tool("page", "Сохранить страницей",
      guard(() => panel.keepAnswer(turn.answer.title || turn.question, turn.answer.answer, turn.sources))),
    tool("again", "Ответить ещё раз", guard(() => send(turn.question))), good, bad, el("span", { class: "ai-grow" }),
    read ? el("button", { type: "button", class: "ai-link ai-small", onclick: event => {
      const open = line.parentElement.querySelector(".ai-reads");
      open ? open.remove() : event.target.closest(".ai-foot").after(el("ul", { class: "ai-reads" },
        ...turn.reads.map(entry => el("li", {}, `${entry.ok ? "" : "не вышло: "}${entry.operation} ${entry.arguments === "{}" ? ""
          : entry.arguments}`))));
    } }, `прочитал: ${read}`) : null].filter(Boolean));
    return line;
  }

  // The person chose not to be asked about what the owner has let go: exactly those changes are made at once, with the same way back. What
  // deletes, opens
  // or sends is always asked about, and so is every change whose operation is not in the owner's list.
  const isFree = proposal => state.ask === "free" && !proposal.careful && (state.free || []).includes(proposal.operation);

  // ---------------------------------------------------------------- changes
  function offers(turn, isFresh = false) {
    const box = el("section", { class: "ai-card", "aria-label": "Предложенные изменения" });
    const done = new Map(turn.done.map(entry => [entry.index, entry]));
    const isEach = state.ask === "always";
    const ticks = turn.answer.proposals.map((proposal, index) => {
      const old = done.get(index);
      const mark = tick("", !old && !isEach && !proposal.careful && (!isFresh || state.ask !== "free" || isFree(proposal)), () => count(),
        { disabled: !!old, "aria-label": proposal.title });
      const values = Object.entries(proposal.arguments).filter(([, value]) => value !== "" && value !== null);
      const say = value => (typeof value === "string" ? panel.sayValue?.(value) || value : Array.isArray(value) && value.every(entry => typeof entry !== "object")
        ? value.join(", ") : typeof value === "boolean" ? value ? "да" : "нет" : panel.sayValue?.(value) || JSON.stringify(value));
      const line = el("li", { class: old ? "is-done" : "" },
        mark, el("div", { class: "ai-grow" }, el("b", {}, panel.describe?.(proposal) || proposal.title
          || proposal.operation.replace(/^mcp:\d+\./, "Чужая программа: ")),
        proposal.why && el("small", {}, proposal.why), proposal.careful && el("small", { class: "ai-careful" }, "проверь внимательно"),
        el("dl", {}, ...values.flatMap(([name, value]) => [el("dt", {}, panel.labels?.[name] || proposal.labels?.[name] || name),
          el("dd", { title: say(value) }, say(value).startsWith("$") ? "новое из этого списка" : say(value).slice(0, 400))])),
        el("div", { class: "ai-result" }, old ? old.ok ? "сделано" : old.problem : "")));
      return { mark, line, proposal, index };
    });
    const button = press("", guard(() => apply()), { class: "ai-button is-main" });
    const all = press("Отменить всё", guard(() => undo()), { hidden: !turn.done.some(entry => entry.ok) || !!turn.undone });
    const count = () => {
      const number = ticks.filter(entry => entry.mark.box.checked && !entry.mark.box.disabled).length;
      button.textContent = number ? `Сделать: ${number}` : "Отметь, что сделать";
      button.disabled = !number;
      button.hidden = ticks.every(entry => entry.mark.box.disabled);
    };

    async function apply() {
      button.disabled = true;
      const results = [];
      const undoSteps = [];
      const answers = new Map();
      for (const { mark, line, proposal, index } of ticks.filter(entry => entry.mark.box.checked && !entry.mark.box.disabled)) {
        const result = line.querySelector(".ai-result");
        result.textContent = "делаю…";
        try {
          const wanted = Object.fromEntries(Object.entries(proposal.arguments).map(([name, value]) => [name, resolve(value, answers)]));
          const isOuter = proposal.operation.startsWith("mcp:");
          const recipe = isOuter ? null : await panel.back?.[proposal.operation]?.(wanted, call);
          const answer = isOuter ? await call("ai_server_call", { name: proposal.operation.slice(4), arguments: wanted })
            : await call(proposal.operation, wanted);
          answers.set(index + 1, answer);
          const steps = recipe?.(answer) || [];
          undoSteps.unshift(...steps);
          const link = panel.linkOf?.(proposal.operation, wanted, answer) || "";
          results.push({ index, ok: true, link, things: (panel.thingsOf?.(proposal.operation, wanted, answer) || []).map(String) });
          result.replaceChildren(link ? el("button", { type: "button", class: "ai-link", onclick: () => panel.openPlace(link) },
            "сделано, открыть") : `сделано${steps.length ? "" : ", само не отменяется"}`);
          line.classList.add("is-done");
          mark.box.disabled = true;
        } catch (error) {
          results.push({ index, ok: false, problem: error.message });
          result.textContent = `не вышло: ${error.message}`;
        }
      }
      await call("ai_done", { id: turn.id, done: results, undo: undoSteps });
      all.hidden = !undoSteps.length;
      count();
      panel.onDone?.();
    }

    async function undo() {
      all.disabled = true;
      const { undo: steps } = await call("ai_undo", { id: turn.id });
      let failed = 0;
      for (const step of steps) {
        await call(step.operation, step.arguments).catch(() => (failed += 1));
      }
      await call("ai_undo", { id: turn.id, done: true });
      all.replaceWith(note(failed ? `Возвращено не всё: ${failed} не вышло, остальное на месте` : "Всё возвращено"));
      ticks.forEach(({ line }) => (line.querySelector(".ai-result").textContent = ""));
      panel.onDone?.();
    }
    count();
    if (isFresh && ticks.some(entry => isFree(entry.proposal))) {
      guard(async () => {
        await apply();
        ticks.filter(entry => !entry.mark.box.disabled && !entry.proposal.careful).forEach(entry => (entry.mark.box.checked = true));
        count();
      })();
    }
    box.append(el("ul", { class: "ai-offers" }, ...ticks.map(entry => entry.line)), row(button, all));
    return box;
  }

  // ---------------------------------------------------------------- pictures and the internet
  function offerPicture(about) {
    const wish = lines(about, { "aria-label": "Что нарисовать" });
    const style = choice([["", "вид: любой"], ["рисунок", "рисунок"], ["фото", "фото"], ["значок", "значок"], ["плоский", "плоский"],
      ["схема", "схема"]], "");
    return el("section", { class: "ai-card" }, wish, row(style,
      press("Нарисовать", guard(() => draw({ words: wish.value, ...(style.value ? { style: style.value } : {}) })))));
  }
  async function draw(wish) {
    const { id } = await call("ai_draw", { ...wish, ...(place ? { place: { kind: place.kind, id: String(place.id) } } : {}) });
    follow(id, `Нарисуй: ${wish.words}`, true);
  }
  function drawPicture(box, turn) {
    const wish = el("input", { type: "text", placeholder: "Что поменять", "aria-label": "Что поменять в картинке" });
    const frame = el("div", { class: "ai-picture" }, note("Открываю…"));
    box.append(frame, el("p", { class: "ai-note" }, turn.answer.mark), el("div", { class: "ai-foot" }, el("span", { class: "ai-grow" }),
      press("Скачать", guard(async () => {
      const file = await call("ai_file", { id: turn.answer.file });
      save(file.name, new Blob([bytesOf(file.data)], { type: file.type }));
    })), panel.takePicture && press("Поставить сюда",
      guard(async () => panel.takePicture(await call("ai_file", { id: turn.answer.file }))))),
        row(wish, press("Изменить", guard(() => wish.value.trim() && draw({ words: wish.value.trim(), from: turn.answer.file })))));
    guard(async () => {
      const file = await call("ai_file", { id: turn.answer.file });
      frame.replaceChildren(el("img", { src: URL.createObjectURL(new Blob([bytesOf(file.data)], { type: file.type })), alt: file.words }));
    })();
  }
  function offerSearch(query) {
    const exact = el("input", { type: "text", value: query, maxLength: 200, "aria-label": "Слова для поиска" });
    return el("section", { class: "ai-card" }, note("В интернет уйдут ровно эти слова, больше ничего:"),
      row(exact, press("Искать", guard(() => goOutside("ai_web", { query: exact.value }, exact.value)))));
  }
  // The next step of the assistant in the internet: one page, its whole address, one press. Nobody presses: it goes nowhere.
  function offerSite(address) {
    const card = el("section", { class: "ai-card" }, note("Мурка просит прочитать эту страницу:"), el("code", { class: "ai-address" },
      address),
      row(press("Прочитать", guard(async () => {
        await goOutside("ai_web_page", { address }, address);
        card.remove();
      })), press("Посмотреть самому", () => panel.openPlace(address)), press("Не надо", () => card.remove())));
    return card;
  }
  async function goOutside(operation, wish, about) {
    const { id, talk: made } = await call(operation, { ...(talk ? { talk } : {}), ...wish });
    talk ||= made;
    panel.remember(talk);
    follow(id, `В интернете: ${about}`, true);
  }

  // ---------------------------------------------------------------- the first look
  function empty() {
    const kind = place?.kind || "";
    const ready = (helper ? helper.starters.map(question => ({ title: question, question }))
      : state.prompts.filter(prompt => !prompt.places || prompt.places.includes(kind))).slice(0, 7);
    const box = el("div", { class: "ai-empty" }, el("p", { class: "ai-hello" }, helper ? helper.role || `Я ${helper.name}` : "Чем помочь?"),
      el("div", { class: "ai-ready" }, ...ready.map(prompt => press(prompt.title, guard(() => {
      if (prompt.fill) {
        words.value = prompt.question;
        words.focus();
        words.setSelectionRange(words.value.length, words.value.length);
        grow();
        return null;
      }
      return send(prompt.question);
    })))));
    if (!helper && kind && state.parts.mates) {
      call("ai_mates", { place: `${kind}:${place.id}` }).then(({ mates }) => mates.length
        && box.append(el("div", { class: "ai-sources" },
          ...mates.map(entry => chip(`${entry.look} ${entry.name}`, () => panel.show("talk", { mate: entry.id }))))), () => {});
    }
    return box;
  }
  function limits() {
    if (state.closed) {
      return el("div", { class: "ai-banner" }, state.closed);
    }
    if (state.spent >= state.limit) {
      return el("div", { class: "ai-banner" }, "Твой запас для Мурки на месяц кончился. ", press("Попросить больше", guard(async event => {
        await call("ai_more", {});
        event.target.replaceWith("Владелец увидит просьбу");
      })));
    }
    if (!state.awake) {
      return el("div", { class: "ai-banner" }, "Компьютер студии сейчас спит. Спросить можно, ответ придёт, когда он проснётся.");
    }
    return state.spent > state.limit * 0.8 ? el("div", { class: "ai-banner" },
      `Осталось ${money(state.limit - state.spent)} из ${money(state.limit)} на месяц`) : null;
  }

  list.append(...(known?.turns.length ? known.turns.map(drawTurn) : [empty()]));
  drawChips();
  const banner = limits();
  const share = el("div", { class: "ai-about", hidden: true });
  function drawAbout({ title, pinned }) {
    share.hidden = false;
    share.replaceChildren(el("span", { class: "ai-cut" }, title), tool("pin", "Закрепить разговор", guard(async event => {
      const button = event.currentTarget;
      const isPinned = button.getAttribute("aria-pressed") !== "true";
      await call("ai_talk_set", { id: talk, pinned: isPinned });
      button.setAttribute("aria-pressed", String(isPinned));
    }), { "aria-pressed": String(!!pinned) }), tool("share", "Поделиться разговором", guard(() => shareTalk())),
    tool("more", "Что сделать из разговора", event => menu(event.currentTarget, [
      state.parts.mates && state.may_make && ["Сделать из него помощника", guard(() => send("Сделай из этого разговора помощника: предложи "
        + "ai_mate_save с именем, ролью, заданием по шагам и двумя-тремя просьбами для начала."))],
      ["Сделать из него умение",
        guard(() => send("Сделай из этого разговора умение: предложи ai_skill_save с названием, словами, когда его "
        + "применять, и текстом по шагам."))]])));
  }
  known && drawAbout(known.talk);
  async function shareTalk() {
    const { shared } = await call("ai_talk_share", { id: talk, on: true });
    const link = panel.sharedLink?.(shared) || shared;
    await navigator.clipboard?.writeText(link).catch(() => {});
    share.after(el("div", { class: "ai-card" }, note("Ссылка скопирована. По ней вся студия читает разговор, каким он был сейчас."),
      row(el("input", { type: "text", value: link, readOnly: true, "aria-label": "Ссылка на разговор" }),
      press("Закрыть доступ", guard(async event => {
        await call("ai_talk_share", { id: talk, on: false });
        event.target.closest(".ai-card").remove();
      })))));
  }
  known?.turns.filter(turn => turn.status === "waiting" || turn.status === "working").forEach(turn => {
    panel.wait(turn.id).then(next => list.querySelector(`[data-turn="${turn.id}"]`)?.replaceWith(drawTurn(next))).catch(() => {});
  });

  return { title: helper?.name || "", look: helper?.look, node: [banner, share, list, state.closed ? null : composer].filter(Boolean),
    given: () => ({ talk, mate, place }),
    shown() {
      const last = list.lastElementChild;
      known?.turns.length && last?.scrollIntoView({ block: "end" });
      state.closed || matchMedia("(pointer: coarse)").matches || words.focus();
      grow();
      given.send && guard(() => send())();
    },
    leave() {
      const left = voice;
      voice = null;
      left?.recording.stop().then(() => call("ai_sound_remove", { id: left.id, what: "all" })).catch(() => {});
    } };
}

// A dictated phrase: the words come from the studio PC in a few seconds.
export function heardWords(panel, id) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const look = async () => {
      const { sound } = await panel.call("ai_sound", { id }).catch(() => ({ sound: { state: "" } }));
      if (sound.state === "done" || sound.state === "failed") {
        clearInterval(timer);
        leave();
        sound.state === "done" ? resolve(sound.lines.map(line => line.text).join(" "))
          : reject(new Error(sound.problem || "Не вышло разобрать слова"));
      } else if (Date.now() - started > 300000) {
        clearInterval(timer);
        leave();
        reject(new Error("Компьютер студии не ответил. Запись сохранена во «Встречах и записях»"));
      }
    };
    const leave = panel.onSound(message => message.sound === id && look());
    const timer = setInterval(look, 3000);
  });
}

function resolve(value, answers) {
  const [, number, name] = typeof value === "string" ? value.match(/^\$(\d+)\.(\w+)$/) || [] : [];
  if (!number) {
    return value;
  }
  const answer = answers.get(Number(number));
  const found = answer?.[name] ?? Object.values(answer || {}).find(entry => entry && typeof entry === "object" && name in entry)?.[name];
  if (found === undefined) {
    throw new Error("нужное для этого не сделано");
  }
  return found;
}
