/**
 * Shaded or outlined boxes that hold text: read-aloud passages, sidebars, callouts. Decoration (page
 * backgrounds, bars, heading banners, table stripes) is left out.
 */

/**
 * @typedef {object} TextBox
 * @property {string} id          "<page>:<index>", unique in the document
 * @property {number} page
 * @property {number} x
 * @property {number} top
 * @property {number} w
 * @property {number} h
 * @property {string|null} fill
 * @property {string|null} stroke
 */

const TOLERANCE = 2;

/** Is a laid out line inside a shape? Its baseline must be below the top edge by more than a sliver, so the
 * row above a table stripe doesn't count. */
const inside = (line, s) =>
    line.x >= s.x - TOLERANCE && line.right <= s.x + s.w + TOLERANCE && line.y >= s.top + line.size * 0.3 && line.y <= s.top + s.h + TOLERANCE;

/** Table row striping: a fill-only shape with a twin of the same width and height stacked close above or below. */
const isStripe = (s, shapes) =>
    !s.stroke &&
    shapes.some(t => t !== s && !t.stroke && Math.abs(t.x - s.x) <= 2 && Math.abs(t.w - s.w) <= 2 && Math.abs(t.h - s.h) <= 2 && Math.abs(t.top - s.top) <= s.h * 3);

const contains = (outer, inner) =>
    inner !== outer && inner.x >= outer.x - TOLERANCE && inner.top >= outer.top - TOLERANCE && inner.x + inner.w <= outer.x + outer.w + TOLERANCE && inner.top + inner.h <= outer.top + outer.h + TOLERANCE;

/**
 * The shapes of a page that are text boxes: smaller than the page, holding two or more lines (or one, when
 * outlined) with some prose in them, and not inside another text box. Shaded labels and numbers (HP
 * trackers, character sheet cells) are not text boxes.
 * @param {import('./extract.mjs').PageText} page
 * @param {import('./layout.mjs').Line[]} lines  The page's lines
 * @param {number} _bodySize
 * @returns {TextBox[]}
 */
export function findTextBoxes(page, lines, _bodySize) {
    const shapes = page.boxes ?? [];
    const candidates = shapes.filter(s => {
        if (s.w >= page.width * 0.95 && s.h >= page.height * 0.9) return false;
        if (isStripe(s, shapes)) return false;
        const held = lines.filter(l => inside(l, s));
        const prose = held.map(l => l.text).join(' ').match(/\b\p{Ll}{3,}\b/gu)?.length ?? 0;
        // Rows, not lines: the cells of one table row are separate lines.
        const rows = new Set(held.map(l => Math.round(l.y))).size;
        return prose >= 4 && (rows >= 2 || (held.length >= 1 && s.stroke));
    });
    return candidates
        .filter(s => !candidates.some(outer => contains(outer, s)))
        .map((s, index) => ({ id: `${page.number}:${index}`, page: page.number, x: s.x, top: s.top, w: s.w, h: s.h, fill: s.fill, stroke: s.stroke }));
}

/**
 * The text box a line is in, if any.
 * @param {import('./layout.mjs').Line} line
 * @param {TextBox[]} boxes
 * @returns {TextBox|null}
 */
export function boxOf(line, boxes) {
    return boxes.find(b => b.page === line.page && inside(line, b)) ?? null;
}
