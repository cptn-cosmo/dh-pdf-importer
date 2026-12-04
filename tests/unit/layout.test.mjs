import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutDocument } from '../../scripts/pdf/layout.mjs';
import { item, page } from './helpers.mjs';

test('monospaced justified rows are not split at aligned word gaps', () => {
    // Three rows, each three 5-letter words on a 6pt grid: the word gaps line up at x 102-108 and 138-144.
    const rows = [['abcde', 'fghij', 'klmno'], ['pqrst', 'uvwxy', 'zabcd'], ['efghi', 'jklmn', 'opqrs']];
    const items = rows.flatMap((words, r) => words.map((w, i) => item(w, 72 + i * 36, 100 + r * 12)));
    const { lines } = layoutDocument([page(items)]);
    assert.deepEqual(lines.map(l => l.text), ['abcde fghij klmno', 'pqrst uvwxy zabcd', 'efghi jklmn opqrs']);
    assert.equal(new Set(lines.map(l => l.block)).size, 1);
});

test('real two-column page reads left column first', () => {
    const items = [];
    for (let r = 0; r < 4; r++) {
        items.push(item(`left${r} words`, 72, 100 + r * 12), item(`right${r} words`, 320, 100 + r * 12));
    }
    const { lines } = layoutDocument([page(items)]);
    assert.deepEqual(lines.map(l => l.text), [0, 1, 2, 3].map(r => `left${r} words`).concat([0, 1, 2, 3].map(r => `right${r} words`)));
});

test('sub-columns inside a column do not hide the main gutter', () => {
    // Dying Spire p.23: whole-line items, a 13pt gutter at 304-317, and two sub-columns (30pt apart) in the right column.
    const items = [];
    // The sub-columns only fill the lower half of the right column; its upper half is full-width lines.
    for (let r = 0; r < 12; r++) {
        const y = 100 + r * 11;
        items.push(item(`left ${r}`, 44, y, { w: 260 }));
        if (r < 6) items.push(item(`right ${r}`, 317, y, { w: 243 }));
        else items.push(item(`sub A ${r}`, 326, y, { w: 97 }), item(`sub B ${r}`, 451, y, { w: 61 }));
    }
    const { lines } = layoutDocument([page(items)]);
    assert.deepEqual(lines.slice(0, 12).map(l => l.text), [...Array(12).keys()].map(r => `left ${r}`));
});

test('narrow real gutter still splits', () => {
    // Proportional text: two words per row with a 2.5pt word gap; left column ends at 280, right starts at 292.
    const items = [];
    for (let r = 0; r < 6; r++) {
        const y = 100 + r * 12;
        items.push(item(`L${r}a`, 72, y, { w: 100 }), item(`L${r}b`, 174.5, y, { w: 105.5 }));
        items.push(item(`R${r}a`, 292, y, { w: 100 }), item(`R${r}b`, 394.5, y, { w: 100 }));
    }
    const { lines } = layoutDocument([page(items)]);
    const firstRight = lines.findIndex(l => l.text.startsWith('R'));
    assert.equal(firstRight, 6);
    assert.ok(lines.slice(0, 6).every(l => l.text.startsWith('L')));
});
