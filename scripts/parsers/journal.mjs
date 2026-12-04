/**
 * Turns the running text of a PDF into a journal entry with one page per major section.
 * Text that was imported as a stat block or table is replaced by a link placeholder.
 */
import { cleanText, formatName, renderParagraphs } from './common.mjs';

export const LINK_PLACEHOLDER = id => `<p data-dhpi-link="${id}"></p>`;

const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Arrange short lines into a grid if they form a table: at least 3 rows and 3 columns, mostly filled.
 * Tables are read column by column in layout order, so the grid is rebuilt from the positions. Lines
 * that are alone on their row (text above or below the table) stay paragraphs.
 * @returns {{html: string, before: object[], after: object[]}|null}
 */
function tableHtml(entries) {
    const size = Math.max(...entries.map(e => e.line.size));
    const rows = [];
    for (const entry of entries.toSorted((a, b) => a.line.y - b.line.y)) {
        const row = rows.find(r => Math.abs(r.y - entry.line.y) < size * 0.5);
        if (row) row.cells.push(entry);
        else rows.push({ y: entry.line.y, cells: [entry] });
    }
    const grid = rows.filter(r => r.cells.length >= 2);
    if (grid.length < 3) return null;
    const top = grid[0].y;
    const bottom = grid.at(-1).y;
    // Single lines inside the grid's rows would make it ragged; only allow them above or below it.
    if (rows.some(r => r.cells.length < 2 && r.y > top && r.y < bottom)) return null;

    const columns = [];
    for (const { line } of grid.flatMap(r => r.cells).toSorted((a, b) => a.line.x - b.line.x)) {
        if (!columns.some(x => Math.abs(x - line.x) < size * 1.5)) columns.push(line.x);
    }
    const filled = grid.reduce((n, r) => n + r.cells.length, 0);
    if (columns.length < 3 || filled < grid.length * columns.length * 0.7) return null;

    const columnOf = line => columns.reduce((best, x, i) => (Math.abs(x - line.x) < Math.abs(columns[best] - line.x) ? i : best), 0);
    const cell = (tag, entry) => `<${tag}>${entry ? escapeHtml(cleanText(entry.line.text)) : ''}</${tag}>`;
    const html = grid.map((row, r) => {
        const cells = columns.map((_x, c) => row.cells.find(e => columnOf(e.line) === c));
        // A header row is set in capitals or bold.
        const header = r === 0 && cells.every(e => !e || e.line.bold || !/\p{Ll}/u.test(e.line.text));
        return `<tr>${cells.map(e => cell(header ? 'th' : 'td', e)).join('')}</tr>`;
    });
    const loose = rows.filter(r => r.cells.length < 2).flatMap(r => r.cells);
    return {
        html: `<table>${html.join('')}</table>`,
        before: entries.filter(e => loose.includes(e) && e.line.y < top),
        after: entries.filter(e => loose.includes(e) && e.line.y > bottom)
    };
}

/**
 * Render buffered lines as paragraphs, turning runs of short lines that form a grid into tables.
 * @param {{runs: object[], line: object}[]} entries
 */
function renderWithTables(entries) {
    let html = '';
    let text = [];
    let run = [];
    const short = e => cleanText(e.line.text).length <= 40;
    const closeRun = () => {
        const table = run.length >= 9 ? tableHtml(run) : null;
        if (table) {
            html += renderParagraphs([...text, ...table.before]).html + table.html;
            text = [...table.after];
        } else text.push(...run);
        run = [];
    };
    for (const entry of entries) {
        if (short(entry) && (!run.length || run[0].line.page === entry.line.page)) run.push(entry);
        else {
            closeRun();
            text.push(entry);
        }
    }
    closeRun();
    return html + renderParagraphs(text).html;
}

/** Display typefaces that have capitals only: "barnacle" set in Eveleth is printed as BARNACLE. */
const CAPS_ONLY_FONTS = /Eveleth|Bebas|Trajan/i;
const asPrinted = (line, text) => (CAPS_ONLY_FONTS.test(line.font ?? '') ? text.toUpperCase() : text);

/**
 * How a line works as a heading, from its size relative to body text: 'page' starts a journal page, 2-4 are
 * heading levels within it (4 is a bold line at body size standing on its own), null is not a heading.
 * @param {import('../pdf/layout.mjs').Line} line
 * @param {number} bodySize
 * @param {import('../pdf/layout.mjs').Line} [next]  The line after it
 * @param {import('../pdf/layout.mjs').Line} [prev]  The line before it
 * @returns {'page'|2|3|4|null}
 */
export function headingLevel(line, bodySize, next, prev) {
    const text = cleanText(line.text);
    if (text.length >= 80 || !/\p{L}/u.test(text)) return null;
    if (line.size >= bodySize * 1.45) return 'page';
    // Large numbers (a character sheet's Evasion, a difficulty scale) are values, not headings.
    if (/[.,;]$/.test(text)) return null;
    if (line.size >= bodySize * 1.35) return 2;
    if (line.size >= bodySize * 1.15) return 3;
    if (line.size < bodySize * 0.95 || !line.bold || /^[^:]{0,29}:/.test(text) || next?.bold) return null;
    // A bullet, or a bold line whose sentence carries on ("… by channeling" / "her magic …"), is body text.
    if (/^[•●▪◦■►›*-]\s/u.test(text) || /^\p{Ll}/u.test(cleanText(next?.text ?? ''))) return null;
    // A bold word that ends the sentence above ("… they are" / "HOMEFREE!") is emphasis, not a heading.
    const runOn = prev && prev.page === line.page && prev.block === line.block && !/[.!?:”"]$/.test(prev.text.trim());
    return runOn ? null : 4;
}

/**
 * @param {import('../pdf/layout.mjs').Line[]} lines
 * @param {number} bodySize
 * @param {object[]} entries      Parsed entries, used to skip and link their source text
 * @param {string} title
 */
export function parseJournal(lines, bodySize, entries, title) {
    const consumed = new Map();
    for (const entry of entries) {
        for (const line of entry.sourceLines ?? []) consumed.set(line, entry);
    }
    const regions = entries.filter(e => e.region);
    const inRegion = line =>
        regions.find(e => e.region.page === line.page && line.y >= e.region.top && line.y <= e.region.bottom);

    const pages = [];
    let page = null;
    let buffer = [];
    const linked = new Set();

    const accent = accentColor(lines, bodySize);
    const body = bodyStyle(lines, bodySize);
    const isConsumed = line => consumed.has(line) || !!inRegion(line);
    // A bold cell in a table's header row is not a heading: it is part of the grid that the run of short lines
    // around it forms (tables are read column by column, so the run reaches back and forth).
    const short = l => l && !l.box && !isConsumed(l) && cleanText(l.text).length <= 40;
    const inTable = index => {
        let from = index;
        let to = index;
        while (short(lines[from - 1]) && lines[from - 1].page === lines[index].page && index - from < 100) from--;
        while (short(lines[to + 1]) && lines[to + 1].page === lines[index].page && to - index < 100) to++;
        if (to - from + 1 < 9) return false;
        const run = lines.slice(from, to + 1).map(l => ({ runs: l.runs, line: l }));
        const table = tableHtml(run);
        const entry = run[index - from];
        return !!table && !table.before.includes(entry) && !table.after.includes(entry);
    };
    let lastBox = null;
    /** The last few lines of running text before lines[index] on its page: where a read-aloud cue would be. */
    const textBefore = index => {
        const parts = [];
        for (let k = index - 1; k >= 0 && parts.length < 3; k--) {
            const prev = lines[k];
            if (prev.box || prev.page !== lines[index].page || consumed.has(prev) || inRegion(prev)) break;
            parts.unshift(cleanText(prev.text));
        }
        return parts.join(' ');
    };
    /** A box's lines as HTML; a title (larger or bold) stays inside the box as a bold line. */
    const renderBox = group => {
        if (!group.length) return '';
        const [first, ...rest] = group;
        const title = cleanText(first.text).length < 80 && (first.size >= bodySize * 1.15 || first.bold);
        if (!title) return renderWithTables(group.map(l => ({ runs: l.runs, line: l })));
        return `<p><strong>${escapeHtml(cleanText(first.text))}</strong></p>${renderWithTables(rest.map(l => ({ runs: l.runs, line: l })))}`;
    };

    const flush = () => {
        if (!buffer.length) return;
        page ??= { name: title, html: '', firstPage: buffer[0].line?.page ?? 1 };
        if (!pages.includes(page)) pages.push(page);
        page.html += renderWithTables(buffer);
        buffer = [];
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const entry = consumed.get(line) ?? inRegion(line);
        if (entry) {
            flush();
            page ??= { name: title, html: '', firstPage: line.page };
            if (!pages.includes(page)) pages.push(page);
            // Tables produce several entries (one per tier); link each once.
            const group = entries.filter(e => e === entry || (e.region && e.region === entry.region));
            for (const e of group) {
                if (linked.has(e)) continue;
                linked.add(e);
                page.html += LINK_PLACEHOLDER(e.id);
            }
            continue;
        }

        if (line.box) {
            // A shaded or outlined box: read-aloud text when a cue leads into it, otherwise a sidebar.
            const start = i;
            const group = [line];
            while (lines[i + 1]?.box?.id === line.box.id && !consumed.has(lines[i + 1]) && !inRegion(lines[i + 1])) group.push(lines[++i]);
            flush();
            page ??= { name: title, html: '', firstPage: line.page };
            if (!pages.includes(page)) pages.push(page);
            const firstIsCue = isReadAloudCue(cleanText(line.text)) && cleanText(line.text).length < 40;
            // A passage that runs on into a box at the top of the next page or column, painted the same way.
            const continues =
                lastBox?.kind === 'readAloud' && lastBox.end === start - 1 && lastBox.fill === line.box.fill && lastBox.stroke === line.box.stroke &&
                (line.page !== lastBox.page || line.y < lastBox.y);
            const kind = firstIsCue || continues || isReadAloudCue(textBefore(start)) ? 'readAloud' : 'sidebar';
            page.html += boxHtml(kind, renderBox(firstIsCue ? group.slice(1) : group), accent);
            lastBox = { kind, end: i, fill: line.box.fill, stroke: line.box.stroke, page: lines[i].page, y: lines[i].y };
            continue;
        }

        const text = cleanText(line.text);
        let level = headingLevel(line, bodySize, lines[i + 1], lines[i - 1]);
        if (level && level !== 'page' && inTable(i)) level = null;
        if (level === 'page') {
            // Collect a heading that wraps over several lines.
            const parts = [asPrinted(line, text.replace(/^[■●•▪◆►›»]\s*/u, ''))];
            while (lines[i + 1] && Math.abs(lines[i + 1].size - line.size) < 0.5 && lines[i + 1].page === line.page && !consumed.has(lines[i + 1])) {
                const next = lines[++i];
                parts.push(asPrinted(next, cleanText(next.text)));
                if (parts.length >= 3) break;
            }
            flush();
            const name = formatName(parts.join(' '));
            // Keep tiny sections (decorative headings) together with what follows.
            if (page && page.html.replace(/<[^>]+>/g, '').length < 40 && !page.html.includes('data-dhpi-link')) {
                // Running section titles repeat on every page of a section ("Standees & Terrain").
                if (page.name === title) page.name = name;
                else if (!page.name.toLowerCase().includes(name.toLowerCase())) page.name = `${page.name} ${name}`;
            } else {
                page = { name, html: '', firstPage: line.page };
                pages.push(page);
            }
            continue;
        }
        if (level) {
            flush();
            page ??= { name: title, html: '', firstPage: line.page };
            if (!pages.includes(page)) pages.push(page);
            page.html += `<h${level}>${escapeHtml(text)}</h${level}>`;
            continue;
        }
        buffer.push({ runs: line.runs, line });
        // Read-aloud text that isn't boxed but is set apart (italic, coloured, another font, indented) after a cue.
        if (lines[i + 1] && !lines[i + 1].box && isReadAloudCue(textBefore(i + 1))) {
            const run = readAloudRun(lines, i + 1, { ...body, x: line.x }, isConsumed);
            if (run) {
                flush();
                const passage = lines.slice(i + 1, i + 1 + run);
                page.html += boxHtml('readAloud', renderWithTables(passage.map(l => ({ runs: l.runs, line: l }))), accent);
                i += run;
                lastBox = { kind: 'readAloud', end: i, fill: null, stroke: null, page: lines[i].page, y: lines[i].y };
            }
        }
    }
    flush();

    const kept = pages.filter(p => p.html.replace(/<[^>]+>/g, '').trim() || p.html.includes('data-dhpi-link'));
    if (!kept.length) return null;
    return {
        kind: 'journal',
        name: title,
        page: kept[0].firstPage,
        pages: kept.map(p => ({ name: p.name.slice(0, 120), html: p.html, page: p.firstPage })),
        accent,
        warnings: []
    };
}

/** A font name without its subset prefix: "MBIBOZ+Barlow-Regular" -> "Barlow-Regular". */
const baseFont = font => (font ?? '').replace(/^[A-Z]{6}\+/, '');

/**
 * The style of body text: the most common colour and font among lines at body size.
 * @returns {{color: string|null, font: string, size: number}}
 */
function bodyStyle(lines, bodySize) {
    const colors = new Map();
    const fonts = new Map();
    for (const line of lines) {
        if (Math.abs(line.size - bodySize) > 0.5) continue;
        const weight = line.text.length;
        colors.set(line.color ?? null, (colors.get(line.color ?? null) ?? 0) + weight);
        fonts.set(baseFont(line.font), (fonts.get(baseFont(line.font)) ?? 0) + weight);
    }
    const top = map => [...map.entries()].reduce((best, entry) => (!best || entry[1] > best[1] ? entry : best), null)?.[0];
    return { color: top(colors) ?? null, font: top(fonts) ?? '', size: bodySize };
}

/**
 * How many lines from lines[start] form a read-aloud passage that isn't boxed: lines set apart from body
 * text (italic, another colour, another font, or indented past the cue). The passage ends at the first line
 * that is back in body style, boxed, a heading, or imported as an entry. Indentation alone needs two lines,
 * so a paragraph's first-line indent doesn't count, and only within the cue's column. 0 when nothing after the cue is set apart.
 * @param {import('../pdf/layout.mjs').Line[]} lines
 * @param {number} start
 * @param {{color: string|null, font: string, x: number, size: number}} body  Body text style; x is the cue's
 * @param {(line: object) => boolean} [isConsumed]
 * @returns {number}
 */
export function readAloudRun(lines, start, body, isConsumed = () => false) {
    let count = 0;
    let styled = false;
    for (let k = start; k < lines.length; k++) {
        const line = lines[k];
        if (line.box || isConsumed(line) || headingLevel(line, body.size, lines[k + 1], lines[k - 1])) break;
        const restyled = line.italic || (line.color && body.color && line.color !== body.color) || (line.font && body.font && baseFont(line.font) !== body.font);
        // Indentation only counts further down the cue's own column: the next column's text isn't indented.
        const prev = lines[k - 1];
        const sameColumn = line.page === prev.page && line.y > prev.y;
        const indented = sameColumn && line.x >= body.x + line.size * 0.9 && line.x - body.x < line.size * 6;
        if (!restyled && !indented) break;
        styled ||= restyled;
        count++;
    }
    return styled || count >= 2 ? count : 0;
}

/**
 * Does a passage end with a cue to read the next text out ("Read this aloud to your players:", "… by reading
 * the following text aloud:")? Only its last sentence counts; a sentence ending in a colon may name the
 * reading in other words ("Read this when players first see Curio:").
 * @param {string} text
 * @returns {boolean}
 */
export function isReadAloudCue(text) {
    const sentence = text.split(/(?<=[.!?])\s+/).at(-1) ?? '';
    if (/\bread\b.{0,40}\baloud\b|^read[- ]aloud\b|\bread or share\b|\bread the following\b|\bboxed text\b/i.test(sentence)) return true;
    return /:$/.test(sentence.trim()) && /\bread(?:ing)?\b.{0,40}\b(?:aloud|out|this|the following)\b/i.test(sentence);
}

/** Black, white and greys: the spread between the strongest and weakest channel is small. */
const isGrey = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return Math.max(r, g, b) - Math.min(r, g, b) < 40;
};

const mostCommon = colors => {
    const counts = new Map();
    for (const color of colors) if (color && !isGrey(color)) counts.set(color, (counts.get(color) ?? 0) + 1);
    return [...counts.entries()].reduce((best, entry) => (!best || entry[1] > best[1] ? entry : best), null)?.[0] ?? null;
};

/**
 * The book's accent colour for boxes: the most common colour of box outlines, else of text inside boxes,
 * else of headings. Greys don't count. Null when the book has none.
 * @param {import('../pdf/layout.mjs').Line[]} lines
 * @param {number} bodySize
 * @returns {string|null}
 */
export function accentColor(lines, bodySize) {
    const boxed = lines.filter(l => l.box);
    return (
        mostCommon(boxed.map(l => l.box.stroke)) ??
        mostCommon(boxed.map(l => l.color)) ??
        mostCommon(lines.filter((l, i) => !l.box && headingLevel(l, bodySize, lines[i + 1], lines[i - 1])).map(l => l.color))
    );
}

/**
 * A read-aloud or sidebar box. Foundry shows a blockquote even without this module's styles.
 * @param {'readAloud'|'sidebar'} kind
 * @param {string} inner
 * @param {string|null} accent
 * @returns {string}
 */
export function boxHtml(kind, inner, accent) {
    const cls = kind === 'readAloud' ? 'dhpi-read-aloud' : 'dhpi-sidebar';
    const style = accent && /^#[0-9a-f]{6}$/.test(accent) ? ` style="--dhpi-accent: ${accent}"` : '';
    return `<blockquote class="${cls}"${style}>${inner}</blockquote>`;
}
