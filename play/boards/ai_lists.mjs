// Talks, memory, skills of the assistant. Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
import { choice, el, field, icon, input, lines, menu, note, press, row, save, tick, tool, when } from "./ai_kit.mjs";
import { showText } from "./ai_text.mjs";

const sure = (panel, words, yes, work) => {
  const box = el("div", { class: "ai-card ai-ask", role: "alertdialog", "aria-label": words }, el("p", {}, words), row(press(yes, () => {
    box.remove();
    panel.guard(work)();
  }, { class: "ai-button is-main" }), press("Нет", () => box.remove())));
  panel.node.append(box);
  box.querySelector("button").focus();
};
export { sure };

export async function talksScreen(panel) {
  const { call, guard } = panel;
  const list = el("div", { class: "ai-list" });
  let turn = 0;
  async function draw(query = "") {
    const mine = ++turn;
    const { talks } = await call("ai_talks", query ? { query } : {});
    if (mine !== turn) {
      return;
    }
    list.replaceChildren(...(talks.length ? talks.map(talk => el("div", { class: "ai-item" },
      el("button", { type: "button", class: "ai-open", onclick: () => panel.show("talk", { talk: talk.id, place: null }) },
      talk.pinned ? icon("pin") : null, el("b", { class: "ai-cut" }, talk.title), el("small", {}, talk.piece || when(talk.changed))),
        tool("more", `Действия: ${talk.title}`, event => menu(event.currentTarget, [
      ["Назвать", () => rename(talk)],
      [talk.pinned ? "Открепить" : "Закрепить",
        guard(async () => (await call("ai_talk_set", { id: talk.id, pinned: !talk.pinned }), draw(search.value.trim())))],
      ["Удалить", () => sure(panel, `Удалить разговор «${talk.title}»? Вернуть его нельзя.`,
        "Удалить", async () => (await call("ai_talk_remove", { id: talk.id }), draw(search.value.trim())))],
    ])))) : [note(query ? "Ничего не нашлось" : "Разговоров пока нет")]));
  }
  function rename(talk) {
    const name = input(talk.title, { "aria-label": "Название разговора", maxLength: 80 });
    const box = el("form", { class: "ai-card", onsubmit: guard(async event => {
      event.preventDefault();
      await call("ai_talk_set", { id: talk.id, title: name.value });
      box.remove();
      draw(search.value.trim());
    }) }, row(name, press("Сохранить", null, { type: "submit" })));
    list.before(box);
    name.focus();
  }
  const search = el("input", { type: "search", placeholder: "Найти в разговорах", "aria-label": "Найти в разговорах",
    oninput: guard(() => draw(search.value.trim())) });
  await draw();
  return { title: "Разговоры", node: [search, list], shown: () => search.focus() };
}

export async function sharedScreen(panel, { id }) {
  const shared = await panel.call("ai_shared", { id });
  return { title: shared.title, node: [note(`Разговор, которым поделились ${when(shared.created)}. Только для чтения.`),
    el("div", { class: "ai-turns" }, ...shared.turns.map(turn => el("article", { class: "ai-turn" },
    el("div", { class: "ai-question" }, turn.question), el("div", { class: "ai-answer" },
      showText(turn.answer.answer, { sources: turn.sources, openLink: panel.openPlace })))))] };
}

export async function memoryScreen(panel, { mate = 0, name = "" }) {
  const { call, guard, state } = panel;
  const { mine } = state;
  const memory = await call("ai_memory", mate ? { mate } : {});
  const list = el("div", { class: "ai-list" });
  const text = input("", { placeholder: "Например: пиши мне коротко, без вступлений", "aria-label": "Что запомнить" });
  const line = (entry, isCommon) => {
    const words = lines(entry.text, { rows: 1, "aria-label": "Строка памяти", onchange: guard(async () => {
      await call("ai_memory_set", { id: entry.id, text: words.value, ...(isCommon ? { common: true, mate } : {}) });
      words.value.trim() || item.remove();
    }) });
    const item = el("div", { class: "ai-item" }, words, tool("trash", "Забыть это", guard(async () => {
      await call("ai_memory_set", { id: entry.id, text: "", ...(isCommon ? { common: true, mate } : {}) });
      item.remove();
    })));
    return item;
  };
  const draw = () => list.replaceChildren(...memory.common.map(entry => line(entry, true)),
    ...memory.memory.map(entry => line(entry, false)), ...(memory.common.length + memory.memory.length ? [] : [note("Пока ничего")]));
  const add = el("form", { class: "ai-row", onsubmit: guard(async event => {
    event.preventDefault();
    if (text.value.trim()) {
      const { id } = await call("ai_memory_set", { text: text.value, ...(mate ? { mate, common: true } : {}) });
      memory[mate ? "common" : "memory"].unshift({ id, text: text.value.trim() });
      text.value = "";
      draw();
    }
  }) }, text, press("Запомнить", null, { type: "submit" }));
  draw();
  if (mate) {
    return { title: `Память: ${name}`, node: [note("Это помощник помнит для всех, кто его спрашивает."), add, list] };
  }
  const change = guard(async given => {
    Object.assign(mine, (await call("ai_me", given)).mine);
    await panel.refresh();
  });
  const wishes = el("div", { class: "ai-form" }, field("Как отвечать", choice([["", "как обычно"], ...Object.entries(state.tones)],
    mine.tone, tone => change({ tone }))),
    field("Длина", choice([["", "как обычно"], ...Object.entries(state.lengths)], mine.length, length => change({ length }))),
    field("Язык ответа", input(mine.language, { placeholder: "русский", onchange: event => change({ language: event.target.value }) })),
    field("Модель", choice([["auto", "сама"], ...state.models.map(model => [model.id, `${model.name}: ${model.words}`])],
      mine.model, model => change({ model }))),
    field("Как её звать", input(mine.name, { placeholder: "Мурка", maxLength: 40,
      onchange: event => change({ name: event.target.value }) })),
    field("Значок", input(mine.look, { placeholder: "🐱", maxLength: 4, onchange: event => change({ look: event.target.value }) })),
    field("Спрашивать меня", choice([["", "как решил владелец"], ...Object.entries(state.asks)], mine.ask, ask => change({ ask }))),
    state.things.some(thing => thing.kind === "page") && field("Мои правила", input(mine.page, { placeholder: "адрес страницы с правилами",
      onchange: event => change({ page: event.target.value.trim() }) }), "Мурка читает эту страницу перед ответом"),
    tick("Владелец может читать мои отмеченные ответы, чтобы улучшить Мурку", mine.improve, improve => change({ improve })));
  return { title: "Память и пожелания", node: [wishes, el("h3", {}, "Что помнит обо мне"), tick("Помнить обо мне",
    mine.memory, isOn => change({ memory: isOn })), add, list,
    press("Стереть всё", () => sure(panel, "Стереть всё, что Мурка помнит о тебе?", "Стереть", async () => {
      await call("ai_memory_clear", {});
      memory.memory = [];
      draw();
    }))] };
}

export async function skillsScreen(panel) {
  const { call, guard } = panel;
  const list = el("div", { class: "ai-list" });
  const isMine = skill => skill.person === panel.person || panel.state.is_owner;
  async function draw() {
    const { skills, ready } = await call("ai_skills", {});
    const own = new Set(skills.map(skill => skill.name));
    list.replaceChildren(...skills.map(skill => el("div", { class: "ai-item" }, el("button", { type: "button", class: "ai-open",
      onclick: () => panel.show("talk", { skill }) }, el("b", { class: "ai-cut" }, skill.name),
      el("small", {}, [skill.words, skill.shared ? "общее" : "", skill.runs ? `запусков: ${skill.runs}` : ""].filter(Boolean).join(" · "))),
        tool("more", `Действия: ${skill.name}`, event => menu(event.currentTarget, [
      ["Запустить", () => panel.show("talk", { skill, send: true })],
      isMine(skill) && ["Изменить", guard(() => edit(skill.id))],
      skill.shared && skill.person !== panel.person && [skill.on ? "Не предлагать мне" : "Пусть берёт его сам",
        guard(async () => (await call("ai_skill_use", { id: skill.id, on: !skill.on }), draw()))],
      isMine(skill) && [skill.shared ? "Сделать личным" : "Открыть студии",
        guard(async () => (await call("ai_skill_save", { id: skill.id, shared: !skill.shared }), draw()))],
      ["Скачать SKILL.md", guard(async () => save("SKILL.md", (await call("ai_skill", { id: skill.id, file: true })).markdown,
        "text/markdown;charset=utf-8"))],
      isMine(skill) && ["Убрать", guard(async () => {
        await call("ai_skill_remove", { id: skill.id });
        await draw();
        list.before(el("div", { class: "ai-banner" }, `Умение «${skill.name}» убрано. `, press("Вернуть", guard(async back => {
          await call("ai_skill_remove", { id: skill.id, restore: true });
          back.target.closest(".ai-banner").remove();
          draw();
        }))));
      })],
    ])))), ...ready.filter(skill => !own.has(skill.name)).map(skill => el("div", { class: "ai-item is-ready" },
      el("div", { class: "ai-open" }, el("b", {}, skill.name), el("small", {}, skill.words)),
      press("Взять", guard(async () => (await call("ai_skill_save", skill), draw()))))));
  }
  const fileInput = el("input", { type: "file", accept: ".md,text/markdown,text/plain", hidden: true, onchange: guard(async () => {
    const [file] = fileInput.files;
    if (file) {
      await call("ai_skill_save", { markdown: await file.text() });
      fileInput.value = "";
      await draw();
    }
  }) });
  async function edit(id = 0) {
    const skill = id ? (await call("ai_skill", { id })).skill : { name: "", words: "", text: "" };
    const name = input(skill.name, { maxLength: 80, required: true });
    const words = input(skill.words, { maxLength: 300, placeholder: "когда просят отчёт за неделю" });
    const text = lines(skill.text, { rows: 9, placeholder: "Что сделать по шагам и каким должен быть ответ" });
    const page = input(skill.page, { placeholder: "или адрес страницы с текстом" });
    const box = el("form", { class: "ai-card ai-form", onsubmit: guard(async event => {
      event.preventDefault();
      await call("ai_skill_save", { ...(id ? { id } : {}), name: name.value, words: words.value,
        ...(page.value.trim() ? {} : { text: text.value }), page: page.value.trim() });
      box.remove();
      draw();
    }) }, field("Название", name), field("Когда применять", words), field("Что делать",
      text), panel.state.things.some(thing => thing.kind === "page") && field("Страница", page),
    row(press("Сохранить", null, { type: "submit", class: "ai-button is-main" }), press("Не менять", () => box.remove())));
    list.before(box);
    name.focus();
  }
  await draw();
  return { title: "Умения", node: [note("Рецепт словами: Мурка возьмёт его сама, когда просьба подходит."),
    row(press("Новое умение", guard(() => edit())), press("Из файла SKILL.md", () => fileInput.click())), fileInput, list] };
}
