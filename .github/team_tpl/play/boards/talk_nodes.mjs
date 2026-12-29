// One talk as nodes: messages with links, people, pictures, voice, emoji, and what can be done with them.
import { turnReaction } from "./shared/emoji.mjs";
import { PALETTE, shortText } from "./shared/objects.mjs";
import { piecesOf } from "./shared/talk_words.mjs";
import { isGuest, readPicture } from "./api.mjs";
import { closeMenu, element, formDialog, iconButton, openDialog, openMenu, timeAgo, toast } from "./dom.mjs";
import { collect } from "./blocks.mjs";
import { fillColor } from "./shared/draw.mjs";
import { createObject } from "./shared/objects.mjs";
import { emojiPanel, openPanel } from "./look_menus.mjs";
import { composer, pictureNode } from "./talk_composer.mjs";
import { clock } from "./voice_note.mjs";
import { herWords, writerWords } from "./murka.mjs";

const oops = error => toast(error.message, { isBad: true });

export function wordsNode(text, people) {
  return element("p", {}, piecesOf(text, people).map(({ text: words, href, person }) => (href
    ? element("a", { href, target: "_blank", rel: "noopener noreferrer nofollow" }, words)
    : person ? element("b", { class: "called", "data-called": person }, words) : words)));
}

function voiceNode(message) {
  const box = element("div", { class: "voicebar" });
  const play = iconButton("play", "Слушать", async () => {
    play.disabled = true;
    try {
      const sound = element("audio", { controls: true, class: "grow", src: URL.createObjectURL(await readPicture(message.voice)) });
      box.replaceChildren(sound);
      await sound.play().catch(() => {});
    } catch (error) {
      oops(error);
      play.disabled = false;
    }
  }, { "data-action": "play-voice" });
  box.append(play, element("span", {}, `Голосовое, ${clock(message.voiceSeconds || 0)}`));
  return box;
}

// { emoji: [names] } from the fields react.<person> of a message.
function reactionsOf(message, names) {
  const found = new Map();
  for (const [field, value] of Object.entries(message)) {
    if (field.startsWith("react.") && value) {
      String(value).split(" ").filter(Boolean).forEach(emoji => found.set(emoji, [...(found.get(emoji) || []), field.slice(6)]));
    }
  }
  return [...found].map(([emoji, people]) => ({ emoji, people, names: people.map(person => names.get(person) || person) }));
}

export class TalkNodes {
  constructor(talk) {
    this.talk = talk;
    this.editing = "";
  }

  get store() {
    return this.talk.store;
  }

  refresh() {
    this.talk.screen.side.boardChanged();
    this.talk.tell();
  }

  react(message, emoji) {
    this.store.edit([{ id: message.id, set: turnReaction(message, this.store.me.id, emoji) }]);
    this.refresh();
  }

  message(object, thread, replies) {
    const { store, talk } = this;
    if (this.editing === object.id) {
      const stop = () => {
        this.editing = "";
        this.refresh();
      };
      return element("div", { class: "message", "data-message": object.id }, composer(talk, { action: "Сохранить", isFocused: true,
        given: object,
        onCancel: stop, send: ({ text, mentions, pictures }) => {
          this.editing = "";
          store.edit([{ id: object.id, set: { text, mentions: mentions || null, pictures: pictures || null } }]);
          this.refresh();
        } }));
    }
    const isMine = object.author === store.me.id;
    const { canDiscuss } = store;
    const remove = () => {
      const gone = object.type === "comment" ? [object, ...replies.filter(reply => reply.author === store.me.id)] : [object];
      store.edit(gone.map(entry => ({ id: entry.id, set: { deleted: true } })));
      this.refresh();
    };
    const smile = canDiscuss && object.created ? iconButton("smile", "Отметить эмодзи",
        () => openPanel(smile, ({ close }) => emojiPanel(emoji => {
      close();
      this.react(store.objects.get(object.id) || object, emoji);
    })()), { class: "tool small", "data-action": "react-message" }) : null;
    return element("div", { class: "message", "data-message": object.id },
      element("div", { class: "who" }, element("b", {}, writerWords(object.authorName || store.me.name)),
        element("span", { class: "muted" }, object.created ? timeAgo(object.created) : "отправляю", object.editedAt ? ", поправлено" : ""),
        element("span", { class: "grow" }), smile,
        isMine && canDiscuss ? iconButton("edit", "Исправить", () => {
          this.editing = object.id;
          document.activeElement?.blur?.();
          this.refresh();
        }, { class: "tool small", "data-action": "edit-message" }) : null,
        isMine && canDiscuss ? iconButton("trash", "Удалить", remove, { class: "tool small", "data-action": "remove-message" }) : null),
      object.text ? wordsNode(herWords(object.text), talk.named(object.mentions)) : null,
      object.pictures?.length ? element("div", { class: "talkpictures" }, object.pictures.map(file => pictureNode(file,
        () => talk.screen.openPicture({ type: "picture", file, name: "картинка" })))) : null,
      object.voice ? voiceNode(object) : null, ...collect("messageParts", talk.screen, object), this.reactions(object));
  }

  reactions(object) {
    const { store, talk } = this;
    const found = reactionsOf(object, talk.names);
    return found.length ? element("div", { class: "talkreactions" }, found.map(({ emoji, people, names }) => element("button",
      { type: "button",
      class: "ghost small", title: names.join(", "), "aria-pressed": String(people.includes(store.me.id)), "data-reaction": emoji,
      disabled: !store.canDiscuss, onclick: () => this.react(object, emoji) }, `${emoji} ${people.length}`))) : null;
  }

  // more: { isCard } a card that stands open on the board.
  thread(thread, { isCard = false, isOpen = false } = {}) {
    const { store, talk } = this;
    const { screen } = talk;
    const { side } = screen;
    const replies = talk.repliesOf(thread);
    const label = talk.labelOf(thread);
    const isUnread = talk.isUnread(thread);
    const about = store.objects.get(thread.target);
    const answer = () => {
      side.thread = thread.id;
      talk.mark([thread]).catch(() => {});
      isCard || side.kind !== "comments" ? side.open("comments", { thread: thread.id }) : side.fill();
      side.body.querySelector(".thread.open textarea")?.focus();
    };
    const state = thread.resolved ? "resolved" : isUnread ? "unread" : "read";
    return element("div", { class: `thread${isOpen ? " open" : ""} is-${state}`, "data-thread": thread.id, "data-state": state,
      ...(thread.color ? { style: `--thread: ${fillColor(thread.color)}` } : {}) },
    // The menu stands above the messages: an answer that comes in this very moment pushes down what is under it, never the menu.
    element("div", { class: "threadmarks" },
      isUnread ? element("span", { class: "talkchip is-new" }, "новое") : null,
      label ? element("span", { class: "talkchip", "data-label": label.id, style: `--chip: ${fillColor(label.color)}` }, label.name) : null,
      thread.pinned ? element("span", { class: "talkchip" }, "закреплено") : null,
      about ? element("span", { class: "muted" }, `К объекту: ${shortText(about, 40)}`) : null,
      element("span", { class: "grow" }), isGuest() ? null : this.moreButton(thread, isUnread)),
    this.message(thread, thread, replies), ...collect("threadParts", screen, thread, replies), replies.map(reply => this.message(reply, thread, replies)),
    element("div", { class: "actions" },
      isCard ? null : element("button", { type: "button", class: "ghost small", "data-action": "show",
        onclick: () => screen.showObject(thread) },
        "Показать"),
      isOpen || !store.canDiscuss ? null : element("button", { type: "button", class: "ghost small", "data-action": "reply",
        onclick: answer },
        "Ответить"),
      store.canDiscuss ? element("button", { type: "button", class: "ghost small", "data-action": "resolve", onclick: () => {
        store.edit([{ id: thread.id, set: { resolved: thread.resolved ? null : true } }]);
        this.refresh();
      } }, thread.resolved ? "Открыть снова" : "Решено") : null),
    isOpen && !isCard && store.canDiscuss ? composer(talk, { place: thread.id, action: "Ответить", send: given => {
      store.add([side.sign(createObject("reply", { ...given, thread: thread.id }))]);
      this.refresh();
      side.fill();
    } }) : null);
  }

  moreButton(thread, isUnread) {
    const node = iconButton("more", "Ещё", () => openMenu(node, this.menu(thread, isUnread, node)),
      { class: "tool small", "data-action": "thread-menu" });
    return node;
  }

  set(thread, set) {
    this.store.edit([{ id: thread.id, set }]);
    this.refresh();
  }

  menu(thread, isUnread, anchor) {
    const { store, talk } = this;
    const { screen } = talk;
    const mayMark = store.canDiscuss && (store.canEdit || thread.author === store.me.id);
    const isFollowed = talk.follows(thread);
    return [
      isUnread ? { name: "read", icon: "eye", label: "Прочитано", run: () => talk.mark([thread]).catch(oops) }
        : { name: "unread", icon: "eye", label: "Отметить непрочитанным", run: () => {
          // An open talk counts as read, so it is closed first.
          screen.side.thread = "";
          talk.mark([thread], { unread: true }).catch(oops);
          screen.side.boardChanged();
        } },
      { name: "follow", icon: "bell", label: isFollowed ? "Не следить за обсуждением" : "Следить за обсуждением",
        run: () => talk.ask("talk_follow", { thread: thread.id, on: !isFollowed })
          .then(() => toast(isFollowed ? "Новые ответы сюда не придут" : "Новые ответы придут в ленту")).catch(oops) },
      mayMark ? { name: "pin-thread", icon: "pin", label: thread.pinned ? "Не держать открытым на доске" : "Держать открытым на доске",
        run: () => this.set(thread, { pinned: thread.pinned ? null : true }) } : null,
      mayMark ? { name: "thread-color", icon: "painter", label: "Цвет", run: () => openMenu(anchor, [element("div", { class: "swatches" },
        [["", "Обычный"], ...Object.entries(PALETTE).map(([name, { label }]) => [name, label])].map(([name, title]) => element("button",
          { type: "button", class: "swatch", title, "aria-label": title, "data-color": name || "none",
            "aria-pressed": String((thread.color || "") === name),
            style: `--swatch: ${name ? fillColor(name) : "transparent"}`, onclick: () => {
              closeMenu();
              this.set(thread, { color: name || null });
            } })))]) } : null,
      mayMark ? { name: "thread-label", icon: "tag", label: "Метка", run: () => openMenu(anchor, this.labelMenu(thread)) } : null,
      mayMark && thread.part !== "record" ? { name: "attach", icon: "link", label: "Прикрепить к объекту",
        run: () => {
          talk.attached = thread.id;
          screen.tools.setTool("attach");
        } } : null,
      mayMark && thread.target && !thread.part ? { name: "detach", icon: "link", label: "Открепить от объекта",
        run: () => this.set(thread, { target: null }) } : null,
      { name: "thread-link", icon: "copy", label: "Ссылка на обсуждение", run: () => navigator.clipboard.writeText(
        `${location.origin}${location.pathname}#/${screen.boardId}/talk/${thread.id}`).then(() => toast("Ссылка скопирована"))
          .catch(oops) },
    ];
  }

  labelMenu(thread) {
    const { talk } = this;
    return [
      ...talk.known.labels.map(({ id, name, color }) => ({ name: `label_${id}`, icon: thread.label === id ? "check" : "tag", label: name,
        run: () => this.set(thread, { label: thread.label === id ? null : id }), color })),
      this.store.canEdit ? { name: "label-new", icon: "plus", label: "Новая метка", run: () => editLabel(talk, null,
        id => this.set(thread, { label: id })) }
        : null,
      this.store.canEdit && talk.known.labels.length ? { name: "labels-edit", icon: "edit", label: "Поправить метки",
        run: () => openLabels(talk) } : null,
    ];
  }
}

export function editLabel(talk, label, done = () => {}) {
  const color = element("select", { name: "color", "aria-label": "Цвет" }, Object.entries(PALETTE).map(([name, { label: title }]) =>
    element("option", { value: name }, title)));
  color.value = label?.color || "blue";
  formDialog(label ? "Метка" : "Новая метка",
    [element("input", { name: "name", maxlength: 40, required: true, placeholder: "Например: важно",
    "aria-label": "Название метки", value: label?.name || "" }), color], "Сохранить", async given => {
    done(await talk.ask("talk_label", { ...given, ...(label ? { label: label.id } : {}) }));
  });
}

export function openLabels(talk) {
  const box = element("div", { class: "stack", "data-part": "labels" });
  const fill = () => box.replaceChildren(...talk.known.labels.map(label => element("div", { class: "who", "data-label": label.id },
    element("span", { class: "talkchip", style: `--chip: ${fillColor(label.color)}` }, label.name), element("span", { class: "grow" }),
    iconButton("edit", "Переименовать", () => editLabel(talk, label, fill)),
    iconButton("trash", "Убрать метку", () => talk.ask("talk_label", { label: label.id, remove: true }).then(fill).catch(oops)))));
  fill();
  openDialog("Метки комментариев", [box, element("div", { class: "actions" }, element("button", { type: "button", class: "primary",
    "data-action": "new-label", onclick: () => editLabel(talk, null, fill) }, "Новая метка"))]);
}
