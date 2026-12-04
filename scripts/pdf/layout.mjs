/**
 * Turns positioned text items into lines in reading order.
 *
 * Pages are segmented with a recursive XY-cut: regions are split at the widest vertical gutter
 * (columns) or, failing that, at the widest horizontal gap (paragraphs, stat blocks). Leaves are then
 * assembled into lines. Each line keeps its formatting runs so parsers can produce rich HTML.
 */

import { boxOf, findTextBoxes } from './boxes.mjs';

/**
 * @typedef {object} Run
 * @property {string} text
 * @property {boolean} bold
 * @property {boolean} italic
 */

/**
 * @typedef {object} Line
 * @property {string} text
 * @property {Run[]} runs
 * @property {number} page
 * @property {number} x
 * @property {number} y
 * @property {number} right
 * @property {number} size       Dominant font size
 * @property {string} font       Dominant font name
 * @property {boolean} italic    The whole line is italic
 * @property {boolean} bold      The whole line is bold
 * @property {number} block      Id of the layout region the line belongs to
 * @property {string|null} color Dominant text colour ("#rrggbb"), if known
 * @property {import('./boxes.mjs').TextBox|null} box  The shaded or outlined box the line is in
 */

const median = values => {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Find gaps in a set of 1D intervals.
 * @param {Array<[number, number]>} intervals
 * @returns {Array<{start: number, end: number, size: number}>}
 */
function findGaps(intervals) {
    const sorted = intervals.toSorted((a, b) => a[0] - b[0]);
    const gaps = [];
    let reach = sorted[0]?.[1] ?? 0;
    for (const [start, end] of sorted.slice(1)) {
        if (start > reach) gaps.push({ start: reach, end: start, size: start - reach });
        reach = Math.max(reach, end);
    }
    return gaps;
}

const itemTop = item => item.y - item.size * 0.8;
const itemBottom = item => item.y + item.size * 0.25;

/**
 * The median gap between consecutive items on the same row, or 0 when there are none (PDFs that place
 * whole lines as one item). Only gaps that could be word spaces count: not the candidate gutter itself,
 * and nothing wider than 1.5 times the body size (tab stops, sub-columns).
 * @param {object[]} solid  Items with visible text
 * @param {{start: number, end: number}} gutter
 * @param {number} bodySize
 * @returns {number}
 */
function typicalWordGap(solid, gutter, bodySize) {
    const rows = [];
    for (const item of solid.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
        const row = rows.at(-1);
        if (row && Math.abs(item.y - row[0].y) < Math.min(item.size, row[0].size) * 0.5) row.push(item);
        else rows.push([item]);
    }
    const gaps = [];
    for (const row of rows) {
        row.sort((a, b) => a.x - b.x);
        for (let i = 1; i < row.length; i++) {
            const end = row[i - 1].x + row[i - 1].w;
            const gap = row[i].x - end;
            const crossesGutter = end <= gutter.start + 0.5 && row[i].x >= gutter.end - 0.5;
            if (gap > 0 && gap < bodySize * 1.5 && !crossesGutter) gaps.push(gap);
        }
    }
    return gaps.length ? median(gaps) : 0;
}

/**
 * Split a region at its widest vertical gutter.
 * @returns {object[][]|null}  [left, right] or null when the region is a single column
 */
function splitColumns(items, bodySize) {
    const solid = items.filter(i => i.str.trim());
    if (solid.length < 2) return null;
    // Only split regions spanning several lines, otherwise wide word spacing in a single line
    // (or a table row) would be torn apart.
    const height = Math.max(...solid.map(itemBottom)) - Math.min(...solid.map(itemTop));
    if (height <= bodySize * 2.6) return null;
    const gaps = findGaps(solid.map(i => [i.x, i.x + i.w])).filter(g => g.size >= Math.max(3, bodySize * 0.4));
    if (!gaps.length) return null;
    const gap = gaps.reduce((a, b) => (b.size > a.size ? b : a));
    // Justified monospaced text puts every word on a fixed grid, so ordinary word gaps line up down the
    // page like a gutter. A real gutter is clearly wider than the space between words.
    const wordGap = typicalWordGap(solid, gap, bodySize);
    if (wordGap && gap.size <= wordGap * 1.5) return null;
    const cut = (gap.start + gap.end) / 2;
    const left = items.filter(i => i.x + i.w / 2 < cut);
    const right = items.filter(i => i.x + i.w / 2 >= cut);
    // The number of a list item with a hanging indent ("1." beside a paragraph) is not a column.
    const leftText = left.filter(i => i.str.trim());
    if (leftText.length === 1 && /^\s*(?:\d{1,2}[.)]|[•●▪◦–-])\s*$/.test(leftText[0].str)) return null;
    return left.length && right.length ? [left, right] : null;
}

/**
 * Recursively split a region of items into reading-ordered leaves.
 * @param {object[]} items
 * @param {number} bodySize
 * @returns {object[][]}
 */
function xyCut(items, bodySize) {
    if (items.length < 2) return [items];

    const columns = splitColumns(items, bodySize);
    if (columns) return columns.flatMap(part => xyCut(part, bodySize));

    // A heading spanning both columns with no whitespace below it blocks the gutter, and so does a footer
    // set across it ("©2026 Daggerheart   5   ©2026 Daggerheart"): peel it off first.
    const solid = items.filter(i => i.str.trim()).toSorted((a, b) => itemTop(a) - itemTop(b));
    const peel = (edge, k) => {
        const set = new Set(edge === 'head' ? solid.slice(0, k) : solid.slice(-k));
        const rest = items.filter(i => !set.has(i));
        // A footer is one row, set well apart from the text above it.
        if (edge === 'tail') {
            const ys = [...set].map(i => i.y);
            const above = Math.max(...rest.filter(i => i.str.trim()).map(itemBottom));
            if (Math.max(...ys) - Math.min(...ys) > bodySize * 0.5 || Math.min(...[...set].map(itemTop)) - above < bodySize * 2) return null;
        }
        // A label with its value beside it ("Thresholds: 12/20" over "HP: 3") is not a heading: peeling
        // it would tear the value off its row.
        if ([...set].some(h => rest.some(i => i.str.trim() && Math.abs(i.y - h.y) < Math.min(i.size, h.size) * 0.5))) return null;
        const split = splitColumns(rest, bodySize);
        if (!split) return null;
        // Only text that actually crosses the gutter blocks it; a row of two column lines does not.
        const [left, right] = split.map(part => part.filter(i => i.str.trim()));
        const gutterStart = Math.max(...left.map(i => i.x + i.w));
        const gutterEnd = Math.min(...right.map(i => i.x));
        if (![...set].some(i => i.x < gutterEnd && i.x + i.w > gutterStart)) return null;
        const peeled = xyCut([...set], bodySize);
        const columns = split.flatMap(part => xyCut(part, bodySize));
        return edge === 'head' ? [...peeled, ...columns] : [...columns, ...peeled];
    };
    for (let k = 1; k <= Math.min(3, solid.length - 2); k++) {
        const result = peel('tail', k);
        if (result) return result;
    }
    for (let k = 1; k <= Math.min(3, solid.length - 2); k++) {
        const result = peel('head', k);
        if (result) return result;
    }

    const gaps = findGaps(items.map(i => [itemTop(i), itemBottom(i)])).filter(g => g.size >= bodySize * 0.35);
    if (gaps.length) {
        const gap = gaps.reduce((a, b) => (b.size > a.size ? b : a));
        const cut = (gap.start + gap.end) / 2;
        const above = items.filter(i => i.y < cut);
        const below = items.filter(i => i.y >= cut);
        if (above.length && below.length) return [...xyCut(above, bodySize), ...xyCut(below, bodySize)];
    }
    return [items];
}

/**
 * Merge consecutive runs that share formatting.
 * @param {Run[]} runs
 * @returns {Run[]}
 */
function mergeRuns(runs) {
    const merged = [];
    for (const run of runs) {
        const last = merged.at(-1);
        if (last && last.bold === run.bold && last.italic === run.italic) last.text += run.text;
        else merged.push({ ...run });
    }
    return merged;
}

/**
 * Assemble the items of a leaf region into lines.
 * @param {object[]} items
 * @param {number} page
 * @param {number} block
 * @returns {Line[]}
 */
function buildLines(items, page, block) {
    const sorted = items.toSorted((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const item of sorted) {
        const row = rows.at(-1);
        if (row && Math.abs(item.y - row.y) < Math.min(item.size, row.size) * 0.5) {
            row.items.push(item);
            row.size = Math.max(row.size, item.size);
        } else rows.push({ y: item.y, size: item.size, items: [item] });
    }

    const lines = [];
    for (const row of rows) {
        const parts = row.items.toSorted((a, b) => a.x - b.x);
        const runs = [];
        let prev = null;
        for (const item of parts) {
            let text = item.str;
            if (prev) {
                const gap = item.x - (prev.x + prev.w);
                const prevText = runs.at(-1)?.text ?? '';
                // Letter-spaced titles are set as individual glyphs: require a wider gap between short fragments.
                const short = prev.str.trim().length <= 2 || item.str.trim().length <= 2;
                // A word set in another style (an italic condition: "cannot be Restrained") is often placed
                // a little tighter than an ordinary space, and a change of style rarely falls inside a word.
                const styleChanged = !!prev.italic !== !!item.italic || !!prev.bold !== !!item.bold;
                const threshold = item.size * (short ? 0.33 : styleChanged ? 0.08 : 0.12);
                if (gap > threshold && !/\s$/.test(prevText) && !/^\s/.test(text)) text = ` ${text}`;
            }
            runs.push({ text, bold: item.bold, italic: item.italic, weight: item.str.trim().length });
            prev = item;
        }
        // Normalise whitespace while keeping run boundaries.
        let normalized = mergeRuns(runs.map(r => ({ text: r.text.replace(/\s+/g, ' '), bold: r.bold, italic: r.italic })));
        if (normalized.length) {
            normalized[0].text = normalized[0].text.trimStart();
            normalized.at(-1).text = normalized.at(-1).text.trimEnd();
        }
        normalized = normalized.filter(r => r.text);
        const text = normalized.map(r => r.text).join('');
        if (!text.trim()) continue;

        const solid = parts.filter(p => p.str.trim());
        const sizes = new Map();
        const fonts = new Map();
        const colors = new Map();
        for (const p of solid) {
            const size = Math.round(p.size * 10) / 10;
            sizes.set(size, (sizes.get(size) ?? 0) + p.str.length);
            fonts.set(p.font, (fonts.get(p.font) ?? 0) + p.str.length);
            colors.set(p.color ?? null, (colors.get(p.color ?? null) ?? 0) + p.str.length);
        }
        const top = key => [...key.entries()].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
        const visible = normalized.filter(r => r.text.trim());
        lines.push({
            text,
            runs: normalized,
            page,
            block,
            x: Math.min(...solid.map(p => p.x)),
            right: Math.max(...solid.map(p => p.x + p.w)),
            y: row.y,
            size: top(sizes),
            font: top(fonts),
            color: top(colors),
            box: null,
            italic: visible.every(r => r.italic),
            bold: visible.every(r => r.bold),
            // Recognised by OCR: sizes are estimates and there is no font information.
            ocr: solid.some(p => p.ocr)
        });
    }
    return lines;
}

const repeatKey = text => text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

/**
 * Lay out the extracted pages into one stream of lines in reading order.
 * Running headers, footers, watermarks and page numbers are removed.
 * @param {import('./extract.mjs').PageText[]} pages
 * @returns {{lines: Line[], bodySize: number}}
 */
export function layoutDocument(pages) {
    const bodySize = median(pages.flatMap(p => p.items.filter(i => i.str.trim()).map(i => Math.round(i.size)))) || 10;

    let block = 0;
    const pageLines = pages.map(page => {
        const leaves = xyCut(page.items, bodySize);
        const lines = leaves.flatMap(leaf => buildLines(leaf, page.number, block++));
        const boxes = findTextBoxes(page, lines, bodySize);
        for (const line of lines) line.box = boxOf(line, boxes);
        return lines;
    });

    // Text repeated on many pages (running titles, watermarks, page numbers) is noise.
    const counts = new Map();
    const positions = new Map();
    pageLines.forEach((lines, index) => {
        for (const key of new Set(lines.map(l => repeatKey(l.text)))) counts.set(key, (counts.get(key) ?? 0) + 1);
        for (const line of lines) {
            const key = repeatKey(line.text);
            if (!positions.has(key)) positions.set(key, []);
            positions.get(key).push({ index, y: line.y });
        }
    });
    // Away from the page edges, repeated text is only noise when it sits in the same place on (nearly)
    // every page, like a watermark; stat lines ("ATK: +3", "Difficulty: 14") repeat all over.
    const samePlaceOnPages = line => {
        const near = positions.get(repeatKey(line.text)).filter(p => Math.abs(p.y - line.y) < line.size * 2);
        return new Set(near.map(p => p.index)).size;
    };
    const textPages = pageLines.filter(l => l.length).length;
    // Running titles that change with each section ("CHAPTER 2: LOWER CITY", "HERNANDEZ: LOCAL BUSINESSES")
    // repeat too rarely to be counted, but they sit at the same height in the outer margin of most pages.
    // Some of them do repeat (the chapter title on every other page), unlike content that merely starts
    // at the top of each page (one adversary per page, its name at the top). Only lines set like the
    // running titles count, so other text that happens to share their height (a card's label, a line of
    // body text next to the footer) stays.
    const inMargin = (line, page) => line.y < page.height * 0.06 || line.y > page.height * 0.94;
    const sameStyle = (a, b) => Math.abs(a.size - b.size) < 0.5 && !!a.bold === !!b.bold;
    const marginLines = pageLines.flatMap((list, index) =>
        list
            .filter(l => inMargin(l, pages[index]) && l.text.length < 80)
            .map(l => ({ index, y: l.y, size: l.size, bold: l.bold, key: repeatKey(l.text) }))
    );
    const bands = new Map();
    const runningBand = line => {
        const id = `${Math.round(line.y)}:${Math.round(line.size * 2)}:${!!line.bold}`;
        if (!bands.has(id)) {
            const band = marginLines.filter(m => Math.abs(m.y - line.y) < 1.5 && sameStyle(m, line));
            const spread = new Set(band.map(m => m.index)).size >= Math.max(3, textPages * 0.3);
            bands.set(id, spread && band.some(m => counts.get(m.key) >= 3));
        }
        return bands.get(id);
    };
    const pageOffset = detectPageOffset(pageLines, pages);
    const threshold = Math.max(3, Math.ceil(textPages * 0.3));
    const lines = [];
    pageLines.forEach((list, index) => {
        const page = pages[index];
        const edge = line => line.y < page.height * 0.09 || line.y > page.height * 0.91;
        const isNoise = line => {
            const key = repeatKey(line.text);
            if (key === '#') return false;
            const repeatedAnywhere = counts.get(key) >= textPages * 0.9 && samePlaceOnPages(line) >= textPages * 0.9;
            if (counts.get(key) >= threshold && key.length < 100 && !/^features$/.test(key) && (edge(line) || repeatedAnywhere)) return true;
            // A footer that the page number was read into ("4 ©2026 Daggerheart").
            const bare = key.replace(/^# | #$/g, '');
            if (bare !== key && edge(line) && counts.get(bare) >= threshold) return true;
            return line.text.length < 80 && inMargin(line, page) && runningBand(line);
        };
        const noise = new Set(list.filter(isNoise));
        for (const line of list) {
            if (noise.has(line)) continue;
            // Bare numbers repeat on every page as page numbers, but elsewhere they are content (a class's
            // starting Hit Points, a table cell near the bottom of the page). A page number is at the edge
            // and alone on its row, apart from other footer text.
            if (repeatKey(line.text) === '#') {
                const alone = !list.some(other => other !== line && !noise.has(other) && Math.abs(other.y - line.y) < line.size * 0.6);
                if (edge(line) && alone) continue;
            }
            lines.push(line);
        }
    });
    markSoftHyphens(lines);
    return { lines, bodySize, pageOffset };
}

/**
 * Mark lines that end in a hyphen only because a word was broken at the line end ("Profici-" / "ency").
 * The document decides: the hyphen is a line break when the joined word appears elsewhere unbroken and
 * the hyphenated form doesn't, so real compounds like "well-maintained" keep theirs.
 * @param {Line[]} lines
 */
function markSoftHyphens(lines) {
    const words = new Set();
    for (const line of lines) {
        for (const word of line.text.toLowerCase().match(/[\p{L}]+(?:-[\p{L}]+)*/gu) ?? []) words.add(word);
    }
    for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        const left = line.text.match(/(\p{L}+)-$/u)?.[1];
        const right = lines[i + 1].text.match(/^(\p{Ll}+)/u)?.[1];
        if (!left || !right) continue;
        const joined = `${left}${right}`.toLowerCase();
        if (words.has(joined) && !words.has(`${left}-${right}`.toLowerCase())) line.softHyphen = true;
    }
}

/**
 * Printed page numbers often differ from PDF page indices (covers, front matter). Find the most common
 * difference between a number printed at the top or bottom edge of a page and the page's index.
 * @returns {number}
 */
function detectPageOffset(pageLines, pages) {
    const votes = new Map();
    pageLines.forEach((list, index) => {
        const page = pages[index];
        const deltas = new Set();
        for (const line of list) {
            if (line.y > page.height * 0.12 && line.y < page.height * 0.88) continue;
            const match = line.text.trim().match(/^(\d{1,3})\b(?!\s*\/)|\b(\d{1,3})$/);
            if (!match || line.text.length > 40) continue;
            deltas.add(Number(match[1] ?? match[2]) - page.number);
        }
        for (const delta of deltas) votes.set(delta, (votes.get(delta) ?? 0) + 1);
    });
    let best = 0;
    let count = 0;
    for (const [delta, n] of votes) {
        if (n > count) [best, count] = [delta, n];
    }
    return count >= Math.max(3, pages.length * 0.25) ? best : 0;
}
