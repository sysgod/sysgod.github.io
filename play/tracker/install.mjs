// The page as an app on a phone or a computer: works offline, has an icon, sends notifications. Server: Tools/ServiceKit/push.mjs.
// Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
//   startApp({ onInstallable(isPossible), onNetwork(isOnline), onUpdate(reload) });      once, when the page starts
//     onUpdate: a newer page lies on the site; show a button, never reload by yourself: the person may be writing
//   await install();                                                   true when the person agreed
//   await notifications.state() -> "on" | "off" | "blocked" | "missing";  await notifications.turnOn(call);  await notifications.turnOff(call);
let installEvent = null;
const LOOK_MS = 30 * 60000;
const CALM_MS = 5000;

// files.json is written at publishing (Tools/ServiceKit/page_files.mjs): the version and a mark of every file. A folder on a PC has none.
async function siteFiles() {
  const answer = await fetch(`files.json?t=${Date.now()}`, { cache: "no-store" }).catch(() => null);
  const found = answer?.ok ? await answer.json().catch(() => null) : null;
  return found?.version && found.files ? found : null;
}

async function watchVersion(onUpdate) {
  const running = await siteFiles();
  if (!running) {
    return;
  }
  const keep = files => navigator.serviceWorker?.controller?.postMessage({ keepWhole: files });
  if (!navigator.connection?.saveData) {
    keep(running);
  }
  let lastLook = Date.now();
  let isTold = false;
  const look = async () => {
    if (isTold || document.hidden || Date.now() - lastLook < LOOK_MS) {
      return;
    }
    lastLook = Date.now();
    const now = await siteFiles();
    if (now && now.version !== running.version) {
      isTold = true;
      onUpdate(() => location.reload());
    }
  };
  document.addEventListener("visibilitychange", look);
  setInterval(look, LOOK_MS / 6);
}

export function startApp({ onInstallable = () => {}, onNetwork = () => {}, onUpdate = () => {} } = {}) {
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(error => console.warn("sw", error.message));
  }
  setTimeout(() => watchVersion(onUpdate), CALM_MS);
  addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installEvent = event;
    onInstallable(true);
  });
  addEventListener("appinstalled", () => {
    installEvent = null;
    onInstallable(false);
  });
  addEventListener("online", () => onNetwork(true));
  addEventListener("offline", () => onNetwork(false));
  onNetwork(navigator.onLine);
}

export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

// Safari has no install question: the person adds the page by hand, so the page must say how.
export const installHint = () => (/iPhone|iPad/.test(navigator.userAgent) && !isInstalled()
  ? "Нажмите «Поделиться», потом «На экран Домой»" : "");

export async function install() {
  if (!installEvent) {
    return false;
  }
  installEvent.prompt();
  const { outcome } = await installEvent.userChoice;
  return outcome === "accepted";
}

const toBase64Url = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}

export const notifications = {
  async state() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      return "missing";
    }
    if (Notification.permission === "denied") {
      return "blocked";
    }
    return await currentSubscription() ? "on" : "off";
  },
  async turnOn(call) {
    const { key } = await call("push_key", {});
    if (!key) {
      throw new Error("Уведомления в браузер ещё не включены на сервере");
    }
    if (await Notification.requestPermission() !== "granted") {
      throw new Error("Браузер не дал показывать уведомления. Разрешите их рядом с адресом страницы");
    }
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await call("push_on", { endpoint: subscription.endpoint, public_key: toBase64Url(subscription.getKey("p256dh")),
      secret: toBase64Url(subscription.getKey("auth")), device: navigator.userAgentData?.platform || navigator.platform || "" });
  },
  async turnOff(call) {
    const subscription = await currentSubscription();
    if (subscription) {
      await call("push_off", { endpoint: subscription.endpoint });
      await subscription.unsubscribe();
    }
  },
};
