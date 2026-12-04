import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accentColor, boxHtml, headingLevel, isReadAloudCue, parseJournal, readAloudRun } from '../../scripts/parsers/journal.mjs';

const line = (text, size, bold = false, extra = {}) => ({
    text, runs: [{ text, bold, italic: false }], size, bold, italic: false, page: 5, x: 72, y: 100, right: 72 + text.length * 6, block: 1, box: null, color: null, font: 'Courier', ...extra
});
const body = line('This adventure starts in your', 10);

test('heading levels follow Vaultbreakers p.5', () => {
    assert.equal(headingLevel(line('THE PLAN', 20), 10, body), 'page');
    assert.equal(headingLevel(line('ACT I', 14, true), 10, body), 2);
    assert.equal(headingLevel(line('The Beginning', 13, true), 10, body), 3);
    assert.equal(headingLevel(line('Planning Phase', 12, true), 10, body), 3);
    assert.equal(headingLevel(line('HEIST EQUIPMENT', 10, true), 10, body), 4);
});

test('body-size bold lines that are labels, sentences or bold runs are not headings', () => {
    assert.equal(headingLevel(line('Players: 3-5', 10, true), 10, body), null);
    assert.equal(headingLevel(line('See the Carnival Layout in the appendix.', 10, true), 10, body), null);
    assert.equal(headingLevel(line('Minor Health Potion', 10, true), 10, line('Minor Stamina Potion', 10, true)), null);
    assert.equal(headingLevel(body, 10, body), null);
});

test('large numbers are not headings', () => {
    assert.equal(headingLevel(line('14', 18), 10, body), null);
});

test('a bold word that ends the sentence above is not a heading', () => {
    // Vaultbreakers: "Once they deal with Curio they are" / "HOMEFREE!"
    const prev = line('Once they deal with Curio they are', 10);
    assert.equal(headingLevel(line('HOMEFREE!', 10, true), 10, body, prev), null);
    assert.equal(headingLevel(line('HEIST EQUIPMENT', 10, true, { block: 2 }), 10, body, line('See the appendix.', 10, true)), 4);
});

test('bullets and bold lines that run on are not headings', () => {
    assert.equal(headingLevel(line('• The Elder Trees are the oldest and tallest trees', 10, true), 10, line('in the Sablewood, planted ages ago', 10)), null);
    assert.equal(headingLevel(line('● Curio the Genie', 10, true), 10, body), null);
    assert.equal(headingLevel(line('Vaya can keep the Elder Tree alive by channeling', 10, true), 10, line('her magic into its roots.', 10)), null);
});

const box = (id, extra = {}) => ({ id, page: 5, x: 70, top: 0, w: 300, h: 300, fill: '#f4cccc', stroke: null, ...extra });
/** Lines stacked 12pt apart from y=100, each in its own block unless they share one. */
const stack = specs => specs.map((spec, i) => line(spec.text, spec.size ?? 10, spec.bold ?? false, { y: 100 + i * 12, block: spec.block ?? i, ...spec.extra }));
const journalHtml = lines => parseJournal(lines, 10, [], 'T').pages.map(p => p.html).join('');
const count = (html, cls) => (html.match(new RegExp(`class="${cls}"`, 'g')) ?? []).length;

test('read-aloud cues', () => {
    for (const t of ['Read this aloud to your players:', 'Read or share before playing:', 'When they’re finished, read the following aloud:', 'Read aloud', 'Read-aloud:',
        'Begin the adventure by reading the following text aloud:', 'When they see the Al-Thueban up close read this out to them:', 'Read this when players first see Curio:'])
        assert.ok(isReadAloudCue(t), t);
    for (const t of ['They read the letter.', 'Reading the runes aloud summons it, so be careful.', 'Planning Phase', 'The ledger is easy to read once decoded.']) assert.ok(!isReadAloudCue(t), t);
});

test('box after a cue paragraph is read-aloud; box without one is a sidebar', () => {
    const A = box('5:0');
    const B = box('5:1');
    const html = journalHtml(stack([
        { text: 'Read this aloud to your players:' },
        { text: 'A shadowy figure flickers to life in', block: 10, extra: { box: A } },
        { text: 'the middle of your hideout.', block: 10, extra: { box: A } },
        { text: 'Go around the table and introduce characters.' },
        { text: 'A note about the hideout and its', block: 11, extra: { box: B } },
        { text: 'many secret doors.', block: 11, extra: { box: B } }
    ]));
    assert.equal(count(html, 'dhpi-read-aloud'), 1, html);
    assert.equal(count(html, 'dhpi-sidebar'), 1, html);
    assert.match(html, /<p>Read this aloud to your players:<\/p><blockquote class="dhpi-read-aloud"[^>]*><p>A shadowy figure flickers to life in the middle of your hideout.<\/p><\/blockquote>/, html);
});

test("a cue printed as the box's first line makes it read-aloud", () => {
    const A = box('5:0');
    const html = journalHtml(stack([
        { text: 'Read Aloud', bold: true, block: 10, extra: { box: A } },
        { text: 'The doors creak open.', block: 10, extra: { box: A } }
    ]));
    assert.equal(count(html, 'dhpi-read-aloud'), 1, html);
    assert.doesNotMatch(html, /Read Aloud/, html);
});

test('continuation box after a read-aloud box is read-aloud', () => {
    const A = box('5:0');
    const B = box('6:0', { page: 6 });
    const lines = stack([
        { text: 'Read this aloud:' },
        { text: 'The first half of the passage', block: 10, extra: { box: A } },
        { text: 'runs to the bottom of the page and', block: 10, extra: { box: A } },
        { text: 'continues on the next page.', block: 11, extra: { box: B, page: 6 } }
    ]);
    assert.equal(count(journalHtml(lines), 'dhpi-read-aloud'), 2);
});

test('large title inside a box stays inside the box', () => {
    const A = box('5:0');
    const result = parseJournal(stack([
        { text: 'Some body text before the box.' },
        { text: 'OPTIONAL RULE', size: 15, bold: true, block: 10, extra: { box: A } },
        { text: 'Players may reroll once per session.', block: 10, extra: { box: A } },
        { text: 'The GM decides when it applies.', block: 10, extra: { box: A } }
    ]), 10, [], 'T');
    assert.equal(result.pages.length, 1);
    assert.match(result.pages[0].html, /<blockquote class="dhpi-sidebar"[^>]*><p><strong>OPTIONAL RULE<\/strong><\/p><p>Players may reroll/, result.pages[0].html);
});

test('accent colour comes from box outlines, then boxed text, then headings, ignoring greys', () => {
    const outlined = [...Array(2)].map(() => line('a', 10, false, { box: box('1:0', { stroke: '#cc0000' }) }))
        .concat([...Array(3)].map(() => line('b', 10, false, { box: box('1:1', { stroke: '#000000' }) })));
    assert.equal(accentColor(outlined, 10), '#cc0000');
    const boxedText = [line('Read this', 9, false, { box: box('1:0'), color: '#980000' }), line('Body', 10, false, { color: '#000000' })];
    assert.equal(accentColor(boxedText, 10), '#980000');
    const headings = [line('A Heading', 14, true, { color: '#2255aa' }), line('Body text here.', 10)];
    assert.equal(accentColor(headings, 10), '#2255aa');
    assert.equal(accentColor([line('Grey', 14, true, { color: '#777777' })], 10), null);
});

test('boxHtml leaves the style out without an accent', () => {
    assert.equal(boxHtml('readAloud', '<p>x</p>', null), '<blockquote class="dhpi-read-aloud"><p>x</p></blockquote>');
    assert.equal(boxHtml('sidebar', '<p>x</p>', '#cc0000'), '<blockquote class="dhpi-sidebar" style="--dhpi-accent: #cc0000"><p>x</p></blockquote>');
});

const BODY = { color: '#000000', font: 'Courier', x: 72, size: 10 };
const cueLine = line('Read the following text aloud:', 10, false, { color: '#000000' });
const plainLine = (text, extra = {}) => line(text, 10, false, { color: '#000000', ...extra });

test('italic lines after a cue form a read-aloud passage that ends at body text', () => {
    const italic = text => plainLine(text, { italic: true, runs: [{ text, bold: false, italic: true }] });
    const lines = [cueLine, italic('The wind howls through'), italic('the broken windows'), italic('of the old mill.'), plainLine('Ask the players what they do.')];
    assert.equal(readAloudRun(lines, 1, BODY), 3);
});

test('colour, font or indent also set a passage apart', () => {
    assert.equal(readAloudRun([cueLine, plainLine('A red line', { color: '#cc0000' }), plainLine('another red line', { color: '#cc0000' }), plainLine('Body.')], 1, BODY), 2);
    assert.equal(readAloudRun([cueLine, plainLine('A serif line', { font: 'ABCDEF+Georgia' }), plainLine('Body.')], 1, BODY), 1);
    assert.equal(readAloudRun([cueLine, plainLine('Indented one', { x: 84, y: 112 }), plainLine('indented two', { x: 84, y: 124 }), plainLine('Body.', { y: 136 })], 1, BODY), 2);
});

test('cue followed by body-style text produces no read-aloud', () => {
    assert.equal(readAloudRun([cueLine, plainLine('Ask the players'), plainLine('what they do.')], 1, BODY), 0);
    // A paragraph's first-line indent alone is not a passage.
    assert.equal(readAloudRun([cueLine, plainLine('Then the doors open', { x: 84 }), plainLine('and the guards rush in.')], 1, BODY), 0);
    const html = journalHtml([cueLine, plainLine('Ask the players what'), plainLine('they do next.'), plainLine('Then move on.')].map((l, i) => ({ ...l, y: 100 + i * 12, block: 1 })));
    assert.equal(count(html, 'dhpi-read-aloud'), 0, html);
});

test('a passage stops at a heading, a box line or a consumed line', () => {
    const red = (text, extra = {}) => plainLine(text, { color: '#cc0000', ...extra });
    assert.equal(readAloudRun([cueLine, red('One'), red('THE NEXT PART', { size: 14, bold: true }), red('Two')], 1, BODY), 1);
    assert.equal(readAloudRun([cueLine, red('One'), red('Two', { box: { id: '1:0' } })], 1, BODY), 1);
    const consumedLine = red('Two');
    assert.equal(readAloudRun([cueLine, red('One'), consumedLine], 1, BODY, l => l === consumedLine), 1);
});

test('an unboxed read-aloud passage after a cue becomes a read-aloud box', () => {
    const italic = text => plainLine(text, { italic: true, runs: [{ text, bold: false, italic: true }] });
    const html = journalHtml([plainLine('Some body text to set the body style.'), plainLine('More body text in the same style.'), cueLine, italic('The wind howls through'), italic('the broken windows.'), plainLine('Ask the players what they do.')]
        .map((l, i) => ({ ...l, y: 100 + i * 12, block: 1 })));
    assert.match(html, /Read the following text aloud:<\/p><blockquote class="dhpi-read-aloud"><p><em>The wind howls through the broken windows.<\/em><\/p><\/blockquote><p>Ask the players/, html);
});
