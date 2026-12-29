// A small QR code encoder of our own (ISO 18004): bytes, correction level L, versions 1-15. Enough for the key of a code application.
// Checked against an independent reader in Tools/Tracker/test/account_page_gate.mjs.
const CORRECTION = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6];
const MASKS = [(x, y) => (x + y) % 2, (_, y) => y % 2, (x, _) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
  (x, y) => (x * y) % 2 + (x * y) % 3, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2];
const LEVEL_L = 1;

// Places of the small squares: evenly from the far edge, the first one always at 6.
function squarePlaces(version) {
  if (version === 1) {
    return [];
  }
  const count = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  return [6, ...Array.from({ length: count - 1 }, (_, index) => version * 4 + 10 - (count - 2 - index) * step)];
}

function capacity(version) {
  const squares = version === 1 ? 0 : Math.floor(version / 7) + 2;
  const bits = (16 * version + 128) * version + 64 - (squares ? (25 * squares - 10) * squares - 55 : 0) - (version >= 7 ? 36 : 0);
  return Math.floor(bits / 8);
}

// ---------------------------------------------------------------- correction (Reed-Solomon over GF(256))

function multiply(first, second) {
  let product = 0;
  for (let i = 7; i >= 0; i--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11D);
    product ^= ((second >>> i) & 1) * first;
  }
  return product;
}

function divisorOf(degree) {
  const divisor = Array.from({ length: degree }, (_, index) => (index === degree - 1 ? 1 : 0));
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = multiply(divisor[j], root) ^ (divisor[j + 1] || 0);
    }
    root = multiply(root, 2);
  }
  return divisor;
}

function correctionOf(data, divisor) {
  const rest = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    divisor.forEach((part, index) => {
      rest[index] ^= multiply(part, factor);
    });
  }
  return rest;
}

// ---------------------------------------------------------------- the text as words of the code

function pickVersion(length) {
  for (let version = 1; version <= CORRECTION.length; version++) {
    const room = capacity(version) - CORRECTION[version - 1] * BLOCKS[version - 1];
    if (4 + (version < 10 ? 8 : 16) + length * 8 <= room * 8) {
      return { version, room };
    }
  }
  throw new Error("Текст слишком длинный для QR-кода");
}

function makeWords(bytes, { version, room }) {
  const bits = [];
  const add = (value, count) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((value >>> i) & 1);
    }
  };
  add(4, 4);
  add(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach(byte => add(byte, 8));
  add(0, Math.min(4, room * 8 - bits.length));
  add(0, (8 - bits.length % 8) % 8);
  for (let filler = 0xEC; bits.length < room * 8; filler ^= 0xEC ^ 0x11) {
    add(filler, 8);
  }
  const words = [];
  for (let i = 0; i < bits.length; i += 8) {
    words.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  }
  return words;
}

// The words go into the picture block by block, mixed: a scratch then spoils a little of each block.
function mixBlocks(words, version) {
  const count = BLOCKS[version - 1];
  const extra = CORRECTION[version - 1];
  const whole = capacity(version);
  const shortBlocks = count - whole % count;
  const shortLength = Math.floor(whole / count) - extra;
  const divisor = divisorOf(extra);
  let start = 0;
  const blocks = Array.from({ length: count }, (_, index) => {
    const data = words.slice(start, start + shortLength + (index < shortBlocks ? 0 : 1));
    start += data.length;
    return { data, correction: correctionOf(data, divisor) };
  });
  const mixed = [];
  for (let i = 0; i <= shortLength; i++) {
    blocks.filter(block => i < block.data.length).forEach(block => mixed.push(block.data[i]));
  }
  for (let i = 0; i < extra; i++) {
    blocks.forEach(block => mixed.push(block.correction[i]));
  }
  return mixed;
}

// ---------------------------------------------------------------- the picture

function drawFrame(version) {
  const size = version * 4 + 17;
  const dark = Array.from({ length: size }, () => Array(size).fill(0));
  const taken = Array.from({ length: size }, () => Array(size).fill(false));
  const put = (x, y, value) => {
    if (x >= 0 && y >= 0 && x < size && y < size) {
      dark[y][x] = Number(value);
      taken[y][x] = true;
    }
  };
  for (let i = 0; i < size; i++) {
    put(6, i, i % 2 === 0);
    put(i, 6, i % 2 === 0);
  }
  for (const [centerX, centerY] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let y = -4; y <= 4; y++) {
      for (let x = -4; x <= 4; x++) {
        const ring = Math.max(Math.abs(x), Math.abs(y));
        put(centerX + x, centerY + y, ring !== 2 && ring !== 4);
      }
    }
  }
  const places = squarePlaces(version);
  const last = places.length - 1;
  places.forEach((centerY, row) => places.forEach((centerX, column) => {
    if ((row === 0 && column === 0) || (row === 0 && column === last) || (row === last && column === 0)) {
      return;
    }
    for (let y = -2; y <= 2; y++) {
      for (let x = -2; x <= 2; x++) {
        put(centerX + x, centerY + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
      }
    }
  }));
  return { size, dark, taken, put };
}

function drawFormat({ size, put }, mask) {
  const data = LEVEL_L << 3 | mask;
  let rest = data;
  for (let i = 0; i < 10; i++) {
    rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  }
  const bits = (data << 10 | rest) ^ 0x5412;
  const bit = index => (bits >>> index) & 1;
  for (let i = 0; i <= 5; i++) {
    put(8, i, bit(i));
  }
  put(8, 7, bit(6));
  put(8, 8, bit(7));
  put(7, 8, bit(8));
  for (let i = 9; i < 15; i++) {
    put(14 - i, 8, bit(i));
  }
  for (let i = 0; i < 8; i++) {
    put(size - 1 - i, 8, bit(i));
  }
  for (let i = 8; i < 15; i++) {
    put(8, size - 15 + i, bit(i));
  }
  put(8, size - 8, 1);
}

function drawVersion({ size, put }, version) {
  if (version < 7) {
    return;
  }
  let rest = version;
  for (let i = 0; i < 12; i++) {
    rest = (rest << 1) ^ ((rest >>> 11) * 0x1F25);
  }
  const bits = version << 12 | rest;
  for (let i = 0; i < 18; i++) {
    const value = (bits >>> i) & 1;
    put(size - 11 + i % 3, Math.floor(i / 3), value);
    put(Math.floor(i / 3), size - 11 + i % 3, value);
  }
}

function drawWords({ size, dark, taken }, words) {
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) {
      right = 5;
    }
    for (let step = 0; step < size; step++) {
      for (const x of [right, right - 1]) {
        const isUp = ((right + 1) & 2) === 0;
        const y = isUp ? size - 1 - step : step;
        if (!taken[y][x] && index < words.length * 8) {
          dark[y][x] = (words[index >>> 3] >>> (7 - (index & 7))) & 1;
          index += 1;
        }
      }
    }
  }
}

// Long lines of one colour and solid squares are hard for a camera: the mask with the fewest of them is taken.
function badness(dark) {
  const { length: size } = dark;
  let sum = 0;
  for (let y = 0; y < size; y++) {
    let [rowRun, columnRun] = [1, 1];
    for (let x = 1; x < size; x++) {
      rowRun = dark[y][x] === dark[y][x - 1] ? rowRun + 1 : 1;
      columnRun = dark[x][y] === dark[x - 1][y] ? columnRun + 1 : 1;
      sum += [rowRun, columnRun].reduce((total, run) => total + (run === 5 ? 3 : run > 5 ? 1 : 0), 0);
      if (y && dark[y][x] === dark[y][x - 1] && dark[y][x] === dark[y - 1][x] && dark[y][x] === dark[y - 1][x - 1]) {
        sum += 3;
      }
    }
  }
  return sum;
}

export function qrRows(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const picked = pickVersion(bytes.length);
  const words = mixBlocks(makeWords(bytes, picked), picked.version);
  const pictures = MASKS.map((isTurned, mask) => {
    const frame = drawFrame(picked.version);
    drawFormat(frame, mask);
    drawVersion(frame, picked.version);
    drawWords(frame, words);
    return frame.dark.map((row, y) => row.map((value, x) => (!frame.taken[y][x] && isTurned(x, y) === 0 ? 1 - value : value)));
  });
  return pictures.reduce((best, picture) => (badness(picture) < badness(best) ? picture : best));
}

// Dark on white with a white frame, also on a dark page: cameras read it only this way.
export function qrPicture(text) {
  const rows = qrRows(text);
  const size = rows.length + 8;
  const path = rows.flatMap((row, y) => row.map((value, x) => (value ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");
  return `<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR-код ключа"><path fill="#fff" d="M0
    0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
}
