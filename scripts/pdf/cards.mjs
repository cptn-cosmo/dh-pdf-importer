/**
 * Prepares positioned text for the layout step, for designs that would not read as text otherwise:
 *  - slivers of the facing page, left at the edges when a book designed in spreads is exported as pages
 *  - letter-spaced headings stored with their spacing: "T I E R 1 S TA N D A R D"
 *  - stat blocks set as cards: a tier badge beside the name, a grid with the labels above their values,
 *    and an attack line whose separators are drawn instead of typed
 *  - stat blocks set as cards with a difficulty badge and icons (see badge-cards.mjs)
 */
import { RANGE_PATTERN, cleanText } from '../parsers/common.mjs';
import { takeBadgeCards } from './badge-cards.mjs';

/** @typedef {import('./extract.mjs').TextItem} TextItem */

const solid = item => item.str.trim() !== '';
const right = item => item.x + item.w;

/* -------------------------------------------- */
/*  Facing pages                                */
/* -------------------------------------------- */

/** Drop text cut off by the page edge, along with everything as far out as the text that was cut off. */
function dropFacingPage(items, width) {
    const text = items.filter(solid);
    const cutLeft = text.filter(i => i.x < 0 && right(i) < width * 0.1);
    const cutRight = text.filter(i => right(i) > width && i.x > width * 0.9);
    // A single item over the edge is decoration, not a neighbouring page.
    const from = cutLeft.length >= 3 ? Math.max(...cutLeft.map(right)) : -Infinity;
    const to = cutRight.length >= 3 ? Math.min(...cutRight.map(i => i.x)) : Infinity;
    if (from === -Infinity && to === Infinity) return items;
    return items.filter(i => right(i) > from + 1 && i.x < to - 1);
}

/**
 * Drop copies of a page's text left behind the visible text, moved by a few points. Unlike text drawn
 * twice in the same place (see removeOverprint), they would be read as extra words on each line.
 */
function dropShiftedCopies(items) {
    const text = items.map((item, order) => ({ item, order })).filter(({ item }) => solid(item));
    const key = (a, b) => `${Math.round(b.x - a.x)}:${Math.round(b.y - a.y)}`;
    // Visible text is drawn last. Count how far each longer text moved between its copies.
    const near = (a, b) => b.order > a.order && Math.abs(b.item.x - a.item.x) < 20 && Math.abs(b.item.y - a.item.y) < 8;
    const long = text.filter(({ item }) => item.str.length >= 15);
    const shifts = new Map();
    for (const a of long) {
        for (const b of long) {
            if (a.item.str !== b.item.str || !near(a, b)) continue;
            const shift = key(a.item, b.item);
            shifts.set(shift, (shifts.get(shift) ?? 0) + 1);
        }
    }
    const moved = [...shifts].filter(([shift, n]) => n >= 5 && shift !== '0:0').map(([shift]) => shift.split(':').map(Number));
    if (!moved.length) return items;
    const isMoved = (a, b) => moved.some(([dx, dy]) => Math.abs(b.x - a.x - dx) < 1.5 && Math.abs(b.y - a.y - dy) < 1.5);
    // A copy may be cut off, so compare only the start.
    const hidden = new Set(
        text.filter(a => text.some(b => near(a, b) && isMoved(a.item, b.item) && b.item.str.startsWith(a.item.str.trim()))).map(a => a.item)
    );
    return items.filter(i => !hidden.has(i));
}

/* -------------------------------------------- */
/*  Letter-spaced text                          */
/* -------------------------------------------- */

/** Capitals separated by spaces; pairs set tightly stay together ("S TA N D A R D", "V H A LW O R KS"). */
function isLetterSpaced(text) {
    const tokens = text.trim().split(/\s+/);
    if (tokens.length < 2 || /\p{Ll}/u.test(text)) return false;
    // Rows of tick boxes ("HP: O O O") are not words.
    if (/^(?:HP|STRESS)\s*:|\bO O O\b/.test(text)) return false;
    const letters = text.replace(/\P{L}/gu, '');
    if (new Set(letters).size < 2) return false;
    if (tokens.length === 2) return /^H P$/.test(text.trim());
    const single = tokens.filter(t => [...t].length === 1).length;
    return single >= tokens.length * 0.5 && tokens.every(t => [...t].length <= 4);
}

const bareWord = text => text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** Words of stat blocks and character options, which a document may only print letter-spaced. */
const GAME_WORDS = (
    'tier level levels feature features difficulty thresholds stress hp foundation specialization mastery ' +
    'ancestry community class subclass bruiser horde leader minion ranged skulk social solo standard support ' +
    'exploration traversal event vessel'
).split(' ');

/** How often each word appears in the document's ordinary text. */
function countWords(pages) {
    const words = new Map();
    for (const word of GAME_WORDS) words.set(word, 1);
    for (const { items } of pages) {
        const text = items.filter(solid);
        text.forEach(({ str }, index) => {
            if (isLetterSpaced(str)) return;
            const parts = str.trim().split(/[\s/—–-]+/);
            // Halves of words broken at the line end are not words.
            if (/[-\u2010]$/.test(text[index - 1]?.str.trim() ?? '')) parts.shift();
            if (/^\u2010/.test(text[index + 1]?.str.trim() ?? '') || /[-\u2010]$/.test(str.trim())) parts.pop();
            for (const word of parts) {
                const key = bareWord(word);
                if (key.length > 1 || /^[ai]$/.test(key)) words.set(key, (words.get(key) ?? 0) + 1);
            }
        });
    }
    return words;
}

/**
 * Close up letter-spaced text. The spaces between words look like those between letters, so words are
 * told apart by the document's own vocabulary: the split into the most likely words wins.
 */
function closeUp(text, words, total) {
    const tokens = text.trim().split(/\s+/);
    const cost = word => {
        if (/^\p{P}*\d+(?:[/–-]\d+)?\p{P}*$/u.test(word) || /^[·•|&—–]$/.test(word)) return 4;
        if (/^\(\d+\/HP\)$/.test(word)) return 1;
        const key = bareWord(word);
        const count = words.get(key);
        return count ? Math.log(total / count) + 1 : 12 + 4 * key.length;
    };
    const best = [{ cost: 0, words: [] }];
    for (let end = 1; end <= tokens.length; end++) {
        for (let start = Math.max(0, end - 24); start < end; start++) {
            const word = tokens.slice(start, end).join('');
            const sum = best[start].cost + cost(word);
            if (!best[end] || sum < best[end].cost) best[end] = { cost: sum, words: [...best[start].words, word] };
        }
    }
    return best[tokens.length].words.join(' ');
}

/* -------------------------------------------- */
/*  Stat block cards                            */
/* -------------------------------------------- */

const BADGE = /^(?:TIER [1-4] \p{L}[\p{L} ]*(?:\(\d+\/HP\))?|VESSEL)$/iu;

/** Move a tier badge set beside the name to a line of its own below the name. */
function placeBadge(badge, items) {
    const names = items.filter(i => solid(i) && i !== badge && i.size > badge.size * 1.3 && i.x < badge.x && Math.abs(i.y - badge.y) < i.size * 1.3);
    if (!names.length) return badge;
    const x = Math.max(...names.map(i => i.x));
    const name = names.filter(i => Math.abs(i.x - x) < 1);
    const last = name.reduce((a, b) => (b.y > a.y ? b : a));
    return { ...badge, x, y: last.y + last.size * 0.75, card: true };
}

/** The start of the line of text an item belongs to. */
function lineStart(item, items) {
    let first = item;
    for (;;) {
        const before = items.find(i => i !== first && Math.abs(i.y - first.y) < 1 && i.x < first.x && first.x - right(i) < first.size);
        if (!before) return first;
        first = before;
    }
}

const GRID = ['Difficulty', 'Thresholds', 'HP', 'Stress'];
const gridLabel = item => GRID.find(label => label.toUpperCase() === item.str.trim());

/** Rewrite a letter-spaced grid (not a table with a "Difficulty" column) with its labels above the values as "Difficulty: 12 | Thresholds: 6/12 | HP: 4 | Stress: 3". */
function readGrids(items) {
    const text = items.filter(solid);
    const labels = text.filter(gridLabel).sort((a, b) => a.x - b.x);
    const used = new Set();
    const added = [];
    for (const start of labels.filter(l => gridLabel(l) === 'Difficulty' && l.spaced)) {
        const cells = [start];
        for (const label of labels) {
            if (Math.abs(label.y - start.y) < 1 && label.x > cells.at(-1).x && gridLabel(label) === GRID[cells.length]) cells.push(label);
        }
        const center = i => i.x + i.w / 2;
        const values = cells.map(label =>
            text
                .filter(i => i.y > label.y + 2 && i.y - label.y < label.size * 3 && Math.abs(center(i) - center(label)) < label.size * 2.5)
                .sort((a, b) => a.y - b.y)[0]
        );
        if (!values.every(v => v && /^(?:\d+(?:\s*\/\s*\d+)?|None|Special|[-–—](?:\s*\/\s*[-–—])?)$/i.test(v.str.trim()))) continue;
        // The grid is centred in the card; line it up with the text above.
        const above = text
            .filter(i => i.y < start.y && start.y - i.y < start.size * 6 && i.x <= start.x)
            .sort((a, b) => b.y - a.y || b.x - a.x)
            .map(i => lineStart(i, text))
            .sort((a, b) => b.x - a.x)[0];
        for (const item of [...cells, ...values]) used.add(item);
        const x = above?.x ?? start.x;
        added.push({
            ...values[0],
            str: cells.map((label, i) => `${gridLabel(label)}: ${values[i].str.trim()}`).join(' | '),
            x,
            y: (start.y + values[0].y) / 2,
            w: right(cells.at(-1)) - x,
            size: above?.size ?? start.size,
            font: above?.font ?? start.font,
            bold: false,
            italic: false
        });
    }
    return added.length ? [...items.filter(i => !used.has(i)), ...added] : items;
}

const PLAIN_ATTACK = new RegExp(`^ATK: ?([+\\-−–]?\\d+) ([^:|]{1,60}): ?(${RANGE_PATTERN}) (\\d*d?\\d+.*)$`, 'i');

/**
 * Join the attack and experience lines of a card, which may wrap, into one item each. The separators of an
 * attack line may be drawn as rules: "ATK: +1 Cutlass: Melee 1d8+2 phy".
 */
function joinStatLines(items) {
    let result = items;
    const text = items.filter(solid);
    for (const label of text.filter(i => /^(?:ATK|Experiences?):$/.test(i.str.trim()))) {
        const rowAt = first => {
            const row = [first];
            for (const item of text.filter(i => Math.abs(i.y - first.y) < 1 && i.x > first.x).sort((a, b) => a.x - b.x)) {
                // Justified lines can have wide gaps between words.
                if (item.x - right(row.at(-1)) > first.size * 3) break;
                row.push(item);
            }
            return row;
        };
        const parts = rowAt(label);
        // Wrapped lines follow at the usual line spacing, new paragraphs further below.
        for (let last = label; ; ) {
            const next = text.find(i => Math.abs(i.x - label.x) < 1 && i.y > last.y + 1 && i.y - last.y < label.size * 1.45 && Math.abs(i.size - label.size) < 0.5);
            if (!next || /^(?:ATK|Experiences?):$/.test(next.str.trim())) break;
            parts.push(...rowAt(next));
            last = next;
        }
        const line = cleanText(parts.map(i => i.str).join(' '));
        const attack = line.match(PLAIN_ATTACK);
        const str = attack ? `ATK: ${attack[1]} | ${attack[2]}: ${attack[3]} | ${attack[4]}` : line;
        const drop = new Set(parts);
        const joined = { ...label, str, w: Math.max(...parts.map(right)) - label.x, bold: false };
        result = [...result.filter(i => !drop.has(i)), joined];
    }
    return result;
}

/** Justified text in narrow cards has gaps wide enough to pass for a column gutter: let words span them. */
function closeGaps(items) {
    const text = items.filter(solid);
    return items.map(item => {
        if (!solid(item)) return item;
        const next = text.filter(i => Math.abs(i.y - item.y) < 1 && i.x > item.x).sort((a, b) => a.x - b.x)[0];
        const gap = next ? next.x - right(item) : 0;
        // What is left still reads as a space.
        return gap > item.size * 0.35 && gap < item.size * 2.5 ? { ...item, w: item.w + gap - item.size * 0.35 } : item;
    });
}

/**
 * @param {import('./extract.mjs').PageText[]} pages
 * @returns {import('./extract.mjs').PageText[]}  Pages with their items prepared; the input is left as it is
 */
export function preparePages(pages) {
    let words = null;
    let total = 0;
    return pages.map(page => {
        let items = dropShiftedCopies(dropFacingPage(page.items, page.width));
        if (items.some(i => isLetterSpaced(i.str))) {
            words ??= countWords(pages);
            total ||= [...words.values()].reduce((a, b) => a + b, 0);
            const spaced = items.filter(i => isLetterSpaced(i.str));
            // Two letters may be initials; they are a word next to other letter-spaced text.
            const isPair = i => /^\p{Lu} \p{Lu}$/u.test(i.str.trim()) && words.has(bareWord(i.str.replace(' ', ''))) && spaced.some(s => Math.abs(s.y - i.y) < 1 && s.size === i.size);
            const closed = new Map([...spaced, ...items.filter(isPair)].map(i => [i, { ...i, str: closeUp(i.str, words, total), spaced: true }]));
            items = items.map(i => closed.get(i) ?? i);
            // Only letter-spaced badges: an ordinary tier line already has its own place below the name.
            const badges = new Set([...closed.values()].filter(i => BADGE.test(i.str)));
            items = items.map(i => (badges.has(i) ? placeBadge(i, items) : i));
        }
        const cards = readGrids(items);
        if (cards !== items) items = closeGaps(joinStatLines(cards));
        return { ...page, ...takeBadgeCards(items, page.height) };
    });
}
