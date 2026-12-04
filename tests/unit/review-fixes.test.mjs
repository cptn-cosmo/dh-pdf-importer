// Regression tests for findings of the final branch review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadNodePdfjs } from '../pdfjs-node.mjs';
import { layoutDocument } from '../../scripts/pdf/layout.mjs';
import { findTextBoxes } from '../../scripts/pdf/boxes.mjs';
import { readGraphics } from '../../scripts/pdf/graphics.mjs';
import { parseJournal, readAloudRun } from '../../scripts/parsers/journal.mjs';
import { item, page } from './helpers.mjs';

const pdfjs = await loadNodePdfjs();

/** Prose, then a 3-column table (Name / Tier / Notes) with a bold header row and four rows. */
function tableItems() {
    const items = [item('Here is a list of the monsters that live in the caves below.', 72, 80, { w: 360 })];
    const rows = [['Name', 'Tier', 'Notes'], ['Goblin', '1', 'sneaky thief, steals coins'], ['Ogre', '2', 'huge brute, smashes doors'], ['Wyrm', '3', 'old dragon, hoards gold'], ['Imp', '1', 'tiny devil, tells lies']];
    rows.forEach((cells, r) => {
        const y = 110 + r * 14;
        cells.forEach((text, c) => items.push(item(text, [72, 200, 260][c], y, { bold: r === 0, w: text.length * 5 })));
    });
    return items;
}

test('a table with a bold header row stays a table', () => {
    const { lines, bodySize } = layoutDocument([page(tableItems())]);
    const html = parseJournal(lines, bodySize, [], 'T').pages.map(p => p.html).join('');
    assert.match(html, /<table><tr><th>Name<\/th><th>Tier<\/th><th>Notes<\/th><\/tr>/, html);
    assert.doesNotMatch(html, /<h4>/, html);
});

test('shaded table rows with several cells are not sidebars', () => {
    const items = tableItems();
    const stripes = [1, 3].map(r => ({ x: 70, top: 110 + r * 14 - 10, w: 400, h: 14, fill: '#eeeeee', stroke: null }));
    const p = page(items, 1, stripes);
    const { lines } = layoutDocument([p]);
    assert.deepEqual(findTextBoxes(p, lines.filter(l => l.page === 1), 10), []);
});

test('stacked stripes whose cells wrap onto two lines are not sidebars', () => {
    const items = [];
    const stripes = [];
    for (let r = 0; r < 3; r++) {
        const top = 100 + r * 30;
        items.push(item('Goblin', 72, top + 11), item('a sneaky thief who steals', 200, top + 11), item('coins from the party', 200, top + 23));
        if (r !== 1) stripes.push({ x: 70, top, w: 400, h: 28, fill: '#eeeeee', stroke: null });
    }
    const p = page(items, 1, stripes);
    assert.deepEqual(findTextBoxes(p, layoutDocument([p]).lines, 10), []);
});

const L = (text, x, y, extra = {}) => ({ text, runs: [{ text, bold: false, italic: !!extra.italic }], size: 10, bold: false, italic: false, page: 5, x, y, right: x + text.length * 5, block: 1, box: null, color: '#000000', font: 'Courier', ...extra });

test('a cue at the foot of a column does not swallow the next column', () => {
    const lines = [L('Read the following aloud:', 72, 700)];
    for (let r = 0; r < 6; r++) lines.push(L(`Right column body text line number ${r} here.`, 320, 100 + r * 12, { block: 2 }));
    assert.equal(readAloudRun(lines, 1, { color: '#000000', font: 'Courier', x: 72, size: 10 }), 0);
    lines.splice(1, 0, L('The wind howls through the', 320, 88, { italic: true, block: 2 }));
    assert.equal(readAloudRun(lines, 1, { color: '#000000', font: 'Courier', x: 72, size: 10 }), 1);
});

test('a sidebar right below a read-aloud box on the same page is not read-aloud', () => {
    const A = { id: '5:0', page: 5, x: 70, top: 90, w: 300, h: 30, fill: '#f4cccc', stroke: null };
    const B = { ...A, id: '5:1', top: 130 };
    const lines = [
        L('Read this aloud to your players:', 72, 80),
        L('The king sleeps on his throne of', 72, 100, { box: A, block: 2 }),
        L('bones and ash.', 72, 112, { box: A, block: 2 }),
        L('GM Tip: the king wakes only if', 72, 140, { box: B, block: 3 }),
        L('someone touches the crown.', 72, 152, { box: B, block: 3 })
    ];
    const html = parseJournal(lines, 10, [], 'T').pages.map(p => p.html).join('');
    assert.equal((html.match(/dhpi-read-aloud/g) ?? []).length, 1, html);
    assert.equal((html.match(/dhpi-sidebar/g) ?? []).length, 1, html);
});

test('readGraphics tolerates operators without arguments', () => {
    const { OPS } = pdfjs;
    const ops = { fnArray: [OPS.beginText, OPS.moveText, OPS.setTextMatrix, OPS.setFillRGBColor, OPS.showText], argsArray: [null, null, null, null, null] };
    assert.doesNotThrow(() => readGraphics(pdfjs, ops, [0, 0, 612, 792]));
});
