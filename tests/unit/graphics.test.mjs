import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadNodePdfjs } from '../pdfjs-node.mjs';
import { colorAt, normalizeColor, readGraphics } from '../../scripts/pdf/graphics.mjs';
import { item } from './helpers.mjs';

const pdfjs = await loadNodePdfjs();
const { OPS } = pdfjs;
const VIEW = [0, 0, 612, 792];

/** A pdf.js 5 operator list from [fn, args] pairs. */
const opList = pairs => ({ fnArray: pairs.map(p => p[0]), argsArray: pairs.map(p => p[1]) });
/** A rectangle path in the pdf.js 5 format: [paintOp, [DrawOPS], minMax]. */
const rect = (paint, x0, y0, x1, y1) => [
    OPS.constructPath,
    [paint, [new Float32Array([0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4])], new Float32Array([x0, y0, x1, y1])]
];

test('normalizeColor accepts hex strings and RGB triples', () => {
    assert.equal(normalizeColor(['#CC0000']), '#cc0000');
    assert.equal(normalizeColor([204, 0, 0]), '#cc0000');
    assert.equal(normalizeColor([]), null);
});

test('a filled and stroked rectangle becomes one shape with both colours', () => {
    const ops = opList([
        [OPS.setFillRGBColor, ['#f4cccc']],
        rect(OPS.fill, 72, 500, 300, 600),
        [OPS.setStrokeRGBColor, ['#cc0000']],
        rect(OPS.stroke, 72, 500, 300, 600)
    ]);
    const { shapes } = readGraphics(pdfjs, ops, VIEW);
    assert.deepEqual(shapes, [{ x: 72, top: 192, w: 228, h: 100, fill: '#f4cccc', stroke: '#cc0000' }]);
});

test('clipping paths and saved colours are handled', () => {
    const ops = opList([
        [OPS.setFillRGBColor, ['#000000']],
        [OPS.save, null],
        [OPS.setFillRGBColor, ['#cc0000']],
        rect(OPS.endPath, 0, 0, 612, 792),
        [OPS.restore, null],
        rect(OPS.fill, 100, 100, 200, 120)
    ]);
    const { shapes } = readGraphics(pdfjs, ops, VIEW);
    assert.deepEqual(shapes, [{ x: 100, top: 672, w: 100, h: 20, fill: '#000000', stroke: null }]);
});

test('text origins carry the current fill colour and follow moveText', () => {
    const ops = opList([
        [OPS.beginText, null],
        [OPS.setFillRGBColor, ['#cc0000']],
        [OPS.setTextMatrix, [[1, 0, 0, 1, 77, 590]]],
        [OPS.showText, [[]]],
        [OPS.moveText, [10, 0]],
        [OPS.showText, [[]]],
        [OPS.endText, null]
    ]);
    const { origins } = readGraphics(pdfjs, ops, VIEW);
    assert.deepEqual(origins, [{ x: 77, y: 202, color: '#cc0000' }, { x: 87, y: 202, color: '#cc0000' }]);
});

test('text origins go through the current transform', () => {
    // Vaultbreakers: a 0.75 scale with the y axis flipped, and a text matrix that flips it back.
    const ops = opList([
        [OPS.transform, [0.75, 0, 0, -0.75, 0, 792]],
        [OPS.beginText, null],
        [OPS.setFillRGBColor, ['#000000']],
        [OPS.setTextMatrix, [[1, 0, 0, -1, 96, 125]]],
        [OPS.showText, [[]]],
        [OPS.endText, null]
    ]);
    const { origins } = readGraphics(pdfjs, ops, VIEW);
    assert.deepEqual(origins, [{ x: 72, y: 93.75, color: '#000000' }]);
});

test('colorAt picks the nearest origin at or left of the item on its baseline', () => {
    const origins = [{ x: 72, y: 202, color: '#000000' }, { x: 150, y: 202, color: '#cc0000' }];
    assert.equal(colorAt(item('word', 160, 202), origins), '#cc0000');
    assert.equal(colorAt(item('word', 100, 202), origins), '#000000');
    assert.equal(colorAt(item('word', 100, 300), origins), null);
});
