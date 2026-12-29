// What the others see instead of the plain camera: everything around the face blurred, or another light. All of it happens in this browser.
// Where the camera or the system can blur the background itself, they do it. Otherwise an oval in the middle stays sharp: a page without a
// trained model cannot tell a shoulder from a chair, and it says so in the window.
const SIZE = { width: 640, height: 360 };
const FRAME_MS = 50;
// The picture goes down by halves, so every dot is the middle of what it covers, and comes up again from so few dots that no letter is
// left.
const STEPS = [320, 160, 80, 40, 20];
const OVAL = { across: 0.27, down: 0.5, middle: 0.52 };

export const FILTERS = { plain: "Как есть", gray: "Чёрно-белый", warm: "Тёплый", cool: "Холодный", bright: "Светлее" };
const LIGHT = { gray: ["saturation", "#808080"], warm: ["soft-light", "#ffb35c"], cool: ["soft-light", "#5ca8ff"],
  bright: ["screen", "#2e2e2e"] };

const sheet = (width, height) => {
  const canvas = document.createElement("canvas");
  return Object.assign(canvas, { width, height });
};

export async function blursItself(track, isOn) {
  const able = track.getCapabilities?.().backgroundBlur;
  if (!Array.isArray(able) || !able.includes(isOn)) {
    return false;
  }
  return track.applyConstraints({ advanced: [{ backgroundBlur: isOn }] }).then(() => track.getSettings().backgroundBlur === isOn,
    () => false);
}

// Paints one frame of `source` as the others see it. Pure enough to be looked at by a gate.
export function paintLook(context, source, { isBlurred, filter }, tools) {
  const { width, height } = context.canvas;
  const { coarse, mask } = tools;
  context.globalCompositeOperation = "source-over";
  if (isBlurred) {
    const smallest = coarse.reduce((before, step) => {
      step.getContext("2d").drawImage(before, 0, 0, step.width, step.height);
      return step;
    }, source);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(smallest, 0, 0, width, height);
    const face = mask.getContext("2d");
    face.globalCompositeOperation = "source-over";
    face.clearRect(0, 0, width, height);
    face.save();
    face.translate(width / 2, height * OVAL.middle);
    face.scale(width * OVAL.across, height * OVAL.down);
    const edge = face.createRadialGradient(0, 0, 0.72, 0, 0, 1);
    edge.addColorStop(0, "#000000ff");
    edge.addColorStop(1, "#00000000");
    face.fillStyle = edge;
    face.fillRect(-1, -1, 2, 2);
    face.restore();
    face.globalCompositeOperation = "source-in";
    face.drawImage(source, 0, 0, width, height);
    context.drawImage(mask, 0, 0);
  } else {
    context.drawImage(source, 0, 0, width, height);
  }
  if (LIGHT[filter]) {
    const [mode, color] = LIGHT[filter];
    context.globalCompositeOperation = mode;
    context.fillStyle = color;
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = "source-over";
  }
}

export const lookTools = ({ width, height } = SIZE) => ({
  coarse: STEPS.map(wide => sheet(wide, Math.round(wide * height / width))), mask: sheet(width, height) });

// -> for call.setLook: (track) -> { track, stop() }, or null when the plain camera goes out.
export function cameraLook({ isBlurred, filter = "plain" }) {
  if (!isBlurred && filter === "plain") {
    return null;
  }
  return async track => {
    const isDone = isBlurred && await blursItself(track, true);
    const player = Object.assign(document.createElement("video"), { muted: true, playsInline: true, srcObject: new MediaStream([track]) });
    await player.play().catch(() => {});
    const canvas = sheet(SIZE.width, SIZE.height);
    const context = canvas.getContext("2d");
    const tools = lookTools();
    const paint = () => player.videoWidth && paintLook(context, player, { isBlurred: isBlurred && !isDone, filter }, tools);
    const timer = setInterval(paint, FRAME_MS);
    paint();
    const [shown] = canvas.captureStream(1000 / FRAME_MS).getVideoTracks();
    return { track: shown, stop: () => {
      clearInterval(timer);
      shown.stop();
      player.srcObject = null;
      isDone && track.readyState === "live" && blursItself(track, false);
    } };
  };
}
