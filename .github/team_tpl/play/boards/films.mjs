// Videos on a board: the first look at a file (length, sides, a still), a place kept for a video, the player over the card with its own
// buttons and keys, and a second recording that tells in words what is seen.
import { call, serviceAddress, uploadBlob } from "./api.mjs";
import { collect } from "./blocks.mjs";
import { icon } from "./icons.mjs";
import { element, iconButton, openMenu, pickFiles, toast } from "./dom.mjs";

const VIDEO_KINDS = "video/mp4,video/webm,.mp4,.webm,.mov,.m4v";
const [LOOK_MS, STILL_SIDE, JUMP] = [6000, 960, 10];
const WIDTH = 480;
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
export const FILM_PLACE = { width: WIDTH, height: WIDTH * 9 / 16 };
export const isFilm = object => object?.type === "media" && String(object.mime || "").startsWith("video/");
export const isFilmPlace = object => isFilm(object) && !object.file && !object.track;

const event = (node, name, most) => new Promise((resolve, reject) => {
  node.addEventListener(name, () => resolve(), { once: true });
  node.addEventListener("error", () => reject(new Error("видео не читается")), { once: true });
  setTimeout(() => reject(new Error("видео не ответило")), most);
});

// What the browser sees in the file: { seconds, width, height, still: Blob | null }. A video this browser cannot play is still kept.
export async function lookAtFilm(file) {
  const player = Object.assign(document.createElement("video"), { muted: true, preload: "auto", playsInline: true });
  const address = URL.createObjectURL(file);
  try {
    const ready = event(player, "loadeddata", LOOK_MS);
    player.src = address;
    await ready;
    const facts = { seconds: Number.isFinite(player.duration) ? Math.max(1, Math.round(player.duration)) : 0, width: player.videoWidth,
      height: player.videoHeight, still: null };
    if (facts.width) {
      const moment = Math.min(1, (player.duration || 0) / 3);
      if (moment > 0.05) {
        const there = event(player, "seeked", LOOK_MS);
        player.currentTime = moment;
        await there;
      }
      const scale = Math.min(1, STILL_SIDE / Math.max(facts.width, facts.height));
      const canvas = Object.assign(document.createElement("canvas"),
        { width: Math.round(facts.width * scale), height: Math.round(facts.height * scale) });
      canvas.getContext("2d").drawImage(player, 0, 0, canvas.width, canvas.height);
      facts.still = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.8));
    }
    return facts;
  } catch (error) {
    console.info("video", error.message);
    return { seconds: 0, width: 0, height: 0, still: null };
  } finally {
    player.removeAttribute("src");
    URL.revokeObjectURL(address);
  }
}

// Uploads the video and its still: the fields of the card.
export async function uploadFilm(board, file, type, say) {
  const { seconds, width, height, still } = await lookAtFilm(file);
  const uploaded = await uploadBlob(board, new Blob([file], { type }), file.name, say);
  const picture = still && await uploadBlob(board, new Blob([still], { type: "image/webp" }), `${file.name}.webp`).catch(() => null);
  return { ...uploaded, mime: type, ...(seconds ? { seconds } : {}), ...(picture ? { still: picture.file } : {}),
    ...(width ? { width: WIDTH, height: Math.max(90, Math.min(860, Math.round(WIDTH * height / width))) } : {}) };
}

// An empty place of a template: a video from the disk fills it, its size and its place stay.
export async function fillFilmPlace(screen, object, given = null) {
  const file = given || (await pickFiles(VIDEO_KINDS))[0];
  if (!file) {
    return;
  }
  try {
    const { width: _, height: __, ...film } = await uploadFilm(screen.boardId, file, /webm$/i.test(file.name) ? "video/webm" : "video/mp4",
      share => screen.say(`Загружаю «${file.name}», ${Math.round(share * 100)} %`, true));
    screen.store.edit([{ id: object.id, set: film }]);
  } catch (error) {
    toast(`Не загружено: ${error.message}`, { isBad: true });
  } finally {
    screen.hint.hidden = true;
  }
}

const others = (screen, object) => [...screen.store.objects.values()].filter(other => isFilm(other) && other.file
  && other.id !== object.id);

// The menu that ties a video to the same one with words for those who do not see it.
export function describedMenu(screen, object, anchor) {
  const tie = described => screen.store.edit([{ id: object.id, set: { described } }]);
  openMenu(anchor, [
    ...others(screen, object).slice(0, 20).map(other =>
      ({ name: `described_${other.id}`, icon: "play", label: other.text || other.name || "Видео",
      hint: object.described === other.file ? "выбрано" : "", run: () => tie(other.file) })),
    { name: "described_file", icon: "export", label: "Загрузить такую запись", run: async () => {
      const [file] = await pickFiles(VIDEO_KINDS);
      if (file) {
        try {
          tie((await uploadFilm(screen.boardId, file, /webm$/i.test(file.name) ? "video/webm" : "video/mp4",
            share => screen.say(`Загружаю, ${Math.round(share * 100)} %`, true))).file);
        } catch (error) {
          toast(`Не загружено: ${error.message}`, { isBad: true });
        } finally {
          screen.hint.hidden = true;
        }
      }
    } },
    object.described ? { name: "described_none", icon: "close", label: "Убрать связь", run: () => tie(null) } : null,
  ].filter(Boolean));
}

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

// The player: the browser's own strip for the time, and beside it what it does not have, with a finger-sized button and a key for each.
function playerOf(film) {
  const player = element("video", { src: serviceAddress(film.file.address), controls: true, autoplay: true, playsinline: true,
    tabindex: "0" });
  const told = element("span", { class: "filmtime", role: "status" });
  const say = words => {
    told.textContent = words;
  };
  const jump = by => {
    player.currentTime = Math.max(0, Math.min(player.duration || 0, player.currentTime + by));
    say(`${clock(player.currentTime)} из ${clock(player.duration || 0)}`);
  };
  // The menu of the browser would give the address out without a word about what it opens.
  player.addEventListener("contextmenu", event => {
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY }, [{ name: "film-address", icon: "copy", label: "Скопировать адрес видео", hint: "откроется без входа",
      run: () => navigator.clipboard.writeText(player.currentSrc || player.src).then(() => toast(
        `Адрес скопирован. По нему видео откроет любой, без входа, до ${new Date(film.until).toLocaleTimeString("ru",
          { hour: "2-digit", minute: "2-digit" })}`), () => toast("Браузер не дал записать в буфер", { isBad: true })) }]);
  });
  const actions = {
    play: () => (player.paused ? player.play() : player.pause()),
    back: () => jump(-JUMP),
    forward: () => jump(JUMP),
    sound: () => {
      player.muted = !player.muted;
    },
    louder: () => {
      player.volume = Math.min(1, player.volume + 0.1);
      say(`Громкость ${Math.round(player.volume * 100)} %`);
    },
    quieter: () => {
      player.volume = Math.max(0, player.volume - 0.1);
      say(`Громкость ${Math.round(player.volume * 100)} %`);
    },
    speed: () => {
      player.playbackRate = SPEEDS[(SPEEDS.indexOf(player.playbackRate) + 1) % SPEEDS.length];
    },
    // The buttons go along and the keys stay; an iPhone lets only the video itself take the screen.
    whole: () => (document.fullscreenElement ? document.exitFullscreen() : node.requestFullscreen
      ? node.requestFullscreen() : player.webkitEnterFullscreen?.())?.catch?.(() => {}),
    described: () => {
      const isTold = described.getAttribute("aria-pressed") !== "true";
      const [moment, isPaused] = [player.currentTime, player.paused];
      described.setAttribute("aria-pressed", String(isTold));
      player.src = serviceAddress((isTold ? film.described : film.file).address);
      player.addEventListener("loadedmetadata", () => {
        player.currentTime = Math.min(moment, player.duration || moment);
        isPaused || player.play().catch(() => {});
      }, { once: true });
      say(isTold ? "Со словесным описанием" : "Обычная запись");
    },
  };
  const button = (name, sign, label) => iconButton(sign, label, actions[name], { "data-film": name });
  const play = button("play", "pause", "Играть и остановить, пробел");
  const sound = button("sound", "sound", "Звук, M");
  const speed = element("button", { type: "button", class: "tool", "data-film": "speed", title: "Скорость, >", "aria-label": "Скорость",
    onclick: actions.speed }, "1×");
  const described = element("button", { type: "button", class: "ghost", "data-film": "described", "aria-pressed": "false",
    onclick: actions.described }, "С описанием");
  const showPlay = () => play.replaceChildren(icon(player.paused ? "play" : "pause"));
  player.addEventListener("play", showPlay);
  player.addEventListener("pause", showPlay);
  player.addEventListener("volumechange", () => sound.setAttribute("aria-pressed", String(player.muted)));
  player.addEventListener("ratechange", () => {
    speed.textContent = `${player.playbackRate}×`;
  });
  player.addEventListener("error", () => player.error
    && say(player.error.code === 4 ? "Этот вид видео браузер не играет: скачайте файл" : "Видео прервалось: закройте и откройте ещё раз"));
  const bar = element("div", { class: "filmbar" }, button("back", "back10", "Назад на 10 секунд, ←"), play,
    button("forward", "forward10", "Вперёд на 10 секунд, →"),
    sound, speed, button("whole", "fit", "Весь экран, F"), film.described ? described : null, told);
  const keys = { Space: "play", KeyK: "play", ArrowLeft: "back", KeyJ: "back", ArrowRight: "forward", KeyL: "forward", KeyM: "sound",
    KeyF: "whole", ArrowUp: "louder",
    ArrowDown: "quieter", Period: "speed", KeyD: film.described ? "described" : "" };
  const node = element("div", { class: "film", onkeydown: pressed => {
    const name = !pressed.ctrlKey && !pressed.metaKey && !pressed.altKey && keys[pressed.code];
    // Space on a button presses the button, as everywhere.
    if (name && !(pressed.code === "Space" && pressed.target.closest("button"))) {
      pressed.preventDefault();
      pressed.stopPropagation();
      actions[name]();
    }
  } }, player, bar);
  return { node, player };
}

export async function openFilm(screen, object) {
  const film = await call("film", { board: screen.boardId, object: object.id });
  const { node, player } = playerOf(film);
  node.querySelector(".filmbar").append(...collect("filmParts", screen, object, player));
  screen.outside.show(object, node, { height: null, bar: 48 });
  player.focus({ preventScroll: true });
}

// To the disk: a big video does not fit into the memory of the page, so the browser itself takes it.
export async function saveFilm(screen, object) {
  const { file } = await call("film", { board: screen.boardId, object: object.id });
  const link = element("a", { href: `${serviceAddress(file.address)}?save=1`, download: file.name, rel: "noopener" });
  document.body.append(link);
  link.click();
  link.remove();
}
