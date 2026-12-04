# Journal formatting: readable, structured journal pages

Date: 2026-12-04
Status: draft for review

## Why

The importer gets stat blocks, environments, equipment and character options right. The journal it builds from the rest of the text is hard to run a session from. Two things go wrong.

1. **The text is scrambled.** Words come out of order, lines are broken in the middle of a sentence, and paragraphs that should be separate run together. In *Vaultbreakers: Curio's Conjured Carnival*, page 3 becomes
   `Touchstones: The Now You See Me Players: 3-5 Level: 2-4 (Tier / Wild / 2) / Beyond the Witchlight, Ocean's / 11 / Series,`
   The read-aloud box breaks up into fragments like `Carnival settling / — a neatly / into the`.
2. **The structure is lost.** The importer reads only text size, bold and italics. It ignores shaded boxes, coloured text and heading levels. As a result, read-aloud passages, sidebars and headings at different levels all look like ordinary paragraphs, or a generic `<h3>`.

The user runs Daggerheart adventures from these journals at the table. At a glance, they need to see where they are in the adventure and what to read out to the players. The journals are for the GM only, so there's no need to hide any of their text from players.

## Decisions made with the user

- **Foundry's look, not the book's.** Pages use Foundry's own journal typography. Each kind of text gets one consistent Foundry style, the same in every imported adventure. The book's fonts, page colours, columns and exact layout are not reproduced.
- **Read-aloud style:** a bordered, lightly tinted box with a small "READ ALOUD" label above the text. This is option B in the mockup, `.superpowers/brainstorm/*/content/journal-page.html`; that folder is gitignored, so open it locally.
- **Read-aloud text is found with or without a box.** A shaded or bordered box can mark it, and so can an unboxed passage after a cue like "Read this aloud".
- **Other boxes become visible sidebars.** Boxes that are not read-aloud are shown as sidebars, not hidden.
- **No GM-only detection.** The user expects these journals to be seen only by GMs, so the importer doesn't look for GM-only text or create secret blocks for it. A box labelled "GM only" simply becomes a sidebar with its label kept.
- **The importer guesses.** There is no per-box choice on the review screen. Mistakes are fixed in the journal afterwards.

## Goals

1. **Correct text.** Every sentence comes out whole, in reading order, with paragraph breaks where the book has them.
2. **Heading levels.** Headings keep their relative levels within the journal. The biggest headings still start a new journal page, as they do today. Smaller headings become `h2`, `h3` and `h4`, in order of their size and weight in the book. For Vaultbreakers p.5, "THE PLAN" starts the page, followed by "ACT I" (h2), "The Beginning" (h3) and "HEIST EQUIPMENT" (h4).
3. **Boxes are found and sorted.** Each shaded or bordered box becomes one of two kinds:
   - **Read-aloud** if either of these is true:
     - the paragraph just before it is a cue, such as "Read this aloud", "Read or share before playing", or "read the following aloud". The cue paragraph itself stays as normal text.
     - the box starts with such a cue, as its label or first line. *(This is the designer's call.)*
   - **Sidebar** otherwise: a neutral box, the same shape as the read-aloud box but without the label. A box's own title or label, such as "GM Tip" or "Optional Rule", stays as its first line. A box with no cue is a sidebar even if its text sounds like narration. *(This is the designer's call: a cue is required.)*
4. **Read-aloud text without a box.** A cue paragraph followed by unboxed text also produces a read-aloud box. The passage is the run of paragraphs right after the cue that are set apart from body text: italic, a different colour, a different font, or indented. It ends at the first paragraph that goes back to body style, a heading, a table, a link placeholder or a page break with a new heading. If nothing after the cue is set apart, the text is left alone, because a missed box is better than swallowing body text into one. *(The end-of-passage rule is the designer's call.)*
5. **Accent colour.** The read-aloud and sidebar boxes use one accent colour taken from the book, for example from the box borders or a heading colour; Vaultbreakers' would be its red. If no usable colour is found, a default Foundry-friendly accent is used. *(This was proposed to the user and not objected to. It is not an explicit decision.)*
6. **Keep what works.** Bold, italics, bullet and numbered lists, tables, links to imported documents, adversary-name linking, and the existing secret blocks for environments' GM questions keep working as they do today. They should become more reliable as the text order is fixed.

## Non-goals

- Reproducing the book's fonts, page colours, background art, decorative bars or two-column layout. Foundry journals read as a single column.
- Keeping centred or right-aligned text. *(This is a guess from the conversation: centring adds nothing in a single-column journal.)*
- Detecting GM-only text or hiding anything from players.
- A review-screen control for choosing what each box is.
- Changing how stat blocks, environments, equipment or character options are parsed.
- OCR pages. They have no colours or boxes. They get whatever the text-order fix gives them, and unboxed read-aloud detection if their italics survive OCR. Nothing more.

## Anti-goals (failure even if the code works)

- Read-aloud text is split, reordered, or merged with the text around it. This includes unboxed detection swallowing body text into a read-aloud box.
- The styling disappears or breaks as soon as the GM edits the page in Foundry's editor.
- Pages that were readable before become worse. This covers the existing sample supplements in `tests/run.mjs`.
- Boxes are unreadable in Foundry's dark theme.

## Constraints

- **Foundry v14** and the Daggerheart system, the same targets as the rest of the module.
- **The parser stays Foundry-free and runs in Node.** See `README.md` → Development. All detection lives in `scripts/pdf/` and `scripts/parsers/`, and is testable with `tests/dump.mjs`, `tests/parse.mjs` and `tests/run.mjs`. `tests/pdfjs-node.mjs` needs `PDFJS_PATH` when Foundry's install isn't at the path it expects.
- **Both pdf.js versions Foundry ships.** These are pdf.js 4 and 5+; see the header of `scripts/pdf/paths.mjs`. Colour and filled-rectangle reading must work on both.
- **Journal HTML must survive Foundry's ProseMirror editor.** Any class or attribute the design relies on must be kept when the page is opened and saved in the editor.
- **Imported pages still read sensibly if the module is disabled.** The styles live in the module's CSS. Without them, a read-aloud box should still look like a quote or a box rather than vanishing into body text. One way to get this is semantic elements such as `<blockquote>` or `<aside>` carrying a module class.

## What we know about the cause of the scrambling

`node tests/dump.mjs <pdf> 3` on Vaultbreakers shows that the PDF, a Google Docs export set in a monospaced, justified font, places a single visual line in several text blocks. For example, `Themes: Heist, espionage, infiltration,` is in block b12 at x=72, and `teamwork` is in block b13 at x=312 on the same line. `renderParagraphs` in `scripts/parsers/common.mjs` treats a block change as a paragraph break, and the layout step orders blocks as if they were separate columns. Words on one line need to be rejoined before reading order and paragraphs are worked out. The fix must not break genuine multi-column pages, such as p.5 of the same book, or the tables found by `tableHtml` in `scripts/parsers/journal.mjs`.

## Where the information comes from

- **Text colour:** pdf.js operator lists (`setFillRGBColor` and related operators) before text is shown. This is not extracted today. `scripts/pdf/extract.mjs` already walks operator lists for drawn HP/Stress pips.
- **Boxes:** filled or stroked rectangles from the same operator lists, using `readPath` in `scripts/pdf/paths.mjs`. Text lines whose position falls inside a box belong to it. Full-page backgrounds, decorative bars and header/footer bands must be ignored. In Vaultbreakers, these are the red bars under titles and around page numbers, and the paper texture.
- **Heading levels:** text size and weight, which `layout.mjs` already provides, ranked across the document. Possibly also a filled band behind the text, as with Vaultbreakers' "ACT I" banner.
- **Unboxed read-aloud:** the cue phrase, plus the italic, font and colour of the lines after it, and their indent compared with body text.

## Test material

- **Vaultbreakers: Curio's Conjured Carnival.** The user's copy is at `~/Downloads/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf`. It has boxed read-aloud text on pp.3 and 5, four heading levels, a two-column layout on p.5 and justified monospaced text. Copy it into the gitignored `SRC/` folder and add it to `tests/run.mjs`, with expectations for the number of read-aloud boxes and for p.3's text order. *(This is the designer's call.)*
- **Unboxed read-aloud:** check the existing adventure samples in `tests/run.mjs`, *The Wish Thief*, *Death at Helfast Spire* and the Quickstart Adventure, for cue-plus-italic passages, and add expectations for any found. If none has one, note that in the test file rather than inventing a fixture. These samples live in `SRC/` and `~/Documents/Daggerheart/Supplements`, and neither folder is on this machine at the time of writing. The user will need to provide them.
- All existing `tests/run.mjs` expectations must still pass.

## Left to the builder

- The HTML and CSS for read-aloud and sidebar boxes, and how the accent colour is carried. It must survive the editor and work in light and dark themes.
- The exact cue phrases and the matching rules.
- How heading sizes map onto levels. This includes how many levels to allow, and what to do in books with only one heading size.
- Whether to show box counts on the review screen, for example "3 read-aloud boxes, 2 sidebars". No control is wanted there.
- Whether the Daggerheart system already ships journal styles for read-aloud or callout text that should be reused instead of new ones.

## Docs to update when built

`README.md`: the "Journal" row of the *What is recognised* table, and the Development section if new dev helpers are added.
