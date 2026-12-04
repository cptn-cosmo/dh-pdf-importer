import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderParagraphs } from '../../scripts/parsers/common.mjs';

const entry = (text, y, block, bold = '') => {
    const runs = bold ? [{ text: bold, bold: true, italic: false }, { text: text.slice(bold.length), bold: false, italic: false }] : [{ text, bold: false, italic: false }];
    return { runs, line: { text, runs, y, block, page: 3, x: 72, size: 10, font: 'Courier', bold: false, italic: false } };
};

test('one-line paragraphs spaced wider than wrapped lines stay separate paragraphs', () => {
    // Vaultbreakers p.3: wrapped lines are 12.8pt apart, paragraphs 23pt apart, and most paragraphs are one line.
    const entries = [
        entry('Themes: Heist, espionage, infiltration, teamwork', 185.1, 1, 'Themes:'),
        entry('Touchstones: The Wild Beyond the Witchlight, Ocean’s 11 Series, James Bond,', 208.3, 2, 'Touchstones:'),
        entry('Now You See Me', 221.1, 2),
        entry('Players: 3-5', 244.1, 3, 'Players:'),
        entry('Level: 2-4 (Tier 2)', 267.2, 4, 'Level:')
    ];
    const { html } = renderParagraphs(entries);
    assert.equal((html.match(/<p>/g) ?? []).length, 4, html);
});

test('lines placed in separate frames at normal spacing still join', () => {
    const entries = [entry('The first line of a paragraph', 100, 1), entry('continues on the next line', 112, 2), entry('and ends here.', 124, 3)];
    const { html } = renderParagraphs(entries);
    assert.equal((html.match(/<p>/g) ?? []).length, 1, html);
});

const withRight = (e, right) => ((e.line.right = right), e);

const boldEntry = (text, y, block) => {
    const runs = [{ text, bold: true, italic: false }];
    return { runs, line: { text, runs, y, block, page: 3, x: 324, size: 10, font: 'Courier-Bold', bold: true, italic: false } };
};

test('a wrapped line that happens to be all bold continues its paragraph', () => {
    // Vaultbreakers p.5: "… the Carnival Event Timetable, and the Containment" / "Pearl."
    const first = withRight(entry('the Carnival Event Timetable, and the Containment', 100, 1), 558);
    first.runs = [{ text: 'the Carnival Event Timetable, and the ', bold: false, italic: false }, { text: 'Containment', bold: true, italic: false }];
    const { html } = renderParagraphs([first, withRight(boldEntry('Pearl.', 112.8, 1), 360)]);
    assert.equal((html.match(/<p>/g) ?? []).length, 1, html);
});

test('a bold line after a finished sentence still starts a new paragraph', () => {
    const { html } = renderParagraphs([entry('They can spend them on items.', 100, 1), boldEntry('Heist Points', 112.8, 1), entry('A group gets Heist Points equal to twice the players.', 125.6, 1)]);
    assert.equal((html.match(/<p>/g) ?? []).length, 3, html);
});

test('a bold line after a short unfinished line is a new paragraph, not a wrap', () => {
    // Dying Spire creature list: "HP: O Stress: O" / "Creature #2" / "HP: O Stress: O", in a column 300pt wide.
    const entries = [
        withRight(entry('A long line of body text that runs across the whole width of the column', 88, 1), 372),
        withRight(entry('HP: O Stress: O', 100, 1), 160),
        withRight(boldEntry('Creature #2', 112.8, 1), 140),
        withRight(entry('HP: O Stress: O', 125.6, 1), 160)
    ];
    entries.forEach(e => (e.line.x = 72));
    const { html } = renderParagraphs(entries);
    assert.match(html, /<p><strong>Creature #2<\/strong><\/p><p>HP: O Stress: O<\/p>$/, html);
});

test('text after a bold heading line starts a new paragraph even when the line above was bold', () => {
    const entries = [boldEntry('See the Carnival Layout in the appendix.', 100, 1), boldEntry('HEIST EQUIPMENT', 125, 2), entry('The party can buy equipment.', 137.8, 3), entry('They have a limited number of points.', 150.6, 3)];
    const { html } = renderParagraphs(entries);
    assert.match(html, /<p><strong>HEIST EQUIPMENT<\/strong><\/p><p>The party can buy equipment. They have/, html);
});

test('a column of short label lines does not read as wrapped text', () => {
    // Dying Spire's creature trackers: every line in the column is short, so each looks "full".
    const entries = [
        withRight(boldEntry('Creature #1', 88, 1), 140),
        withRight(entry('HP: O Stress: O', 100, 1), 160),
        withRight(boldEntry('Creature #2', 112.8, 1), 140),
        withRight(entry('HP: O Stress: O', 125.6, 1), 160)
    ];
    entries.forEach(e => (e.line.x = 72));
    const { html } = renderParagraphs(entries);
    assert.equal((html.match(/<p>/g) ?? []).length, 4, html);
});
