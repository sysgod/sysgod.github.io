// Music while a timer runs. Every melody is played by the browser itself from a few rules, no files are loaded and nobody's work is used.
// Each person may switch it off for themselves; the choice stays in this browser.
const SILENT = "boards.timer.silent";
const AHEAD_S = 0.6;
const STEP_MS = 200;
const FADE_S = 0.8;
const LOUDNESS = 0.16;
const CHORDS = [[261.6, 329.6, 392], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]];
const FIVE = [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];

export const isSilent = () => localStorage.getItem(SILENT) === "1";

function note(audio, out, { height, at, seconds, loud = 0.2, shape = "sine", attack = 0.02 }) {
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.type = shape;
  tone.frequency.value = height;
  volume.gain.setValueAtTime(0.0001, at);
  volume.gain.exponentialRampToValueAtTime(loud, at + attack);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  tone.connect(volume).connect(out);
  tone.start(at);
  tone.stop(at + seconds + 0.05);
}

// beat = seconds between two steps; play(step, at) puts the notes of this step on the clock of the sound card.
const MELODIES = {
  calm: { beat: 4, play: (audio, out, step, at) => CHORDS[step % 4].forEach((height, index) =>
    note(audio, out, { height, at: at + index * 0.12, seconds: 4.6, loud: 0.16, shape: "triangle", attack: 1.2 })) },
  piano: { beat: 0.5, play: (audio, out, step, at) => {
    const chord = CHORDS[Math.floor(step / 8) % 4];
    note(audio, out, { height: chord[[0, 1, 2, 1, 2, 1, 0, 1][step % 8]] * 2, at, seconds: 1.4, loud: 0.2, shape: "triangle" });
    step % 8 === 0 && note(audio, out, { height: chord[0] / 2, at, seconds: 3.4, loud: 0.22 });
  } },
  ticking: { beat: 1, play: (audio, out, step, at) => note(audio, out,
    { height: step % 2 ? 900 : 1250, at, seconds: 0.05, loud: 0.3, shape: "square", attack: 0.002 }) },
  bright: { beat: 0.25, play: (audio, out, step, at) => {
    const place = (step * 5 + Math.floor(step / 16) * 3) % FIVE.length;
    step % 4 === 3 || note(audio, out, { height: FIVE[place], at, seconds: 0.35, loud: 0.14, shape: "triangle" });
    step % 4 === 0 && note(audio, out, { height: CHORDS[Math.floor(step / 16) % 4][0] / 2, at, seconds: 0.4, loud: 0.24 });
  } },
  waves: { beat: 7, play: (audio, out, step, at) => {
    const length = 7.5;
    const noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
    const [source, filter, volume] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createGain()];
    Object.assign(source, { buffer: noise, loop: true });
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(250, at);
    filter.frequency.linearRampToValueAtTime(900 + (step % 3) * 200, at + length * 0.45);
    filter.frequency.linearRampToValueAtTime(250, at + length);
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.linearRampToValueAtTime(0.5, at + length * 0.45);
    volume.gain.linearRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(volume).connect(out);
    source.start(at);
    source.stop(at + length);
  } },
};

export class TimerMusic {
  constructor(onChange = () => {}) {
    this.onChange = onChange;
    this.name = "";
  }

  get isPlaying() {
    return !!this.audio && this.audio.state === "running";
  }

  // A browser lets a page sound only after a press on it; until then the row shows «Включить звук».
  get isWaiting() {
    return !!this.audio && this.audio.state === "suspended";
  }

  // Called with what should sound now: "" is silence. Asked many times, it starts once.
  play(name) {
    const wanted = isSilent() || !Object.hasOwn(MELODIES, name || "") ? "" : name;
    if (wanted === this.name) {
      return;
    }
    this.stop();
    this.name = wanted;
    if (!wanted) {
      return;
    }
    const audio = new AudioContext();
    const out = audio.createGain();
    out.gain.setValueAtTime(0.0001, audio.currentTime);
    out.gain.linearRampToValueAtTime(LOUDNESS, audio.currentTime + FADE_S);
    out.connect(audio.destination);
    Object.assign(this, { audio, out, step: 0, next: audio.currentTime + 0.1 });
    audio.onstatechange = () => this.audio === audio && this.onChange();
    this.timer = setInterval(() => this.fill(), STEP_MS);
    this.fill();
    audio.resume();
  }

  fill() {
    const { audio, out } = this;
    const { beat, play } = MELODIES[this.name];
    if (audio.state !== "running") {
      this.next = audio.currentTime + 0.1;
      return;
    }
    while (this.next < audio.currentTime + AHEAD_S) {
      play(audio, out, this.step, this.next);
      this.step += 1;
      this.next += beat;
    }
  }

  wake() {
    this.audio?.resume();
  }

  stop() {
    const { audio, out } = this;
    clearInterval(this.timer);
    this.name = "";
    this.audio = null;
    if (audio) {
      audio.onstatechange = null;
      out.gain.cancelScheduledValues(audio.currentTime);
      out.gain.setValueAtTime(out.gain.value, audio.currentTime);
      out.gain.linearRampToValueAtTime(0, audio.currentTime + 0.3);
      setTimeout(() => audio.close(), 500);
    }
  }

  setSilent(isOn) {
    localStorage.setItem(SILENT, isOn ? "1" : "");
    isOn && this.stop();
    this.onChange();
  }
}
