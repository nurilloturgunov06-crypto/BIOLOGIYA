// .xlsx faylni kutubxonasiz yozish va o'qish. Varaq: { name, rows: [[katak, ...], ...] }
const enc = new TextEncoder();
const xml = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i) => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

function zip(files) {
  const parts = [], central = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text);
    const h = new DataView(new ArrayBuffer(26)); // ikkala sarlavhaning umumiy qismi
    h.setUint16(0, 20, true); h.setUint16(2, 0x800, true); h.setUint16(8, 0x21, true);
    h.setUint32(10, crc32(data), true); h.setUint32(14, data.length, true); h.setUint32(18, data.length, true); h.setUint16(22, n.length, true);
    const common = new Uint8Array(h.buffer);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), common, n, data);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), common, new Uint8Array(tail.buffer), n);
    at += 30 + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, at, true);
  return [...parts, ...central, new Uint8Array(end.buffer)];
}

export function writeXlsx(sheets) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const sheet = ({ rows }) => `${head}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${rows[0].map((h, i) => `<col min="${i + 1}" max="${i + 1}" width="${/Savol|Javob$|Izoh/.test(h) ? 50 : 22}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => `<c r="${col(x)}${y + 1}" s="${y ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return new Blob(zip([
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${head}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)]),
  ]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export async function readXlsx(file) {
  const bad = () => new Error("Fayl o'qilmadi. Uni Excelda .xlsx ko'rinishida saqlab, qayta yuklang.");
  const buf = new Uint8Array(await file.arrayBuffer());
  const v = new DataView(buf.buffer);
  let e = buf.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw bad();
  const entries = {};
  for (let i = 0, p = v.getUint32(e + 16, true); i < v.getUint16(e + 10, true); i++) {
    const n = v.getUint16(p + 28, true);
    entries[new TextDecoder().decode(buf.subarray(p + 46, p + 46 + n))] = { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) };
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const read = async (name) => {
    const f = entries[name];
    if (!f) return null;
    const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const raw = new Blob([buf.subarray(start, start + f.size)]);
    const text = await new Response(f.method ? raw.stream().pipeThrough(new DecompressionStream('deflate-raw')) : raw).text();
    return new DOMParser().parseFromString(text, 'application/xml');
  };
  const all = (el, tag) => [...el.getElementsByTagNameNS('*', tag)];
  // <rPh> fonetik izohlar matnga kirmaydi
  const textOf = (el) => all(el, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  const book = await read('xl/workbook.xml');
  const rels = await read('xl/_rels/workbook.xml.rels');
  if (!book || !rels) throw bad();
  const shared = await read('xl/sharedStrings.xml');
  const strings = shared ? all(shared, 'si').map(textOf) : [];
  const target = Object.fromEntries(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sheets = [];
  for (const s of all(book, 'sheet')) {
    const id = [...s.attributes].find((a) => a.localName === 'id' && a.name !== 'id')?.value;
    const path = target[id] || '';
    const doc = await read(path.startsWith('/') ? path.slice(1) : 'xl/' + path);
    if (!doc) continue;
    sheets.push({ name: s.getAttribute('name'), rows: all(doc, 'row').map((r) => {
      const cells = [];
      all(r, 'c').forEach((c, i) => {
        const letters = (c.getAttribute('r') || '').match(/^[A-Z]+/)?.[0];
        const x = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : i;
        const type = c.getAttribute('t'), val = all(c, 'v')[0]?.textContent ?? '';
        cells[x] = type === 's' ? strings[Number(val)] ?? '' : type === 'inlineStr' ? textOf(c) : val;
      });
      return Array.from(cells, (c) => c ?? '');
    }) });
  }
  return sheets;
}
