// Regression test over sample PDFs.  node tests/run.mjs [directory]
// Expected entry counts per file; files that are missing are skipped.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadNodePdfjs } from './pdfjs-node.mjs';
import { extractPdf } from '../scripts/pdf/extract.mjs';
import { parseDocument } from '../scripts/parsers/index.mjs';
import { buildDocument } from '../scripts/builders.mjs';
import { applyNodeImageOcr, applyNodeOcr, ocrRegionsNode } from './ocr-node.mjs';
import { recoverGlyphs } from '../scripts/pdf/glyphs.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const root = process.argv[2] ?? path.join(os.homedir(), 'Documents/Daggerheart/Supplements');
const EXPECTED = {
    'adventures/Death_at_Helfast_Spire_v1_0.pdf': { adversary: 9, journal: 1, attacks: 8 },
    'adversaries/Underwood - Menagerie of Mayhem #1.pdf': { adversary: 34, journal: 1, attacks: 34 },
    'campaign frames/Bastion_of_Hope_-_Pages.pdf': { weapon: 16, armor: 4, journal: 1, secondary: 8 },
    'campaign frames/Bastion_of_Hope_-_Spreads.pdf': { weapon: 16, armor: 4, journal: 1, secondary: 8 },
    'environments/Atlas_of_Adventure_Vol_1.pdf': { environment: 29, journal: 1 },
    'other/Bastion_of_Hope_-_Item_cards.pdf': { noText: 1 },
    // Files in the project's SRC folder (relative to the repository root)
    '@SRC/Quickstart-Adventure-5-20-2025.pdf': { adversary: 4, journal: 1, attacks: 4 },
    // Set in Questa Sans with lining figures, which the PDF records as private-use code points; resolved
    // from the built-in Questa table, so no entry should miss characters
    "@SRC/Ettin's Adversaries_ Fangs & Felons PG14.pdf": { adversary: 3, journal: 1, attacks: 3, missingGlyphs: 0 },
    // The page number in an unnamed Type 3 font is left over and recovered by OCR of sample lines
    "@SRC/Ettin's Adversaries_ Fangs & Felons PG14.pdf::recover": { recover: true, adversary: 3, attacks: 3, missingGlyphs: 0, unresolved: 0 },
    '@SRC/DH_Adv_The_Wish_Thief_V2_Adventure_Only.pdf': { adversary: 4, environment: 2, journal: 1, attacks: 4 },
    // Image-only PDFs, read with OCR (needs pdftoppm and the tesseract CLI)
    '@SRC/Pistolheart_Vol_1_scanned page.pdf': { ocr: true, environment: 2 },
    // Text layer for most pages, but the adversary stat blocks are pictures: nothing without image OCR
    // Character options in the SRD layout; The New Unknown's own domains and card types
    '@SRC/PlaytestV03_Fist.pdf': { adversary: 0, journal: 1, class: 4, subclass: 5, ancestry: 7, community: 3, domainCard: 35 },
    // An adventure preview: no stat blocks, but a quick-stats table of core adversaries for the journal
    '@SRC/Daggerheart_Core_Book_-_Full_Art_Cards_-_9-09-25.pdf': { adversary: 0, journal: 1, tables: 1 },
    'adventures/Death_at_Helfast_Spire_v1_0.pdf::tables': { tables: 2 },
    // A scan with an invisible OCR text layer (OCRmyPDF): read as OCR text
    '@SRC/Hollow_Rider_Dh1e.pdf': { adversary: 1, attacks: 1, withHp: 1, ocrEntries: 1, journal: 1 },
    // HP and Stress are printed as circles drawn as vector shapes
    '@SRC/Spa Day - Cavern Crawl - Tier 2.pdf': { adversary: 3, environment: 1, journal: 1, withHp: 3, withStress: 3 },
    // HP/Stress tick boxes printed in a larger font between the stats and the features, and the horde size
    // in the name heading ("SCRAWNY GNOLLS (1/HP)")
    '@SRC/EE_HeartbeatGnolls_StatBlocksOnly_v1.pdf': { adversary: 16, environment: 3, journal: 1, attacks: 16, withFeatures: 16, hordeDamage: 1 },
    // Text drawn twice (glyph by glyph and as whole strings), stat lines repeated on every page, a setting
    // tag after the type ("Tier 1 Leader (Umbra-Touched)") and the damage type wrapped onto its own line.
    // Every adversary is printed twice: the originals and "Modified Adversaries" for standard play
    '@SRC/Age-of-Umbra-Adversaries.pdf': { adversary: 30, journal: 1, attacks: 30, withHp: 30, withStress: 30, withFeatures: 30, hordeDamage: 4, versions: 15 },
    '@SRC/PlaytestV03_Fist.pdf::images': { images: true, adversary: 8, attacks: 8, ocrEntries: 8 },
    // Weapon and armour tables with all four tiers stacked in one cell ("Tier 1: d8+2 phy" / "Tier 2: …")
    // and names wrapping beside them; stat blocks without colons ("Difficulty 14 Thresholds 10/17 HP 5",
    // "Attack +2 Shock Baton Melee, 2d6+4 mag", "Impulses …"), names centred over a short tier line, and
    // running titles that change with every section
    // Labels and values set in two columns inside the stat block ("Thresholds: 12/20" beside "Difficulty:"),
    // a page number between the two footers, numbered obstacles with a hanging indent and pregenerated
    // characters whose names are set in a capitals-only display font
    '@SRC/Dying-Spire-Adventure-NOV_23_26.pdf': { adversary: 5, environment: 1, journal: 1, attacks: 5, withHp: 5, withStress: 5, withFeatures: 5, withThresholds: 4, orderedLists: 1 },
    // Stat blocks and ancestry cards drawn as outlines (no text layer, read with OCR at 288 dpi), features
    // grouped under PASSIVES / ACTIONS / REACTIONS, ancestry cards in two columns under a centred title, and
    // heading fonts that map their space glyph to "$" or "2"
    '@SRC/Archibalds_Almanac_of_Adversaries_v1.1-2.pdf::images': { images: true, adversary: 286, environment: 23, ancestry: 6, journal: 1, attacks: 286, withFeatures: 286, withHp: 286, withStress: 286, hordeDamage: 16 },
    '@SRC/COTBR_Book_Pages.pdf': { weapon: 48, secondary: 20, armor: 8, adversary: 11, environment: 10, journal: 1, attacks: 11, withHp: 11, withStress: 11, withFeatures: 11, hordeDamage: 1 },
    // Google Docs export in a monospaced, justified font: word gaps line up into false column gutters
    '@SRC/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf': { adversary: 16, journal: 1 }
};

// Text that must come out of the journal whole and in order. readAloud phrases must also sit inside a
// read-aloud box. Both samples here box their read-aloud text; none of the samples checked so far has an
// unboxed passage (cue line, then italic or coloured text), which is covered by tests/unit/journal.test.mjs.
const JOURNAL_CHECKS = {
    '@SRC/VAULTBREAKERS_-CURIOS-CONJURED-CARNIVAL.pdf': {
        phrases: [
            'Themes: Heist, espionage, infiltration, teamwork',
            'Touchstones: The Wild Beyond the Witchlight, Ocean’s 11 Series, James Bond, Now You See Me',
            'Curio’s Conjured Carnival — a dimension-hopping fair — appears in Varrisgate, settling neatly into the space reserved for it in the city.',
            'The projection glitches. “Details and gear are on the way.” Then it vanishes.'
        ],
        readAloud: [
            'Varrisgate is a city of spectacle, where magic and industry thrive side by side.',
            'A shadowy figure flickers to life in the middle of your hideout.',
            'A small arcane rift splits open above your table.'
        ]
    }
};

/** Journal HTML as plain text: block elements separate words, inline ones don't. */
const plainText = html =>
    html
        .replace(/<\/?(?:p|h\d|li|ul|ol|td|th|tr|table|blockquote|section|br)\b[^>]*>/g, ' ')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ');

/** Phrases of a journal check that are missing from the journal (read-aloud ones also outside a read-aloud box). */
function missingPhrases(journal, { phrases = [], readAloud = [] }) {
    const html = journal?.pages.map(p => p.html).join('\n') ?? '';
    const text = plainText(html);
    const boxed = [...html.matchAll(/<blockquote class="dhpi-read-aloud"[^>]*>([\s\S]*?)<\/blockquote>/g)].map(m => plainText(m[1])).join(' ');
    return [...phrases.filter(p => !text.includes(p)), ...readAloud.filter(p => !boxed.includes(p)).map(p => `(read-aloud) ${p}`)];
}

const hasTesseract = (() => {
    try {
        execFileSync('tesseract', ['--version'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
})();

const pdfjs = await loadNodePdfjs();
let failures = 0;
for (const [file, { ocr, recover, images, ...expected }] of Object.entries(EXPECTED)) {
    const name = file.replace(/::.*$/, '');
    const full = name.startsWith('@') ? path.join(repo, name.slice(1)) : path.join(root, name);
    const needsOcr = ocr || recover || images;
    if (!fs.existsSync(full) || (needsOcr && !hasTesseract)) {
        console.log(`SKIP ${file}${needsOcr && !hasTesseract ? ' (no tesseract)' : ''}`);
        continue;
    }
    const extracted = await extractPdf(pdfjs, new Uint8Array(fs.readFileSync(full)));
    if (ocr) applyNodeOcr(full, extracted);
    if (images) await applyNodeImageOcr(full, extracted, pdfjs);
    let unresolved = 0;
    if (recover) unresolved = (await recoverGlyphs(extracted.pages, async regions => ocrRegionsNode(full, regions))).remaining;
    const result = parseDocument(extracted, { fileName: path.basename(name) });
    const actual = { noText: result.warnings.includes('noText') ? 1 : 0, unresolved, versions: result.versions.length };
    for (const e of result.entries) {
        actual[e.kind] = (actual[e.kind] ?? 0) + 1;
        if (e.attack) actual.attacks = (actual.attacks ?? 0) + 1;
        if (e.kind === 'adversary' && e.hp) actual.withHp = (actual.withHp ?? 0) + 1;
        if (e.kind === 'adversary' && e.stress) actual.withStress = (actual.withStress ?? 0) + 1;
        if (e.kind === 'adversary' && e.features.length) actual.withFeatures = (actual.withFeatures ?? 0) + 1;
        if (e.kind === 'adversary' && e.thresholds?.major) actual.withThresholds = (actual.withThresholds ?? 0) + 1;
        if (e.kind === 'environment') actual.orderedLists = (actual.orderedLists ?? 0) + e.features.filter(f => f.description.includes('<ol>')).length;
        if (e.hordeDamage) actual.hordeDamage = (actual.hordeDamage ?? 0) + 1;
        if (e.secondary) actual.secondary = (actual.secondary ?? 0) + 1;
        if (e.ocr && e.kind !== 'journal') actual.ocrEntries = (actual.ocrEntries ?? 0) + 1;
        if (e.kind === 'journal') actual.tables = e.pages.reduce((n, p) => n + (p.html.match(/<table>/g) ?? []).length, 0);
        if (e.kind === 'journal') actual.readAloud = e.pages.reduce((n, p) => n + (p.html.match(/class="dhpi-read-aloud"/g) ?? []).length, 0);
        if (e.kind === 'journal') actual.sidebars = e.pages.reduce((n, p) => n + (p.html.match(/class="dhpi-sidebar"/g) ?? []).length, 0);
        if (e.warnings?.some(w => w.includes('[?]'))) actual.missingGlyphs = (actual.missingGlyphs ?? 0) + 1;
        buildDocument(e, { attribution: result.attribution });
    }
    const wrong = Object.entries(expected).filter(([k, v]) => (actual[k] ?? 0) !== v);
    const missing = JOURNAL_CHECKS[file] ? missingPhrases(result.entries.find(e => e.kind === 'journal'), JOURNAL_CHECKS[file]) : [];
    if (wrong.length || missing.length) failures++;
    console.log(`${wrong.length || missing.length ? 'FAIL' : 'ok  '} ${file}${wrong.map(([k, v]) => ` ${k}: expected ${v}, got ${actual[k] ?? 0}`).join(',')}`);
    for (const phrase of missing) console.log(`     missing phrase: ${phrase}`);
}
process.exit(failures ? 1 : 0);
