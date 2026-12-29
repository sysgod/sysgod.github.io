// A call out of a record, a project or a meeting: faces, microphone, camera, screen, and a recording everybody agreed to. Browser to
// browser; the live
// room only introduces people (call.mjs). The server's part: Tools/Tracker/core/ai_calls.mjs.
import { html, icon, raw, toast } from "tracker/base";
import { api, canEdit, state, token } from "tracker/api";
import { ask } from "tracker/dialogs";

let current = null;
export const callButton = (kind, id, where = "act") => (canEdit() ? html`<button type="button" class="ghost" data-${raw(where)}="ai-call"
  data-kind="${kind}" data-id="${id}">${icon("comment", 16)} Позвонить</button>` : "");

function face({ name, stream }, isMine) {
  const box = document.createElement("figure");
  const video = Object.assign(document.createElement("video"), { autoplay: true, playsInline: true, muted: true });
  video.srcObject = stream || null;
  box.append(video);
  if (!isMine) {
    // The voice has a player of its own: a video without a picture waits for its first frame and stays silent.
    box.append(Object.assign(document.createElement("audio"), { autoplay: true, srcObject: stream || null }));
  }
  box.classList.toggle("is-dark", !stream?.getVideoTracks().some(track => track.enabled && !track.muted));
  box.append(Object.assign(document.createElement("figcaption"), { textContent: isMine ? "Ты" : name || "Гость" }));
  return box;
}

async function titleOf(kind, id) {
  return kind === "item" ? `${id} ${(await api("show", { code: id })).item.title}` : kind === "project"
    ? (await api("project", { key: id })).project.title : (await api("meeting", { id: Number(id) })).meeting.title;
}
const peopleNear = async (kind, id) => {
  if (kind === "meeting") {
    return (await api("meeting", { id: Number(id) })).meeting.people;
  }
  if (kind === "item") {
    const { item } = await api("show", { code: id });
    return [item.assignee, item.author, ...item.followers || []];
  }
  return [state.start.projects.find(project => project.key === id)?.owner];
};

export async function startCall(kind, id) {
  if (current) {
    toast("Ты уже в звонке");
    return;
  }
  const [title, { createCall }, { openRoom }] = await Promise.all([titleOf(kind, id), import("./call.mjs"), import("tracker/live")]);
  const box = document.createElement("section");
  box.className = "ai-call";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", `Звонок: ${title}`);
  box.innerHTML = html`<header><b class="grow">${title}</b><button type="button" class="ghost icon" data-call="fold"
    aria-label="Свернуть звонок" aria-expanded="true">${icon("menu")}</button></header>
    <div class="ai-faces"></div><p class="muted" role="status">Соединяю…</p><div class="actions"></div>`.text;
  document.body.append(box);
  document.body.classList.add("ai-calling");
  const [faces, status, bar] = [".ai-faces", "p", ".actions"].map(selector => box.querySelector(selector));
  let room = null;
  const call = createCall({ send: message => room?.send(message), me: () => room?.me() || "", onChange: draw, onProblem: text => {
    status.textContent = text;
  } });
  const leave = async () => {
    call.leave();
    room?.close();
    box.remove();
    document.body.classList.remove("ai-calling");
    current = null;
    const { panelNow } = await import("tracker/ai_panel");
    state.start.assistant?.is_open && delete (await panelNow()).meeting;
  };
  current = { leave, call };

  function draw(now) {
    faces.replaceChildren(face({ stream: now.mine }, true), ...now.people.map(person => face(person, false)));
    status.textContent = now.people.length ? `В звонке: ${now.people.length + 1}` : "Пока ты один. Позови людей: им придёт весть со входом";
    const toggle = (name, on, off) => html`<button type="button" class="ghost ${now[name] ? "on" : ""}" data-call="${name}"
      aria-pressed="${!!now[name]}">${now[name] ? on : off}</button>`;
    bar.innerHTML = html`${toggle("audio", "Микрофон включён", "Микрофон выключен")}${toggle("video", "Камера включена",
      "Камера")}${navigator.mediaDevices?.getDisplayMedia
      ? toggle("screen", "Экран виден", "Показать экран") : ""}<button type="button" class="ghost"
      data-call="ring">Позвать</button>${state.start.assistant?.parts.sounds
      ? html`<button type="button" class="ghost" data-call="record">Записать</button>` : ""}<button type="button" class="danger"
      data-call="leave">Выйти</button>`.text;
  }

  async function ring() {
    const near = (await peopleNear(kind, id)).filter(person => person && person !== state.start.me.person);
    const values = await ask({ title: "Позвать в звонок", button: "Позвать",
      fields: [{ name: "people", title: "Кого", type: "checks", value: near,
      options: state.start.people.filter(person => person.active && person.id !== state.start.me.person).map(person => [person.id,
        person.name]) }] });
    if (values?.people.length) {
      const answer = await api("call_ring", { kind, id: String(id), people: values.people });
      toast(`Позвали: ${answer.called.length}${answer.closed_for ? `. Не видят это место: ${answer.closed_for}` : ""}`);
    }
  }
  // The assistant records everybody's own microphone after their own «yes»: the window about it is the one of the panel.
  async function recordTalk() {
    const { openAssistant, panelNow } = await import("tracker/ai_panel");
    (await panelNow()).meeting = { stream: () => call.voice(), title, people: [] };
    await openAssistant({ screen: "meetings" });
  }
  const does = { audio: () => call.toggle("audio"), video: () => call.toggle("video"), screen: ({ isOn }) => call.shareScreen(!isOn),
    leave, ring, record: recordTalk,
    fold: ({ button }) => button.setAttribute("aria-expanded", String(!box.classList.toggle("is-folded"))) };
  box.addEventListener("click", async ({ target }) => {
    const button = target.closest("[data-call]");
    if (button) {
      try {
        await does[button.dataset.call]({ button, isOn: button.getAttribute("aria-pressed") === "true" });
      } catch (error) {
        status.textContent = error.message;
      }
    }
  });
  let isIn = false;
  async function enter() {
    if (isIn) {
      call.again();
      return;
    }
    isIn = true;
    const name = state.start.people.find(person => person.id === state.start.me.person)?.name || state.start.me.person;
    // Without a microphone one still comes in and hears the others: the call says so itself.
    await call.join({ video: false, name, listens: true });
  }
  draw({ people: [], mine: null });
  room = openRoom({ api: state.config.api || location.origin, token: () => token.get(), room: `call:${kind}:${id}`,
    onMessage: (message, from) => message.call && call.received(message.call, from),
    onPeople: people => call.present(people.map(person => person.connection)), onState(name) {
      if (name === "open") {
        enter();
      } else {
        status.textContent = "Комната звонка сейчас не отвечает, пробую ещё";
      }
    } });
}

// «#/call/item/T-12» from a notice: a press, not a call by itself, so nobody's microphone opens because of a link.
export const callPage = { title: "Звонок", load: async () => {
  const [, kind = "", id = ""] = location.hash.match(/^#\/call\/(item|project|meeting)\/([^/?]+)/) || [];
  const known = decodeURIComponent(id);
  return { kind, id: known, title: kind ? await titleOf(kind, known) : "" };
}, view: ({ kind, id, title }) => html`<div class="empty"><h2>${title || "Нет такого звонка"}</h2>${kind
  ? html`<p>Тебя зовут поговорить. Микрофон включится, когда войдёшь.</p>
  <button type="button" class="primary" data-act="ai-call" data-kind="${kind}" data-id="${id}">Войти в звонок</button>` : ""}</div>` };
export const isCalling = () => !!current;
// What really arrives from the others: sound and pictures as numbers that grow. «Connected» alone proves nothing.
export const measureCall = async () => current?.call.measure() || [];
