// Short sounds when somebody else puts a thing on the board or takes it away. Off until the person turns them on.
import { preferences } from "./preferences.mjs";

const TONES = { created: [523, 784], deleted: [440, 294] };
const NOTE_S = 0.09;
const LOUDNESS = 0.08;
const PAUSE_MS = 400;
let audio = null;
let playedAt = -Infinity;

export function playSound(name) {
  const now = performance.now();
  if (now - playedAt < PAUSE_MS) {
    return;
  }
  playedAt = now;
  try {
    audio ||= new AudioContext();
    audio.resume?.();
    TONES[name].forEach((height, index) => {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      const start = audio.currentTime + index * NOTE_S;
      tone.frequency.value = height;
      volume.gain.setValueAtTime(LOUDNESS, start);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_S * 1.8);
      tone.connect(volume).connect(audio.destination);
      tone.start(start);
      tone.stop(start + NOTE_S * 2);
    });
  } catch {
    // No sound on this device: the board shows the same.
  }
}

export function soundOfOthers({ created, deleted }) {
  if (preferences.get("hasSounds") && (created || deleted)) {
    playSound(created >= deleted ? "created" : "deleted");
  }
}
