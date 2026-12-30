/**
 * Detects weapon, armor, loot and consumable tables ("Name | Trait | Range | Damage | Burden | Feature",
 * "Name | Base Thresholds | Armor Score | Feature", "Roll | Loot | Description") and turns their rows into items.
 *
 * Tables are parsed from positioned text rather than reading-order lines, because table columns
 * would otherwise be read one after another.
 */
import { RANGE_PATTERN, cleanText, damageTypeOf, escapeHtml, formatName, parseDamage, toRange } from './common.mjs';

const TRAITS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge', 'spellcast'];
const FEATURE_START = /^([A-Z][\w’' -]{0,30}?)\s*(?::|\((?=[^)]*\)))/;

/** Group a page's items into rows by baseline. */
function toRows(items) {
    const rows = [];
    for (const item of items.filter(i => i.str.trim()).toSorted((a, b) => a.y - b.y || a.x - b.x)) {
        const row = rows.at(-1);
        if (row && Math.abs(item.y - row.items.at(-1).y) <= Math.max(1.5, item.size * 0.35)) row.items.push(item);
        else rows.push({ y: item.y, size: item.size, items: [item] });
    }
    for (const row of rows) row.items.sort((a, b) => a.x - b.x);
    return rows;
}

/** Merge items into words: small caps headers are split into fragments of different sizes. */
function toWords(items) {
    const words = [];
    for (const item of items) {
        const last = words.at(-1);
        if (last && item.x - last.right < Math.max(1.5, item.size * 0.25)) {
            last.text += item.str;
            last.right = item.x + item.w;
        } else words.push({ text: item.str, x: item.x, right: item.x + item.w });
    }
    return words.map(w => ({ ...w, key: w.text.toLowerCase().replace(/[^a-z]/g, '') }));
}

const WEAPON_COLUMNS = ['name', 'trait', 'range', 'damage', 'burden', 'feature'];

/**
 * Identify a table header row and the left edge of each column.
 * @returns {{kind: 'weapon'|'armor', columns: {key: string, x: number}[]}|null}
 */
function matchHeader(rows, index) {
    const words = toWords(rows[index].items);
    const keys = words.map(w => w.key);
    if (WEAPON_COLUMNS.every(k => keys.includes(k))) {
        return { kind: 'weapon', rows: 1, columns: WEAPON_COLUMNS.map(key => ({ key, x: words.find(w => w.key === key).x })) };
    }
    // Armor headers often wrap: "Base / Thresholds", "Armor / Score".
    if (keys.includes('name') && keys.includes('feature')) {
        const next = rows[index + 1] && rows[index + 1].y - rows[index].y < rows[index].size * 2 ? toWords(rows[index + 1].items) : [];
        const all = [...words, ...next];
        const find = (...names) => all.find(w => names.includes(w.key));
        const thresholds = find('basethresholds', 'thresholds', 'base');
        const score = find('armorscore', 'armourscore', 'basescore', 'armor', 'armour', 'score');
        if (thresholds && score) {
            const columns = [
                { key: 'name', x: find('name').x },
                { key: 'thresholds', x: Math.min(thresholds.x, find('base')?.x ?? Infinity) },
                { key: 'score', x: Math.min(score.x, find('armor', 'armour')?.x ?? Infinity) },
                { key: 'feature', x: find('feature').x }
            ].sort((a, b) => a.x - b.x);
            return { kind: 'armor', rows: next.length && next.some(w => ['thresholds', 'score'].includes(w.key)) ? 2 : 1, columns };
        }
    }
    return null;
}

/** Split a row into cells according to column edges. */
function toCells(row, columns) {
    const cells = Object.fromEntries(columns.map(c => [c.key, '']));
    for (const item of row.items) {
        let column = columns[0];
        for (const c of columns) if (item.x >= c.x - 3) column = c;
        cells[column.key] = cleanText(`${cells[column.key]} ${item.str}`);
    }
    // Punctuation set as its own item after an italic word ("Vulnerable" ".")
    for (const key in cells) cells[key] = cells[key].replace(/ ([.,;:!?)])/g, '$1');
    return cells;
}

/**
 * Find a heading such as "Secondary Weapons" or "Tier 2 Armor" just above a table. Headings (larger
 * or all caps) are preferred over prose that mentions weapons, which can sit between them and the table.
 */
function tableTitle(rows, headerIndex, floor) {
    const header = rows[headerIndex];
    const candidates = [];
    for (let i = headerIndex - 1; i > floor && header.y - rows[i].y < 150; i--) {
        const text = cleanText(rows[i].items.map(it => it.str).join(' '));
        if (!/weapon|armor|armour/i.test(text) || text.length >= 60) continue;
        const heading = rows[i].size > header.size * 1.15 || (/[A-Z]/.test(text) && text === text.toUpperCase());
        candidates.push({ text, heading });
    }
    return (candidates.find(c => c.heading) ?? candidates[0])?.text ?? '';
}

/** The tier of a heading such as "TIER 2 (LEVELS 2-4)" above a table, or null. */
function tierHeading(rows, headerIndex, floor) {
    for (let i = headerIndex - 1; i > floor && rows[headerIndex].y - rows[i].y < 150; i--) {
        const match = cleanText(rows[i].items.map(it => it.str).join(' ')).match(/^Tier\s*([1-4])\s*(?:\(Levels?[^)]*\))?$/i);
        if (match) return Number(match[1]);
    }
    return null;
}

/**
 * Parse one table into records with tier variants and features.
 */
function parseTable(rows, start, header, pageNumber) {
    const columns = header.columns;
    const left = columns[0].x - 6;
    const records = [];
    let record = null;
    let lastFeatureOwner = null;
    let rowSize = null;
    let end = start;

    let prev = rows[start - 1];
    const baseSize = Math.min(...prev.items.filter(it => it.x >= left).map(it => it.size));
    for (let i = start; i < rows.length; i++) {
        // Text left of the table (e.g. the facing page of a spread) is not part of it.
        const items = rows[i].items.filter(it => it.x >= left);
        if (!items.length) continue;
        const row = { ...rows[i], items, size: Math.max(...items.map(it => it.size)) };
        if (row.y - prev.y > Math.max(prev.size, row.size) * 5) break;
        if (row.size > baseSize * 1.6) break;
        // A page number below the table
        if (row.size < baseSize * 0.85 && /^\d+$/.test(cleanText(items.map(it => it.str).join('')))) break;
        prev = row;
        if (matchHeader(rows, i)) break;
        // The title of the next table ("Magic Weapons") directly above its header
        if (rows[i + 1] && matchHeader(rows, i + 1)) break;
        end = i;
        const cells = toCells(row, columns);
        const valueCell = header.kind === 'weapon' ? cells.damage : cells.thresholds;
        // The heading of the next table ("TIER 2 (LEVELS 2-4)") below the last row
        const only = Object.entries(cells).filter(([, text]) => text).map(([key]) => key);
        if (rowSize && only.length === 1 && only[0] === 'name' && row.size > rowSize * 1.15) {
            end = i - 1;
            break;
        }
        const isVariant = header.kind === 'weapon' ? /d\d+/.test(valueCell) : /\d+\s*\/\s*\d+/.test(valueCell);

        const tier = isVariant ? Number(valueCell.match(/Tier\s*(\d)/i)?.[1] ?? 0) || null : null;
        // Tiers stacked in one cell ("Tier 1: d8+2" / "Tier 2: d8+5" ...) continue the record, and a
        // name cell next to them is the name wrapping onto the next line.
        const nextTier = tier > 1 && record?.variants.at(-1)?.tier === tier - 1;
        if (cells.name && isVariant && !nextTier || cells.name && !record) {
            record = { name: cells.name, variants: [], features: [], page: pageNumber };
            records.push(record);
        } else if (cells.name && record) {
            record.name = cleanText(`${record.name} ${cells.name}`);
        }
        if (!record) continue;

        if (isVariant) {
            rowSize ??= row.size;
            record.variants.push({ tier, row: i, cells });
        }
        if (cells.feature) {
            const startsFeature = FEATURE_START.test(cells.feature) || !record.features.length;
            const owner = record.variants.at(-1)?.row ?? i;
            if (startsFeature || lastFeatureOwner?.record !== record) {
                lastFeatureOwner = { record, feature: { text: cells.feature, row: owner } };
                record.features.push(lastFeatureOwner.feature);
            } else lastFeatureOwner.feature.text = cleanText(`${lastFeatureOwner.feature.text} ${cells.feature}`);
        }
    }
    return { records, end };
}

/** Feature text for a variant: its own feature, or the one shared by all tiers. */
function featureFor(record, variant) {
    if (record.features.length <= 1) return record.features[0]?.text ?? '';
    const own = record.features.filter(f => f.row <= variant.row).at(-1);
    return own?.text ?? record.features[0].text;
}

const featureHtml = text => {
    if (!text) return '';
    const match = text.match(FEATURE_START);
    if (!match) return `<p>${escapeHtml(text)}</p>`;
    const name = escapeHtml(match[1].trim());
    const rest = escapeHtml(text.slice(match[0].length - (match[0].endsWith('(') ? 1 : 0)).replace(/^\s*:?\s*/, ''));
    return /^\(/.test(rest) ? `<p><strong>${name}</strong> ${rest}</p>` : `<p><strong>${name}:</strong> ${rest}</p>`;
};

function buildWeapons(table, title, titleTier) {
    const secondary = /secondary/i.test(title);
    const items = [];
    for (const record of table.records) {
        for (const variant of record.variants) {
            // Trait, range and burden are often printed once for all tiers
            const first = record.variants[0].cells;
            const cells = { ...variant.cells };
            for (const key of ['trait', 'range', 'burden']) cells[key] ||= first[key];
            const damageText = cells.damage.replace(/Tier\s*\d\s*:?/i, '').trim();
            const damageMatch = damageText.match(/^([\dd+\-−\s]+?)\s*(phy\w*|mag\w*)?$/i);
            const damage = parseDamage(damageMatch?.[1] ?? damageText);
            const trait = TRAITS.find(t => cells.trait.toLowerCase().includes(t)) ?? null;
            const tier = variant.tier ?? titleTier ?? 1;
            const feature = featureFor(record, variant);
            items.push({
                kind: 'weapon',
                name: formatName(record.name),
                variantLabel: record.variants.length > 1 ? `Tier ${tier}` : '',
                page: record.page,
                tier,
                secondary,
                trait,
                range: toRange(cells.range.match(new RegExp(RANGE_PATTERN, 'i'))?.[0]),
                damage,
                damageType: damageTypeOf(damageMatch?.[2] ?? 'phy'),
                burden: /two/i.test(cells.burden) ? 'twoHanded' : 'oneHanded',
                featureText: feature,
                description: featureHtml(feature),
                warnings: damage ? [] : ['Damage could not be read']
            });
        }
    }
    return items;
}

function buildArmor(table, titleTier) {
    const items = [];
    for (const record of table.records) {
        for (const variant of record.variants) {
            const { cells } = variant;
            const thresholds = cells.thresholds.match(/(\d+)\s*\/\s*(\d+)/);
            const tier = variant.tier ?? titleTier ?? 1;
            const feature = featureFor(record, variant);
            items.push({
                kind: 'armor',
                name: formatName(record.name),
                variantLabel: record.variants.length > 1 ? `Tier ${tier}` : '',
                page: record.page,
                tier,
                thresholds: { major: Number(thresholds[1]), severe: Number(thresholds[2]) },
                score: Number(cells.score.replace(/Tier\s*\d\s*:?/i, '').match(/\d+/)?.[0] ?? 0),
                featureText: feature,
                description: featureHtml(feature),
                warnings: cells.score ? [] : ['Armor score not found']
            });
        }
    }
    return items;
}

const LOOT_NAMES = ['loot', 'item', 'items', 'consumable', 'consumables', 'name'];

/**
 * Identify the header row of a loot table: a name and a description, and maybe the number to roll.
 * @returns {{columns: {key: string, x: number}[], generic: boolean, consumable: boolean}|null}
 */
function matchLootHeader(row) {
    const words = toWords(row.items);
    const roll = /^(?:roll|\d*d\d+)$/i.test(words[0]?.text.trim() ?? '') ? words[0] : null;
    const [name, description, ...others] = roll ? words.slice(1) : words;
    if (!description || others.length || !LOOT_NAMES.includes(name.key) || !['description', 'effect'].includes(description.key)) return null;
    return {
        columns: [...(roll ? [{ key: 'roll', x: roll.x }] : []), { key: 'name', x: name.x }, { key: 'description', x: description.x }],
        // "Name | Description" can be a table of anything.
        generic: name.key === 'name',
        consumable: name.key.startsWith('consumable')
    };
}

/** The heading above a loot table ("ITEMS", "CONSUMABLES"): the kind of its rows, or null. */
function lootTitle(rows, headerIndex, floor) {
    const header = rows[headerIndex];
    for (let i = headerIndex - 1; i > floor && header.y - rows[i].y < 150; i--) {
        const text = cleanText(rows[i].items.map(it => it.str).join(' '));
        const heading = rows[i].size > header.size * 1.15 || text === text.toUpperCase();
        if (!heading || text.length >= 40 || /[.,:;]$/.test(text)) continue;
        if (/\bconsumables?\b/i.test(text)) return 'consumable';
        if (/\b(?:loot|items?)\b/i.test(text)) return 'loot';
    }
    return null;
}

/** Read the rows of a loot table. */
function parseLootTable(rows, start, header, page) {
    const { columns } = header;
    const left = columns[0].x - 6;
    const description = columns.at(-1);
    const hasRoll = columns[0].key === 'roll';
    const records = [];
    let rowSize = null;
    let end = start - 1;
    let prev = rows[start - 1];
    for (let i = start; i < rows.length; i++) {
        const items = rows[i].items.filter(it => it.x >= left);
        if (!items.length) continue;
        const size = Math.max(...items.map(it => it.size));
        rowSize ??= size;
        const gap = rows[i].y - prev.y;
        if (gap > rowSize * 5 || Math.abs(size - rowSize) > rowSize * 0.15 || rows[i].y > page.height * 0.95) break;
        if (matchHeader(rows, i) || matchLootHeader(rows[i])) break;
        // Text running across the columns is a paragraph below the table.
        if (items.some(it => it.x < description.x - 3 && it.x + it.w > description.x + rowSize * 3)) break;
        const cells = toCells({ items }, columns);
        const record = records.at(-1);
        // Without numbers, a name may also wrap: its rows are closer together, and the description goes on.
        const wraps = record && gap < rowSize * 1.35 && !/[.!?)”"]$/.test(record.description);
        if (hasRoll ? cells.roll : cells.name && !wraps) {
            if (hasRoll && !/^\d+(?:\s*[-–]\s*\d+)?$/.test(cells.roll)) break;
            // A heading below the table, set in the size of its rows
            const isCaps = text => !/\p{Ll}/u.test(text);
            if (!cells.description || (record && isCaps(cells.name) && !isCaps(record.name))) break;
            records.push({ roll: cells.roll ?? '', name: cells.name, description: cells.description });
        } else if (record && gap < rowSize * 1.8) {
            record.name = cleanText(`${record.name} ${cells.name}`);
            record.description = cleanText(`${record.description} ${cells.description}`);
        } else break;
        prev = rows[i];
        end = i;
    }
    return { records: records.filter(r => r.name), end };
}

const buildLoot = (record, kind, page) => ({
    kind,
    name: formatName(record.name),
    page,
    roll: record.roll,
    description: record.description ? `<p>${escapeHtml(record.description)}</p>` : '',
    warnings: record.description ? [] : ['No description found']
});

/**
 * Cells centred vertically put a row's number and name between the lines of its description. When a table has
 * as many numbers and names as descriptions (told apart by the space between them), line them up at the top.
 */
function alignLootRows(items) {
    const rows = toRows(items);
    const header = rows.map(matchLootHeader).findIndex(h => h?.columns[0].key === 'roll');
    if (header < 0) return items;
    const columns = matchLootHeader(rows[header]).columns;
    const cells = { roll: [], name: [], description: [] };
    const top = Math.max(...rows[header].items.map(i => i.y));
    for (const item of items.filter(i => i.str.trim() && i.y > top + 3 && i.x >= columns[0].x - 6).toSorted((a, b) => a.y - b.y)) {
        const column = columns.findLast(c => item.x >= c.x - 10) ?? columns[0];
        const groups = cells[column.key];
        const last = groups.at(-1)?.at(-1);
        if (last && item.y - last.y < last.size * 1.45) groups.at(-1).push(item);
        else groups.push([item]);
    }
    // Only numbers standing in larger type; the rows of other tables line up already.
    const rolls = cells.roll.filter(g => g.length === 1 && /^\d+(?:\s*[-–]\s*\d+)?$/.test(g[0].str.trim()));
    const count = rolls.length;
    if (count < 2 || cells.name.length < count || cells.description.length < count) return items;
    if (!rolls.every(([roll], n) => roll.size > cells.description[n][0].size * 1.1 && Math.abs(roll.y - cells.name[n][0].y) < roll.size)) return items;
    const moved = new Map();
    for (let n = 0; n < count; n++) {
        const { y, size } = cells.description[n][0];
        moved.set(rolls[n][0], { ...rolls[n][0], x: columns[0].x, y, size });
        const nameTop = cells.name[n][0].y;
        for (const item of cells.name[n]) moved.set(item, { ...item, x: columns[1].x, y: y + item.y - nameTop });
        for (const item of cells.description[n]) moved.set(item, { ...item, x: Math.max(item.x, columns[2].x) });
    }
    return items.map(i => moved.get(i) ?? i);
}

/**
 * Find weapon, armor, loot and consumable tables on every page.
 * @param {import('../pdf/extract.mjs').PageText[]} pages
 */
export function parseEquipment(pages) {
    const results = [];
    // Tables go on over several pages without repeating their titles.
    let previous = null;
    let previousLoot = null;
    for (const page of pages) {
        const rows = toRows(alignLootRows(page.items));
        let floor = -1;
        let previousKind = null;
        for (let i = 0; i < rows.length; i++) {
            const lootHeader = matchLootHeader(rows[i]);
            if (lootHeader) {
                const continued = previousLoot && page.number - previousLoot.page <= 1 ? previousLoot.kind : null;
                const kind = lootHeader.consumable ? 'consumable' : (lootTitle(rows, i, floor) ?? continued ?? (lootHeader.generic ? null : 'loot'));
                if (!kind) continue;
                const { records, end } = parseLootTable(rows, i + 1, lootHeader, page);
                if (!records.length) continue;
                const region = { page: page.number, top: rows[i].y - rows[i].size, bottom: rows[end].y + 2 };
                for (const record of records) {
                    results.push(Object.defineProperty(buildLoot(record, kind, page.number), 'region', { value: region, enumerable: false }));
                }
                previousLoot = { kind, page: page.number };
                i = floor = end;
                continue;
            }
            const header = matchHeader(rows, i);
            if (!header) continue;
            const title = tableTitle(rows, i, floor);
            const table = parseTable(rows, i + header.rows, header, page.number);
            // Without a readable title, a second weapon table directly after the first lists secondary weapons.
            const continued = previous?.kind === header.kind && page.number - previous.page <= 1 ? previous : null;
            const ownTier = Number(title.match(/Tier\s*(\d)/i)?.[1] ?? 0) || tierHeading(rows, i, floor);
            // Titles in a series of tables may only tell tiers and damage types apart.
            const partial = !title || (/\b(?:physical|magic)\b/i.test(title) && !/primary|secondary/i.test(title));
            let inferred = title;
            if (partial && continued?.series) inferred = continued.secondary ? 'Secondary Weapons' : title;
            else if (!title && header.kind === 'weapon' && previousKind === 'weapon') inferred = 'Secondary Weapons';
            const series = !!ownTier || (partial && !!continued?.series);
            const tier = ownTier || (series ? continued?.tier : null) || null;
            const items = header.kind === 'weapon' ? buildWeapons(table, inferred, tier) : buildArmor(table, tier);
            previous = { kind: header.kind, page: page.number, secondary: /secondary/i.test(inferred), tier, series };
            const region = { page: page.number, top: rows[i].y - rows[i].size, bottom: rows[table.end].y + 2 };
            for (const item of items) Object.defineProperty(item, 'region', { value: region, enumerable: false });
            results.push(...items);
            previousKind = header.kind;
            i = Math.max(i, table.end);
            floor = i;
        }
    }
    return results;
}
