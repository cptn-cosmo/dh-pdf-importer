/**
 * The few parts of Foundry VTT and the Daggerheart system that the review window uses, so that it runs
 * unchanged on a plain web page. There is no world: no documents, no compendiums, nothing is stored.
 */
const site = new URL('../', import.meta.url);
const strings = await (await fetch(new URL('lang/en.json', site))).json();

/** Texts that mention choosing from, or importing into, a Foundry world. */
const OVERRIDES = {
    'DHPI.Select.title': 'Test how a PDF imports',
    'DHPI.Select.hint': 'Drop a Daggerheart PDF here, or choose one from your computer.',
    'DHPI.Select.supported':
        'Recognises adversaries, environments, weapons, armor, loot, consumables, classes, ancestries, communities, domain cards and the running text (as a journal). The PDF is read by your browser and is not uploaded.',
    'DHPI.Links.unmatched': 'Not in this PDF. In Foundry, your world and compendiums are searched too',
    'DHPI.Links.summary': '{matched} of {total} found in this PDF',
    'DHPI.Options.newDomainsHint': "These domains aren't part of the Daggerheart system: {domains}. The module adds them as homebrew domains on import.",
    'DHPI.Versions.hint': 'Some names appear more than once. Each card shows where its version appears. In Foundry you choose which version to import.',
    'DHPI.Warning.nothingFound': 'Nothing was recognised in this PDF. See "Tips for authors" for layouts that work.'
};

/** System labels are not bundled; their keys say the same: "….Range.veryClose.name" -> "Very Close". */
function labelFromKey(key) {
    const part = key.split('.').filter(p => !/^(?:name|label)$/.test(p)).at(-1);
    return part.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
}

const localize = key => OVERRIDES[key] ?? key.split('.').reduce((o, p) => o?.[p], strings) ?? (/^(?:DAGGERHEART|TYPES)\./.test(key) ? labelFromKey(key) : key);
const format = (key, data = {}) => localize(key).replace(/\{(\w+)\}/g, (_m, k) => data[k] ?? '');

function notify(type, message, { localize: translate = false } = {}) {
    const note = document.createElement('p');
    note.className = `notification ${type}`;
    note.textContent = translate ? localize(message) : message;
    document.querySelector('#notifications').append(note);
    setTimeout(() => note.remove(), type === 'error' ? 15000 : 7000);
}

/** Renders the template into #app and dispatches [data-action] clicks, like Foundry's ApplicationV2. */
class ApplicationV2 {
    element = document.querySelector('#app');

    constructor() {
        this.element.addEventListener('click', event => {
            const target = event.target.closest('[data-action]');
            if (target) this.constructor.DEFAULT_OPTIONS.actions[target.dataset.action]?.call(this, event, target);
        });
    }

    async _prepareContext() {
        return {};
    }

    _onRender() {}

    async render() {
        const context = await this._prepareContext({});
        const scroll = this.element.querySelector('.dhpi-results')?.scrollTop ?? 0;
        const content = document.createElement('div');
        content.className = 'window-content';
        content.innerHTML = Handlebars.templates['importer.hbs'](context);
        this.element.replaceChildren(content);
        const results = this.element.querySelector('.dhpi-results');
        if (results) results.scrollTop = scroll;
        this._onRender(context, {});
        return this;
    }
}

Handlebars.registerHelper('eq', (a, b) => a === b);
Handlebars.registerHelper('or', (...args) => args.slice(0, -1).some(Boolean));
Handlebars.registerHelper('localize', (key, options) => format(key, options.hash));

const labels = (group, ids) => Object.fromEntries(ids.map(id => [id, { id, label: `DAGGERHEART.CONFIG.${group}.${id}.label` }]));

globalThis.foundry = {
    applications: { api: { ApplicationV2, HandlebarsApplicationMixin: Base => Base } },
    // The site keeps pdf.js where Foundry has it.
    utils: { getRoute: path => new URL(path, site).href }
};
globalThis.game = {
    i18n: { localize, format },
    actors: [],
    packs: [],
    settings: { get: (_module, key) => (key === 'attributionSources' ? [] : {}) }
};
globalThis.ui = { notifications: { info: (...a) => notify('info', ...a), warn: (...a) => notify('warn', ...a), error: (...a) => notify('error', ...a) } };
globalThis.CONST = { FOLDER_MAX_DEPTH: 4 };
globalThis.CONFIG = {
    DH: {
        ACTOR: {
            adversaryTypes: labels('AdversaryType', ['bruiser', 'horde', 'leader', 'minion', 'ranged', 'skulk', 'social', 'solo', 'standard', 'support']),
            environmentTypes: labels('EnvironmentType', ['exploration', 'social', 'traversal', 'event'])
        },
        DOMAIN: {
            allDomains: () => labels('Domain', ['arcana', 'blade', 'bone', 'codex', 'dread', 'grace', 'midnight', 'sage', 'splendor', 'valor'])
        },
        GENERAL: { attributionSources: {} }
    }
};
