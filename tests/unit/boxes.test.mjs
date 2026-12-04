import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutDocument } from '../../scripts/pdf/layout.mjs';
import { findTextBoxes } from '../../scripts/pdf/boxes.mjs';
import { item, page } from './helpers.mjs';

const shape = (x, top, w, h, fill, stroke = null) => ({ x, top, w, h, fill, stroke });
/** One line of text per entry: [text, y]. */
const textLines = rows => rows.map(([text, y]) => item(text, 80, y));

test('a filled box around three lines is a text box and its lines point to it', () => {
    const items = textLines([['First boxed line', 100], ['Second boxed line', 112], ['Third boxed line', 124], ['Outside the box', 160]]);
    const { lines } = layoutDocument([page(items, 1, [shape(70, 88, 300, 44, '#f4cccc')])]);
    const boxed = lines.filter(l => l.box);
    assert.deepEqual(boxed.map(l => l.text), ['First boxed line', 'Second boxed line', 'Third boxed line']);
    assert.equal(boxed[0].box.id, '1:0');
    assert.equal(boxed[0].box.fill, '#f4cccc');
    assert.equal(lines.find(l => l.text === 'Outside the box').box, null);
});

test('a stroked box around a single line is a text box', () => {
    const items = textLines([['The doors creak open and a cold wind blows.', 100]]);
    const { lines } = layoutDocument([page(items, 1, [shape(70, 88, 300, 20, null, '#cc0000')])]);
    assert.equal(lines[0].box?.stroke, '#cc0000');
});

test('single-line fill-only shapes are not boxes', () => {
    // The "ACT I" banner and three table stripes, each behind one line.
    const items = textLines([['ACT I', 100], ['Row one cell', 130], ['Row two cell', 142], ['Row three cell', 154]]);
    const shapes = [shape(70, 88, 450, 16, '#cc0000'), shape(70, 120, 450, 12, '#eeeeee'), shape(70, 132, 450, 12, '#dddddd'), shape(70, 144, 450, 12, '#eeeeee')];
    const lines = layoutDocument([page(items, 1, shapes)]).lines;
    assert.deepEqual(findTextBoxes(page(items, 1, shapes), lines, 10), []);
});

test('page-sized backgrounds and empty decorative bars are not boxes', () => {
    const items = textLines([['Body text one', 100], ['Body text two', 112]]);
    const shapes = [shape(0, 0, 612, 792, '#ffffff'), shape(88, 300, 400, 8, '#cc0000')];
    const lines = layoutDocument([page(items, 1, shapes)]).lines;
    assert.deepEqual(findTextBoxes(page(items, 1, shapes), lines, 10), []);
});

test('nested shapes keep only the outermost box', () => {
    const items = textLines([['The first line of the box', 100], ['and the second one', 112], ['and then the third', 124]]);
    const shapes = [shape(70, 88, 300, 44, '#f4cccc'), shape(75, 105, 290, 25, '#ffeeee')];
    const { lines } = layoutDocument([page(items, 1, shapes)]);
    assert.deepEqual(lines.map(l => l.box?.id), ['1:0', '1:0', '1:0']);
});

test('line colour is the dominant item colour', () => {
    const items = [item('Read', 80, 100, { color: '#cc0000' }), item('this aloud', 110, 100, { color: '#cc0000' }), item('x', 175, 100, { color: '#000000' })];
    const { lines } = layoutDocument([page(items)]);
    assert.equal(lines[0].color, '#cc0000');
});

test('boxes holding only labels or numbers are not text boxes', () => {
    // Dying Spire's HP trackers and character sheet cells: shaded, several lines, but no prose.
    const items = textLines([['Creature #3', 100], ['HP: O Stress: O', 112], ['Creature #4', 124], ['HP: O Stress: O', 136]]);
    const shapes = [shape(70, 88, 300, 56, '#eeeeee')];
    const lines = layoutDocument([page(items, 1, shapes)]).lines;
    assert.deepEqual(findTextBoxes(page(items, 1, shapes), lines, 10), []);
});
