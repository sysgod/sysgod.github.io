// A PDF of pictures, one page each, written by hand: no library to load. pages: [{ jpeg: Uint8Array, across, down, width, height }],
// across and down in pixels of the picture, width and height of the sheet in points (1/72 inch).
const encoder = new TextEncoder();

// The title is written in UTF-16, so any language reads right in the window of the reader.
const wideText = text => `<FEFF${[...String(text)].flatMap(letter => letter.split("")).map(unit => unit.charCodeAt(0).toString(16)
  .padStart(4, "0")).join("").toUpperCase()}>`;

export function buildPdf(pages, { title = "" } = {}) {
  const chunks = [];
  const offsets = [];
  let length = 0;
  const write = data => {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (number, ...content) => {
    offsets[number] = length;
    write(`${number} 0 obj\n`);
    content.forEach(write);
    write("\nendobj\n");
  };
  const numberOf = index => 4 + index * 3;
  write("%PDF-1.4\n%");
  write(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${numberOf(index)} 0 R`).join(" ")}] >>`);
  object(3, `<< /Title ${wideText(title)} /Producer ${wideText("Studio Boards")} >>`);
  pages.forEach(({ jpeg, across, down, width, height }, index) => {
    const number = numberOf(index);
    const [wide, high] = [width.toFixed(2), height.toFixed(2)];
    const content = `q ${wide} 0 0 ${high} 0 0 cm /Picture Do Q`;
    object(number, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wide} ${high}] /Contents ${number + 1} 0 R `
      + `/Resources << /XObject << /Picture ${number + 2} 0 R >> >> >>`);
    object(number + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(number + 2, `<< /Type /XObject /Subtype /Image /Width ${across} /Height ${down} /ColorSpace /DeviceRGB /BitsPerComponent 8 `
      + `/Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream");
  });
  const count = 4 + pages.length * 3;
  const table = length;
  const places = offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`);
  write(`xref\n0 ${count}\n0000000000 65535 f \n${places.join("")}`);
  write(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  const whole = new Uint8Array(length);
  chunks.reduce((at, chunk) => {
    whole.set(chunk, at);
    return at + chunk.length;
  }, 0);
  return whole;
}
