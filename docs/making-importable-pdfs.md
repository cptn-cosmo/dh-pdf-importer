# Making PDFs that import well

This guide is for authors of Daggerheart supplements. It explains how to write and export a PDF so that Game Masters can load it into Foundry VTT with the [Daggerheart PDF Importer](../README.md) and get complete, correct entries.

You don't need special software or a special file. Word, Google Docs, LibreOffice, Affinity Publisher and InDesign all work. A plain document with consistent wording imports better than a beautiful one whose stat blocks are pictures.

> **[Test your PDF here](https://cptn-cosmo.github.io/dh-pdf-importer/)**: see what would be imported, right in your browser. You don't need Foundry, and your PDF isn't uploaded.

## The short version

1. **Keep text as text.** No stat blocks as images, and no fonts converted to outlines.
2. **Put the name directly above the tier line**, in a larger size or in capitals.
3. **Use the same wording and order in every stat block.** Copy one of the layouts below.
4. **Write features as `Name – Passive:`, `Name – Action:` or `Name – Reaction:`.**
5. **Always print the damage type** (`phy` or `mag`).
6. **Try your PDF on the [test page](https://cptn-cosmo.github.io/dh-pdf-importer/) before you publish it** and look for warnings. You don't need Foundry, and the PDF stays on your computer.

## Adversaries

```
Acid Vulture                                         ← larger than the rest, or IN CAPITALS
Tier 1 Standard
A large, brightly colored carrion bird.              ← description, one or more lines
Motives & Tactics: Fly away, spit acid, steal food
Difficulty: 10 | Thresholds: 5/10 | HP: 3 | Stress: 3
ATK: +1 | Bite: Melee | 1d6+2 phy
Experience: Keen Senses +2, Ambusher +3
Features
Flying – Passive: While flying, the Vulture has a +2 bonus to their Difficulty.
Spit Acid – Action: Mark a Stress to make an attack against a target within Close range.
```

The statistics can also go on separate lines, and the difficulty can share the tier line:

```
Tier 1 Horde (5/HP); Difficulty 10
Thresholds: 5/10
HP: 3 – OOO
Stress: 3 – OOO
ATK: +1
Bite: Melee | 1d6+2 phy
```

| Part | Write | Notes |
| --- | --- | --- |
| Type | `Tier 2 Bruiser` | One of Bruiser, Horde, Leader, Minion, Ranged, Skulk, Social, Solo, Standard, Support. The line must hold nothing else, except a horde size, a short tag in parentheses or the difficulty. |
| Horde | `Tier 1 Horde (5/HP)` | Also add the feature `Horde (1d6+1) – Passive: …`. The damage in its name becomes the horde's reduced damage. |
| Thresholds | `5/10` | `None` for minions, `7/None` if there is no Severe threshold. |
| HP and Stress | `HP: 5` | Always print the number. Boxes to tick are welcome after it. |
| Attack | `ATK: +1 \| Bite: Melee \| 1d6+2 phy` | Name, colon, range, damage, type. The range is Melee, Very Close, Close, Far or Very Far. |
| Experiences | `Keen Senses +2, Ambusher +3` | Separate them with commas. Leave the line out if there are none. |

For an adversary with several phases, give each phase a full stat block and a name of its own, such as `Cloud Dragon: Sky Dancer` and `Cloud Dragon: Raging Storm`.

A larger heading directly above a name is read as the title of such a phase: "Creatures" above "Acid Vulture" becomes "Creatures: Acid Vulture". Put a line of text or some space between a chapter heading and the first stat block. Headings like "Tier 1 Adversaries" are recognised and don't need this.

## Environments

```
Abandoned Grove
Tier 1 Exploration
A former druidic grove lying fallow and fully reclaimed by nature.
Impulses: Draw in the curious, echo the past
Difficulty: 11
Potential Adversaries: Beasts (Bear, Dire Wolf), Grove Guardians
Features
Overgrown Battlefield – Passive: There has been a battle here. What happened to the losers?
Barbed Vines – Action: Pick a point within the grove. Targets within Very Close range are Restrained.
```

- The type is Exploration, Social, Traversal or Event.
- The `Impulses:` line is what tells an environment from an adversary, so always include it.
- Spell the names under Potential Adversaries exactly like the stat blocks. The importer links them.
- Put questions for the GM at the end of a feature. They become secret text that players can't see.

## Features

- Start each feature on a new line with its name, a dash, its form and a colon: `Relentless (2) – Passive: …`
- Keep the name under 12 words, without a colon or a full stop in it.
- State costs at the start: "Mark a Stress to…", "Spend 2 Fear to…". They become usable costs in Foundry.
- Use real bulleted or numbered lists for options, not typed dashes.
- Write out shared features in every stat block that has them. "See the Vampire entry" imports as just that sentence.

## Weapons and armor

Use a real table, with these column headings:

| Name | Trait | Range | Damage | Burden | Feature |
| --- | --- | --- | --- | --- | --- |
| Shortstaff | Instinct | Close | d8+1 mag | One-Handed | |

| Name | Base Thresholds | Armor Score | Feature |
| --- | --- | --- | --- |
| Chainmail Armor | 7/15 | 4 | Heavy: −1 to Evasion |

- Keep all the weapon headings on one line, and left-align the headings with their columns.
- Put a heading above each table that says what it holds, such as "Tier 2 Primary Weapons" or "Secondary Weapons". The tier and primary/secondary are read from it.
- Leave the cell empty if there is no feature. A dash would be imported as the feature's text.
- Repeat the heading row when a table continues on another page.

## Loot and consumables

| Roll | Loot | Description |
| --- | --- | --- |
| 01 | Spyglass | You can make out the flag and crew of a distant ship. |

- Put a heading above each table: "Items" or "Loot" for things to keep, "Consumables" for things used up. It decides which kind of item is created.
- The Roll column is optional, and "Name" works as a heading instead of "Loot".
- Repeat the heading row when a table continues on another page.

## Classes, ancestries, communities and domain cards

Follow the layout of the Daggerheart SRD:

- **Classes:** the class name as a large heading, then smaller headings of one size: Domains, Starting Evasion, Starting Hit Points, Class Items, Hope Feature, Class Feature, *Class name* Subclasses, Background Questions, Connections. Under the subclasses heading, each subclass has its name, Spellcast Trait, Foundation Feature, Specialization Feature and Mastery Feature as headings of that same size.
- **Ancestries and communities:** a large heading "Ancestries" or "Communities", a smaller heading for each entry, then its description and features as `Name: text`.
- **Domain cards:** three lines, then the card text:

```
Rune Ward
Level 1 Arcana Spell
Recall Cost: 0
```

## Page layout

- **Give headings clear sizes.** Name chapters at about twice the body size and entries at about 1.5 times. The journal gets a new page for every large heading.
- **Use one text size inside a stat block.** Clearly larger or smaller text is taken for the end of the block.
- **Indent nothing to the left of the stat block's edge.** Text that starts further left also ends the block.
- **Left-align headings with the text below them.** A short value under an indented heading can be mistaken for a column of its own.
- **Leave a clear gap between columns**, and keep text from crossing it.
- **Break pages where you like, but blocks on one page are safest.** Turn on "Keep with next" for names, so a name never ends up on a different page from its tier line.
- **Put page numbers, headers and footers in the margin,** in the same place on every page. They are then recognised and left out.
- **Avoid text over busy artwork, rotated text and text along a curve.**
- **Set tick boxes as characters** (`O O O` or `☐ ☐ ☐`), and print the number too.

## Fonts

Some decorative fonts show the right shapes but store the wrong characters. To check yours, copy a paragraph from the finished PDF into a text editor. If digits or letters are missing or wrong there, they will be in Foundry too. Use another font, at least for numbers and rules text.

Draw letter-spaced or small-caps titles with your program's character settings, not by typing spaces between the letters.

## Exporting

| Program | Do this |
| --- | --- |
| Word | *Save As* or *Export* → PDF, with "Standard" quality. In *Options*, leave "Bitmap text when fonts may not be embedded" off. |
| Google Docs | *File → Download → PDF Document*. |
| LibreOffice | *File → Export as PDF*. |
| InDesign | Export as Adobe PDF (Print or Interactive). Don't use *Create Outlines* on text. |
| Affinity | Export as PDF with text exported as text, not as curves. |
| Canva and similar | Download as "PDF Standard" with "Flatten PDF" turned off. |

- Don't scan a printout or use "print to image". Text recognition exists for such files, but it makes mistakes.
- Leave copying of text allowed if you set PDF permissions, and don't require a password to open the file.
- Fill in the document's **title** in its properties. It becomes the source name in Foundry. Credit artists with a line like "Art by Name" near the front or back.
- If you sell a card version or a spreads version, include a version with single pages too.

## Check it before you publish

1. Open the PDF, select everything on one page and paste it into a text editor. The words should be complete and in reading order.
2. Open it on the [test page](https://cptn-cosmo.github.io/dh-pdf-importer/) and compare the number of adversaries and environments with your own count.
3. Click "With warnings" to see the entries that need attention. These are the usual causes:

| What you see | Usual cause |
| --- | --- |
| An entry is missing | The tier line has extra words or a misspelled type, or the name isn't directly above it in a larger size or capitals. |
| "Standard attack not found" | A typo in the attack line, such as `ATK +2d8+4 \| mag`. |
| "Damage type of the standard attack not found" | `phy` or `mag` is missing or misspelled. |
| "HP not found" or "Stress not found" | The number is missing or part of a picture. |
| A feature is stuck to the one before it | The dash, the form or the colon is missing: `Relentless (2) Passive` instead of `Relentless (2) – Passive:`. |
| A name starts with the chapter title | The chapter heading is directly above it. |
| A block ends too early | The text size changes inside it, or a line starts further left. |
| `[?]` in the text | The font doesn't store that character properly. See [Fonts](#fonts). |

If a layout you think should work doesn't, please [open an issue](https://github.com/cptn-cosmo/dh-pdf-importer/issues) and say which page it is on.
