// Dev helper: print the laid out lines of a PDF.  node tests/dump.mjs file.pdf [page] [--boxes]
// --boxes also prints the page's shapes and each line's colour and text box.
import fs from 'node:fs';
import { loadNodePdfjs } from './pdfjs-node.mjs';
import { extractPdf } from '../scripts/pdf/extract.mjs';
import { applyNodeImageOcr, applyNodeOcr } from './ocr-node.mjs';
import { layoutDocument } from '../scripts/pdf/layout.mjs';

const pdfjs = await loadNodePdfjs();
const only = process.argv[3] && /^\d+$/.test(process.argv[3]) ? Number(process.argv[3]) : null;
const extracted = await extractPdf(pdfjs, new Uint8Array(fs.readFileSync(process.argv[2])));
if (process.argv.includes('--ocr')) applyNodeOcr(process.argv[2], extracted);
if (process.argv.includes('--images')) await applyNodeImageOcr(process.argv[2], extracted, pdfjs, only ? [only] : null);
const { pages } = extracted;
const { lines, bodySize } = layoutDocument(pages);
console.log('body size', bodySize);
const boxes = process.argv.includes('--boxes');
if (boxes) {
    for (const page of pages) {
        if (only && page.number !== only) continue;
        for (const s of page.boxes ?? []) console.log(`shape p${page.number} x${Math.round(s.x)} top${Math.round(s.top)} ${Math.round(s.w)}x${Math.round(s.h)} fill ${s.fill} stroke ${s.stroke}`);
        const colours = new Map();
        for (const i of page.items.filter(i => i.str.trim())) colours.set(i.color, [...(colours.get(i.color) ?? []), i.str]);
        for (const [colour, strs] of colours) console.log(`text ${colour}: ${strs.length} items, e.g. ${strs.slice(0, 6).join(' ')}`);
    }
}
let block = -1;
for (const l of lines) {
    if (only && l.page !== only) continue;
    if (l.block !== block) console.log(`---- p${l.page} b${l.block}`);
    block = l.block;
    const flags = `${l.bold ? 'B' : ' '}${l.italic ? 'I' : ' '}`;
    const extra = boxes ? `${l.color ?? '-'} ${l.box?.id ?? ''} `.padEnd(16) : '';
    console.log(`${String(Math.round(l.size)).padStart(2)} ${flags} ${String(Math.round(l.x)).padStart(3)} ${extra}${process.env.FONTS ? l.font.padEnd(28) : ""}| ${l.text}`);
}
