/**
 * Shared helpers for turning laid out lines into Daggerheart data.
 */

export const RANGES = {
    melee: 'melee',
    'very close': 'veryClose',
    close: 'close',
    far: 'far',
    'very far': 'veryFar'
};
export const RANGE_PATTERN = 'Very Close|Very Far|Melee|Close|Far';

export const ADVERSARY_TYPES = [
    'bruiser',
    'horde',
    'leader',
    'minion',
    'ranged',
    'skulk',
    'social',
    'solo',
    'standard',
    'support'
];
export const ENVIRONMENT_TYPES = ['exploration', 'social', 'traversal', 'event'];

const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, all: 'all' };

/** Normalise typographic oddities produced by PDF text extraction. */
export function cleanText(text) {
    return text
        .replace(/[   ]/g, ' ')
        .replace(/­/g, '')
        .replace(/[ʼ`]/g, '’')
        .replace(/�/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export const toRange = text => RANGES[cleanText(text ?? '').toLowerCase()] ?? null;

export function parseSigned(text) {
    if (text == null) return null;
    const value = Number(String(text).replace(/[−–—]/g, '-').replace(/\s/g, ''));
    return Number.isFinite(value) ? value : null;
}

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

/** Title-case names printed in capitals ("REGOLIENN, SORCERESS OF HELFAST SPIRE"). */
export function formatName(text) {
    const name = cleanText(text).replace(/^[■●•▪◆►›»*\s]+/u, '');
    const allCaps = !/\p{Ll}/u.test(name);
    return name
        .split(' ')
        .map((word, index) => {
            // Only re-case words printed in capitals; "Dangerous DUNGEON" -> "Dangerous Dungeon".
            // Small caps often come out as "onTenTs" or "reD": treat those words as capitals too.
            const smallCaps = /\p{Ll}\p{Lu}/u.test(word);
            if (!allCaps && !smallCaps && (/\p{Ll}/u.test(word) || word.replace(/\P{L}/gu, '').length < 2)) return word;
            const lower = word.toLowerCase();
            if (index > 0 && SMALL_WORDS.has(lower)) return lower;
            return lower.replace(/(^|[-(“"/])(\p{L})/gu, (_m, pre, letter) => pre + letter.toUpperCase());
        })
        .join(' ');
}

const escapeHtml = text =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Render formatting runs as inline HTML.
 * @param {import('../pdf/layout.mjs').Run[]} runs
 * @returns {string}
 */
export function runsToHtml(runs) {
    return runs
        .map(run => {
            let html = escapeHtml(run.text);
            const match = html.match(/^(\s*)(.*?)(\s*)$/s);
            let [, lead, body, trail] = match;
            if (!body) return html;
            if (run.italic) body = `<em>${body}</em>`;
            if (run.bold) body = `<strong>${body}</strong>`;
            return lead + body + trail;
        })
        .join('')
        .replace(/<\/strong>(\s*)<strong>/g, '$1')
        .replace(/<\/em>(\s*)<em>/g, '$1');
}

/**
 * Drop the first `offset` characters from a list of runs.
 * @param {import('../pdf/layout.mjs').Run[]} runs
 * @param {number} offset
 */
export function sliceRuns(runs, offset) {
    const result = [];
    let remaining = offset;
    for (const run of runs) {
        if (remaining >= run.text.length) {
            remaining -= run.text.length;
            continue;
        }
        result.push({ ...run, text: run.text.slice(remaining) });
        remaining = 0;
    }
    if (result.length) result[0].text = result[0].text.trimStart();
    return result.filter(r => r.text);
}

const BULLET = /^\s*(?:[•›▪■●◦\-*]|\d+\.)\s+/;

/**
 * Group lines into paragraphs and render them as HTML.
 * @param {Array<{runs: import('../pdf/layout.mjs').Run[], line: import('../pdf/layout.mjs').Line}>} entries
 * @param {object} [options]
 * @param {boolean} [options.secretQuestions]  Render GM question paragraphs as secret blocks
 * @returns {{html: string, text: string}}
 */
export function renderParagraphs(entries, { secretQuestions = false } = {}) {
    const spacing = lineSpacing(entries);
    const paragraphs = [];
    let current = null;
    let prev = null;
    for (const { runs, line } of entries) {
        if (!runs.length) continue;
        const text = runs.map(r => r.text).join('');
        // A bullet glyph set apart from its text (in its own column) carries no content.
        if (/^\s*[•·▪●◦]\s*$/.test(text)) continue;
        const bullet = BULLET.test(text);
        // A change of typeface after a finished sentence starts a new paragraph (e.g. GM questions).
        const fontChanged = prev && baseFont(prev.font) !== baseFont(line.font) && /[.!?:”"]$/.test(prev.text.trim());
        // A bold label after a finished sentence starts a new paragraph: "… of you." / "Escalation: …"
        const labelled = prev && runs[0]?.bold && /^\s*[^:]{1,30}:/.test(runs[0].text) && /[.!?”"]$/.test(prev.text.trim());
        // OCR text has no fonts and every recognised line can be its own layout block, so paragraphs
        // are told apart by extra vertical space instead.
        // A new layout block is a new paragraph, unless it simply continues at the usual line spacing
        // (some PDFs put every line in its own text frame).
        const blockChanged =
            prev && (line.ocr ? ocrGap(prev, line, spacing) : prev.block !== line.block && !continuesBlock(prev, line, spacing));
        // A short bold line is a heading, unless it just wraps the sentence above, which ran to the end of
        // its line ("… and the Containment" / "Pearl."); text after a heading starts a new paragraph.
        const wraps =
            prev && !blockChanged && prev.text.trim().length >= 25 && !/[.!?:”"]$/.test(prev.text.trim()) && prev.right >= columnRight(entries, prev) - prev.size * 4;
        const heading = line.bold && !prev?.bold && text.length < 60 && !wraps;
        if (!current || bullet || fontChanged || labelled || blockChanged || heading || (current.heading && !line.bold)) {
            // Numbered options ("1. …" for a d8 roll) keep their numbers as an ordered list.
            current = { runs: [], bullet, ordered: bullet && /^\s*\d+\./.test(text), font: line.font, heading: line.bold && text.length < 60 };
            paragraphs.push(current);
        } else {
            // Join wrapped lines, keeping hyphenated words intact.
            const last = current.runs.at(-1);
            // A word broken at the line end is joined without its hyphen; a hyphen or slash right after a
            // letter otherwise joins the parts as they are; a free-standing dash keeps its space.
            if (last && prev?.softHyphen) last.text = last.text.replace(/-$/, '');
            else if (last && !/\p{L}[-/]$/u.test(last.text)) last.text += ' ';
        }
        const copy = runs.map(r => ({ ...r }));
        if (bullet) copy[0].text = copy[0].text.replace(BULLET, '');
        current.runs.push(...copy);
        prev = line;
    }

    if (secretQuestions) paragraphs.splice(0, paragraphs.length, ...paragraphs.flatMap(splitTrailingQuestions));

    let html = '';
    let list = null;
    const plain = [];
    for (const p of paragraphs) {
        const text = cleanText(p.runs.map(r => r.text).join(''));
        if (!text) continue;
        plain.push(text);
        const inner = runsToHtml(p.runs.map(r => ({ ...r, text: r.text.replace(/\s+/g, ' ') }))).trim();
        const tag = p.bullet ? (p.ordered ? 'ol' : 'ul') : null;
        if (list && list !== tag) html += `</${list}>`;
        if (tag && list !== tag) html += `<${tag}>`;
        list = tag;
        if (p.bullet) html += `<li>${inner}</li>`;
        else if (secretQuestions && plain.length > 1 && isQuestion(text)) {
            // Questions printed in italics already carry their emphasis.
            const italic = p.runs.every(r => r.italic || !r.text.trim());
            html += `<section class="secret" id="secret-${randomId()}"><p>${italic ? inner : `<em>${inner}</em>`}</p></section>`;
        } else html += `<p>${inner}</p>`;
    }
    if (list) html += `</${list}>`;
    return { html, text: plain.join('\n') };
}

const isQuestion = text => text.endsWith('?') && !/[.!:]\s*$/.test(text);

/** Is there more space between two OCR lines than ordinary line spacing? */
function ocrGap(prev, line, spacing) {
    if (prev.page !== line.page) return true;
    const gap = line.y - prev.y;
    // Compared with the usual spacing of these lines when known: line spacing varies a lot between
    // layouts, and OCR font sizes are only estimates.
    return gap < 0 || gap > (spacing ? spacing * 1.45 : Math.max(prev.size, line.size) * 1.9);
}

/** The right edge of the column a line is in: the widest line starting at the same left edge. */
function columnRight(entries, line) {
    let right = line.right ?? 0;
    for (const { line: other } of entries) {
        if (other.page === line.page && Math.abs(other.x - line.x) < line.size * 2) right = Math.max(right, other.right ?? 0);
    }
    return right;
}

/** A font name without its subset prefix: "MBIBOZ+Barlow-Regular" -> "Barlow-Regular". */
const baseFont = font => (font ?? '').replace(/^[A-Z]{6}\+/, '');

/** Does a line in another layout block continue the previous line as part of the same paragraph? */
function continuesBlock(prev, line, spacing) {
    // Changes of typeface are handled separately (see fontChanged), so only the position matters here.
    if (!spacing || prev.page !== line.page) return false;
    const gap = line.y - prev.y;
    return gap > 0 && gap <= spacing * 1.25 && Math.abs(line.x - prev.x) < line.size * 2;
}

/**
 * Typical distance between consecutive lines of a paragraph, or null. The lower quartile rather than the
 * median: in a run of one-line paragraphs most gaps are paragraph gaps, which would hide the breaks.
 * Steps smaller than the text (two parts of one row placed a little apart) are not line steps.
 */
function lineSpacing(entries) {
    const gaps = [];
    for (let i = 1; i < entries.length; i++) {
        const a = entries[i - 1].line;
        const b = entries[i].line;
        if (!!a.ocr === !!b.ocr && a.page === b.page && b.y - a.y >= Math.min(a.size, b.size) * 0.8 && b.y - a.y < Math.max(a.size, b.size) * 3) gaps.push(b.y - a.y);
    }
    if (!gaps.length) return null;
    gaps.sort((x, y) => x - y);
    return gaps[Math.floor((gaps.length - 1) / 4)];
}

/**
 * "…the PCs escape the canyon. What stone forms the canyon? What sounds echo?" -> rules text and a
 * separate question paragraph, for PDFs where the GM questions don't use a different typeface.
 */
function splitTrailingQuestions(paragraph) {
    if (paragraph.bullet) return [paragraph];
    const text = paragraph.runs.map(r => r.text).join('');
    const match = text.match(/^(.*?[.!:”"])\s+((?:[A-Z“"][^.!?]*\?\s*)+)$/s);
    if (!match || match[1].length < 20) return [paragraph];
    const offset = text.length - match[2].length;
    return [
        { ...paragraph, runs: takeRuns(paragraph.runs, 0, offset) },
        { ...paragraph, runs: takeRuns(paragraph.runs, offset, text.length) }
    ];
}

/** The part of a list of runs between two character offsets. */
function takeRuns(runs, start, end) {
    const result = [];
    let position = 0;
    for (const run of runs) {
        const from = Math.max(start, position);
        const to = Math.min(end, position + run.text.length);
        if (to > from) result.push({ ...run, text: run.text.slice(from - position, to - position) });
        position += run.text.length;
    }
    return result;
}

/** Foundry compatible random id, independent of the `foundry` global so it can run in tests. */
export function randomId(length = 16) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let id = '';
    for (let i = 0; i < length; i++) id += chars[Math.floor(Math.random() * chars.length)];
    return id;
}

/**
 * Parse a damage expression like "1d8+2", "2d12", "d6+4" or "3".
 * @returns {{formula: string, count: number|null, dice: string|null, bonus: number|null}|null}
 */
export function parseDamage(text) {
    const value = cleanText(text ?? '').replace(/\s/g, '').replace(/[−–]/g, '-');
    let match = value.match(/^(\d*)d(\d+)([+-]\d+)?$/i);
    if (match) {
        const count = match[1] ? Number(match[1]) : null;
        const bonus = match[3] ? Number(match[3]) : null;
        return { formula: `${count ?? 1}d${match[2]}${match[3] ?? ''}`, count, dice: `d${match[2]}`, bonus };
    }
    match = value.match(/^(\d+)$/);
    if (match) return { formula: match[1], count: null, dice: null, bonus: Number(match[1]) };
    return null;
}

// The New Unknown uses Kinetic ("kin") and Energy ("ene") damage, the counterparts of physical and magic.
export const damageTypeOf = text =>
    /^stress/i.test(text ?? '') ? 'stress' : /^(?:mag|ene)/i.test(text ?? '') ? 'magical' : 'physical';

/**
 * Find a resource cost at the start of a feature ("Mark a Stress", "Spend 2 Fear").
 * @param {string} text
 * @returns {{key: string, value: number}[]}
 */
export function parseCosts(text) {
    const costs = [];
    const head = text.slice(0, 120);
    const re = /\b(mark|spend)\s+(a|an|one|two|three|four|\d+)\s+(stress|fear|hope|hp|hit points?)\b/gi;
    for (const match of head.matchAll(re)) {
        // Only costs paid by the feature user, not effects inflicted on targets ("the target must mark a
        // Stress", "must also mark a Stress", "cannot mark a Stress and instead must mark HP").
        const before = head.slice(Math.max(0, match.index - 25), match.index).toLowerCase();
        if (/(must|cannot|can['’]?t|target|they|them|each|pc|to)(\s+(also|then|instead|immediately|additionally))?\s*$/.test(before)) continue;
        const resource = match[3].toLowerCase();
        const key = resource === 'hp' || resource.startsWith('hit') ? 'hitPoints' : resource;
        const amount = NUMBER_WORDS[match[2].toLowerCase()] ?? Number(match[2]);
        if (!Number.isFinite(amount)) continue;
        if (!costs.some(c => c.key === key)) costs.push({ key, value: amount });
    }
    return costs;
}

/**
 * Split a comma separated list while respecting parentheses.
 * @param {string} text
 * @returns {string[]}
 */
export function splitTopLevel(text, separators = ',;') {
    const parts = [];
    let depth = 0;
    let current = '';
    for (const char of text) {
        if (char === '(' || char === '[') depth++;
        if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
        if (depth === 0 && separators.includes(char)) {
            parts.push(current);
            current = '';
        } else current += char;
    }
    parts.push(current);
    return parts.map(p => cleanText(p)).filter(Boolean);
}
