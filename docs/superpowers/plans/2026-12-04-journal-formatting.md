# Journal Formatting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Imported journal pages come out with correct text order, four heading levels, and read-aloud and sidebar boxes in Foundry's own style.

**Architecture:**
- **Text order:** fix the column split in `scripts/pdf/layout.mjs` so justified and monospaced word gaps are no longer read as column gutters.
- **Colours and boxes:** read text colours and filled or stroked rectangles from the pdf.js operator list in a new `scripts/pdf/graphics.mjs`. A new `scripts/pdf/boxes.mjs` turns those rectangles into text boxes, and each laid-out line records the box it sits in.
- **Rendering:** `scripts/parsers/journal.mjs` uses line size and boldness for heading levels, cue phrases to sort boxes, and italics, colour, font or indent for unboxed read-aloud text. Boxes become `<blockquote>` elements with a module class, styled by module CSS with one accent colour per journal.

**Tech Stack:**
- Plain ES modules, with no build step.
- pdf.js 4 and 5+, the versions Foundry v14 ships.
- Node's built-in `node:test` for new unit tests. No new dependencies.
- Foundry v14 ProseMirror journal pages.

**Spec:** `docs/superpowers/specs/2026-12-04-journal-formatting-design.md`

## Global Constraints

- **Foundry and system:** Foundry v14, `module.json` compatibility 14 / verified 14.371, and Daggerheart system ≥ 2.11.0.
- **Parser stays Foundry-free:** everything under `scripts/pdf/` and `scripts/parsers/` must run in Node, with no `game`, `foundry` or `ui` globals.
- **Both pdf.js versions:** `constructPath` comes in two formats; see the header of `scripts/pdf/paths.mjs`. Colour arguments arrive as `"#rrggbb"` strings in pdf.js 5 (checked against 5.6.205), and may be three 0–255 numbers in pdf.js 4. Accept both.
- **Look:** Foundry's own look, not the book's. Never copy the book's fonts, page colours, columns or alignment. The one exception is a single accent colour per journal.
- **No GM-only detection.** Boxes are only ever read-aloud or sidebar. The existing `secretQuestions` handling for environments stays as it is.
- **Fail safe:** a missed read-aloud box is acceptable. Body text swallowed into a read-aloud box is not.
- **Read-aloud label:** exactly `READ ALOUD`, in capitals.
- **Running tests:** every Node command needs `PDFJS_PATH` when the Foundry install isn't at the path `tests/pdfjs-node.mjs` expects. On this machine, use `export PDFJS_PATH=~/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/pdfjs-dist/legacy/build/pdf.mjs`.
- **Docs:** per the user's AGENTS.md, update `README.md` in the same change as the code it describes.

## Review Focus

These are the five inputs most likely to bite real users. Each one's test lives in the task named.

1. **Real narrow gutters.** Two-column pages with a gutter only a few word spaces wide must still split into columns. Test: `narrow real gutter still splits` (Task 1).
2. **Shaded table rows and banners.** Table row striping and filled heading banners, like Vaultbreakers' red "ACT I" band, must not become sidebars. Test: `single-line fill-only shapes are not boxes` (Task 3).
3. **Read-aloud boxes split across pages.** A box that continues at the top of the next page must stay read-aloud. Test: `continuation box after a read-aloud box is read-aloud` (Task 5).
4. **Large titles inside boxes.** A sidebar's title set in a large size must not start a new journal page or escape the box. Test: `large title inside a box stays inside the box` (Task 5).
5. **Body text after a cue.** Ordinary text after a cue line must stay body text. Test: `cue followed by body-style text produces no read-aloud` (Task 6).

---

### Task 1: Rejoin justified and monospaced lines; add unit tests and the Vaultbreakers sample

**Files:**
- Modify: `scripts/pdf/layout.mjs` (`splitColumns`, around lines 59-79)
- Modify: `tests/run.mjs`. Add the Vaultbreakers entry to `EXPECTED`, and a `JOURNAL_CHECKS` map checked after `EXPECTED`.
- Create: `tests/unit/layout.test.mjs`, `tests/unit/helpers.mjs`
- Modify: `README.md`, Development section: add `node --test tests/unit/`.

**Interfaces:**
- Produces: `tests/unit/helpers.mjs` exports `item(str, x, y, opts = {}) -> TextItem`. Defaults: `w = str.length * 6`, `size = 10`, `font = 'Courier'`, `bold = false`, `italic = false`, `color = null`. Also exports `page(items, number = 1, boxes = []) -> PageText`, with width 612, height 792 and `boxes` as given.
- Produces: `JOURNAL_CHECKS` in `tests/run.mjs`, shaped `{ [file]: { phrases?: string[], readAloud?: string[] } }`.
  - Every phrase must appear in the journal's plain text: all pages' HTML with tags stripped, entities decoded and whitespace collapsed.
  - Every `readAloud` phrase must appear inside a `<blockquote class="dhpi-read-aloud"…>` element.
  - A miss prints `FAIL <file> missing phrase: …` and counts as a failure.

- [ ] **Step 1: Copy the sample and record a baseline**

```bash
mkdir -p SRC && cp ~/Downloads/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf SRC/
node tests/run.mjs > /tmp/dhpi-baseline.txt; cat /tmp/dhpi-baseline.txt
```
Expected: one line per sample, either `ok`, `FAIL` or `SKIP`. Keep the file. Every later task compares against it, and no line may go from `ok` to `FAIL`.

- [ ] **Step 2: Write the failing tests** in `tests/unit/layout.test.mjs`, using `layoutDocument` from `scripts/pdf/layout.mjs`

```js
test('monospaced justified rows are not split at aligned word gaps', () => {
    // Three rows, each three 5-letter words on a 6pt grid: the word gaps line up at x 102-108 and 138-144.
    const rows = [['abcde', 'fghij', 'klmno'], ['pqrst', 'uvwxy', 'zabcd'], ['efghi', 'jklmn', 'opqrs']];
    const items = rows.flatMap((words, r) => words.map((w, i) => item(w, 72 + i * 36, 100 + r * 12)));
    const { lines } = layoutDocument([page(items)]);
    assert.deepEqual(lines.map(l => l.text), ['abcde fghij klmno', 'pqrst uvwxy zabcd', 'efghi jklmn opqrs']);
    assert.equal(new Set(lines.map(l => l.block)).size, 1);
});

test('real two-column page reads left column first', () => {
    // 4 rows per column, left words at x=72, right at x=320 (gutter ~200pt)
    // expect the 4 left lines, then the 4 right lines
});

test('narrow real gutter still splits', () => {
    // Proportional text: two words per row with a 2.5pt word gap (w set explicitly), 6 rows per column,
    // left column right edge at 280, right column starting at 292 (12pt gutter)
    // expect all left-column lines before any right-column line
});
```

- [ ] **Step 3: Run the tests and check they fail**

Run: `node --test tests/unit/`
Expected: the first test fails, because the rows split into blocks. The other two pass.

- [ ] **Step 4: Change `splitColumns(items, bodySize)` in `scripts/pdf/layout.mjs`**

Before accepting the widest gap, compute the region's **typical word gap**: the median of the positive gaps between consecutive solid items on the same row. Rows are items whose `y` differ by less than half their size. Reject the split when that median exists and the chosen gap is no wider than `1.5 ×` it. When no row has two or more solid items, there is no median, and the behaviour stays as it is today.

- [ ] **Step 5: Run the unit tests and check they pass**

Run: `node --test tests/unit/`
Expected: all 3 pass.

- [ ] **Step 6: Add the Vaultbreakers checks to `tests/run.mjs`**

Add this to `EXPECTED`:
```js
// Google Docs export in a monospaced, justified font: word gaps line up into false column gutters
'@SRC/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf': { adversary: 16, journal: 1 },
```
Add this to `JOURNAL_CHECKS` (note the typographic ’ and —):
```js
'@SRC/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf': {
    phrases: [
        'Themes: Heist, espionage, infiltration, teamwork',
        'Touchstones: The Wild Beyond the Witchlight, Ocean’s 11 Series, James Bond, Now You See Me',
        'Curio’s Conjured Carnival — a dimension-hopping fair — appears in Varrisgate, settling neatly into the space reserved for it in the city.',
        'The projection glitches. “Details and gear are on the way.” Then it vanishes.'
    ]
}
```

- [ ] **Step 7: Run the regression test**

Run: `node tests/run.mjs`
Expected: Vaultbreakers shows `ok`, and the 4 phrases are found. Every line that was `ok` in `/tmp/dhpi-baseline.txt` is still `ok`. If the Vaultbreakers adversary count changed, inspect the result with `node tests/parse.mjs`. Update the count only if the new number is more correct.

- [ ] **Step 8: Update the README**

In the Development block, add `node --test tests/unit/          # unit tests (needs PDFJS_PATH like the others)`.

- [ ] **Step 9: Commit**

```bash
git add scripts/pdf/layout.mjs tests/unit tests/run.mjs README.md
git commit -m "Rejoin lines of justified monospaced text instead of splitting at word gaps"
```

---

### Task 2: Read text colours and painted rectangles from the operator list

**Files:**
- Create: `scripts/pdf/graphics.mjs`
- Modify: `scripts/pdf/extract.mjs`. Call `getOperatorList` once per page, always, reusing the result in `drawnPips`. Set `item.color` and `page.boxes`.
- Modify: `tests/dump.mjs`. Add a `--boxes` flag that prints each page's shapes and each line's colour.
- Create: `tests/unit/graphics.test.mjs`

**Interfaces:**
- Consumes: `readPath(OPS, ops, i)` and `applyTransform(p, m)` from `scripts/pdf/paths.mjs`.
- Produces:
  - `normalizeColor(args) -> string | null`. Takes either a `"#rrggbb"` string or three 0–255 numbers, and returns lower-case `#rrggbb`.
  - `readGraphics(pdfjs, ops, view) -> { shapes: Shape[], origins: TextOrigin[] }`.
  - `colorAt(item, origins) -> string | null`.
  - `Shape = { x, top, w, h, fill: string|null, stroke: string|null }`, in page units with `top` measured from the top of the page, the same as `TextItem.y`.
  - `TextOrigin = { x, y, color }`.
  - `TextItem` gains `color: string | null`, and `PageText` gains `boxes: Shape[]`. Update the JSDoc typedefs in `extract.mjs`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/graphics.test.mjs`. Get `OPS` from `loadNodePdfjs()` in `tests/pdfjs-node.mjs`.

```js
test('normalizeColor accepts hex strings and RGB triples', () => {
    assert.equal(normalizeColor(['#CC0000']), '#cc0000');
    assert.equal(normalizeColor([204, 0, 0]), '#cc0000');
    assert.equal(normalizeColor([]), null);
});

test('a filled and stroked rectangle becomes one shape with both colours', () => {
    // pdf.js 5 format: constructPath args = [paintOp, [Float32Array DrawOPS], Float32Array minMax]
    // fill #f4cccc then stroke #cc0000 of the rectangle x 72..300, y 500..600 (PDF space), view [0,0,612,792]
    // expect shapes == [{ x: 72, top: 192, w: 228, h: 100, fill: '#f4cccc', stroke: '#cc0000' }]
});

test('text origins carry the current fill colour', () => {
    // beginText, setFillRGBColor '#cc0000', setTextMatrix [1,0,0,1,77,590], showText, endText
    // expect origins == [{ x: 77, y: 202, color: '#cc0000' }]
});

test('colorAt picks the nearest origin at or left of the item on its baseline', () => {
    const origins = [{ x: 72, y: 202, color: '#000000' }, { x: 150, y: 202, color: '#cc0000' }];
    assert.equal(colorAt(item('word', 160, 202), origins), '#cc0000');
    assert.equal(colorAt(item('word', 100, 202), origins), '#000000');
    assert.equal(colorAt(item('word', 100, 300), origins), null);
});
```

- [ ] **Step 2: Run the tests and check they fail**

Run: `node --test tests/unit/graphics.test.mjs`
Expected: they fail with "Cannot find module …/graphics.mjs".

- [ ] **Step 3: Implement `scripts/pdf/graphics.mjs`**

`readGraphics` walks the operator list once, the way `drawnPips` in `extract.mjs` does now. It tracks:
- **Graphics state:** the current transform (`save`, `restore`, `transform`), plus the current fill and stroke colours, saved and restored with it.
- **Text position:** `beginText` resets both the text matrix and the line matrix. `setTextMatrix` sets both. `moveText` and `setLeadingMoveText` translate the line matrix. `nextLine` moves it by the leading, which `setLeading` sets.
- **Text origins:** each `showText`, `showSpacedText`, `nextLineShowText` or `nextLineSetSpacingShowText` records one `TextOrigin` at the line matrix origin, mapped through the current transform. `y` is `view[3] - f`.
- **Shapes:** each painted `constructPath` becomes a shape, built from `readPath` bounds mapped through the current transform. A fill-type paint records the fill colour, a stroke-type paint the stroke colour, and fill-and-stroke records both.
- **Merging:** shapes whose four edges agree within 1pt merge, combining their fill and stroke. Shapes smaller than 1pt in either dimension are dropped.

`colorAt` matches an item with the origins on its baseline (within `item.size * 0.3`) whose `x ≤ item.x + 0.5`, and takes the colour of the one with the largest such `x`.

- [ ] **Step 4: Run the unit tests and check they pass**

Run: `node --test tests/unit/`
Expected: all pass.

- [ ] **Step 5: Wire it into `extract.mjs`**

- Fetch `ops` once per page, inside the existing try/catch. On failure, set `ops = null`, `boxes = []` and `color = null`.
- Pass `ops` to `drawnPips` instead of letting it fetch them again.
- Set `item.color = colorAt(item, origins)` before `removeOverprint`, and set `page.boxes = shapes`.
- Give OCR items `color: null`.

- [ ] **Step 6: Check against the real PDF**

Run: `node tests/dump.mjs SRC/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf 3 --boxes`
Expected:
- the shapes include one of about 470×280pt with a pink fill and stroke `#cc0000`, or close to it;
- the lines inside it print in that red;
- body lines print `#000000`.

If origins come out empty or wrong, the pdf.js 5 argument format of `setTextMatrix` or `moveText` differs from the test fixture. Match the real format, and update the fixture to match.

- [ ] **Step 7: Check speed and regressions**

Run: `time node tests/run.mjs`
Expected: the same `ok`/`FAIL`/`SKIP` lines as the baseline. Note the wall time against Task 1's run in the commit message. If it more than doubles, stop and report rather than continue.

- [ ] **Step 8: Commit**

```bash
git add scripts/pdf/graphics.mjs scripts/pdf/extract.mjs tests/dump.mjs tests/unit/graphics.test.mjs
git commit -m "Read text colours and painted rectangles from the operator list"
```

---

### Task 3: Find text boxes and record each line's box and colour

**Files:**
- Create: `scripts/pdf/boxes.mjs`
- Modify: `scripts/pdf/layout.mjs`. In `buildLines`, add `color`, the dominant item colour by character count, the same way `font` is chosen. In `layoutDocument`, set `line.box` after the lines of each page are built. Update the `Line` typedef.
- Create: `tests/unit/boxes.test.mjs`

**Interfaces:**
- Consumes: `PageText.boxes: Shape[]` and `TextItem.color` from Task 2.
- Produces:
  - `findTextBoxes(page: PageText, lines: Line[], bodySize: number) -> TextBox[]`, where `TextBox = { id: string, page: number, x, top, w, h, fill, stroke }` and `id = "<page>:<index>"`.
  - `boxOf(line, boxes) -> TextBox | null`.
  - `Line` gains `color: string | null` and `box: TextBox | null`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/boxes.test.mjs`

```js
test('a stroked box around three lines is a text box and its lines point to it', () => {
    // shape { x: 70, top: 90, w: 300, h: 50, fill: '#f4cccc', stroke: '#cc0000' }, three lines inside at y 100/112/124
    // and one line outside at y 160; run layoutDocument
    // expect the three inside lines to have box.id '1:0' and box.stroke '#cc0000', and the outside line box === null
});

test('single-line fill-only shapes are not boxes', () => {
    // a fill-only band behind one heading line (ACT I banner) and three fill-only stripes each behind one table row
    // expect findTextBoxes(...) to be []
});

test('page-sized backgrounds and empty decorative bars are not boxes', () => {
    // shape 0,0,612,792 fill '#ffffff' behind all text; a 400x8 red bar containing no text
    // expect []
});

test('nested shapes keep only the outermost box', () => {
    // a box containing an inner box that holds two of its three lines
    // expect one TextBox, and all three lines pointing to it
});

test('line colour is the dominant item colour', () => {
    // one line: 'Read' #cc0000, 'this aloud' #cc0000, 'x' #000000
    // expect lines[0].color === '#cc0000'
});
```

- [ ] **Step 2: Run the tests and check they fail**

Run: `node --test tests/unit/boxes.test.mjs`
Expected: they fail with "Cannot find module" or "undefined".

- [ ] **Step 3: Implement `findTextBoxes` and `boxOf` in `scripts/pdf/boxes.mjs`, and wire them into `layoutDocument`**

A shape is a **text box** only if all of these hold:
- it is smaller than the page: `w < page.width * 0.95` or `h < page.height * 0.9`;
- at least one line lies inside it. A line is inside when its `x`, its `right` and its `y` fall within the shape, with 2pt of tolerance;
- it holds two or more lines, or it holds one line and has a `stroke` colour;
- it is not inside another text box. Only outermost boxes are kept.

`boxOf` uses the same inside test, so the two rules can't drift apart.

- [ ] **Step 4: Run all tests**

Run: `node --test tests/unit/ && node tests/run.mjs`
Expected:
- the unit tests all pass;
- `run.mjs` shows the same lines as the baseline. No output changes yet, because nothing reads `line.box`.

- [ ] **Step 5: Commit**

```bash
git add scripts/pdf/boxes.mjs scripts/pdf/layout.mjs tests/unit/boxes.test.mjs
git commit -m "Find shaded and bordered text boxes and record them on lines"
```

---

### Task 4: Heading levels

**Files:**
- Modify: `scripts/parsers/journal.mjs` (`parseJournal`, the heading branches around lines 125-160)
- Create: `tests/unit/journal.test.mjs`

**Interfaces:**
- Consumes: `Line` from `layout.mjs`.
- Produces: `headingLevel(line, bodySize, next) -> 'page' | 2 | 3 | 4 | null`, exported from `journal.mjs`. Here `next` is the following line, or `undefined`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/journal.test.mjs`, using Vaultbreakers p.5's sizes with `bodySize = 10`

```js
const line = (text, size, bold = false, extra = {}) => ({ text, runs: [{ text, bold, italic: false }], size, bold, italic: false, page: 5, x: 72, y: 100, block: 1, box: null, color: null, font: 'Courier', ...extra });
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
```

- [ ] **Step 2: Run the tests and check they fail**

Run: `node --test tests/unit/journal.test.mjs`
Expected: they fail, because `headingLevel` is not exported.

- [ ] **Step 3: Implement `headingLevel`, and use it in `parseJournal`**

A heading needs all of: fewer than 80 characters, at least one letter, no trailing `[.,;]`. The level then follows from the line's size relative to `bodySize`:

| Size | Level |
| --- | --- |
| `≥ 1.45×` | `'page'`, the current page-break rule, unchanged |
| `≥ 1.35×` | 2 |
| `≥ 1.15×` | 3 |
| `≥ 0.95×`, whole line bold, no `:` within its first 30 characters, `next` not bold | 4 |

Anything else is `null`.

In `parseJournal`:
- keep today's `'page'` branch, including wrapped headings and the tiny-section merge;
- emit `<h2>`, `<h3>` and `<h4>` for levels 2, 3 and 4, replacing the old single `<h3>` branch;
- leave lines that have a `box` to Task 5. Skip heading detection for them here.

- [ ] **Step 4: Run all tests**

Run: `node --test tests/unit/ && node tests/run.mjs`
Expected: everything passes, and there are no `ok`→`FAIL` changes against the baseline.

- [ ] **Step 5: Check the output by eye**

Dump the Vaultbreakers journal HTML. A one-off script that prints `entry.pages[].html` for `kind === 'journal'` will do; don't commit it. Check that p.5 reads `The Plan` page → `<h2>Act I</h2>` → `<h3>The Beginning</h3>` → … → `<h4>HEIST EQUIPMENT</h4>`.

- [ ] **Step 6: Commit**

```bash
git add scripts/parsers/journal.mjs tests/unit/journal.test.mjs
git commit -m "Keep heading levels in journal pages"
```

---

### Task 5: Read-aloud and sidebar boxes

**Files:**
- Modify: `scripts/parsers/journal.mjs`
- Modify: `tests/unit/journal.test.mjs`, and `tests/run.mjs` (`JOURNAL_CHECKS` and the counters)

**Interfaces:**
- Consumes: `Line.box`, `Line.color` (Task 3) and `headingLevel` (Task 4).
- Produces, all exported from `journal.mjs`:
  - `isReadAloudCue(text) -> boolean`.
  - `accentColor(lines) -> string | null`.
  - `boxHtml(kind: 'readAloud' | 'sidebar', inner: string, accent: string | null) -> string`.
  - `parseJournal` keeps its signature and return shape, and its result gains `accent: string | null`.
- **Output HTML**, which Tasks 6 and 7 rely on:
  - read-aloud: `<blockquote class="dhpi-read-aloud" style="--dhpi-accent: #cc0000">…</blockquote>`;
  - sidebar: `<blockquote class="dhpi-sidebar" style="--dhpi-accent: #cc0000">…</blockquote>`;
  - when `accent` is null, the `style` attribute is left out.

- [ ] **Step 1: Write the failing tests**

```js
test('read-aloud cues', () => {
    for (const t of ['Read this aloud to your players:', 'Read or share before playing:',
        'When they’re finished, read the following aloud:', 'Read aloud', 'Read-aloud:'])
        assert.ok(isReadAloudCue(t), t);
    for (const t of ['They read the letter.', 'Reading the runes aloud summons it, so be careful.', 'Planning Phase'])
        assert.ok(!isReadAloudCue(t), t);
});

test('box after a cue paragraph is read-aloud; box without one is a sidebar', () => {
    // lines: cue 'Read this aloud to your players:' (box null), then 2 lines in box A, then a body line,
    // then 2 lines in box B; parseJournal(lines, 10, [], 'T')
    // expect page html to contain one <blockquote class="dhpi-read-aloud" and one <blockquote class="dhpi-sidebar",
    // the cue as its own <p>, and box A's text inside the read-aloud blockquote
});

test('a cue printed as the box\'s first line makes it read-aloud', () => {});

test('continuation box after a read-aloud box is read-aloud', () => {
    // box A (page 5, after a cue) then box B (page 6) with the same fill/stroke and no lines between them
    // expect two dhpi-read-aloud blockquotes
});

test('large title inside a box stays inside the box', () => {
    // box lines: 'OPTIONAL RULE' size 15 bold, then two body lines; expect one page, and the title rendered
    // inside the sidebar blockquote as <p><strong>…</strong></p>, not as a page break or <h2>
});

test('accent colour comes from box strokes, then heading colours, ignoring greys', () => {
    // strokes '#cc0000' ×2 and '#000000' ×3 -> '#cc0000'; no coloured strokes, h2 lines '#2255aa' -> '#2255aa'; only greys -> null
});
```

- [ ] **Step 2: Run the tests and check they fail**

Run: `node --test tests/unit/journal.test.mjs`
Expected: the new tests fail.

- [ ] **Step 3: Implement**

**`isReadAloudCue(text)`** tests only the last sentence of `text`, the part after the final `[.!?]\s`. It matches when that sentence fits any of these, case-insensitive:
- `\bread\b.{0,40}\baloud\b`
- `^read[- ]aloud\b`
- `\bread or share\b`
- `\bread the following\b`
- `\bboxed text\b`

**Boxes in `parseJournal`:**
- Group each run of consecutive lines with the same `box.id` into a box group.
- Inside a group, headings are not detected, and lines are rendered with `renderWithTables`. A first line set at least 1.15× body size, or whole-line bold, becomes `<p><strong>…</strong></p>`.
- **Read-aloud** when any of these is true:
  - `isReadAloudCue` matches the text of the last 3 non-box lines before the group on the same page, joined;
  - `isReadAloudCue` matches the box's own first line;
  - the previous thing emitted was a read-aloud box with the same `fill` and `stroke` and no lines between them.
- **Sidebar** otherwise.
- **Accent:** compute it once per journal with `accentColor(lines)`.
  - Use the most common `box.stroke` among boxed lines that isn't grey. Grey means the spread between the largest and smallest RGB channel is under 40.
  - Failing that, use the most common non-grey `color` of lines with `headingLevel` 2–4 or `'page'`.
  - Failing that, return null.

- [ ] **Step 4: Extend `tests/run.mjs`**

Add counters `readAloud` and `sidebars`, counting `class="dhpi-read-aloud"` and `class="dhpi-sidebar"` across journal pages. Add these entries to the Vaultbreakers `JOURNAL_CHECKS.readAloud`:

```js
readAloud: [
    'Varrisgate is a city of spectacle, where magic and industry thrive side by side.',
    'A shadowy figure flickers to life in the middle of your hideout.',
    'A small arcane rift splits open above your table.'
]
```

Expectations for other samples change only when a real box was found. Check each one by eye against the PDF, then record the counts in `EXPECTED` with a comment naming the page.

- [ ] **Step 5: Run all tests**

Run: `node --test tests/unit/ && node tests/run.mjs`
Expected: everything passes, and there are no `ok`→`FAIL` changes against the baseline.

- [ ] **Step 6: Commit**

```bash
git add scripts/parsers/journal.mjs tests/unit/journal.test.mjs tests/run.mjs
git commit -m "Turn shaded boxes into read-aloud and sidebar blocks"
```

---

### Task 6: Read-aloud text without a box

**Files:**
- Modify: `scripts/parsers/journal.mjs`, `tests/unit/journal.test.mjs`

**Interfaces:**
- Consumes: `isReadAloudCue` and `boxHtml` (Task 5).
- Produces: `readAloudRun(lines, start, body) -> number`, exported from `journal.mjs`.
  - It returns how many lines from `lines[start]` onwards form an unboxed read-aloud passage; 0 means none.
  - `body = { color, font, x }` describes the body text: the dominant `color` and the dominant `font` (subset prefix removed, as `baseFont` does in `common.mjs`) among lines within 0.5pt of `bodySize`. `x` is the x of the cue line.

- [ ] **Step 1: Write the failing tests**

```js
test('italic lines after a cue form a read-aloud passage that ends at body text', () => {
    // cue line, then 3 italic lines, then 1 normal line: readAloudRun(lines, 1, body) === 3
});
test('colour, font or indent also set a passage apart', () => {
    // three cases, each 2 lines: color '#cc0000' vs body '#000000'; font 'Georgia' vs 'Courier'; x = body.x + 12
});
test('cue followed by body-style text produces no read-aloud', () => {
    // readAloudRun === 0, and parseJournal output for cue + 3 body lines contains no dhpi-read-aloud
});
test('a passage stops at a heading, a box line, a link placeholder or a new page with a heading', () => {});
```

- [ ] **Step 2: Run the tests and check they fail**

Run: `node --test tests/unit/journal.test.mjs`
Expected: the new tests fail.

- [ ] **Step 3: Implement `readAloudRun` and use it in `parseJournal`**

A line is **set apart** if any of these holds:
- `line.italic`;
- `line.color` is set and differs from `body.color`;
- its base font differs from `body.font`;
- `line.x ≥ body.x + 0.9 × line.size`.

The run continues while lines are set apart. It stops at the first line that:
- isn't set apart;
- has a `box`;
- is consumed by an entry, which would become a link placeholder;
- has a non-null `headingLevel`;
- or is on a new page whose first line is a heading.

In `parseJournal`, call it right after a non-box line whose text completes a cue, meaning `isReadAloudCue` matches the cue line joined with up to 2 lines before it. A run of 1 or more lines is emitted as `boxHtml('readAloud', renderWithTables(run), accent)`.

- [ ] **Step 4: Run all tests**

Run: `node --test tests/unit/ && node tests/run.mjs`
Expected:
- everything passes, with no `ok`→`FAIL` changes against the baseline;
- for any sample whose `readAloud` count rose, the new passages have been checked by eye against the PDF. If none of the adventure samples has an unboxed passage, add a comment in `tests/run.mjs` saying so.

- [ ] **Step 5: Commit**

```bash
git add scripts/parsers/journal.mjs tests/unit/journal.test.mjs tests/run.mjs
git commit -m "Detect read-aloud passages that are not in a box"
```

---

### Task 7: Journal styles, README, and a check inside Foundry

**Files:**
- Create: `styles/journal.css`
- Modify: `module.json` (`styles`: add `"styles/journal.css"`), `README.md` (the "Journal" row of *What is recognised*)

**Interfaces:**
- Consumes: the HTML from Task 5, `blockquote.dhpi-read-aloud` and `blockquote.dhpi-sidebar` with `--dhpi-accent`.

- [ ] **Step 1: Write `styles/journal.css`**

Both selectors are scoped under `.journal-entry-page`:
- `blockquote.dhpi-read-aloud` and `blockquote.dhpi-sidebar` get:
  - `border: 1px solid var(--dhpi-accent, #8a2a1d)`;
  - `background: color-mix(in srgb, var(--dhpi-accent, #8a2a1d) 10%, transparent)`;
  - `border-radius: 4px`, `padding: 0.4em 0.9em 0.6em` and `margin: 0.75em 0`;
  - `font-style: normal`;
  - no left-only quote bar, so Foundry's own blockquote styling has to be reset.
- `blockquote.dhpi-read-aloud::before` gets `content: "READ ALOUD"`, `display: block`, `font-size: 0.7em`, `font-weight: bold`, `letter-spacing: 0.12em` and `color: var(--dhpi-accent, #8a2a1d)`.
- Text colour inherits, so the boxes follow Foundry's light and dark themes. The 10% tint keeps them readable on both.

- [ ] **Step 2: Update the README**

Rewrite the "Journal" row of *What is recognised* so it also covers:
- heading levels;
- read-aloud boxes, found by a cue line before the box, or by an italic, coloured or indented passage after a cue;
- other shaded boxes, which become sidebars;
- one accent colour taken from the book;
- correct reading order in justified and monospaced text.

- [ ] **Step 3: Manual check in Foundry (the user, or anyone with a Foundry v14 world)**

Import `SRC/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf` and confirm:
1. **Reading:** p.3 and p.5 show red-accented read-aloud boxes labelled READ ALOUD, the headings read The Plan → Act I → The Beginning, and the text reads correctly.
2. **Editing:** open a page in the editor, change a word and save. Classes and accent survive. If ProseMirror strips `class` or `style` from `blockquote`, report which. Don't work around it here; it needs a design decision.
3. **Dark theme:** switch Foundry to dark theme. Both boxes are readable.
4. **Module disabled:** disable the module and reopen the journal. The boxes still show as blockquotes.
5. **Existing styles:** in the browser inspector, check whether the Daggerheart system styles any read-aloud or callout class in journals. If it does, note it in the PR for a follow-up, and don't change course here.

- [ ] **Step 4: Run the full suite one last time**

Run: `node --test tests/unit/ && node tests/run.mjs`
Expected: everything passes.

- [ ] **Step 5: Commit**

```bash
git add styles/journal.css module.json README.md
git commit -m "Style read-aloud and sidebar boxes in journal pages"
```
