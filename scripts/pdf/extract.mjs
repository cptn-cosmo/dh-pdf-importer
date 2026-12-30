/**
 * Low level PDF text extraction built on top of pdf.js.
 *
 * The pdf.js library is injected so the same code runs inside Foundry (which ships pdf.js at
 * `/scripts/pdfjs/build/pdf.mjs`) and inside Node for the parser test-suite.
 */

/**
 * @typedef {object} TextItem
 * @property {string} str      The text of this run
 * @property {number} x        Left edge in page units
 * @property {number} y        Baseline, measured from the top of the page
 * @property {number} w        Width
 * @property {number} size     Font size
 * @property {string} font     Font (PostScript) name, if known
 * @property {boolean} bold
 * @property {boolean} italic
 */

/**
 * @typedef {object} PageText
 * @property {number} number        1-based page number
 * @property {number} width
 * @property {number} height
 * @property {TextItem[]} items
 */

let pdfjsPromise = null;

import { MISSING_GLYPH, PRIVATE_USE, applyKnownGlyphs, resolveGlyphs } from './glyphs.mjs';
import { joinPhrases } from './ocr.mjs';
import { applyTransform, readPath } from './paths.mjs';

export { MISSING_GLYPH };

/** Nothing but control codes: glyph numbers, not text. */
// eslint-disable-next-line no-control-regex
const CONTROL_CODES = /^(?=.*[\x00-\x08\x0e-\x1f\x7f-\x9f])[\x00-\x1f\x7f-\x9f\s]+$/s;

/** "HP" or "Stress" labels with neither a number nor tick-box characters after them. */
function pipLabels(items) {
    return items.filter(item => {
        if (!/^\s*(?:HP|Stress)\s*:?\s*$/i.test(item.str)) return false;
        const next = items
            .filter(i => i !== item && i.str.trim() && Math.abs(i.y - item.y) < item.size * 0.4 && i.x >= item.x + item.w - 1)
            .sort((a, b) => a.x - b.x)[0];
        // A value directly after the label means there is nothing to count.
        return !next || next.x - (item.x + item.w) > item.size * 0.3 || /^\s*\|/.test(next.str);
    });
}

const needsDrawnPips = items => pipLabels(items).length > 0;

/**
 * Turn small round or square shapes drawn on the row of an HP/Stress label into "○" items, so that tick
 * boxes drawn as vector graphics can be counted like printed ones.
 * @returns {Promise<TextItem[]>}
 */
async function drawnPips(pdfjs, page, items) {
    const labels = pipLabels(items);
    const { OPS, Util } = pdfjs;
    const [vx0, , , vy1] = page.view;
    let ops;
    try {
        ops = await page.getOperatorList();
    } catch {
        return [];
    }
    const paint = new Set([OPS.fill, OPS.eoFill, OPS.stroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const shapes = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = Util.transform(ctm, args);
        else if (fn === OPS.constructPath) {
            const { paint: painter, bounds } = readPath(OPS, ops, i);
            if (!paint.has(painter) || !bounds) continue;
            const [minX, maxX, minY, maxY] = bounds;
            const corners = [[minX, minY], [maxX, maxY], [minX, maxY], [maxX, minY]].map(p => applyTransform(p, ctm));
            const xs = corners.map(c => c[0]);
            const ys = corners.map(c => c[1]);
            shapes.push({ x: Math.min(...xs) - vx0, top: vy1 - Math.max(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
        }
    }
    const pips = [];
    for (const label of labels) {
        // The row ends at the next label or separator ("HP ○ ○ ○ | Stress ○ ○").
        const stop = items
            .filter(i => i !== label && i.str.trim() && Math.abs(i.y - label.y) < label.size * 0.4 && i.x > label.x + label.w)
            .sort((a, b) => a.x - b.x)[0];
        const limit = stop ? stop.x : label.x + label.size * 40;
        for (const s of shapes) {
            const size = Math.max(s.w, s.h);
            const roundish = size > label.size * 0.4 && size < label.size * 1.6 && Math.abs(s.w - s.h) < size * 0.35;
            const middle = s.top + s.h / 2;
            const onRow = Math.abs(middle - (label.y - label.size * 0.35)) < label.size * 0.6;
            if (roundish && onRow && s.x > label.x + label.w - 1 && s.x < limit) {
                pips.push({ str: '○', x: s.x, y: label.y, w: s.w, size: label.size, font: '', bold: false, italic: false, drawn: true });
            }
        }
    }
    return pips;
}

/**
 * Type 3 fonts often report a font size of around 1 because their glyphs are scaled by the font matrix.
 * Give such items the size of the text next to them on the same line.
 * @param {object[]} items
 */
function fixTinySizes(items) {
    const normal = items.filter(i => i.size >= 3 && i.str.trim());
    for (const item of items) {
        if (item.size >= 3) continue;
        const neighbour = normal
            .filter(n => Math.abs(n.y - item.y) < 8)
            .sort((a, b) => Math.abs(a.x - item.x) - Math.abs(b.x - item.x))[0];
        item.size = neighbour?.size ?? (normal[0]?.size || 10);
    }
}

/**
 * Some PDFs draw the same text twice at the same spot (for example once glyph by glyph and once as a
 * whole string), which would read as "GraveswordGravesword". Drop exact duplicates, and pieces lying
 * within a longer item on the same baseline when together they spell that item's text.
 * @param {object[]} items
 * @returns {object[]}
 */
export function removeOverprint(items) {
    const same = (a, b) => Math.abs(a.y - b.y) < 0.5 && Math.abs(a.size - b.size) < 0.5;
    const squash = text => text.replace(/\s+/g, '');
    const within = (i, whole) => same(i, whole) && i.x >= whole.x - 0.5 && i.x + i.w <= whole.x + whole.w + 0.5;
    const drop = new Set();
    const kept = [];
    const solid = items.filter(i => i.str.trim());
    for (const whole of solid) {
        if (drop.has(whole)) continue;
        const target = squash(whole.str);
        const inside = solid.filter(i => i !== whole && !drop.has(i) && within(i, whole));
        if (!inside.length) continue;
        // An identical copy.
        const twin = inside.find(i => i.str === whole.str && Math.abs(i.x - whole.x) < 0.5);
        if (twin) {
            drop.add(twin);
            continue;
        }
        const pieces = inside.filter(i => squash(i.str).length < target.length).sort((a, b) => a.x - b.x);
        if (pieces.length > 1 && pieces.map(i => squash(i.str)).join('') === target) {
            for (const piece of pieces) drop.add(piece);
            kept.push(whole);
        }
    }
    if (!drop.size) return items;
    // The spaces between the dropped pieces go too.
    return items.filter(i => !drop.has(i) && (i.str.trim() || !kept.some(whole => within(i, whole))));
}

/**
 * Load the copy of pdf.js bundled with Foundry VTT.
 * @returns {Promise<object>}
 */
export function loadFoundryPdfjs() {
    pdfjsPromise ??= (async () => {
        // getRoute strips trailing slashes, so resolve each file on its own.
        const lib = await import(foundry.utils.getRoute('scripts/pdfjs/build/pdf.mjs'));
        lib.GlobalWorkerOptions.workerSrc = foundry.utils.getRoute('scripts/pdfjs/build/pdf.worker.mjs');
        return lib;
    })();
    return pdfjsPromise;
}

/**
 * Extract positioned text from every page of a PDF.
 * @param {object} pdfjs                     The pdf.js library
 * @param {Uint8Array|ArrayBuffer} data      Raw PDF bytes
 * @param {object} [options]
 * @param {(done: number, total: number) => void} [options.onProgress]
 * @returns {Promise<{pages: PageText[], info: object}>}
 */
export async function extractPdf(pdfjs, data, { onProgress } = {}) {
    const bytes = data instanceof Uint8Array && data.constructor === Uint8Array ? data : new Uint8Array(data);
    // Font names (for bold/italic and font-specific glyph tables) only reach the main thread with
    // fontExtraProperties since pdf.js 5.
    const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, fontExtraProperties: true, verbosity: 0 }).promise;
    const meta = await doc.getMetadata().catch(() => null);
    const pages = [];
    const fontNames = new Map();

    for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const [x0, y0, x1, y1] = page.view;
        const content = await page.getTextContent();

        // Font names are only transferred to the main thread while building an operator list, which is
        // expensive on image heavy pages. Font ids are document wide, so only do it when a page introduces
        // a font we have not resolved yet.
        const unknown = content.items.some(i => i.fontName && !fontNames.has(i.fontName));
        if (unknown) {
            try {
                await page.getOperatorList();
            } catch {
                /* formatting detection is best effort */
            }
            for (const item of content.items) {
                if (!item.fontName || fontNames.has(item.fontName)) continue;
                let name = '';
                try {
                    if (page.commonObjs.has(item.fontName)) name = page.commonObjs.get(item.fontName)?.name ?? '';
                } catch {
                    /* ignore */
                }
                fontNames.set(item.fontName, name);
            }
        }

        const items = [];
        let unmapped = 0;
        for (const item of content.items) {
            if (!item.str) continue;
            const [a, b, c, d, e, f] = item.transform;
            // Skip rotated text, which is almost always decorative. A horizontal skew (c without b) is a
            // synthetic italic and is kept.
            if (Math.abs(b) > Math.abs(a) * 0.1 || Math.abs(d) < Math.abs(c)) continue;
            const skewed = Math.abs(c) > Math.abs(d) * 0.1;
            const size = Math.abs(d) || Math.abs(a) || item.height;
            if (!size) continue;
            // Fonts without any character mapping come out as control codes.
            if (CONTROL_CODES.test(item.str)) {
                unmapped++;
                continue;
            }
            const font = fontNames.get(item.fontName) ?? '';
            // Glyphs without a Unicode mapping come out as private-use code points. Keep the raw text and
            // the font so they can be recovered later (see glyphs.mjs); show them as MISSING_GLYPH meanwhile.
            const missing = PRIVATE_USE.test(item.str);
            PRIVATE_USE.lastIndex = 0;
            items.push({
                str: missing ? resolveGlyphs(item.str, item.fontName) : item.str,
                ...(missing ? { raw: item.str, fontId: item.fontName } : {}),
                x: e - x0,
                y: y1 - f,
                w: item.width,
                size,
                font,
                bold: /bold|black|heavy|semibold|demi/i.test(font),
                italic: skewed || /italic|oblique|[-,]it$/i.test(font)
            });
        }
        // A page set in such a font has no text worth reading (maybe a page number): offer it for OCR.
        if (unmapped > items.filter(i => i.str.trim()).length && unmapped > 10) items.length = 0;
        fixTinySizes(items);
        const unique = removeOverprint(items);
        items.splice(0, items.length, ...unique);
        // Invisible text added by OCR tools (Tesseract's "GlyphLessFont", e.g. from OCRmyPDF) is OCR text:
        // flag it, and join its separately placed words into phrases.
        const layer = items.filter(i => /GlyphLessFont/i.test(i.font));
        if (layer.length) {
            const others = items.filter(i => !/GlyphLessFont/i.test(i.font));
            items.length = 0;
            items.push(...others, ...joinPhrases(layer.filter(i => i.str.trim())));
        }
        // HP and Stress may be printed as empty boxes drawn as shapes rather than characters.
        if (needsDrawnPips(items)) items.push(...(await drawnPips(pdfjs, page, items)));
        // Fonts known to keep alternate digits in the private-use area are resolved right away.
        applyKnownGlyphs([{ items }]);
        pages.push({ number: n, width: x1 - x0, height: y1 - y0, items });
        page.cleanup();
        onProgress?.(n, doc.numPages);
    }

    repairSpaceGlyphs(pages);
    const info = { title: meta?.info?.Title ?? '', numPages: doc.numPages };
    await doc.loadingTask.destroy();
    return { pages, info };
}

/**
 * Some font subsets map their space glyph to another character, so headings read "Stat$Block:$Kaiju" or
 * "Animated2Objects". Per font, a character that is not a letter and is nearly always printed glued
 * between words (a real "$" or "2" sits next to digits or spaces) is that font's space.
 * @param {{items: {str: string, font: string}[]}[]} pages
 */
export function repairSpaceGlyphs(pages) {
    const stats = new Map();
    for (const page of pages) {
        for (const item of page.items) {
            const chars = [...item.str];
            for (const [index, char] of chars.entries()) {
                // Only digits and symbols: hyphens, apostrophes and other punctuation belong inside words.
                if (!/[\p{N}\p{S}#%*@_]/u.test(char) || /[+=<>|~^]/.test(char)) continue;
                const key = `${item.font}\u0000${char}`;
                const stat = stats.get(key) ?? { glued: 0, other: 0 };
                const before = chars[index - 1] ?? '';
                const after = chars[index + 1] ?? '';
                // Glued between words: a symbol between letters or punctuation ("Block:$Kaiju", "Rug$" at
                // the end), a digit only between letters ("Cult2of2Blood"; "(3)" and "3d6" are real digits).
                const word = /\p{N}/u.test(char) ? c => /\p{L}/u.test(c) : c => /[\p{L}:()'’,.!?-]/u.test(c);
                if (word(before) && (word(after) || (!after && !/\p{N}/u.test(char)))) stat.glued++;
                else stat.other++;
                stats.set(key, stat);
            }
        }
    }
    const spaces = new Map();
    for (const [key, { glued, other }] of stats) {
        if (glued < 3 || glued < (glued + other) * 0.85) continue;
        const [font, char] = key.split('\u0000');
        spaces.set(font, [...(spaces.get(font) ?? []), char]);
    }
    if (!spaces.size) return;
    for (const page of pages) {
        for (const item of page.items) {
            const chars = spaces.get(item.font);
            if (chars?.some(c => item.str.includes(c))) item.str = [...item.str].map(c => (chars.includes(c) ? ' ' : c)).join('').trimEnd();
        }
    }
}
