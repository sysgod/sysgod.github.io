// The line of the assistant at the lower edge of the board: words of a person right where they work. Nothing chosen: something new appears.
// Something chosen: it is changed in its place, or becomes the basis of something new. «/» at the beginning = skills.
import { shortText, TYPE_LABEL } from "./shared/objects.mjs";
import { MAKES, MODEL_NAMES } from "./shared/helper_words.mjs";
import { FORMATS } from "./shared/helper_formats.mjs";
import { call } from "./api.mjs";
import { element, iconButton, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { change, changeFor, formatMenu, make } from "./helper_make.mjs";
import { mayMake, oops, ownChoice, setOwnChoice, wordsOfRecording } from "./helper_work.mjs";
import { many } from "./page_parts.mjs";

const IDEAS = ["десять идей для события", "план выпуска по дням", "схема: как игрок проходит уровень", "сравни три способа обучения"];

export class HelperLine {
  constructor(screen) {
    this.screen = screen;
    this.format = "";
    this.voice = null;
    this.isOpen = false;
    this.node = element("div", { class: "helperline", "data-part": "helper-line" });
    screen.page.append(this.node);
    this.show();
  }

  get chosen() {
    return this.screen.tools.selected.filter(object => object.type !== "comment");
  }

  open({ format = "", words = "" } = {}) {
    if (!mayMake(this.screen)) {
      toast("Просить Мурку здесь может тот, кто меняет доску");
      return;
    }
    this.isOpen = true;
    this.format = format;
    this.draw();
    if (words) {
      this.area.value = words;
    }
    this.area.focus({ preventScroll: true });
    this.area.setSelectionRange(this.area.value.length, this.area.value.length);
  }

  close() {
    this.stopVoice(false);
    this.isOpen = false;
    this.format = "";
    this.show();
  }

  show() {
    this.node.hidden = !mayMake(this.screen);
    if (!this.isOpen) {
      this.node.className = "helperline is-small";
      this.node.replaceChildren(element("button", { type: "button", class: "helperpill", "data-action": "helper-line",
        title: "Попросить Мурку (Alt + A)",
        onclick: () => this.open() }, icon("helper", 18), element("span", {}, "Попросить Мурку")));
    }
  }

  draw() {
    this.node.className = "helperline";
    this.area = element("textarea", { rows: 1, maxlength: 4000, "aria-label": "Просьба Мурке", oninput: () => this.typed(),
      onkeydown: event => this.key(event) });
    this.what = element("button", { type: "button", class: "ghost small helperwhat", "data-action": "helper-format",
      "aria-haspopup": "menu",
      onclick: () => this.chooseFormat() });
    this.about = element("span", { class: "muted helperabout", "data-part": "helper-about" });
    this.mic = iconButton("mic", "Сказать голосом", () => this.dictate().catch(oops), { "data-action": "helper-voice" });
    this.sendButton = element("button", { type: "button", class: "primary helpersend", "data-action": "helper-send",
      onclick: () => this.send() }, "Сделать");
    this.node.replaceChildren(element("div", { class: "helperrow" }, icon("helper", 20), this.area,
      iconButton("close", "Закрыть строку Мурки", () => this.close(),
      { "data-action": "helper-close" })),
    element("div", { class: "helperrow" }, this.what, this.about, element("span", { class: "grow" }),
      iconButton("aigear", "Как отвечать", event => this.openSettings(event.currentTarget),
      { "data-action": "helper-settings" }), this.mic, this.sendButton));
    this.selected();
  }

  // What the words will be about: told before they go.
  selected() {
    if (!this.isOpen) {
      return;
    }
    const { chosen } = this;
    const [first] = chosen;
    const named = chosen.length === 1
      ? `${TYPE_LABEL[first.type]}${shortText(first, 24) ? ` «${shortText(first, 24)}»` : ""}` : many(chosen.length, "вещь", "вещи",
      "вещей");
    const willChange = !this.format && chosen.length > 0 && changeFor(this.screen, chosen);
    this.what.replaceChildren(icon(this.format ? FORMATS[this.format]?.sign || "picture" : chosen.length ? "edit" : "helper", 16),
      element("span", {}, this.format ? MAKES[this.format] : chosen.length ? "Поправить выбранное" : "Мурка решит сама"),
      icon("down", 14));
    this.about.textContent = chosen.length ? `${this.format ? "По выбранному" : willChange ? "Меняю" : "Спрошу про"}: ${named}` : "";
    this.area.placeholder = this.format ? `Например: ${FORMATS[this.format]?.hint || "поезд на мосту, рисунок"}` : chosen.length
      ? "Например: короче и веселее" : `Например: ${IDEAS[new Date().getMinutes() % IDEAS.length]}`;
  }

  chooseFormat() {
    if (this.format) {
      this.format = "";
      this.selected();
      return;
    }
    formatMenu(this.node, format => {
      this.format = format;
      this.selected();
      this.area.focus();
    });
  }

  typed() {
    const { area } = this;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 130)}px`;
    if (area.value === "/") {
      this.openSkills().catch(oops);
    }
  }

  key(event) {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
      this.screen.canvas.focus({ preventScroll: true });
    } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }

  // A skill of one's own or of the studio works in the panel, with what is chosen here.
  async openSkills() {
    const { skills } = await call("ai_skills", {});
    openMenu(this.area, skills.length
      ? skills.slice(0, 30).map(skill => ({ name: `skill_${skill.id}`, icon: "star", label: skill.name, hint: skill.shared ? "общее" : "",
      run: () => {
        this.close();
        this.screen.openHelper({ screen: "talk", skill, send: true });
      } })) : [element("p", { class: "muted helpernone" }, "Умений пока нет. Их создают у Мурки: меню «Умения»")]);
  }

  openSettings(anchor) {
    const { model = "", isInstant = false } = ownChoice();
    const line = (name, label, isOn, changes) => ({ name, icon: isOn ? "check" : "", label, run: () => setOwnChoice(changes) });
    openMenu(anchor, [element("h3", { class: "menuhead" }, "Какая модель отвечает"), ...Object.entries(MODEL_NAMES).map(([id, title]) =>
      line(`model_${id}`, title, (model || "auto") === id, { model: id === "auto" ? "" : id })), element("hr"),
    line("instant", "Менять сразу, без «Оставить»", isInstant, { isInstant: !isInstant })]);
  }

  async send() {
    const wish = this.area.value.trim();
    const { screen, format, chosen } = this;
    if (!wish) {
      this.area.focus();
      return;
    }
    this.close();
    try {
      if (format) {
        await make(screen, format, wish, { chosen });
      } else if (!chosen.length || !await change(screen, wish, chosen)) {
        await screen.openHelper({ screen: "talk", question: wish, send: true });
      }
    } catch (error) {
      toast(error.message, { isBad: true, action: "Вернуть слова", onAction: () => this.open({ format, words: wish }) });
    }
  }

  // ---------------------------------------------------------------- a voice instead of typing

  async dictate() {
    if (this.voice) {
      await this.stopVoice(true);
      return;
    }
    const { record } = await import("./ai_voice.mjs");
    const { id } = await call("ai_sound_start", { kind: "voice" });
    try {
      const recording = await record({ call, id, onProblem: oops, onLevel: (_, seconds) => {
        this.about.textContent = `Говорите, ${Math.round(seconds)} с. Нажмите микрофон, когда закончите`;
      } });
      this.voice = { id, recording };
      this.mic.setAttribute("aria-pressed", "true");
    } catch (error) {
      await call("ai_sound_remove", { id, what: "all" }).catch(() => {});
      throw error;
    }
  }

  async stopVoice(isWanted) {
    const { voice, area, about, mic } = this;
    this.voice = null;
    if (!voice) {
      return;
    }
    mic.setAttribute("aria-pressed", "false");
    await voice.recording.stop();
    if (!isWanted) {
      await call("ai_sound_remove", { id: voice.id, what: "all" }).catch(() => {});
      return;
    }
    about.textContent = "Записываю словами…";
    await call("ai_sound_stop", { id: voice.id });
    const lines = await wordsOfRecording(voice.id).finally(() => this.selected());
    area.value = [area.value.trim(), lines.map(line => line.text).join(" ").trim()].filter(Boolean).join(" ");
    this.typed();
    area.focus();
  }
}
