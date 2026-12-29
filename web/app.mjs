/** The module's own review window on a web page. Everything that would import or save is left out. */
import './foundry-shim.mjs';

const { default: PdfImporter } = await import('../scripts/apps/pdf-importer.mjs');

/** Controls that only make sense with a Foundry world to import into. */
const FOUNDRY_ONLY = [
    '[data-action=browseServer]',
    '[data-action=import]',
    '[data-action=selectAll]',
    '[data-action=selectNone]',
    '[data-action=toggleGroup]',
    '[data-select]',
    '[data-secondary]',
    '.dhpi-toggle:not(:has([data-secondary]))',
    '.dhpi-destinations',
    '.dhpi-version-choices',
    '.dhpi-journal-mode'
].join(',');

class WebImporter extends PdfImporter {
    onlyWarnings = false;

    _onRender(context, options) {
        super._onRender(context, options);
        const html = this.element;
        for (const box of html.querySelectorAll('[data-secondary]')) box.closest('label').remove();
        for (const control of html.querySelectorAll(FOUNDRY_ONLY)) control.remove();
        for (const name of html.querySelectorAll('[data-rename]')) name.readOnly = true;
        for (const tip of html.querySelectorAll('[data-tooltip]')) tip.title = tip.dataset.tooltip;
        if (this.stage === 'select') this.onlyWarnings = false;
        if (this.stage !== 'review') return;
        this.#addWarningFilter();
        this.#showJournalText();
    }

    /** What an author looks for first: the entries that need attention. */
    #addWarningFilter() {
        const count = this.result.entries.filter(e => e.warnings?.length).length;
        if (!count) this.onlyWarnings = false;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'dhpi-chip web-warnings';
        button.disabled = !count;
        button.textContent = count ? `With warnings (${count})` : 'No warnings';
        const apply = () => {
            button.classList.toggle('active', this.onlyWarnings);
            button.setAttribute('aria-pressed', this.onlyWarnings);
            this.element.classList.toggle('only-warnings', this.onlyWarnings);
            const cards = this.onlyWarnings ? '.dhpi-card:has(.dhpi-card-warnings)' : '.dhpi-card';
            for (const group of this.element.querySelectorAll('.dhpi-group')) {
                group.querySelector('.dhpi-group-count').textContent = group.querySelectorAll(cards).length;
            }
        };
        button.addEventListener('click', () => {
            this.onlyWarnings = !this.onlyWarnings;
            apply();
        });
        apply();
        this.element.querySelector('.dhpi-filters').append(button);
    }

    /** The journal's pages with their text, which Foundry only shows after importing. */
    #showJournalText() {
        const journal = this.result.entries.find(e => e.kind === 'journal');
        const list = this.element.querySelector('.kind-journal .dhpi-pages');
        if (!list || !journal) return;
        const names = new Map(this.result.entries.map(e => [e.id, e.name]));
        [...list.children].forEach((item, index) => {
            const details = document.createElement('details');
            const summary = document.createElement('summary');
            summary.append(...item.childNodes);
            const text = document.createElement('div');
            text.className = 'web-journal-text';
            // Long books have hundreds of pages: only build the ones that are opened.
            details.addEventListener(
                'toggle',
                () => {
                    text.innerHTML = journal.pages[index].html;
                    for (const link of text.querySelectorAll('[data-dhpi-link]')) link.textContent = `→ ${link.dataset.dhpiRoll ? `${link.dataset.dhpiRoll} ` : ''}${names.get(link.dataset.dhpiLink) ?? ''}`;
                },
                { once: true }
            );
            details.append(summary, text);
            item.replaceChildren(details);
        });
    }
}

const { version } = await (await fetch(new URL('../module.json', import.meta.url))).json();
document.querySelector('#version').textContent = `v${version}`;
await new WebImporter().render();

// A PDF dropped beside the drop zone would replace the page.
for (const type of ['dragover', 'drop']) window.addEventListener(type, event => event.preventDefault());
