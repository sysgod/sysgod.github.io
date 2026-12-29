// The board of FigJam (clipboard and .jam file) as plain data. The file carries its own description of every field ("kiwi" schema), then
// one
// message written by it. Untrusted: sizes, counts and depth are limited, an unknown field stops the reading with an error in words.
import { unpacked } from "./zip.mjs";

const LARGEST = 60 * 1024 * 1024;
const MOST_VALUES = 3000000;
const DEEPEST = 60;
const SIMPLE = ["bool", "byte", "int", "uint", "float", "string", "int64", "uint64"];
const ZSTD = [0x28, 0xb5, 0x2f, 0xfd];
const STRUCT = 1;
const ENUM = 0;
const numbers = new DataView(new ArrayBuffer(4));

class ByteReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.place = 0;
    this.spent = 0;
  }

  byte() {
    if (this.place >= this.bytes.length) {
      throw new Error("данные FigJam обрываются");
    }
    return this.bytes[this.place++];
  }

  count() {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = this.byte();
      value |= (byte & 127) << shift;
      if (!(byte & 128)) {
        break;
      }
    }
    return value >>> 0;
  }

  whole() {
    const value = this.count();
    return value & 1 ? ~(value >>> 1) : value >>> 1;
  }

  large() {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      const byte = this.byte();
      value |= BigInt(byte & 127) << shift;
      if (!(byte & 128)) {
        break;
      }
    }
    return Number(value);
  }

  // The exponent stands first, so a zero takes one byte.
  fraction() {
    const first = this.byte();
    if (first === 0) {
      return 0;
    }
    const bits = first | (this.byte() << 8) | (this.byte() << 16) | (this.byte() << 24);
    numbers.setUint32(0, ((bits << 23) | (bits >>> 9)) >>> 0);
    return numbers.getFloat32(0);
  }

  words() {
    const end = this.bytes.indexOf(0, this.place);
    if (end < 0) {
      throw new Error("данные FigJam обрываются");
    }
    const text = new TextDecoder().decode(this.bytes.subarray(this.place, end));
    this.place = end + 1;
    return text;
  }
}

export function readSchema(bytes) {
  const reader = new ByteReader(bytes);
  const total = reader.count();
  if (total > 5000) {
    throw new Error("описание данных FigJam слишком большое");
  }
  return Array.from({ length: total }, () => {
    const [name, kind] = [reader.words(), reader.byte()];
    const size = reader.count();
    if (size > 5000) {
      throw new Error("описание данных FigJam слишком большое");
    }
    const fields = Array.from({ length: size }, () => ({ name: reader.words(), type: reader.whole(), isList: !!(reader.byte() & 1),
      number: reader.count() }));
    return { name, kind, fields, byNumber: new Map(fields.map(field => [field.number, field])) };
  });
}

function readValue(reader, schema, type, depth) {
  if (type < 0) {
    const simple = SIMPLE[~type];
    return simple === "bool" ? !!reader.byte() : simple === "byte" ? reader.byte() : simple === "int" ? reader.whole()
      : simple === "uint" ? reader.count() : simple === "float" ? reader.fraction() : simple === "string" ? reader.words() : reader.large();
  }
  const definition = schema[type];
  if (!definition || depth > DEEPEST) {
    throw new Error("данные FigJam записаны незнакомым способом");
  }
  if (definition.kind === ENUM) {
    return definition.byNumber.get(reader.count())?.name || "";
  }
  const value = Object.create(null);
  if (definition.kind === STRUCT) {
    definition.fields.forEach(field => {
      value[field.name] = readField(reader, schema, field, depth);
    });
    return value;
  }
  for (let number = reader.count(); number; number = reader.count()) {
    const field = definition.byNumber.get(number);
    if (!field) {
      throw new Error("данные FigJam записаны незнакомым способом");
    }
    value[field.name] = readField(reader, schema, field, depth);
  }
  return value;
}

function readField(reader, schema, { type, isList }, depth) {
  reader.spent += 1;
  if (reader.spent > MOST_VALUES) {
    throw new Error("доска FigJam слишком большая");
  }
  if (!isList) {
    return readValue(reader, schema, type, depth + 1);
  }
  const size = reader.count();
  if (size > reader.bytes.length - reader.place) {
    throw new Error("данные FigJam обрываются");
  }
  if (SIMPLE[~type] === "byte") {
    reader.place += size;
    return reader.bytes.subarray(reader.place - size, reader.place);
  }
  return Array.from({ length: size }, () => {
    reader.spent += 1;
    return readValue(reader, schema, type, depth + 1);
  });
}

async function opened(chunk) {
  if (ZSTD.every((byte, index) => chunk[index] === byte)) {
    throw new Error("эта версия FigJam сжимает данные способом, который браузер не читает. Сохраните доску как PDF и загрузите его");
  }
  try {
    return await unpacked(chunk, "deflate-raw", LARGEST);
  } catch (error) {
    throw new Error("данные FigJam повреждены или слишком большие. Сохраните доску как PDF и загрузите его");
  }
}

// -> the message: { nodeChanges: [...] }
export async function readFig(bytes) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 8));
  if (!/^fig-(kiwi|jam)/.test(head)) {
    throw new Error("это не данные FigJam");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  for (let place = 12; place + 4 <= bytes.length && chunks.length < 4;) {
    const size = view.getUint32(place, true);
    if (size > bytes.length - place - 4) {
      throw new Error("данные FigJam обрываются");
    }
    chunks.push(bytes.subarray(place + 4, place + 4 + size));
    place += 4 + size;
  }
  if (chunks.length < 2) {
    throw new Error("в данных FigJam нет описания полей. Сохраните доску как PDF и загрузите его");
  }
  const schema = readSchema(await opened(chunks[0]));
  const root = schema.findIndex(definition => definition.name === "Message");
  if (root < 0) {
    throw new Error("данные FigJam записаны незнакомым способом");
  }
  return readValue(new ByteReader(await opened(chunks[1])), schema, root, 0);
}
