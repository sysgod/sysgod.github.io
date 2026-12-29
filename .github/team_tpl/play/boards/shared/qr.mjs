// QR codes without a library (ISO 18004): bytes, correction level M, versions 1 to 10, that is up to 213 letters of an address.
//   qrMatrix("https://…") -> rows of booleans, true = dark       qrPath(matrix) -> svg path, one unit per point
const VERSIONS = [
  // correction words in a block, [how many blocks, data words in each], places of the small squares
  null,
  [10, [[1, 16]], []], [16, [[1, 28]], [6, 18]], [26, [[1, 44]], [6, 22]], [18, [[2, 32]], [6, 26]], [24, [[2, 43]], [6, 30]],
  [16, [[4, 27]], [6, 34]], [18, [[4, 31]], [6, 22, 38]], [22, [[2, 38], [2, 39]], [6, 24, 42]], [22, [[3, 36], [2, 37]], [6, 26, 46]],
  [26, [[4, 43], [1, 44]], [6, 28, 50]],
];
const MASKS = [(row, column) => (row + column) % 2 === 0, row => row % 2 === 0, (row, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0, (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => (row * column) % 2 + (row * column) % 3 === 0, (row, column) => ((row * column) % 2 + (row * column) % 3) % 2 === 0,
  (row, column) => ((row + column) % 2 + (row * column) % 3) % 2 === 0];

// ---------------------------------------------------------------- correction words, field of 256 numbers

const POWERS = new Uint8Array(512);
const LOGS = new Uint8Array(256);
for (let i = 0, value = 1; i < 255; i++) {
  POWERS[i] = value;
  POWERS[i + 255] = value;
  LOGS[value] = i;
  value = value << 1 ^ (value & 128 ? 0x11d : 0);
}
const times = (first, second) => (first && second ? POWERS[LOGS[first] + LOGS[second]] : 0);

function correctionOf(data, count) {
  let divisor = [1];
  for (let i = 0; i < count; i++) {
    const next = [...divisor, 0];
    divisor.forEach((value, index) => {
      next[index + 1] ^= times(value, POWERS[i]);
    });
    divisor = next;
  }
  const rest = [...data, ...new Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = rest[i];
    divisor.forEach((value, index) => {
      rest[i + index] ^= times(value, factor);
    });
  }
  return rest.slice(data.length);
}

// ---------------------------------------------------------------- the words

function wordsOf(bytes, version) {
  const [correction, groups] = VERSIONS[version];
  const capacity = groups.reduce((sum, [blocks, size]) => sum + blocks * size, 0);
  const bits = [];
  const put = (value, length) => {
    for (let i = length - 1; i >= 0; i--) {
      bits.push(value >> i & 1);
    }
  };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach(byte => put(byte, 8));
  put(0, Math.min(4, capacity * 8 - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  const words = Array.from({ length: bits.length / 8 }, (_, index) => parseInt(bits.slice(index * 8, index * 8 + 8).join(""), 2));
  for (let i = 0; words.length < capacity; i++) {
    words.push(i % 2 ? 0x11 : 0xec);
  }
  let from = 0;
  const blocks = groups.flatMap(([count, size]) => Array.from({ length: count }, () => {
    const data = words.slice(from, from + size);
    from += size;
    return { data, extra: correctionOf(data, correction) };
  }));
  const longest = Math.max(...blocks.map(block => block.data.length));
  const mixed = [];
  for (let i = 0; i < longest; i++) {
    blocks.forEach(({ data }) => i < data.length && mixed.push(data[i]));
  }
  for (let i = 0; i < correction; i++) {
    blocks.forEach(({ extra }) => mixed.push(extra[i]));
  }
  return mixed;
}

// ---------------------------------------------------------------- the picture

function withCheck(value, length, divisor, checkLength) {
  let rest = value << checkLength;
  for (let i = length - 1; i >= 0; i--) {
    if (rest >> i + checkLength & 1) {
      rest ^= divisor << i;
    }
  }
  return value << checkLength | rest;
}

function emptyPicture(version) {
  const side = version * 4 + 17;
  const picture = Array.from({ length: side }, () => new Array(side).fill(null));
  const square = (top, left, size, isDark) => {
    for (let row = -1; row <= size; row++) {
      for (let column = -1; column <= size; column++) {
        if (picture[top + row]?.[left + column] !== undefined) {
          picture[top + row][left + column] = isDark(row, column);
        }
      }
    }
  };
  const isFinder = (row, column) => row >= 0 && row < 7 && column >= 0 && column < 7
    && (Math.max(Math.abs(row - 3), Math.abs(column - 3)) !== 2);
  square(0, 0, 7, isFinder);
  square(0, side - 7, 7, isFinder);
  square(side - 7, 0, 7, isFinder);
  const [, , places] = VERSIONS[version];
  const last = places[places.length - 1];
  for (const row of places) {
    for (const column of places) {
      if (!(row === 6 && column === 6) && !(row === 6 && column === last) && !(row === last && column === 6)) {
        for (let i = -2; i <= 2; i++) {
          for (let j = -2; j <= 2; j++) {
            picture[row + i][column + j] = Math.max(Math.abs(i), Math.abs(j)) !== 1;
          }
        }
      }
    }
  }
  for (let i = 8; i < side - 8; i++) {
    picture[6][i] = i % 2 === 0;
    picture[i][6] = i % 2 === 0;
  }
  return picture;
}

function putSettings(picture, version, mask) {
  const side = picture.length;
  const format = withCheck(mask, 5, 0x537, 10) ^ 0x5412;   // level M is written as 00
  const bit = index => !!(format >> index & 1);
  for (let i = 0; i < 15; i++) {
    const row = i < 6 ? i : i < 8 ? i + 1 : side - 15 + i;
    picture[row][8] = bit(i);
    const column = i < 8 ? side - 1 - i : i === 8 ? 7 : 14 - i;
    picture[8][column] = bit(i);
  }
  picture[side - 8][8] = true;
  if (version >= 7) {
    const words = withCheck(version, 6, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const isDark = !!(words >> i & 1);
      picture[Math.floor(i / 3)][side - 11 + i % 3] = isDark;
      picture[side - 11 + i % 3][Math.floor(i / 3)] = isDark;
    }
  }
}

function putWords(picture, words, mask) {
  const side = picture.length;
  const isHidden = MASKS[mask];
  let index = 0;
  let isUp = true;
  for (let right = side - 1; right > 0; right -= right === 8 ? 3 : 2) {
    const start = right === 6 ? 5 : right;
    for (let i = 0; i < side; i++) {
      const row = isUp ? side - 1 - i : i;
      for (const column of [start, start - 1]) {
        if (picture[row][column] === null) {
          const isDark = !!(words[index >> 3] >> 7 - (index & 7) & 1);
          picture[row][column] = isDark !== isHidden(row, column);
          index += 1;
        }
      }
    }
    isUp = !isUp;
  }
}

// The less a picture looks like its own signs, the easier it is to read.
function penaltyOf(picture) {
  const side = picture.length;
  let penalty = 0;
  let dark = 0;
  const readLine = at => {
    let run = 0;
    let letters = "";
    for (let i = 0; i < side; i++) {
      run = i && at(i) === at(i - 1) ? run + 1 : 1;
      penalty += run === 5 ? 3 : run > 5 ? 1 : 0;
      letters += at(i) ? "1" : "0";
    }
    penalty += 40 * [...letters.matchAll(/(?=10111010000|00001011101)/g)].length;
  };
  for (let i = 0; i < side; i++) {
    readLine(place => picture[i][place]);
    readLine(place => picture[place][i]);
    for (let j = 0; j < side; j++) {
      dark += picture[i][j] ? 1 : 0;
      const isBlock = i && j && picture[i][j] === picture[i - 1][j] && picture[i][j] === picture[i][j - 1]
        && picture[i][j] === picture[i - 1][j - 1];
      penalty += isBlock ? 3 : 0;
    }
  }
  return penalty + 10 * Math.floor(Math.abs(dark * 20 / side ** 2 - 10));
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = VERSIONS.findIndex((known, index) => known
    && known[1].reduce((sum, [blocks, size]) => sum + blocks * size, 0) >= bytes.length + (index < 10 ? 2 : 3));
  if (version < 0) {
    throw new Error("Для QR-кода это слишком длинно");
  }
  const words = wordsOf(bytes, version);
  let best = null;
  for (let mask = 0; mask < MASKS.length; mask++) {
    const picture = emptyPicture(version);
    putSettings(picture, version, mask);
    putWords(picture, words, mask);
    const penalty = penaltyOf(picture);
    if (!best || penalty < best.penalty) {
      best = { picture, penalty };
    }
  }
  return best.picture;
}

export const qrPath = matrix => matrix.flatMap((row, top) => row.map((isDark, left) => (isDark ? `M${left} ${top}h1v1h-1z` : ""))).join("");
