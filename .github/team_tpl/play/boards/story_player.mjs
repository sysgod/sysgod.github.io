// A story over the live board: the voice, the camera or the recorded screen, the path of the teller, emoji at their second, speed, jumps,
// and the cut parts left out. The file itself stays whole: what was cut can be brought back.
import { placeAt } from "./shared/track.mjs";
import { shortText } from "./shared/objects.mjs";
import { call, isGuest, readPicture } from "./api.mjs";
import { element, iconButton, openMenu, toast } from "./dom.mjs";
import { collect } from "./blocks.mjs";
import { icon } from "./icons.mjs";
import { StoryScissors } from "./story_cut.mjs";
import { storyMenu } from "./story_panel.mjs";
import { clock } from "./voice_note.mjs";

const JUMP = 10;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const QUICK = ["👍", "❤️", "😂", "🎉", "🤔", "👀"];
const FLOATS_MS = 1800;
const TOLD_MS = 15000;
const CANNOT_SEEK = 1e7;

const oops = error => toast(error.message, { isBad: true });
export const cutsOf = object => (object.cuts || []).map(([from, to]) => [from / 10, to / 10]);
// How much of the cut time lies before this second.
export const cutBefore = (cuts, second) => cuts.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(second, to) - from), 0);

// A recording of a browser does not know its own length, and until it does no jump in it works: it is led to its end once.
async function measure(sound) {
  if (sound.readyState < 1) {
    await new Promise((resolve, reject) => {
      sound.addEventListener("loadedmetadata", resolve, { once: true });
      sound.addEventListener("error", () => reject(new Error("запись повреждена или этот браузер её не играет")), { once: true });
    });
  }
  if (!Number.isFinite(sound.duration)) {
    await new Promise(resolve => {
      const late = setTimeout(resolve, 3000);
      sound.addEventListener("durationchange", () => {
        clearTimeout(late);
        resolve();
      }, { once: true });
      sound.currentTime = CANNOT_SEEK;
    });
    sound.currentTime = 0;
  }
}

export async function playStory(track, given) {
  const { screen } = track;
  const { view, page, tools, store } = screen;
  const { id } = given;
  const now = () => store.objects.get(id) || given;
  let blob;
  try {
    blob = await readPicture(given.file);
  } catch (error) {
    toast(`Не открылось: ${error.message}`, { isBad: true });
    return;
  }
  tools.select([]);
  const kind = given.story || "voice";
  const address = URL.createObjectURL(blob);
  const sound = element(kind === "voice" ? "audio" : "video", { src: address, playsinline: true, class: "storyvideo" });
  const playing = new AbortController();
  const { signal } = playing;
  const pointer = element("div", { class: "trackpointer", "aria-hidden": "true" }, element("span", {}, given.authorName || ""));
  pointer.hidden = !given.track?.length;
  const frame = kind === "voice" ? null : element("div", { class: `storyframe is-${kind}` }, sound, iconButton("fit", "Крупнее", () => {
    frame.classList.toggle("is-large");
  }, { "data-action": "story-large" }));
  const length = () => given.seconds || Math.round(sound.duration) || 1;
  const time = element("span", { class: "tracktime" }, clock(0));
  const marks = element("div", { class: "trackmarks", "aria-hidden": "true" });
  const range = element("input", { type: "range", min: 0, max: given.seconds || 1, step: 0.1, value: 0, "aria-label": "Место рассказа" });
  const jump = seconds => {
    sound.currentTime = Math.max(0, Math.min(length(), sound.currentTime + seconds));
  };
  const turn = iconButton("pause", "Пауза", () => {
    if (sound.paused) {
      const cuts = cutsOf(now());
      const isAtEnd = sound.ended || sound.currentTime >= lastSecond(cuts, length()) - 0.05;
      sound.currentTime = isAtEnd ? 0 : sound.currentTime;
      sound.play().catch(() => {});
    } else {
      sound.pause();
    }
  }, { "data-action": "track-turn" });
  const speed = element("select", { "aria-label": "Скорость", "data-action": "track-speed", onchange: () => {
    sound.playbackRate = Number(speed.value);
  } }, SPEEDS.map(rate => element("option", { value: rate }, `${String(rate).replace(".", ",")}×`)));
  speed.value = "1";
  const follow = element("button", { type: "button", class: "ghost small", "data-action": "track-follow", hidden: true, onclick: () => {
    follow.hidden = true;
  } }, "Следить");
  const end = () => {
    tell();
    track.stop = null;
    track.story = null;
    playing.abort();
    clearInterval(telling);
    sound.pause();
    URL.revokeObjectURL(address);
    [bar, pointer, frame].forEach(node => node?.remove());
    page.dispatchEvent(new CustomEvent("storyend"));
  };

  // ---------------------------------------------------------------- emoji at a second

  let emojiMarks = [];
  const showMarks = () => {
    const cuts = cutsOf(now());
    marks.replaceChildren(...cuts.map(([from, to]) => element("i", { class: "trackcut",
      style: `left: ${from / length() * 100}%; width: ${(to - from) / length() * 100}%` })), ...emojiMarks.map(mark => element("span",
      { class: "trackmark", title: mark.name, "data-mark": mark.id, style: `left: ${mark.second / length() * 100}%` }, mark.emoji)));
  };
  const float = emoji => {
    const node = element("span", { class: "storyfloat" }, emoji);
    bar.append(node);
    setTimeout(() => node.remove(), FLOATS_MS);
  };
  const react = emoji => {
    float(emoji);
    call("story_mark", { board: screen.boardId, story: id, second: Math.min(length(), Math.round(sound.currentTime * 10) / 10), emoji })
      .then(({ marks: next }) => {
        emojiMarks = next;
        showMarks();
      }).catch(oops);
  };
  const mayReact = !isGuest() && store.canDiscuss;
  const smile = mayReact ? iconButton("smile", "Отметить это место",
    () => openMenu(smile, [element("div", { class: "quickemoji" }, QUICK.map(emoji =>
    element("button", { type: "button", class: "tool emoji", "aria-label": emoji, "data-emoji": emoji, onclick: () => react(emoji) },
      emoji)))]),
  { "data-action": "track-react" }) : null;

  // ---------------------------------------------------------------- the bar

  const more = isGuest() ? null : iconButton("more", "Ещё", () => openMenu(more, storyMenu(screen, now(), { onCut: () => {
    scissors ||= new StoryScissors(screen, { id, sound, length, bar, onChange: showMarks });
    scissors.turn();
  }, onGone: end })), { "data-action": "track-menu" });
  let scissors = null;
  const bar = track.open("is-playing", [
    element("div", { class: "trackline" }, element("b", { class: "grow" }, shortText(given, 60)), follow, speed, smile, more,
      iconButton("close", "Закрыть рассказ", end, { "data-action": "track-close" })),
    element("div", { class: "trackline" }, turn, element("button", { type: "button", class: "tool", title: "10 секунд назад",
      "aria-label": "10 секунд назад", "data-action": "track-back", onclick: () => jump(-JUMP) }, "−10"),
    element("button", { type: "button", class: "tool", title: "10 секунд вперёд", "aria-label": "10 секунд вперёд",
      "data-action": "track-on", onclick: () => jump(JUMP) }, "+10"),
    element("div", { class: "trackrange" }, marks, range), time)]);
  bar.lastChild.append(...collect("storyParts", screen, { id, sound, bar }));
  track.stop = end;
  track.story = id;
  page.append(pointer);
  frame && page.append(frame);
  const face = (name, label) => {
    turn.replaceChildren(icon(name));
    turn.title = label;
    turn.setAttribute("aria-label", label);
  };
  sound.addEventListener("play", () => face("pause", "Пауза"), { signal });
  sound.addEventListener("pause", () => face("play", "Дальше"), { signal });
  range.addEventListener("input", () => {
    sound.currentTime = Number(range.value);
  }, { signal });
  // Whoever takes the board in hand looks around freely; the button leads back to the teller.
  ["pointerdown", "wheel"].forEach(name => view.canvas.addEventListener(name, () => {
    follow.hidden = !given.track?.length;
  }, { signal, passive: true }));

  // ---------------------------------------------------------------- who watched

  let farthest = 0;
  const mayTell = !isGuest() && given.author !== store.me.id;
  const tell = () => {
    if (mayTell && farthest >= 1) {
      call("story_watched", { board: screen.boardId, story: id, seconds: farthest }).catch(() => {});
    }
  };
  const telling = setInterval(tell, TOLD_MS);
  if (mayTell) {
    call("story_watched", { board: screen.boardId, story: id, seconds: 0 }).catch(() => {});
  }
  call("story", { board: screen.boardId, story: id }).then(answer => {
    emojiMarks = answer.marks;
    showMarks();
  }).catch(() => {});

  let before = 0;
  const show = () => {
    if (signal.aborted) {
      return;
    }
    const cuts = cutsOf(now());
    let second = sound.currentTime;
    const cut = scissors?.isOpen ? null : cuts.find(([from, to]) => second >= from && second < to - 0.02);
    if (cut) {
      const isLast = cut[1] >= length() - 0.2;
      if (isLast) {
        sound.pause();
        second = cut[0];
      } else {
        sound.currentTime = cut[1];
        [, second] = cut;
      }
    }
    const place = placeAt(given.track || [], second);
    if (place) {
      if (follow.hidden) {
        const zoom = view.width / place.width;
        const camera = { zoom, x: place.x - view.width / 2 / zoom, y: place.y - view.height / 2 / zoom };
        if (["zoom", "x", "y"].some(side => Math.abs(camera[side] - view.camera[side]) > 0.001)) {
          view.moveCamera(camera);
        }
      }
      const [left, top] = view.toScreen(place.pointerX, place.pointerY);
      pointer.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    }
    if (document.activeElement !== range || sound.paused) {
      range.value = second;
    }
    if (!sound.paused && second > before && second - before < 1) {
      emojiMarks.filter(mark => !mark.mine && mark.second > before && mark.second <= second).forEach(mark => float(mark.emoji));
    }
    before = second;
    farthest = Math.max(farthest, Math.round(second));
    time.textContent = `${clock(second - cutBefore(cuts, second))} / ${clock(length() - cutBefore(cuts, length()))}`;
    requestAnimationFrame(show);
  };
  try {
    await measure(sound);
  } catch (error) {
    toast(`Не открылось: ${error.message}`, { isBad: true });
    end();
    return;
  }
  if (signal.aborted) {
    return;
  }
  range.max = length();
  show();
  // The sound may refuse to begin by itself: then the button stands ready.
  sound.play().catch(() => face("play", "Слушать"));
}

const lastSecond = (cuts, length) => cuts.find(([, to]) => to >= length - 0.2)?.[0] ?? length;
