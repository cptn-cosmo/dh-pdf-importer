/**
 * Stat blocks set as centred cards with icons instead of labels (Bane of the Amberhag): the difficulty in a
 * round badge on the card's edge, "5/8  4  3" below a shield, a cross and a bolt for thresholds, HP and
 * Stress, and the motives or potential adversaries in a panel at the bottom.
 *
 * Cards stand beside running text and beside each other, so each one is taken out of its page and rewritten
 * as a region of its own, in the official order and with labels.
 */
import { RANGE_PATTERN, cleanText } from '../parsers/common.mjs';

/** @typedef {import('./extract.mjs').TextItem} TextItem */
/** @typedef {{items: TextItem[], text: string, x: number, right: number, center: number, y: number, size: number, bold: boolean, italic: boolean}} Segment */

const solid = item => item.str.trim() !== '';

const TIER = /^(Tier [1-4] \p{L}[\p{L} ]*?(?: ?\(\d+\/HP\))?)(?: challenge)?\s*\.?$/iu;
const FEATURES = /^features$/i;
const PANEL = /^(?:Motives? (?:and|&) tactics|Potential Adversaries|Experiences?)\s*:/i;
const FORM = '(?:Passive|Action|Reaction)';
const OUTCOME = /^[-–]?\s*(?=(?:Critical Success|(?:Success|Failure) with (?:Hope|Fear))\s*:)/i;
const ATTACK = new RegExp(`^ATK:? ?([+\\-−–]?\\d+) (.{1,40}?):? (${RANGE_PATTERN}) (\\d*d?\\d+.*)$`, 'i');

/** Split a page's text into pieces of lines: text on one baseline without wide gaps. */
function toSegments(items) {
    const rows = [];
    for (const item of items.filter(solid).toSorted((a, b) => a.y - b.y)) {
        const row = rows.at(-1);
        if (row && item.y - row[0].y < 3) row.push(item);
        else rows.push([item]);
    }
    const segments = [];
    for (const row of rows) {
        let part = [];
        for (const item of row.sort((a, b) => a.x - b.x)) {
            const last = part.at(-1);
            if (last && item.x - (last.x + last.w) > Math.min(item.size, last.size) * 0.9) {
                segments.push(toSegment(part));
                part = [];
            }
            part.push(item);
        }
        segments.push(toSegment(part));
    }
    return segments;
}

/** @returns {Segment} */
function toSegment(items) {
    const x = items[0].x;
    const right = Math.max(...items.map(i => i.x + i.w));
    let text = '';
    let end = x;
    for (const item of items) {
        text += (text && item.x - end > item.size * 0.12 ? ' ' : '') + item.str;
        end = item.x + item.w;
    }
    return {
        items,
        text: cleanText(text),
        x,
        right,
        center: (x + right) / 2,
        y: items[0].y,
        size: Math.max(...items.map(i => i.size)),
        bold: items.every(i => i.bold),
        italic: items.every(i => i.italic)
    };
}

/** Pair each tier line with the closest badge: a number much larger than the text, on the edge of its card. */
function pairBadges(tiers, items) {
    const pairs = [];
    // The two digits may be separate items.
    for (const badge of toSegments(items.filter(i => /^\d{1,2}$/.test(i.str.trim()))).filter(s => /^\d{1,2}$/.test(s.text))) {
        for (const tier of tiers) {
            const dx = Math.abs(badge.center - tier.center);
            const dy = tier.y - badge.y;
            if (badge.size > tier.size * 1.8 && dx < 180 && dy > -tier.size * 2 && dy < 90) pairs.push({ badge, tier, distance: dx + Math.abs(dy) });
        }
    }
    const found = new Map();
    const used = new Set();
    for (const { badge, tier } of pairs.sort((a, b) => a.distance - b.distance)) {
        if (found.has(tier) || used.has(badge)) continue;
        found.set(tier, badge);
        used.add(badge);
    }
    return found;
}

/** The lines of the name, centred above the tier line. */
function nameAbove(tier, segments) {
    const name = [];
    for (;;) {
        const below = name[0] ?? tier;
        const line = segments.find(
            s =>
                s.y < below.y - 3 &&
                below.y - s.y < s.size * 1.6 &&
                Math.abs(s.center - tier.center) < 12 &&
                s.size > tier.size * 1.1 &&
                (!name.length || Math.abs(s.size - name[0].size) < 0.5)
        );
        if (!line || name.length === 3) return name;
        name.unshift(line);
    }
}

/** "5/8", "4", "3" below their icons, as labelled stats; null when they are something else. */
function readStats(segments) {
    const items = segments.flatMap(s => s.items).filter(i => i.bold && /^[\d/–—-]+$/.test(i.str.trim()));
    const cells = [];
    for (const item of items.sort((a, b) => a.x - b.x)) {
        const last = cells.at(-1);
        if (last && item.x - last.right < item.size * 0.5) {
            last.text += item.str.trim();
            last.right = item.x + item.w;
        } else cells.push({ text: item.str.trim(), right: item.x + item.w });
    }
    const [thresholds, hp, stress] = cells.map(c => c.text);
    if (cells.length !== 3 || !/^(?:\d+\/\d+|[–—-])$/.test(thresholds) || !/^\d+$/.test(hp) || !/^\d+$/.test(stress)) return null;
    return `Thresholds: ${/\d/.test(thresholds) ? thresholds : 'None'} | HP: ${hp} | Stress: ${stress}`;
}

/** The labelled texts of a card's panel or stat lines: {motives, adversaries, experience}. */
function readLabels(text) {
    const parts = text.split(/(?=\b(?:Motives? (?:and|&) tactics|Potential Adversaries|Experiences?)\s*:)/i);
    const find = label => cleanText(parts.find(p => label.test(p))?.replace(/^[^:]*:/, '') ?? '');
    return { motives: find(/^Motives/i), adversaries: find(/^Potential/i), experience: find(/^Experience/i) };
}

/**
 * The feature lines, set flush left. Centred text shows no paragraphs, so mark where they start.
 * @param {Segment[]} segments
 */
function featureLines(segments, left, size) {
    const gaps = segments.slice(1).map((s, i) => s.y - segments[i].y).sort((a, b) => a - b);
    const spacing = gaps[Math.floor(gaps.length / 2)] ?? size;
    const result = [];
    segments.forEach((segment, index) => {
        const prev = segments[index - 1];
        // A feature's name broken before its form: "Poisonous" / "Skin-Reaction: When …"
        const wrappedName = prev?.bold && prev.text.length < 25 && !/[-:.!?]/.test(prev.text) && new RegExp(`^[\\p{L} ]+[-–] ?${FORM}\\b`, 'u').test(segment.text) && segment.items[0].size >= prev.size;
        const finished = /[.!?”"]$/.test(prev?.text ?? '');
        const afterOutcome = prev && result.at(-1)?.outcome;
        const paragraph = prev && (prev.italic !== segment.italic || (segment.y - prev.y > spacing * 1.4 && (finished || afterOutcome)));
        const items = segment.items.map((i, n) => {
            const before = segment.items[n - 1];
            // Spaces may be separate items, which are gone here.
            const space = before && i.x - (before.x + before.w) > i.size * 0.12 && !/^\s|\s$/.test(i.str[0] + before.str.at(-1));
            return { ...i, str: space ? ` ${i.str}` : i.str, x: i.x - segment.x + left, y: segment.y, size };
        });
        if (paragraph) items[0].paragraph = true;
        const outcome = OUTCOME.test(segment.text);
        if (outcome) items[0].str = `• ${items[0].str.replace(/^\s*[-–]\s*/, '')}`;
        // The numbers of a table to roll on
        else if (/^\d$/.test(items[0].str.trim()) && items[0].bold && items.length > 1) items[0].str = `${items[0].str.trim()}. `;
        if (wrappedName) {
            const line = result.at(-1);
            const offset = Math.max(...line.items.map(i => i.x + i.w)) + size * 0.4 - left;
            line.items.push(...items.map(i => ({ ...i, x: i.x + offset, y: line.items[0].y, paragraph: false })));
        } else result.push({ items, outcome });
    });
    return result.flatMap(l => l.items);
}

/**
 * Take the cards out of a page.
 * @param {TextItem[]} items
 * @param {number} height  Page height
 * @returns {{items: TextItem[], cards: TextItem[][]}}  The rest of the page, and the items of each card
 */
export function takeBadgeCards(items, height) {
    const none = { items, cards: [] };
    const tierItems = items.filter(i => TIER.test(cleanText(i.str)));
    if (!tierItems.length) return none;
    const badges = pairBadges(tierItems.map(i => toSegment([i])), items);
    if (!badges.size) return none;

    const badgeItems = new Set([...badges.values()].flatMap(b => b.items));
    const all = toSegments(items.filter(i => !badgeItems.has(i)));
    const found = [...badges].map(([tier, badge]) => ({ tier, badge, name: nameAbove(tier, all) })).filter(c => c.name.length);

    const used = new Set();
    const cards = [];
    for (const { tier, badge, name } of found.sort((a, b) => a.tier.y - b.tier.y)) {
        // Down to the next card in the same column
        const end = Math.min(height, ...found.filter(o => o.tier.y > tier.y && Math.abs(o.tier.center - tier.center) < 90).map(o => o.name[0].y - 3));
        const below = all.filter(s => s.y > tier.y + 3 && s.y < end);
        const heading = below.find(s => FEATURES.test(s.text) && Math.abs(s.center - tier.center) < 12);
        if (!heading) continue;
        // The widest centred line shows how wide the card is; lines running around artwork are off centre.
        const centred = [...name, ...below.filter(s => Math.abs(s.center - heading.center) < 6)];
        const left = Math.min(...centred.map(s => s.x)) - 8;
        const right = Math.max(...centred.map(s => s.right)) + 8;
        const inside = below.filter(s => s.x >= left && s.right <= right);
        // Captions of the artwork: capitals below the features
        const isCaption = s => s.y > heading.y && s.bold && s.text.length > 4 && s.text === s.text.toUpperCase();
        const content = inside.filter(s => s !== heading && !isCaption(s) && /[\p{L}\p{N}]|^[–—-]$/u.test(s.text));

        const head = content.filter(s => s.y < heading.y);
        // Bare numbers are page numbers.
        const rest = content.filter(s => s.y > heading.y && !/^\d+$/.test(s.text));
        const panelStart = rest.findIndex(s => PANEL.test(s.text));
        const features = panelStart < 0 ? rest : rest.slice(0, panelStart);
        const panel = readLabels((panelStart < 0 ? [] : rest.slice(panelStart)).map(s => s.text).join(' '));

        const isStat = s => s.bold && /^[\d/–—-]+(?: [\d/–—-]+)*$/.test(s.text);
        const stats = readStats(head.filter(isStat));
        const attackStart = head.findIndex(s => /^ATK\b/.test(s.text));
        const description = (attackStart < 0 ? head : head.slice(0, attackStart)).filter(s => !isStat(s));
        const attackText = attackStart < 0 ? '' : head.slice(attackStart).map(s => s.text).join(' ');
        const attack = attackText.replace(/\s*\bExperiences?\s*:.*$/i, '');
        const experience = panel.experience || readLabels(attackText).experience;
        const parts = attack.match(ATTACK);

        const size = features[0] ? features.map(s => s.size).sort((a, b) => a - b)[Math.floor(features.length / 2)] : heading.size;
        const x = left + 8;
        const plain = { ...heading.items[0], x, size, w: tier.right - tier.x, bold: false, italic: false };
        const shift = segment => segment.items.map(i => ({ ...i, x: i.x - segment.x + x }));
        const difficulty = `Difficulty: ${badge.text}`;
        // An empty label still tells the parser that the last line of the description is not the motives.
        const lines = [
            ...name.map(shift),
            [{ ...tier.items[0], str: cleanText(tier.items[0].str).match(TIER)[1], x }],
            ...description.map(s => shift(s).map(i => ({ ...i, size }))),
            ...(stats || attack
                ? [`Motives & Tactics: ${panel.motives}`, [difficulty, stats].filter(Boolean).join(' | '), parts ? `ATK: ${parts[1]} | ${parts[2]}: ${parts[3]} | ${parts[4]}` : attack, experience && `Experience: ${experience}`]
                : ['Impulses:', difficulty, panel.adversaries && `Potential Adversaries: ${panel.adversaries}`]
            )
                .filter(Boolean)
                .map(str => [{ ...plain, str }])
        ];
        // Between the name and the heading of the features there is room for all of these.
        const top = name[0].y;
        const step = (heading.y - top) / lines.length;
        lines.forEach((line, n) => line.forEach(item => (item.y = top + step * n)));
        cards.push([...lines.flat(), ...shift(heading), ...featureLines(features, x, size)].map(i => ({ ...i, card: true })));

        for (const segment of [badge, ...name, heading, ...head, ...rest]) for (const item of segment.items) used.add(item);
        used.add(tier.items[0]);
    }
    return cards.length ? { items: items.filter(i => !used.has(i)), cards } : none;
}
