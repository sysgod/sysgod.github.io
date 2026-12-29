// A sample app of the boards: every part of the SDK once. Copy the folder and change it.
(async () => {
  const { boards } = window;
  const byId = id => document.getElementById(id);
  const COLORS = { yellow: "жёлтых", green: "зелёных", blue: "синих", red: "красных", orange: "оранжевых", violet: "фиолетовых",
    pink: "розовых",
    teal: "бирюзовых", gray: "серых" };
  const NOTE_COLORS = { "Хорошо": "yellow", "Идея": "green", "Вопрос": "blue" };
  let shown = -1;
  await boards.ready;

  const countOf = notes => {
    const counts = {};
    notes.forEach(({ color = "yellow" }) => {
      counts[color] = (counts[color] || 0) + 1;
    });
    return Object.entries(counts).sort(([, first], [, second]) => second - first);
  };
  const showCounts = async () => {
    const counts = countOf(await boards.items.list({ type: "sticky" }));
    byId("counts").replaceChildren(...(counts.length ? counts : [["", 0]]).map(([color,
      count]) => Object.assign(document.createElement("li"),
      { textContent: color ? `${COLORS[color] || color}: ${count}` : "пока ни одного" })));
    return counts;
  };
  const showKept = async () => {
    const times = await boards.storage.get("times") || 0;
    byId("kept").textContent = times ? `Итог ставили раз: ${times}` : "";
  };
  const guarded = run => async () => {
    try {
      await run();
    } catch (error) {
      boards.notify(error.message, { bad: true });
    }
  };

  byId("card").addEventListener("click", guarded(async () => {
    const counts = await showCounts();
    await boards.cards.put({ ref: "total", title: "Итог по стикерам", state: "готово", color: "violet",
      about: "Обновляется кнопкой в приложении",
      fields: Object.fromEntries(counts.map(([color, count]) => [COLORS[color] || color, count])) });
    await boards.storage.set("times", (await boards.storage.get("times") || 0) + 1);
    await showKept();
    boards.notify("Карточка с итогом на доске");
  }));
  for (const note of document.querySelectorAll(".note")) {
    boards.draggable(note, () => ({ type: "sticky", text: note.textContent, color: NOTE_COLORS[note.textContent] }));
  }

  byId("start").addEventListener("click", guarded(async () => {
    await boards.session.start("разбираем стикеры");
    byId("session").textContent = "Вы ведёте разбор.";
  }));
  byId("next").addEventListener("click", guarded(async () => {
    const notes = await boards.items.list({ type: "sticky" });
    if (notes.length) {
      shown = (shown + 1) % notes.length;
      await boards.view.show(notes[shown].id);
      await boards.session.send({ note: notes[shown].text });
    }
  }));
  byId("end").addEventListener("click", guarded(async () => {
    await boards.session.end();
    byId("session").textContent = "Разбор закончен.";
  }));

  boards.on("change", showCounts);
  boards.on("storage", showKept);
  boards.on("action", ({ items }) => boards.notify(countOf(items).map(([color,
    count]) => `${COLORS[color] || color}: ${count}`).join(", ")));
  boards.on("card", ({ ref }) => boards.notify(`Карточка ${ref}`));
  boards.on("enter", ({ name }) => {
    byId("session").textContent = `${name} теперь на доске.`;
  });
  boards.on("session", ({ state, leader, name }) => {
    byId("session").textContent = { joined: `Разбор ведёт ${leader}.`, ended: "Разбор закончен.", entered: `${name} с вами.` }[state];
  });
  boards.on("message", ({ from, data }) => {
    byId("session").textContent = `${from} показывает: ${data.note}`;
  });
  await showCounts();
  await showKept();
})();
