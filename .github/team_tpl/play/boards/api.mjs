// The way of the page to the services: addresses, the studio token, calls, pictures with the Authorization header (never a token in an
// address).
import { BOARD_RULES } from "./shared/objects.mjs";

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
export const isGuest = () => !!guestToken;
export const readToken = () => guestToken || localStorage.getItem(TOKEN_KEY) || "";
export const hasService = name => !!config[name] && (name === "api" || !guestToken);
export const addressOf = name => config[name];

export async function loadConfig() {
  const response = await fetch(`config.json?t=${Date.now()}`);
  Object.assign(config, await response.json());
  // On this PC the page and the service come from one local server (admin.mjs local, the gates).
  if (!config.api && location.hostname === "127.0.0.1") {
    config.api = location.origin;
  }
}

export function newKey() {
  return [...crypto.getRandomValues(new Uint8Array(12))].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function call(operation, given = {}, { key = newKey(), service = "api" } = {}) {
  let response;
  try {
    response = await fetch(`${config[service]}/v1/${operation}`, {
      method: "POST", body: JSON.stringify(given), signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${readToken()}`, "X-Request-Key": key },
    });
  } catch (error) {
    throw new ApiError(0, "Нет связи с сервисом");
  }
  const received = await response.json().catch(() => null);
  if (!received && response.ok) {
    throw new ApiError(0, "Ответ сервиса пришёл не целиком");
  }
  const answer = received || {};
  if (!response.ok) {
    throw new ApiError(response.status, answer.error || `Сервис ответил ошибкой ${response.status}`, answer);
  }
  return answer;
}

export async function readPicture(id, { service = "api" } = {}) {
  const response = await fetch(`${config[service]}/v1/file/${id}`, { headers: { Authorization: `Bearer ${readToken()}` } });
  if (!response.ok) {
    throw new ApiError(response.status, "Картинка не загрузилась");
  }
  return response.blob();
}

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
  const isReady = scale === 1 && /^image\/(png|jpeg|webp|gif)$/.test(file.type) && file.size < BOARD_RULES.partBytes * 2;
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
  if (blob.size > BOARD_RULES.fileBytes) {
    throw new Error(`«${name}» больше ${Math.round(BOARD_RULES.fileBytes / 1048576)} МБ. Положите его на Google Диск и вставьте ссылку`);
  }
  const { id } = await call("file_start", { board, name, type: blob.type });
  const parts = Math.ceil(blob.size / BOARD_RULES.partBytes);
  for (let part = 0; part < parts; part++) {
    const address = await blobToAddress(blob.slice(part * BOARD_RULES.partBytes, (part + 1) * BOARD_RULES.partBytes));
    await call("file_part", { file: id, part, data: address.slice(address.indexOf(",") + 1) });
    onProgress((part + 1) / parts);
  }
  await call("file_done", { file: id });
  return { file: id, name };
}
