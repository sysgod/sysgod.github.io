// The way of the page to the services: addresses, the studio token, calls, pictures with the Authorization header (never a token in an
// address).
import { BOARD_RULES } from "./shared/objects.mjs";
import { note } from "./page_log.mjs";

const TOKEN_KEY = "studio_token";
const TIMEOUT_MS = 20000;
const config = { api: "", tracker: "", wiki: "" };

export class ApiError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }

  get isOffline() {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

// A guest came by a link: the token of the link lives in this tab only and opens nothing but that board.
let guestToken = "";
export const setGuest = token => {
  guestToken = token;
};
// A board inside of another page: the browser hides our own memory from the frame, so its sign-in lives here only (embed_door.mjs).
let ownToken = "";
export const setOwnToken = token => {
  ownToken = token;
};
export const isGuest = () => !!guestToken;
export const readToken = () => guestToken || ownToken || localStorage.getItem(TOKEN_KEY) || "";
export const hasService = name => !!config[name] && (name === "api" || !guestToken);
export const addressOf = name => config[name];

export async function loadConfig() {
  const response = await fetch(`config.json?t=${Date.now()}`);
  if (!response.ok) {
    // For a minute after a release the site does not find even its old files; index.html says so and opens the page again.
    if (window.partIsLate?.()) {
      await new Promise(() => {});
    }
    throw new Error(`config.json: ${response.status}`);
  }
  Object.assign(config, await response.json());
  // On this PC the page and the service come from one local server (admin.mjs local, the gates).
  if (!config.api && location.hostname === "127.0.0.1") {
    config.api = location.origin;
  }
}

export function newKey() {
  return [...crypto.getRandomValues(new Uint8Array(12))].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

// 428 = the studio asks to agree to its terms first (block "office"). askTerms(terms) -> true when the person said yes; then it goes again.
let askTerms = null;
export const setTermsWindow = ask => {
  askTerms = ask;
};

// Before something that no operation begins: a recording. true = go on.
export async function agreesTo(place) {
  const { needs, terms } = await call("terms", { place }).catch(() => ({ needs: false }));
  return !needs || !askTerms || askTerms({ ...terms, place });
}

export async function call(operation, given = {}, options = {}) {
  try {
    return await send(operation, given, options);
  } catch (error) {
    if (error.status === 428 && error.details.terms && askTerms && await askTerms(error.details.terms)) {
      return send(operation, given, options);
    }
    throw error;
  }
}

async function send(operation, given, { key = newKey(), service = "api" }) {
  let response;
  try {
    response = await fetch(`${config[service]}/v1/${operation}`, {
      method: "POST", body: JSON.stringify(given), signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${readToken()}`, "X-Request-Key": key },
    });
  } catch (error) {
    note("вызов", `${operation}: нет связи (${error.name})`);
    throw new ApiError(0, "Нет связи с сервисом");
  }
  const received = await response.json().catch(() => null);
  if (!received && response.ok) {
    throw new ApiError(0, "Ответ сервиса пришёл не целиком");
  }
  const answer = received || {};
  if (!response.ok) {
    note("вызов", `${operation}: ${response.status}`);
    throw new ApiError(response.status, answer.error || `Сервис ответил ошибкой ${response.status}`, answer);
  }
  // Something did not go along with a copy: said wherever the copy was asked for (block_prototypes.mjs).
  answer.lost_words && window.dispatchEvent(new CustomEvent("lostwords", { detail: answer.lost_words }));
  return answer;
}

export async function readPicture(id, { service = "api" } = {}) {
  const response = await fetch(`${config[service]}/v1/file/${id}`, { headers: { Authorization: `Bearer ${readToken()}` } });
  if (!response.ok) {
    throw new ApiError(response.status, "Картинка не загрузилась");
  }
  return response.blob();
}

export const serviceAddress = path => `${config.api}${path}`;

export function blobToAddress(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Файл не читается"));
    reader.readAsDataURL(blob);
  });
}

// A photo from a phone is reduced to 1600 px before it leaves the device; a small picture goes as it is.
async function reducePicture(file) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`«${file.name || "файл"}» не похож на картинку`);
  });
  const scale = Math.min(1, BOARD_RULES.pictureSide / Math.max(bitmap.width, bitmap.height));
  const size = { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) };
  // Drawn on a canvas a GIF would lose its movement, so it goes up as it is.
  const isReady = file.type === "image/gif" ? file.size <= BOARD_RULES.fileBytes
    : scale === 1 && /^image\/(png|jpeg|webp)$/.test(file.type) && file.size < BOARD_RULES.partBytes * 2;
  if (isReady) {
    return { blob: file, ...size };
  }
  const canvas = document.createElement("canvas");
  Object.assign(canvas, size);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, size.width, size.height);
  const type = file.type === "image/png" || file.type === "image/webp" ? "image/webp" : "image/jpeg";
  const blob = await new Promise(resolve => canvas.toBlob(resolve, type, BOARD_RULES.pictureQuality));
  return { blob, ...size };
}

export async function uploadPicture(board, file, onProgress = () => {}) {
  const { blob, width, height } = await reducePicture(file);
  return { ...await uploadBlob(board, blob, file.name || "картинка", onProgress), width, height };
}

export async function uploadBlob(board, blob, title, onProgress = () => {}) {
  const name = title.slice(0, 200);
  const most = blob.type.startsWith("video/") ? BOARD_RULES.videoBytes : BOARD_RULES.fileBytes;
  if (blob.size > most) {
    throw new Error(`«${name}» больше ${Math.round(most / 1048576)} МБ. Положите его на Google Диск и вставьте ссылку`);
  }
  const { id } = await call("file_start", { board, name, type: blob.type, size: blob.size });
  const parts = Math.ceil(blob.size / BOARD_RULES.partBytes);
  for (let part = 0; part < parts; part++) {
    const address = await blobToAddress(blob.slice(part * BOARD_RULES.partBytes, (part + 1) * BOARD_RULES.partBytes));
    await call("file_part", { file: id, part, data: address.slice(address.indexOf(",") + 1) });
    onProgress((part + 1) / parts);
  }
  await call("file_done", { file: id });
  return { file: id, name };
}
