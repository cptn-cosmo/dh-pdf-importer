/**
 * Reads what pdf.js's text content leaves out: the colour each piece of text is painted in, and the
 * filled or stroked shapes on the page (the shaded boxes around read-aloud text and sidebars).
 *
 * Works on both operator list formats Foundry ships (see paths.mjs).
 */
import { applyTransform, readPath } from './paths.mjs';

/**
 * @typedef {object} Shape
 * @property {number} x           Left edge in page units
 * @property {number} top         Top edge, measured from the top of the page (like TextItem.y)
 * @property {number} w
 * @property {number} h
 * @property {string|null} fill   "#rrggbb" if the shape is filled
 * @property {string|null} stroke "#rrggbb" if the shape is outlined
 */

/**
 * @typedef {object} TextOrigin
 * @property {number} x
 * @property {number} y      Baseline, measured from the top of the page
 * @property {string|null} color
 */

/**
 * A colour operator's arguments as "#rrggbb": pdf.js 5 passes a hex string, older versions three 0-255 numbers.
 * @param {Array} args
 * @returns {string|null}
 */
export function normalizeColor(args) {
    if (typeof args?.[0] === 'string') return /^#[0-9a-f]{6}$/i.test(args[0]) ? args[0].toLowerCase() : null;
    if (args?.length >= 3 && [0, 1, 2].every(i => Number.isFinite(args[i]))) {
        return `#${[0, 1, 2].map(i => Math.round(Math.min(255, Math.max(0, args[i]))).toString(16).padStart(2, '0')).join('')}`;
    }
    return null;
}

/** m1 × m2: apply m2, then m1 (pdf.js's Util.transform). */
const multiply = (m1, m2) => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
];

const IDENTITY = [1, 0, 0, 1, 0, 0];

/** Matrix arguments come flat ([a, b, c, d, e, f]) or wrapped ([[a, b, c, d, e, f]]). */
const matrixArg = args => {
    const m = args?.length === 1 && args[0]?.length === 6 ? args[0] : args;
    return m?.length === 6 ? Array.from(m, Number) : null;
};

/**
 * Walk a page's operator list for text colours and painted shapes.
 * @param {object} pdfjs   The pdf.js library (for OPS)
 * @param {{fnArray: number[], argsArray: any[]}} ops
 * @param {number[]} view  The page's view box [x0, y0, x1, y1]
 * @returns {{shapes: Shape[], origins: TextOrigin[]}}
 */
export function readGraphics(pdfjs, ops, view) {
    const { OPS } = pdfjs;
    const [vx0, , , vy1] = view;
    const fills = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    const shows = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);

    let state = { ctm: IDENTITY, fill: null, stroke: null };
    const stack = [];
    let lineMatrix = IDENTITY;
    let leading = 0;
    const shapes = [];
    const origins = [];
    const moveText = (tx, ty) => {
        lineMatrix = multiply(lineMatrix, [1, 0, 0, 1, tx, ty]);
    };

    for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i];
        if (fn === OPS.save) stack.push(state);
        else if (fn === OPS.restore) state = stack.pop() ?? state;
        else if (fn === OPS.transform) {
            const m = matrixArg(args);
            if (m) state = { ...state, ctm: multiply(state.ctm, m) };
        } else if (fn === OPS.setFillRGBColor) state = { ...state, fill: normalizeColor(args) };
        else if (fn === OPS.setStrokeRGBColor) state = { ...state, stroke: normalizeColor(args) };
        else if (fn === OPS.setFillColorN) state = { ...state, fill: null };
        else if (fn === OPS.setStrokeColorN) state = { ...state, stroke: null };
        else if (fn === OPS.beginText) lineMatrix = IDENTITY;
        else if (fn === OPS.setTextMatrix) lineMatrix = matrixArg(args) ?? lineMatrix;
        else if (fn === OPS.moveText) moveText(Number(args?.[0]) || 0, Number(args?.[1]) || 0);
        else if (fn === OPS.setLeading) leading = Number(args?.[0]) || 0;
        else if (fn === OPS.setLeadingMoveText) {
            leading = -(Number(args?.[1]) || 0);
            moveText(Number(args?.[0]) || 0, Number(args?.[1]) || 0);
        } else if (fn === OPS.nextLine) moveText(0, -leading);
        else if (shows.has(fn)) {
            if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) moveText(0, -leading);
            const [x, y] = applyTransform([lineMatrix[4], lineMatrix[5]], state.ctm);
            origins.push({ x: round(x - vx0), y: round(vy1 - y), color: state.fill });
        } else if (fn === OPS.constructPath) {
            const { paint, bounds } = readPath(OPS, ops, i);
            const filled = fills.has(paint);
            const stroked = strokes.has(paint);
            if ((!filled && !stroked) || !bounds) continue;
            const [minX, maxX, minY, maxY] = bounds;
            const corners = [[minX, minY], [maxX, maxY], [minX, maxY], [maxX, minY]].map(p => applyTransform(p, state.ctm));
            const xs = corners.map(c => c[0]);
            const ys = corners.map(c => c[1]);
            const shape = {
                x: round(Math.min(...xs) - vx0),
                top: round(vy1 - Math.max(...ys)),
                w: round(Math.max(...xs) - Math.min(...xs)),
                h: round(Math.max(...ys) - Math.min(...ys)),
                fill: filled ? state.fill : null,
                stroke: stroked ? state.stroke : null
            };
            if (shape.w < 1 || shape.h < 1) continue;
            const same = shapes.find(s => Math.abs(s.x - shape.x) <= 1 && Math.abs(s.top - shape.top) <= 1 && Math.abs(s.w - shape.w) <= 1 && Math.abs(s.h - shape.h) <= 1);
            if (same) {
                same.fill = shape.fill ?? same.fill;
                same.stroke = shape.stroke ?? same.stroke;
            } else shapes.push(shape);
        }
    }
    return { shapes, origins };
}

const round = value => Math.round(value * 100) / 100;

/**
 * The colour a text item was painted in: that of the nearest text origin on its baseline at or left of it.
 * @param {{x: number, y: number, size: number}} item
 * @param {TextOrigin[]} origins
 * @returns {string|null}
 */
export function colorAt(item, origins) {
    let best = null;
    for (const origin of origins) {
        if (Math.abs(origin.y - item.y) > item.size * 0.3 || origin.x > item.x + 0.5) continue;
        if (!best || origin.x > best.x) best = origin;
    }
    return best?.color ?? null;
}
