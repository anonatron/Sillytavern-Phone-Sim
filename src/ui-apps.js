// Custom App Studio (📲 Apps tab): app profiles, install sync, World Design Brief,
// Blueprint -> Build, import/export, surgical AI diff editing, revision history,
// permissions/limits/subscriptions/activity, and in-tab 327x560 live preview.
import { esc, safeColor, slug } from './engine.js';
import { sanitizeJsonObject } from './memory.js';
import { KITS, KIT_LEVERS, FORUM_PRESETS, GAME_VARIANTS, WIKI_PRESETS, TRACKER_PRESETS, BOOKINGS_PRESETS, kitCode } from './appkits.js';
import { OPT_IN_APPS, OPT_IN_APP_IDS } from './phone-extra-apps.js';
import { BAD_KEYS, isBadKey, safeCopy } from './phone-interactions.js';
import { getKindCap, tokGuess } from './budget.js';
import { APP_SECTIONS, MAX_APP_PACKAGE_BYTES, scanAppWarnings, validateAppCode } from './app-patch.js';
import { APP_LIMIT_BOUNDS, appSourceIdOf, isSubscriptionCadence } from './app-bridge.js';
import { DEFAULT_WORLD_DESIGN, safeDesignColor } from './world-design.js';
import { estBadge, connectionProfiles } from './ui-budget.js';
import { captureUiState, restoreUiState, getByPath, tip, advGroup, setAdvBadge } from './ui-helpers.js';
import { sliceGraphemes } from './ai-propose.js';
import { confirmDialog, parseJump, redactForAuthor, hiddenMysteryIds, isHiddenMystery } from './ui-studio.js';
import { openAiPropose, hasOverriddenApiMethod, safeText, hasTextSpoiler, safeToast } from './ui-propose.js';
import { renderThemeStudio } from './ui-theme.js';
import { renderOptInAppsPanel } from './ui-immersion.js';
import { createAppPreviewMount, buildErrorContext, previewOwners } from './ui-app-preview.js';
import {
    appFld, appChk, toHex6, parseRunWith, runWithSelectHtml, codingBarHtml,
    worldDesignHtml, worldDesignPreviewHtml, worldDesignAdvChanged, blueprintCardHtml, importSummaryHtml,
    validationErrorsHtml, warningsListHtml, diffPreviewHtml,
    historyHtml, permissionsHtml, limitsHtml, subscriptionsHtml, activityHtml,
} from './ui-apps-studio.js';

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const REDACTED_LEVER = '[Hidden — spoiler-safe mystery]';
const LEVER_LABELS = {
    postsPerFill: 'Posts per fill', activeIds: 'Active posters (ids, comma)', tone: 'Tone',
    preset: 'Preset', allowAnon: 'Allow anonymous posting', gateLabel: 'Gate prompt label', passphrase: 'Gate passphrase',
    title: 'Game title', seconds: 'Round length (seconds)', npcScores: 'Characters post scores', difficulty: 'Difficulty', variant: 'Default mini-game',
    currency: 'Currency', priceLevel: 'Price level', delivery: 'Delivery time', itemsPerFill: 'Items per fill',
    allowNotes: 'Allow adding entries / notes',
    allowEdit: 'Allow editing meters', syncFlags: 'Sync meters to app flags', sharedMeters: 'Shared meters (all phones)', step: 'Default step',
    maxParty: 'Max party size', defaultTime: 'Default slot time',
};
const PRESET_LABEL_BY_KIT = Object.assign(Object.create(null), {
    forum: 'Board preset', wiki: 'Wiki preset', tracker: 'Tracker preset', bookings: 'Bookings preset',
});
const FORUM_PRESET_LABELS = Object.assign(Object.create(null), {
    club: 'Private Club', guild: 'Guild Hall', darknet: 'Hidden Relay (darknet)', custom: 'Custom',
});
const WIKI_PRESET_LABELS = Object.assign(Object.create(null), {
    codex: 'Codex / Lore', transit: 'Transit Schedule', directory: 'Directory', menu: 'Menu',
});
const TRACKER_PRESET_LABELS = Object.assign(Object.create(null), {
    vitals: 'Vitals / Health', arcane: 'Arcane / Mana', cyberware: 'Cyberware', casefile: 'Case File',
});
const BOOKINGS_PRESET_LABELS = Object.assign(Object.create(null), {
    venue: 'Venue / Dining', transit: 'Transit Tickets', clinic: 'Clinic / Appointments', guild: 'Guild / Services',
});
const KIT_PRESET_MAP = Object.assign(Object.create(null), {
    forum: [FORUM_PRESETS, FORUM_PRESET_LABELS, 'club'],
    wiki: [WIKI_PRESETS, WIKI_PRESET_LABELS, 'codex'],
    tracker: [TRACKER_PRESETS, TRACKER_PRESET_LABELS, 'vitals'],
    bookings: [BOOKINGS_PRESETS, BOOKINGS_PRESET_LABELS, 'venue'],
});
function kitLeverDefs(kit) {
    if (!kit || !hasOwn(KIT_LEVERS, kit)) return null;
    const base = KIT_LEVERS[kit];
    if (kit === 'tracker' && !hasOwn(base, 'sharedMeters')) {
        return Object.assign({}, base, { sharedMeters: false });
    }
    return base;
}
const clampInt = (raw, min, max, fb) => {
    if (raw === '' || raw == null) return fb;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fb;
};
const GAME_VARIANT_LABELS = Object.assign(Object.create(null), {
    tap: 'Tap Rush', cipher: 'Cipher', dice: 'Dice Duel',
});
const GAME_DIFFICULTIES = ['easy', 'normal', 'hard'];
const GAME_DIFFICULTY_LABELS = Object.assign(Object.create(null), {
    easy: 'Easy', normal: 'Normal', hard: 'Hard',
});
const clampGameSeconds = raw => {
    if (raw === '' || raw == null) return 15;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(5, Math.min(60, Math.round(n))) : 15;
};
const ll = (k, kit = '') => (k === 'preset' && hasOwn(PRESET_LABEL_BY_KIT, kit) ? PRESET_LABEL_BY_KIT[kit] : (hasOwn(LEVER_LABELS, k) ? LEVER_LABELS[k] : k));
const BOOKING_TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const normalizeBookingTime = raw => {
    if (typeof raw !== 'string') return '';
    const mt = BOOKING_TIME_RE.exec(raw.trim());
    return mt ? `${mt[1].padStart(2, '0')}:${mt[2]}` : '';
};
const cleanBookingCurrency = raw => {
    const str = typeof raw === 'string' ? raw : (typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : '');
    if (!str) return '$';
    let out = '';
    for (const ch of str) {
        if (out.length + ch.length > 12) break;
        out += ch;
    }
    return out || '$';
};
const isClockApp = sel => {
    if (!sel || typeof sel !== 'object') return false;
    const id = typeof sel.id === 'string' ? sel.id.trim().toLowerCase() : '';
    const type = typeof sel.type === 'string' ? sel.type.trim().toLowerCase() : '';
    const kind = typeof sel.kind === 'string' ? sel.kind.trim().toLowerCase() : '';
    return id === 'clock' || type === 'clock' || kind === 'clock';
};
function isAppFillable(sel, api) {
    if (!sel || typeof sel !== 'object') return false;
    if (sel.canFill === false || isClockApp(sel)) return false;
    if (api && typeof api.canFillApp === 'function') return !!api.canFillApp(sel);
    const isKit = !!(sel.kit && hasOwn(KIT_LEVERS, sel.kit));
    if (!isKit) {
        const id = String(sel.id || '').trim().toLowerCase();
        const kind = String(sel.kind || sel.type || '').trim().toLowerCase();
        if (sel.source === 'custom' || id.startsWith('x-')) return false;
        if (!id && !kind) return false;
        if (id === 'phxsettings' || id === 'phxplot' || id === 'clock' || kind === 'clock') return false;
    }
    if (sel.canFill !== undefined) return !!sel.canFill;
    return isKit;
}
function renderLeverControl(kit, k, v, idPfx, m = null) {
    const defs = kitLeverDefs(kit);
    if (!k || isBadKey(k) || !defs || !hasOwn(defs, k)) return '';
    const fid = `${idPfx}-${String(k).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const label = esc(ll(k, kit));
    const selOpts = (vals, cur, labels = null) => vals.map(x => `<option value="${esc(x)}" ${String(cur ?? '').toLowerCase() === String(x).toLowerCase() ? 'selected' : ''}>${esc((labels && labels[x]) || x)}</option>`).join('');
    if (k === 'preset' && hasOwn(KIT_PRESET_MAP, kit)) {
        const [vals, labels, fb] = KIT_PRESET_MAP[kit];
        const low = String(v || '').toLowerCase();
        const cur = vals.includes(low) ? low : fb;
        return appFld(fid, label, `<select class="text_pole" data-alv="preset">${selOpts(vals, cur, labels)}</select>`);
    }
    if (kit === 'forum' && k === 'allowAnon') {
        return appChk(`<input type="checkbox" data-alv="allowAnon" ${v !== false ? 'checked' : ''}>`, label, tip('Lets members post threads and replies with an optional anonymous handle.'));
    }
    if (kit === 'forum' && k === 'gateLabel') {
        const raw = String(v ?? '');
        const red = !!(raw && m && hasTextSpoiler(m, raw, { includeSecretNames: true }));
        const clr = red ? `<button type="button" class="menu_button phx-mini" data-alv-clear="gateLabel" title="Clear hidden gate prompt label" aria-label="Clear gate prompt label">Clear</button>` : '';
        return appFld(fid, label, `<input class="text_pole" type="text" data-alv="gateLabel"${red ? ' data-alv-redacted="1" data-no-assist="1"' : ''} maxlength="60" placeholder="${esc(red ? REDACTED_LEVER : 'e.g. Guild seal required')}" value="${esc(red ? '' : raw)}">`, clr);
    }
    if (k === 'passphrase') {
        const isSet = String(v ?? '').trim().length > 0;
        const ph = isSet ? 'Set — enter new to replace' : 'Blank = open board';
        const clr = isSet ? ` <button type="button" class="menu_button phx-mini" data-alv-clear="passphrase" title="Remove gate passphrase" aria-label="Clear gate passphrase">Clear</button>` : '';
        return appFld(fid, label, `<input class="text_pole" type="password" name="passphrase" data-alv="passphrase"${isSet ? ' data-alv-set="1"' : ''} data-no-assist="1" autocomplete="off" maxlength="120" placeholder="${esc(ph)}" value="">`, `${tip('Optional passphrase to lock this board (case-insensitive; hashed inside the phone frame). Leave blank for no gate.')}${clr}`);
    }
    if (kit === 'game' && k === 'variant') {
        const cur = GAME_VARIANTS.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : 'tap';
        return appFld(fid, label, `<select class="text_pole" data-alv="variant">${selOpts(GAME_VARIANTS, cur, GAME_VARIANT_LABELS)}</select>`);
    }
    if (kit === 'game' && k === 'difficulty') {
        const cur = GAME_DIFFICULTIES.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : 'normal';
        return appFld(fid, label, `<select class="text_pole" data-alv="difficulty">${selOpts(GAME_DIFFICULTIES, cur, GAME_DIFFICULTY_LABELS)}</select>`);
    }
    if (kit === 'game' && k === 'seconds') {
        return appFld(fid, label, `<input class="text_pole" type="number" min="5" max="60" data-alv="seconds" value="${esc(clampGameSeconds(v))}">`);
    }
    if (kit === 'wiki' && k === 'allowNotes') {
        return appChk(`<input type="checkbox" data-alv="allowNotes" ${v !== false ? 'checked' : ''}>`, label, tip('Lets phone owners add new entries or reference notes inside the wiki.'));
    }
    if (kit === 'tracker' && k === 'allowEdit') {
        return appChk(`<input type="checkbox" data-alv="allowEdit" ${v !== false ? 'checked' : ''}>`, label, tip('Lets phone owners adjust meter values and add log entries.'));
    }
    if (kit === 'tracker' && k === 'syncFlags') {
        return appChk(`<input type="checkbox" data-alv="syncFlags" ${v !== false ? 'checked' : ''}>`, label, tip('Syncs meters with app:<appId>:meter_<id> when the flags capability is permitted.'));
    }
    if (kit === 'tracker' && k === 'sharedMeters') {
        return appChk(`<input type="checkbox" data-alv="sharedMeters" ${v === true ? 'checked' : ''}>`, label, tip('Off keeps meter values separate per phone owner. On shares one meter table across every phone (e.g. a shared case file or party gauge).'));
    }
    if (kit === 'tracker' && k === 'step') {
        return appFld(fid, label, `<input class="text_pole" type="number" min="1" max="100" data-alv="step" value="${esc(clampInt(v, 1, 100, 5))}">`);
    }
    if (kit === 'bookings' && k === 'maxParty') {
        return appFld(fid, label, `<input class="text_pole" type="number" min="1" max="50" data-alv="maxParty" value="${esc(clampInt(v, 1, 50, 8))}">`);
    }
    if (kit === 'bookings' && k === 'defaultTime') {
        const tv = normalizeBookingTime(v) || '18:00';
        return appFld(fid, label, `<input class="text_pole" type="time" data-alv="defaultTime" value="${esc(tv)}">`);
    }
    if (kit === 'bookings' && k === 'currency') {
        return appFld(fid, label, `<input class="text_pole" type="text" maxlength="12" data-alv="currency" placeholder="$" value="${esc(cleanBookingCurrency(v))}">`);
    }
    if ((kit === 'wiki' || kit === 'tracker' || kit === 'bookings') && k === 'itemsPerFill') {
        const max = kit === 'wiki' ? 30 : 24;
        return appFld(fid, label, `<input class="text_pole" type="number" min="1" max="${max}" data-alv="itemsPerFill" value="${esc(clampInt(v, 1, max, defs.itemsPerFill || 6))}">`);
    }
    if (typeof v === 'boolean') {
        return `<label class="checkbox_label"><input type="checkbox" data-alv="${esc(k)}" ${v ? 'checked' : ''}> ${label}</label>`;
    }
    return `<label>${label} <input class="text_pole" ${typeof v === 'number' ? 'type="number"' : ''} data-alv="${esc(k)}" value="${esc(v ?? '')}"></label>`;
}
const kindOfP = c => (c && c.kind) || 'character';
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const badNum = t => !!(t && t.validity && t.validity.badInput) || String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
const AP_FIELDS = new Set(['disabled', 'label', 'icon', 'color', 'feedsStory', 'about', 'vibe', 'context', 'triggers', 'conditions']);
const WD_TOP = new Set(['era', 'techLevel', 'motif', 'surfaceMode', 'avoid']);
const WD_GROUPS = Object.assign(Object.create(null), {
    palette: new Set(['bg', 'surface', 'surface2', 'ink', 'muted', 'accent', 'accentInk', 'border', 'danger', 'ok']),
    fonts: new Set(['heading', 'body', 'mono']),
    shape: new Set(['radius', 'borderWidth', 'elevation', 'texture']),
    idioms: new Set(['currency', 'units', 'dateFormat', 'tld', 'brandRegister', 'microcopyTone']),
});
const _hostCleanups = new WeakMap();

function validateKitData(kit, data) {
    if (!isPlain(data)) throw new Error('Expected a JSON object.');
    sanitizeJsonObject(data);
    if (kit === 'forum' && data.boards !== undefined) {
        if (!Array.isArray(data.boards) || !data.boards.every(isPlain)) throw new Error('Expected "boards" to be an array of objects.');
        for (const bd of data.boards) {
            if (bd.threads !== undefined) {
                if (!Array.isArray(bd.threads) || !bd.threads.every(isPlain)) throw new Error('Each board\'s "threads" must be an array of objects.');
                for (const th of bd.threads) {
                    if (th.posts !== undefined && !Array.isArray(th.posts)) throw new Error('Each thread\'s "posts" must be an array.');
                }
            }
        }
    } else if (kit === 'shop') {
        if (data.catalog !== undefined && !Array.isArray(data.catalog)) throw new Error('Expected "catalog" to be an array.');
        if (data.orders !== undefined && !Array.isArray(data.orders)) throw new Error('Expected "orders" to be an array.');
    } else if (kit === 'game') {
        if (data.scores !== undefined && !Array.isArray(data.scores)) throw new Error('Expected "scores" to be an array.');
    } else if (kit === 'wiki') {
        if (data.entries !== undefined && (!Array.isArray(data.entries) || !data.entries.every(isPlain))) throw new Error('Expected "entries" to be an array of objects.');
        if (data.categories !== undefined && (!Array.isArray(data.categories) || !data.categories.every(x => typeof x === 'string'))) throw new Error('Expected "categories" to be an array of strings.');
    } else if (kit === 'tracker') {
        if (data.meters !== undefined && (!Array.isArray(data.meters) || !data.meters.every(isPlain))) throw new Error('Expected "meters" to be an array of objects.');
        if (data.logs !== undefined && (!Array.isArray(data.logs) || !data.logs.every(isPlain))) throw new Error('Expected "logs" to be an array of objects.');
        if (data.metersByOwner !== undefined && (!isPlain(data.metersByOwner) || !Object.values(data.metersByOwner).every(isPlain))) throw new Error('Expected "metersByOwner" to be an object mapping owners to objects.');
    } else if (kit === 'bookings') {
        if (data.services !== undefined && (!Array.isArray(data.services) || !data.services.every(isPlain))) throw new Error('Expected "services" to be an array of objects.');
        if (data.bookings !== undefined && (!Array.isArray(data.bookings) || !data.bookings.every(isPlain))) throw new Error('Expected "bookings" to be an array of objects.');
    }
    return data;
}

const baseCodeOf = p => {
    if (!p) return { html: '', css: '', js: '' };
    if (p.html || p.js) return { html: String(p.html || ''), css: String(p.css || ''), js: String(p.js || '') };
    if (p.kit) return Object.assign({ html: '', css: '', js: '' }, kitCode(p.kit, p.levers) || {});
    return { html: '', css: String(p.css || ''), js: '' };
};

const freshEditState = () => ({
    mode: 'patch',
    sections: { html: true, css: true, js: true },
    includeStory: false,
    includeOwner: false,
    runWith: '',
    request: '',
    errorContext: null,
    result: null,
});

const freshNewState = () => ({
    request: '',
    kit: '',
    label: '',
    vibe: '',
    installOn: [],
    runWith: '',
    bpRunWith: '',
    blueprint: null,
});

function buildWdPatch(path, rawVal) {
    const parts = String(path || '').split('.');
    if (parts.some(k => !k || BAD_KEYS.has(k))) return null;
    if (parts.length === 1 && WD_TOP.has(parts[0])) {
        if (parts[0] === 'avoid') {
            return { avoid: String(rawVal || '').split(/[,;\n]+/).map(x => x.trim()).filter(Boolean) };
        }
        return { [parts[0]]: String(rawVal ?? '') };
    }
    if (parts.length === 2 && WD_GROUPS[parts[0]] && WD_GROUPS[parts[0]].has(parts[1])) {
        const [grp, key] = parts;
        const val = (grp === 'shape' && (key === 'radius' || key === 'borderWidth')) ? Number(rawVal) : String(rawVal ?? '');
        return { [grp]: { [key]: val } };
    }
    return null;
}

function ownedCounts(m, appId) {
    if (!m || !appId) return { subs: 0, autos: 0, removableAutos: 0, keptAutos: 0 };
    const cads = Array.isArray(m.appCadence) ? m.appCadence.filter(c => c && appSourceIdOf(c) === appId) : [];
    const subs = cads.filter(isSubscriptionCadence).length;
    const otherCads = cads.length - subs;
    const evs = Array.isArray(m.events) ? m.events.filter(e => e && appSourceIdOf(e) === appId) : [];
    const rus = Array.isArray(m.rules) ? m.rules.filter(r => r && appSourceIdOf(r) === appId) : [];
    const remEvs = evs.filter(e => !e.userEdited && !e.runs).length;
    const remRus = rus.filter(r => !r.userEdited).length;
    const autos = otherCads + evs.length + rus.length;
    const removableAutos = otherCads + remEvs + remRus;
    return { subs, autos, removableAutos, keptAutos: autos - removableAutos };
}

export function phoneOwners(m) { return Object.values(m.cast).filter(c => c.hasPhone !== false && kindOfP(c) !== 'entity').sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id)); }
const installedFor = (p, m) => (p.installedOn ? p.installedOn : phoneOwners(m).map(c => c.id));

/** Chips for a character profile: which story apps are on their phone (same data as the Apps tab). */
export function installedChips(api, charId) {
    const m = api.state.memory.mem; const list = api.appProfiles();
    return `<label>Apps on this phone <small>(same as the Apps tab)</small><span class="phx-chips">${list.map(p => `<label title="${esc(p.about || '')}"><input type="checkbox" data-inst="${esc(p.id)}" ${installedFor(p, m).includes(charId) ? 'checked' : ''} ${p.disabled ? 'disabled' : ''}>${esc(p.icon)} ${esc(p.label)}${p.disabled ? ' (off)' : ''}</label>`).join('')}</span></label>`;
}

export function renderAppsTab(host, api, ui = {}) {
    if (!ui || typeof ui !== 'object') ui = {};
    const prevCleanup = _hostCleanups.get(host);
    if (typeof prevCleanup === 'function') prevCleanup();

    const M = api.state.memory; const m = M ? M.mem : null;
    const epoch = api.state.chatEpoch;
    const idSuffix = String(ui.idSuffix || '');
    const openMap = ui.openMap || null;
    const isSimple = () => !!ui.simple;
    let disposed = false;
    let preview = null;
    let themeCtrl = null;
    let optInCtrl = null;
    const destroyTheme = () => {
        if (!themeCtrl) return;
        const c = themeCtrl;
        themeCtrl = null;
        try { c.destroy(); } catch (_e) { /* */ }
    };
    const destroyOptIn = () => {
        if (!optInCtrl) return;
        const c = optInCtrl;
        optInCtrl = null;
        try { c.destroy(); } catch (_e) { /* */ }
    };

    const alive = () => {
        const curMem = api.state.memory ? api.state.memory.mem : null;
        if (!disposed && curMem === m && api.state.chatEpoch === epoch) return true;
        if (preview) preview.destroy();
        destroyTheme();
        destroyOptIn();
        return false;
    };

    const setDirty = (k, on) => { if (typeof ui.setDirty === 'function') ui.setDirty(k, on); };
    let codeDirty = false, dataDirty = false, draftDirty = false, bpDirty = false;
    const markCode = on => { codeDirty = !!on; setDirty('app-code', codeDirty); };
    const markData = on => { dataDirty = !!on; setDirty('app-data', dataDirty); };
    const markDraft = on => { draftDirty = !!on; setDirty('app-draft', draftDirty); };
    const markBlueprint = on => { bpDirty = !!on; setDirty('app-blueprint', bpDirty); };
    const clearAllDirty = () => { markCode(false); markData(false); markDraft(false); markBlueprint(false); };
    const canLeave = async () => {
        if (typeof ui.confirmLeave === 'function') {
            const ok = await ui.confirmLeave();
            if (!ok) return false;
            if (typeof ui.setDirty === 'function') return true;
        }
        if (themeCtrl && typeof themeCtrl.isDirty === 'function' && themeCtrl.isDirty()) {
            return confirmDialog('You have unsaved changes (theme-css). Discard them and leave?', { okButton: 'Discard', cancelButton: 'Stay' });
        }
        return true;
    };
    const confirmWithBtn = async (btn, html, opts) => {
        if (btn) {
            if (btn.disabled) return false;
            btn.disabled = true;
        }
        try { return await confirmDialog(html, opts); }
        finally { if (btn) btn.disabled = false; }
    };

    let editState = freshEditState();
    let newState = freshNewState();
    const wdState = { note: '', runWith: '' };
    let unsavedCodeDraft = null;
    let codeFeedback = null;
    let editSeq = 0;
    let editBusy = false;
    let newSeq = 0;
    let newBusy = false;
    let lastAppId = (ui.appSel && !String(ui.appSel).startsWith('__')) ? String(ui.appSel) : '';

    const EDIT_BTN_SEL = '[data-aa="aiedit"], [data-aa="edit-retry"], [data-aa="edit-rewrite"], [data-aa="draft-apply"], [data-apv="fix"], [data-apv="fix-latest"]';
    const NEW_BTN_SEL = '[data-aa="blueprint"], [data-aa="bp-propose"], [data-aa="app-ideas"], [data-aa="create"], [data-aa="bp-build"], [data-aa="bp-discard"]';
    const setEditBusy = on => {
        editBusy = !!on;
        if (preview && typeof preview.setEditBusy === 'function') preview.setEditBusy(editBusy);
        if (typeof host.querySelectorAll === 'function') {
            host.querySelectorAll(EDIT_BTN_SEL).forEach(el => { el.disabled = editBusy; });
        }
    };
    const setNewBusy = on => {
        newBusy = !!on;
        if (typeof host.querySelectorAll === 'function') {
            host.querySelectorAll(NEW_BTN_SEL).forEach(el => { el.disabled = newBusy; });
        }
    };

    const resetAppLocalState = () => {
        editSeq++;
        editBusy = false;
        if (preview && typeof preview.setEditBusy === 'function') preview.setEditBusy(false);
        editState = freshEditState();
        unsavedCodeDraft = null;
        codeFeedback = null;
        clearAllDirty();
    };

    const currentDraft = () => {
        if (unsavedCodeDraft) return { draft: unsavedCodeDraft, label: 'Unsaved' };
        if (editState.result && editState.result.ok && editState.result.draft) return { draft: editState.result.draft, label: 'Draft' };
        return { draft: null, label: 'Draft' };
    };

    preview = createAppPreviewMount({
        api,
        alive,
        getMem: () => m,
        onSourceChange: src => {
            const btn = host.querySelector('[data-aa="draft-toggle-preview"]');
            if (btn) {
                const eff = (unsavedCodeDraft && src === 'draft') ? 'unsaved' : src;
                btn.dataset.previewSrc = eff;
                btn.textContent = `Preview: ${eff === 'draft' ? 'Draft' : eff === 'unsaved' ? 'Unsaved' : 'Saved'}`;
            }
        },
    });

    const syncHostHooks = () => {
        if (typeof ui.markOverrides === 'function') { try { ui.markOverrides(host); } catch (e) { /* */ } }
        if (typeof ui.bindProfiles === 'function') { try { ui.bindProfiles(host); } catch (e) { /* */ } }
    };

    const installedOwners = (p, owners = phoneOwners(m)) => {
        const ownerIds = new Set(owners.map(c => c.id));
        return installedFor(p, m).filter(id => ownerIds.has(id));
    };

    const dataSummary = p => {
        const d = isPlain(p && p.data) ? p.data : {};
        if (p.kit === 'forum') {
            const boards = Array.isArray(d.boards) ? d.boards : [];
            const threads = boards.reduce((n, b) => n + (b && Array.isArray(b.threads) ? b.threads.length : 0), 0);
            return `${boards.length} boards, ${threads} threads`;
        }
        if (p.kit === 'shop') return `${Array.isArray(d.catalog) ? d.catalog.length : 0} items, ${Array.isArray(d.orders) ? d.orders.length : 0} orders`;
        if (p.kit === 'game') return `${Array.isArray(d.scores) ? d.scores.length : 0} scores`;
        const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
        if (p.kit === 'wiki') return `${pl(Array.isArray(d.entries) ? d.entries.length : 0, 'entry', 'entries')}, ${pl(Array.isArray(d.categories) ? d.categories.length : 0, 'category', 'categories')}`;
        if (p.kit === 'tracker') return `${pl(Array.isArray(d.meters) ? d.meters.length : 0, 'meter', 'meters')}, ${pl(Array.isArray(d.logs) ? d.logs.length : 0, 'log', 'logs')}`;
        if (p.kit === 'bookings') return `${pl(Array.isArray(d.services) ? d.services.length : 0, 'service', 'services')}, ${pl(Array.isArray(d.bookings) ? d.bookings.length : 0, 'booking', 'bookings')}`;
        return '';
    };

    const selectedSections = () => {
        const list = APP_SECTIONS.filter(k => !!editState.sections[k]);
        return list.length ? list : APP_SECTIONS.slice();
    };

    const editEstHtml = p => {
        const code = baseCodeOf(p);
        let inTok = 850 + tokGuess(editState.request || '');
        for (const k of APP_SECTIONS) {
            const tk = tokGuess(code[k] || '');
            inTok += editState.sections[k] ? tk : Math.min(160, tk);
        }
        if (editState.includeStory) inTok += 1200;
        if (editState.includeOwner) inTok += 350;
        if (editState.errorContext) inTok += 250;
        if (m && (m.worldDesign || p.vibe)) inTok += 200;
        const isRewrite = editState.mode === 'rewrite';
        const estKind = isRewrite ? 'apps' : 'app-edit';
        const s = typeof api.S === 'function' ? api.S() : {};
        const fallbackCap = getKindCap(s, estKind, 0, { m });
        const ov = parseRunWith(editState.runWith);
        const multiCallNote = isRewrite
            ? 'full rewrite · up to 4 calls'
            : '1 patch call (+ up to 1 retry)';
        return estBadge(api, estKind, Object.assign({ inTok, fallbackCap, preferFallback: true, showMulti: true, multiCallNote }, ov));
    };

    const refreshEditEst = p => {
        const slot = host.querySelector('[data-aedit-est]');
        if (slot && p) slot.innerHTML = editEstHtml(p);
    };

    const refreshNewEsts = () => {
        const buildOv = parseRunWith(newState.runWith);
        const cSlot = host.querySelector('[data-an-est]');
        if (cSlot) cSlot.innerHTML = estBadge(api, 'apps', Object.assign({ showMulti: true, multiCallNote: 'up to 4 calls: 1 + up to 3 continuations' }, buildOv));
        const bSlot = host.querySelector('[data-abp-est]');
        if (bSlot) bSlot.innerHTML = estBadge(api, 'app-blueprint', Object.assign({ fallbackCap: 900, preferFallback: true }, parseRunWith(newState.bpRunWith)));
        const bpBuildSlot = host.querySelector('[data-abp-build-est]');
        if (bpBuildSlot) bpBuildSlot.innerHTML = estBadge(api, 'apps', Object.assign({ showMulti: true, multiCallNote: 'up to 4 calls' }, buildOv));
    };

    const refreshWdEst = () => {
        const slot = host.querySelector('[data-wd-est]');
        if (slot) slot.innerHTML = estBadge(api, 'world-design', Object.assign({ fallbackCap: 900, preferFallback: true }, parseRunWith(wdState.runWith)));
    };

    const refreshRouting = () => {
        if (!alive()) return;
        if (m) {
            const slot = host.querySelector('[data-coding-bar-slot]');
            if (slot) slot.innerHTML = codingBarHtml(api, connectionProfiles(), { idSuffix });
            const p = api.appProfiles().find(x => x.id === ui.appSel);
            refreshEditEst(p);
            refreshNewEsts();
            refreshWdEst();
            const fSlot = host.querySelector('[data-afill-est]');
            if (fSlot) fSlot.innerHTML = estBadge(api, 'appfill');
        }
        const hSlot = host.querySelector('[data-hometheme-est]');
        if (hSlot) hSlot.innerHTML = estBadge(api, 'suggest');
        syncHostHooks();
    };

    const visibleOwners = () => phoneOwners(m).filter(c => c && c.id && !BAD_KEYS.has(c.id) && c.hideFromMe !== true && !isHiddenMystery(c));
    const appRowInnerHtml = (p, visOwners) => {
        const sp = { includeSecretNames: true };
        const rawIc = String(p.icon ?? '');
        const ic = rawIc ? (hasTextSpoiler(m, rawIc, sp) ? '📱' : safeText(m, rawIc, sp)) : '';
        const lbl = safeText(m, p.label ?? '', sp);
        const instCount = new Set(installedOwners(p, visOwners)).size;
        const bg = safeDesignColor(p.color, '') || safeColor(p.color, '#64748b');
        const meta = p.kit ? 'kit: ' + p.kit : p.source === 'custom' ? 'custom' : p.kind || '';
        return `<span class="phx-app-ic" style="background:${esc(bg)}">${esc(ic)}</span><span>${esc(lbl)}<small>${p.disabled ? '⏸ disabled' : `${instCount}/${visOwners.length} phones`} · ${esc(meta)}</small></span>`;
    };

    const readOptInMap = eff => (isPlain(eff) && isPlain(eff.enabled)) ? eff.enabled : (isPlain(eff) ? eff : null);
    const optInSummaryText = visOwners => {
        const baseOn = new Set();
        const phoneOnly = new Set();
        if (typeof api.resolveOptInApps === 'function') {
            try {
                const base = readOptInMap(api.resolveOptInApps(''));
                if (base) for (const id of OPT_IN_APP_IDS) if (base[id] === true) baseOn.add(id);
            } catch (_e) { /* ignore */ }
            for (const o of (visOwners || [])) {
                if (!o || !o.id) continue;
                try {
                    const pm = readOptInMap(api.resolveOptInApps(o.id));
                    if (pm) for (const id of OPT_IN_APP_IDS) if (pm[id] === true && !baseOn.has(id)) phoneOnly.add(id);
                } catch (_e) { /* ignore */ }
            }
        }
        const totalOn = baseOn.size + phoneOnly.size;
        return phoneOnly.size
            ? `${totalOn}/${OPT_IN_APPS.length} on (${phoneOnly.size} phone-only) · card/chat/phone`
            : `${baseOn.size}/${OPT_IN_APPS.length} on · card/chat/phone`;
    };
    const leftListInnerHtml = (list, sel, visOwners, hasWd) => `
          <div class="phx-cast-item ${ui.appSel === '__home' ? 'is-on' : ''}" data-asel="__home"><span class="phx-app-ic" style="background:#334155">🏠</span><span>Home &amp; Look<small>Theme Studio · names &amp; icons</small></span></div>
          <div class="phx-cast-item ${ui.appSel === '__design' ? 'is-on' : ''}" data-asel="__design"><span class="phx-app-ic" style="background:#475569">🎨</span><span>World Design Brief<small>${hasWd ? esc(m.worldDesign.source || 'custom') : 'default tokens'}</small></span></div>
          <div class="phx-cast-item ${ui.appSel === '__optin' ? 'is-on' : ''}" data-asel="__optin"><span class="phx-app-ic" style="background:#0f766e">🧩</span><span>Opt-in Apps<small>${esc(optInSummaryText(visOwners))}</small></span></div>
          ${list.map(p => `<div class="phx-cast-item ${sel && sel.id === p.id ? 'is-on' : ''}" data-asel="${esc(p.id)}">${appRowInnerHtml(p, visOwners)}</div>`).join('')}
          <button type="button" class="menu_button" data-aa="newform">＋ Create app</button>`;
    const syncLeftList = () => {
        if (!alive() || !m) return false;
        const listEl = host.querySelector('.phx-cast-list[data-scroll-key="apps-list"]');
        if (!listEl) return false;
        const list = typeof api.appProfiles === 'function' ? (api.appProfiles() || []) : [];
        const sel = list.find(p => p.id === ui.appSel) || null;
        const visOwners = visibleOwners();
        const top = listEl.scrollTop;
        listEl.innerHTML = leftListInnerHtml(list, sel, visOwners, isPlain(m.worldDesign));
        listEl.scrollTop = top;
        return true;
    };
    const syncLeftAppLabels = () => {
        if (!alive() || !m || typeof api.appProfiles !== 'function') return;
        const byId = new Map((api.appProfiles() || []).map(p => [p.id, p]));
        const visOwners = visibleOwners();
        for (const row of host.querySelectorAll('.phx-cast-item[data-asel]')) {
            const id = row.dataset && row.dataset.asel;
            if (id === '__design') {
                const wdSub = typeof row.querySelector === 'function' ? row.querySelector('small') : null;
                if (wdSub) wdSub.textContent = isPlain(m.worldDesign) ? (m.worldDesign.source || 'custom') : 'default tokens';
                continue;
            }
            if (!id || !byId.has(id)) continue;
            row.innerHTML = appRowInnerHtml(byId.get(id), visOwners);
        }
    };

    const runHomeAiTheme = async ({ note = '', target = 'chat', btn = null } = {}) => {
        const origSel = ui.appSel;
        const origCtrl = themeCtrl;
        const origScope = ui.themeScope;
        const origOwner = ui.themeOwner;
        const readCardFile = () => {
            try { return String(api.cardThemeInfo?.()?.file || ''); } catch (_e) { return ''; }
        };
        const trackCard = target === 'card' || origScope === 'card';
        const origCardFile = trackCard ? readCardFile() : '';
        const isInHost = node => {
            if (!node) return true;
            if (typeof host.contains === 'function') return host.contains(node);
            let cur = node;
            while (cur) { if (cur === host) return true; cur = cur.parentNode || cur.parentElement; }
            return false;
        };
        ui.homeThemeTarget = target;
        let res;
        let changed = false;
        try {
            if (hasOverriddenApiMethod(api, 'themeAppsAI') || !(api.propose && typeof api.propose.run === 'function')) {
                const raw = await api.themeAppsAI(note, { target });
                changed = !(raw && (raw.cancelled || raw.aborted || raw.ok === false));
                res = (raw && typeof raw === 'object') ? Object.assign({}, raw, { changed }) : { changed };
            } else {
                res = await openAiPropose(api, 'appTheme', {
                    title: '✨ AI Theme',
                    subtitle: 'Propose a Theme Pack, app brand names, icons, colors, and optional Styled/Deep tokens.',
                    direction: note,
                    target,
                });
                changed = !!(res && (res.applied || res.undone || res.changed));
            }
        } catch (err) {
            if (alive()) safeToast('error', (err && err.message) || err, api);
            return { changed: false };
        }
        if (!alive()) return { changed: false, aborted: true };
        if (changed) {
            if (typeof ui.refreshBadges === 'function') ui.refreshBadges();
            syncLeftAppLabels();
            const cardChanged = trackCard && readCardFile() !== origCardFile;
            const staleCtrl = themeCtrl !== origCtrl || ui.appSel !== origSel
                || ui.themeScope !== origScope || ui.themeOwner !== origOwner
                || !isInHost(btn) || cardChanged;
            if (staleCtrl) {
                if (ui.appSel === '__new') captureNewForm();
                draw({ keepCode: true, keepData: true });
            }
        }
        return res || { changed };
    };

    const captureNewForm = () => {
        const reqEl = host.querySelector('[data-an="request"]');
        if (!reqEl) return;
        newState.request = reqEl.value;
        newState.kit = host.querySelector('[data-an="kit"]')?.value ?? newState.kit;
        newState.label = host.querySelector('[data-an="label"]')?.value ?? newState.label;
        newState.vibe = host.querySelector('[data-an="vibe"]')?.value ?? newState.vibe;
        newState.runWith = host.querySelector('[data-an="runWith"]')?.value ?? newState.runWith;
        newState.bpRunWith = host.querySelector('[data-an="bpRunWith"]')?.value ?? newState.bpRunWith;
        newState.installOn = [...host.querySelectorAll('[data-anon]:checked')].map(x => x.dataset.anon);
        if (newState.blueprint && host.querySelector('[data-abp-card]')) {
            newState.blueprint = readBlueprintFromDom();
        }
    };

    const readBlueprintFromDom = () => {
        const base = Object.assign({}, newState.blueprint || {});
        const g = k => host.querySelector(`[data-abp="${k}"]`)?.value ?? '';
        const lines = s => String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        const rawState = (host.querySelector('[data-abp-state]')?.value ?? '').trim();
        let stateShape = rawState;
        if (!rawState) stateShape = {};
        else if (rawState.startsWith('{')) {
            try {
                const parsed = JSON.parse(rawState);
                if (isPlain(parsed)) { sanitizeJsonObject(parsed); stateShape = parsed; }
            } catch (e) { stateShape = rawState; }
        }
        return Object.assign(base, {
            label: g('label').trim(),
            icon: g('icon').trim() || '✨',
            color: g('color').trim() || '#3b82f6',
            vibe: g('vibe').trim(),
            summary: g('summary').trim(),
            screens: lines(g('screens')),
            features: lines(g('features')),
            stateShape,
            designNotes: g('designNotes').trim(),
            capabilities: [...host.querySelectorAll('[data-abp-cap]:checked')].map(x => x.dataset.abpCap),
        });
    };

    const renderEditStudio = (sel, profiles) => {
        const pfx = `phx-ae${idSuffix}-${String(sel.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const optsChanged = (editState.includeStory ? 1 : 0) + (editState.includeOwner ? 1 : 0);
        const ec = editState.errorContext;
        const ecLoc = !ec ? ''
            : ec.section === 'shim'
                ? ` (shim${ec.shimLine ? ` L${esc(ec.shimLine)}` : ''})`
                : ec.line
                    ? ` (${esc(String(ec.section || 'js').toUpperCase())}:${esc(ec.line)})`
                    : '';
        const errChip = ec
            ? `<div class="phx-note phx-row" style="gap:6px;margin:4px 0" data-ae-errchip>
                <small class="phx-break" style="flex:1">🔧 Attached error${ecLoc}: ${esc(redactForAuthor(m, ec.message || '', { includeSecretNames: true }))}</small>
                <button type="button" class="menu_button phx-mini" data-aa="clear-errctx" title="Remove attached error">✕</button>
              </div>`
            : '';
        const diffPvSrc = (unsavedCodeDraft && preview.getSource() === 'draft') ? 'unsaved' : preview.getSource();
        return `<div class="phx-sec phx-app-edit-box" data-app-edit-box>
          <div class="phx-row">
            <b style="flex:1">✨ Edit with AI</b>
            <select class="text_pole" data-ae="mode" aria-label="Edit mode" style="width:auto;flex:0 1 auto">
              <option value="patch" ${editState.mode === 'patch' ? 'selected' : ''}>Surgical patch (default)</option>
              <option value="rewrite" ${editState.mode === 'rewrite' ? 'selected' : ''}>Full rewrite</option>
            </select>
            ${tip('Surgical patch sends only targeted SEARCH/REPLACE/INSERT blocks and never overwrites until you click Apply. Use Full rewrite for major overhauls.')}
          </div>
          ${errChip}
          <textarea class="text_pole" rows="3" data-aedit placeholder="Describe new features or changes, e.g. add a calendar tab where they book sessions with people (bookings become story events), keep the existing data">${esc(editState.request)}</textarea>
          <div class="phx-row" style="gap:6px">
            <span class="phx-fld-head"><small>Scope:</small>${tip('Unticked sections send only a compact ID/selector/function outline to save input tokens on low-context APIs.')}</span>
            ${APP_SECTIONS.map(k => `<label class="checkbox_label"><input type="checkbox" data-aesec="${k}" ${editState.sections[k] ? 'checked' : ''}> ${k.toUpperCase()}</label>`).join('')}
            <small class="phx-dim">(omitted = compact outline)</small>
          </div>
          ${advGroup(`app-edit-opts:${sel.id}`, 'Context & one-off model override', `
            <div class="phx-grid2">
              ${appChk(`<input type="checkbox" data-ae="includeStory" ${editState.includeStory ? 'checked' : ''}>`, 'Include story context', tip('Off by default for pure UI and bugfix edits. Tick when the change depends on recent story events.', { cost: '+~1.2k input tok' }))}
              ${appChk(`<input type="checkbox" data-ae="includeOwner" ${editState.includeOwner ? 'checked' : ''}>`, 'Include owner sheet', tip('Off by default. Tick when tailoring copy or features to the first installed character.', { cost: '+~350 input tok' }))}
            </div>
            ${appFld(`${pfx}-rw`, 'Run this edit with… <small>(one-off; does not change saved settings)</small>', runWithSelectHtml('data-ae="runWith"', editState.runWith, profiles, { defaultLabel: editState.mode === 'rewrite' ? 'Default (apps tier)' : 'Default (app-edit tier)', ariaLabel: 'Run this edit with' }))}
          `, { changed: optsChanged + (editState.runWith ? 1 : 0), openMap, simple: false })}
          <div class="phx-row">
            <button type="button" class="menu_button" data-aa="aiedit"${editBusy ? ' disabled' : ''}>✨ Edit with AI</button>
            <span data-aedit-est>${editEstHtml(sel)}</span>
          </div>
          ${editState.result ? diffPreviewHtml(editState.result, { previewSource: diffPvSrc, editBusy }) : ''}
        </div>`;
    };

    const draw = ({ keepCode = false, keepData = false, forcePreviewSource = null } = {}) => {
        if (!alive()) return;
        const savedCode = keepCode && codeDirty ? {
            html: host.querySelector('[data-acode="html"]')?.value,
            css: host.querySelector('[data-acode="css"]')?.value,
            js: host.querySelector('[data-acode="js"]')?.value,
        } : null;
        const savedDataEl = keepData && dataDirty ? host.querySelector('[data-adata]') : null;
        const savedData = savedDataEl ? savedDataEl.value : null;
        const snap = captureUiState(host);

        // Detach/destroy any active preview, Theme Studio, or Opt-In session before replacing host DOM.
        preview.destroy();
        destroyTheme();
        destroyOptIn();

        if (!m) {
            if (ui.appSel === '__optin') {
                host.innerHTML = '<div data-optin-apps-host></div>';
                const slot = host.querySelector('[data-optin-apps-host]');
                if (slot) optInCtrl = renderOptInAppsPanel(slot, api, ui);
            } else {
                host.innerHTML = '<div data-theme-studio-host></div>';
                const slot = host.querySelector('[data-theme-studio-host]');
                if (slot) themeCtrl = renderThemeStudio(slot, api, ui, { embeddedInApps: true, idTag: 'thh' });
            }
            syncHostHooks();
            restoreUiState(host, snap);
            return;
        }

        const profiles = connectionProfiles();
        const list = api.appProfiles();
        const sel = list.find(p => p.id === ui.appSel) || null;
        if (sel) lastAppId = sel.id;
        const owners = phoneOwners(m);
        const visOwners = visibleOwners();
        const safeOwners = previewOwners(m);
        const hasWd = !!(m && isPlain(m.worldDesign));

        const left = `<div class="phx-cast-list" data-scroll-key="apps-list">${leftListInnerHtml(list, sel, visOwners, hasWd)}
        </div>`;

        let right = '';
        let mountPreviewFor = null;
        const { draft: activeDraft, label: draftLabel } = currentDraft();

        if (ui.appSel === '__home') {
            right = '<div data-theme-studio-host></div>';
        } else if (ui.appSel === '__optin') {
            right = '<div data-optin-apps-host></div>';
        } else if (ui.appSel === '__design') {
            right = worldDesignHtml(api, m, {
                simple: isSimple(), openMap, profiles,
                runWith: wdState.runWith, note: wdState.note,
                lastAppId: list.some(x => x.id === lastAppId) ? lastAppId : '',
                idSuffix,
            });
        } else if (ui.appSel === '__new') {
            const pfx = `phx-an${idSuffix}`;
            const pre = new Set(newState.installOn);
            const savedIdeas = Array.isArray(m && m.appIdeas) ? m.appIdeas.filter(isPlain) : [];
            const ideasHtml = savedIdeas.length
                ? `<div class="phx-fld" data-app-ideas-list><div class="phx-fld-head"><span>Saved app ideas <small>(click to pre-fill)</small></span></div><div class="phx-chips">${savedIdeas.map((idObj, i) => {
                    const about = hiddenMysteryIds(m, [idObj.ownerId]);
                    const sp = { aboutIds: about, includeSecretNames: true };
                    const lbl = safeText(m, idObj.label || idObj.summary || `Idea ${i + 1}`, sp);
                    const sum = safeText(m, idObj.summary || idObj.request || '', sp);
                    const rawIc = String(idObj.icon ?? '').trim();
                    const ic = (rawIc && !hasTextSpoiler(m, rawIc, sp)) ? sliceGraphemes(rawIc, 1) : '';
                    return `<button type="button" class="menu_button phx-mini" data-aa="use-idea" data-idea-i="${i}" title="${esc(sum)}">${esc((ic ? ic + ' ' : '') + lbl)}</button>`;
                }).join('')}</div></div>`
                : '';
            right = `<div class="phx-row"><h3 style="margin:0;flex:1">＋ Create an app</h3>
              <button type="button" class="menu_button phx-mini" data-aa="app-ideas"${newBusy ? ' disabled' : ''}>✨ App ideas</button>
              <label class="menu_button phx-mini phx-upload">⬆ Import app (.json)<input type="file" accept=".json,application/json" data-aimport hidden></label>
            </div>
            ${ideasHtml}
            <label>What is it? <textarea class="text_pole" rows="3" data-an="request" placeholder="e.g. The club's member forum with event threads; a planner whose bookings become story events; a ramen delivery app; a rhythm game the class is obsessed with">${esc(newState.request)}</textarea></label>
            <div class="phx-grid2">
              <label>Built as <select class="text_pole" data-an="kit"><option value="" ${!newState.kit ? 'selected' : ''}>✨ Custom app (the AI writes the HTML)</option>${KITS.map(([k, l, d]) => `<option value="${esc(k)}" ${newState.kit === k ? 'selected' : ''}>${esc(l)}: ${esc(d)}</option>`).join('')}</select></label>
              <label>Name (optional) <input class="text_pole" data-an="label" value="${esc(newState.label)}"></label>
              ${appFld(`${pfx}-vibe`, 'Vibe / motif <small>(optional)</small>', `<input class="text_pole" data-an="vibe" value="${esc(newState.vibe)}" placeholder="e.g. underground pirate radio, sterile hospital portal">`, tip('Adapts this app’s tone and styling within the shared World Design Brief.'), { cls: 'phx-span2' })}
            </div>
            <div class="phx-fld"><div class="phx-fld-head"><span>Install on</span></div><span class="phx-chips">${safeOwners.map(o => `<label><input type="checkbox" data-anon="${esc(o.id)}" ${pre.has(o.id) ? 'checked' : ''}>${esc(o.label)}</label>`).join('') || '<small>No phones yet.</small>'}</span></div>
            <div class="phx-grid2" style="margin:6px 0">
              ${appFld(`${pfx}-bprw`, 'Blueprint: Run with… <small>(one-off)</small>', runWithSelectHtml('data-an="bpRunWith"', newState.bpRunWith, profiles, { defaultLabel: 'Default (suggest tier)', ariaLabel: 'Run blueprint with' }))}
              ${appFld(`${pfx}-rw`, 'Build: Run with… <small>(one-off)</small>', runWithSelectHtml('data-an="runWith"', newState.runWith, profiles, { defaultLabel: 'Default (coding tier)', ariaLabel: 'Run build with' }))}
            </div>
            <div class="phx-row">
              <button type="button" class="menu_button" data-aa="blueprint"${newBusy ? ' disabled' : ''}>📐 Draft blueprint</button>
              <button type="button" class="menu_button phx-mini" data-aa="bp-propose"${newBusy ? ' disabled' : ''} title="Configure sources, preview token estimate, and review a typed blueprint proposal">✨ Blueprint</button>
              <span data-abp-est>${estBadge(api, 'app-blueprint', Object.assign({ fallbackCap: 900, preferFallback: true }, parseRunWith(newState.bpRunWith)))}</span>
              <button type="button" class="menu_button" data-aa="create"${newBusy ? ' disabled' : ''}>⚡ Build directly</button>
              <span data-an-est>${estBadge(api, 'apps', Object.assign({ showMulti: true, multiCallNote: 'up to 4 calls: 1 + up to 3 continuations' }, parseRunWith(newState.runWith)))}</span>
            </div>
            <small class="phx-dim">Optional two-step <b>Blueprint → Build</b> drafts a cheap editable spec and capability list before spending coding-tier tokens, or click <b>Build directly</b> in one step. Kit apps get their first content straight away.</small>
            ${newState.blueprint ? blueprintCardHtml(newState.blueprint, api, { runWith: newState.runWith, m, idSuffix, busy: newBusy }) : ''}`;
        } else if (sel) {
            let lv = null;
            const lvDefs = sel.kit ? kitLeverDefs(sel.kit) : null;
            if (lvDefs) {
                lv = Object.create(null);
                const savedLv = isPlain(sel.levers) ? sel.levers : null;
                for (const lk of Object.keys(lvDefs)) {
                    if (isBadKey(lk)) continue;
                    lv[lk] = (savedLv && hasOwn(savedLv, lk)) ? savedLv[lk] : lvDefs[lk];
                }
            }
            const inst = installedOwners(sel, safeOwners);
            const canOpen = !sel.disabled && inst.length > 0;
            const openTitle = sel.disabled ? 'Enable this app first to open it on a phone' : !inst.length ? 'Install this app on at least one phone first' : 'Open this app on the pop-out phone';
            const canFill = isAppFillable(sel, api);
            const isCustomCode = sel.source === 'custom' && String(sel.id || '').startsWith('x-');
            const hasCode = !!(sel.html || sel.js || sel.kit || isCustomCode);
            const isCustomOrKit = !!(sel.source === 'custom' || hasCode);
            const baseCode = hasCode ? baseCodeOf(sel) : { html: '', css: '', js: '' };
            const scanFn = (api.APP_PATCH && typeof api.APP_PATCH.scanAppWarnings === 'function') ? api.APP_PATCH.scanAppWarnings : scanAppWarnings;
            const codeWarns = hasCode ? ((codeFeedback && Array.isArray(codeFeedback.warnings)) ? codeFeedback.warnings : scanFn(baseCode)) : [];
            const revs = ((hasCode || sel.source === 'custom') && typeof api.getAppHistory === 'function') ? (api.getAppHistory(sel.id) || []) : [];

            const pvHtml = hasCode
                ? preview.renderHtml({ app: sel, draft: activeDraft, draftLabel, forceSource: forcePreviewSource })
                : '';
            if (hasCode) mountPreviewFor = sel;

            const editorHtml = `<div class="phx-row"><span class="phx-app-ic" style="background:${esc(safeColor(sel.color, '#64748b'))};font-size:22px;width:40px;height:40px">${esc(sel.icon)}</span><h3 style="margin:0;flex:1">${esc(sel.label)}</h3>
              <button type="button" class="menu_button phx-mini" data-aa="app-activity" title="Propose story context, triggers, and recurring activity for this app">✨ Suggest activity</button>
              <button type="button" class="menu_button phx-mini" data-aa="openphone" ${canOpen ? '' : 'disabled'} title="${esc(openTitle)}">📱 Open</button>
              <label class="checkbox_label"><input type="checkbox" data-ap="disabled" ${sel.disabled ? 'checked' : ''}> Disabled</label></div>
            ${sel.disabled ? '<small>Disabled: the profile is kept, but the app is hidden on every phone, sends no context and gets no updates.</small>' : ''}
            ${hasCode && preview.isCollapsed() ? pvHtml : ''}
            <div class="phx-grid2">
              <label>Name <input class="text_pole" data-ap="label" value="${esc(sel.label)}"></label>
              <label>Icon <input class="text_pole" data-ap="icon" value="${esc(sel.icon)}"></label>
              <label>Colour <input type="color" data-ap="color" value="${esc(/^#[0-9a-f]{6}$/i.test(sel.color) ? sel.color : '#64748b')}"></label>
              <label>Feeds the story <select class="text_pole" data-ap="feedsStory">${[['off', 'No (private to the phone)'], ['minor', 'As minor actions'], ['story', 'As story actions']].map(([k, l]) => `<option value="${k}" ${sel.feedsStory === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
              <label class="phx-span2">What it is <input class="text_pole" data-ap="about" value="${esc(sel.about || '')}"></label>
              ${isCustomOrKit ? `<label class="phx-span2">Vibe / motif <small>(adapts within the World Design Brief)</small><input class="text_pole" data-ap="vibe" value="${esc(sel.vibe || '')}" placeholder="e.g. underground pirate radio, sterile hospital portal"></label>` : ''}
              <label class="phx-span2">Context for the phone AI <small>(what this app means in the story)</small><textarea class="text_pole" rows="2" data-ap="context">${esc(sel.context || '')}</textarea></label>
              <label>Shows up when (triggers) <input class="text_pole" data-ap="triggers" value="${esc(sel.triggers || '')}" placeholder="keywords or a phrase"></label>
              <label>Conditions <input class="text_pole" data-ap="conditions" value="${esc(sel.conditions || '')}" placeholder="e.g. only after the guild exam"></label>
            </div>
            <div class="phx-fld"><div class="phx-fld-head"><span>Installed on <small>(characters and NPCs with phones; entities can't install apps)</small></span></div><span class="phx-chips">${safeOwners.map(o => `<label><input type="checkbox" data-ainst="${esc(o.id)}" ${installedFor(sel, m).includes(o.id) ? 'checked' : ''}>${esc(o.label)}</label>`).join('') || '<small>No phones yet.</small>'}</span></div>
            ${lv ? `<details class="phx-sec" data-dkey="app-levers:${esc(sel.id)}" open><summary><b>🎚 Levers</b> <small>${esc(sel.kit)}</small></summary><div class="phx-grid2">${Object.entries(lv).map(([k, v]) => renderLeverControl(sel.kit, k, v, `phx-alv${idSuffix}-${String(sel.id || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`, m)).join('')}</div></details>` : ''}
            ${canFill ? `<div class="phx-row"><input class="text_pole" data-afill placeholder="${sel.kit === 'forum' ? 'e.g. a heated thread about the finale' : sel.kit === 'shop' ? 'e.g. late-night snacks' : 'Direction (optional)'}"><button type="button" class="menu_button" data-aa="fill">🔄 Fill content</button><span data-afill-est>${estBadge(api, 'appfill')}</span></div>` : (isClockApp(sel) ? '<div class="phx-row"><span class="phx-badge phx-badge-act">0-token</span><small class="phx-dim">Clock runs locally on the story clock and never uses AI fill.</small></div>' : '')}
            ${hasCode ? renderEditStudio(sel, profiles) : ''}
            ${hasCode ? `<details class="phx-sec" data-dkey="app-code:${esc(sel.id)}"><summary><b>Code</b> <small>edit by hand</small>${codeWarns.length ? ` <span class="phx-badge phx-badge-warn" data-acode-warn-badge>${esc(codeWarns.length)} warning${codeWarns.length === 1 ? '' : 's'}</span>` : ''} <small data-acode-dirty class="phx-warn" hidden>● unsaved</small></summary>
              ${sel.kit && !sel.html && !sel.js ? '<small class="phx-dim">Currently using the built-in kit template. Edit with AI or paste custom HTML/CSS/JS below to override it.</small>' : ''}
              ${codeFeedback && codeFeedback.error ? `<div class="phx-note phx-warn"><small>${esc(codeFeedback.error)}</small></div>` : ''}
              ${codeFeedback && codeFeedback.validation ? validationErrorsHtml(codeFeedback.validation) : ''}
              ${warningsListHtml(codeWarns)}
              <label>HTML<textarea class="text_pole phx-mono" rows="8" data-acode="html">${esc(sel.html || '')}</textarea></label>
              <label>CSS<textarea class="text_pole phx-mono" rows="5" data-acode="css">${esc(sel.css || '')}</textarea></label>
              <label>JS<textarea class="text_pole phx-mono" rows="6" data-acode="js">${esc(sel.js || '')}</textarea></label>
              <div class="phx-row">
                <button type="button" class="menu_button" data-aa="savecode">Save code</button>
                <button type="button" class="menu_button phx-mini" data-aa="previewcode">👁 Preview unsaved code</button>
              </div>
            </details>` : ''}
            ${sel.kit ? `<details class="phx-sec" data-dkey="app-data:${esc(sel.id)}"><summary><b>Data</b> <small>${esc(dataSummary(sel))}</small> <small data-adata-dirty class="phx-warn" hidden>● unsaved</small></summary><textarea class="text_pole phx-mono" rows="10" data-adata>${esc(JSON.stringify(sel.data || {}, null, 1))}</textarea><button type="button" class="menu_button" data-aa="savedata">Save data</button></details>` : ''}
            ${(hasCode || revs.length > 0) ? historyHtml(sel.id, revs, { openMap }) : ''}
            ${isCustomOrKit ? `<div data-app-perms-slot>${permissionsHtml(sel, baseCode, api, { openMap, idSuffix })}</div>
              <div data-app-limits-slot>${limitsHtml(sel, api, { openMap, simple: isSimple(), idSuffix })}</div>
              <div data-app-subs-slot>${subscriptionsHtml(sel, api, m, { openMap })}</div>
              <div data-app-act-slot>${activityHtml(sel, api, m, { openMap })}</div>
              <div class="phx-row" style="margin-top:6px">
                <button type="button" class="menu_button" data-aa="export">⬇ Export (.json)</button>
                <label class="checkbox_label"><input type="checkbox" data-aexp-data> Include template data</label>
              </div>` : ''}
            ${sel.source === 'custom' ? `<div class="phx-row" style="margin-top:6px">
              <button type="button" class="menu_button phx-red" data-aa="delete">Delete app</button>
              <label class="checkbox_label"><input type="checkbox" data-adel-owned checked> Also remove owned subscriptions &amp; automations</label>
            </div>` : ''}`;

            right = (hasCode && !preview.isCollapsed())
                ? `<div class="phx-app-studio"><div class="phx-app-editor">${editorHtml}</div><div class="phx-app-preview-col">${pvHtml}</div></div>`
                : editorHtml;
        } else {
            right = '<small>Pick an app to customize its profile, code, or permissions, edit the World Design Brief, or create a new app. Built-in apps including Messages, Contacts, and Settings are listed here; only the Plot shortcut is managed separately.</small>';
        }

        host.innerHTML = `<div data-coding-bar-slot>${codingBarHtml(api, profiles, { idSuffix })}</div><div class="phx-cast">${left}<div class="phx-cast-edit" data-scroll-key="apps-edit:${esc(ui.appSel || '__none')}">${right}</div></div>`;
        if (savedCode) {
            for (const k of APP_SECTIONS) {
                const el = host.querySelector(`[data-acode="${k}"]`);
                if (el && savedCode[k] !== undefined) el.value = savedCode[k];
            }
            const d = host.querySelector('[data-acode-dirty]'); if (d) d.hidden = false;
        }
        if (savedData !== null) {
            const el = host.querySelector('[data-adata]');
            if (el) el.value = savedData;
            const d = host.querySelector('[data-adata-dirty]'); if (d) d.hidden = false;
        }
        if (ui.appSel === '__home') {
            const slot = host.querySelector('[data-theme-studio-host]');
            if (slot) {
                themeCtrl = renderThemeStudio(slot, api, ui, {
                    embeddedInApps: true,
                    idTag: 'thh',
                    onThemeChange: syncLeftAppLabels,
                    onAiTheme: runHomeAiTheme,
                });
            }
        }
        if (ui.appSel === '__optin') {
            const slot = host.querySelector('[data-optin-apps-host]');
            if (slot) {
                optInCtrl = renderOptInAppsPanel(slot, api, ui, {
                    onChanged: () => {
                        if (!alive() || ui.appSel !== '__optin') return;
                        if (!syncLeftList() && !optInCtrl?.isBusy?.()) draw();
                    },
                });
            }
        }
        if (mountPreviewFor && !preview.isCollapsed()) {
            preview.mount(host, { app: mountPreviewFor, draft: activeDraft });
        }
        syncHostHooks();
        restoreUiState(host, snap);
    };

    const cur = () => (m ? api.appProfiles().find(p => p.id === ui.appSel) : null);
    const restoreLever = t => {
        const k = t.dataset.alv;
        if (!k || isBadKey(k)) return;
        const p = cur();
        const defs = (p && p.kit) ? kitLeverDefs(p.kit) : null;
        if (!defs || !hasOwn(defs, k)) return;
        const raw = (isPlain(p.levers) && hasOwn(p.levers, k)) ? p.levers[k] : defs[k];
        if (k === 'preset' && hasOwn(KIT_PRESET_MAP, p.kit)) {
            const [vals, , fb] = KIT_PRESET_MAP[p.kit];
            const low = String(raw || '').toLowerCase();
            t.value = vals.includes(low) ? low : fb;
            return;
        }
        if (p.kit === 'game' && k === 'variant') {
            const low = String(raw || '').toLowerCase();
            t.value = GAME_VARIANTS.includes(low) ? low : 'tap';
            return;
        }
        if (p.kit === 'game' && k === 'difficulty') {
            const low = String(raw || '').toLowerCase();
            t.value = GAME_DIFFICULTIES.includes(low) ? low : 'normal';
            return;
        }
        if (p.kit === 'game' && k === 'seconds') {
            t.value = String(clampGameSeconds(raw));
            return;
        }
        if (p.kit === 'tracker' && k === 'step') { t.value = String(clampInt(raw, 1, 100, 5)); return; }
        if (p.kit === 'bookings' && k === 'maxParty') { t.value = String(clampInt(raw, 1, 50, 8)); return; }
        if (p.kit === 'bookings' && k === 'defaultTime') { t.value = normalizeBookingTime(raw) || '18:00'; return; }
        if ((p.kit === 'wiki' || p.kit === 'tracker' || p.kit === 'bookings') && k === 'itemsPerFill') {
            t.value = String(clampInt(raw, 1, p.kit === 'wiki' ? 30 : 24, defs.itemsPerFill || 6));
            return;
        }
        if (k === 'passphrase') { t.value = ''; return; }
        if (p.kit === 'forum' && k === 'gateLabel' && raw && m && hasTextSpoiler(m, String(raw), { includeSecretNames: true })) {
            t.value = '';
            return;
        }
        t.value = raw ?? '';
    };
    const restoreLimit = t => {
        const p = cur(); if (!p || typeof api.getAppLimits !== 'function') return;
        const lim = api.getAppLimits(p.id) || {};
        t.value = hasOwn(lim, t.dataset.alim) ? lim[t.dataset.alim] : '';
    };
    const restoreWdNum = t => {
        if (typeof api.getWorldDesign !== 'function') return;
        const wd = api.getWorldDesign();
        t.value = getByPath(wd, t.dataset.wd) ?? '';
    };

    const refreshSlot = (selector, html) => {
        const slot = host.querySelector(selector);
        if (!slot) return;
        const snap = captureUiState(slot);
        const prevDet = slot.querySelector('details');
        const wasOpen = !!(prevDet && prevDet.open);
        slot.innerHTML = html;
        const nextDet = slot.querySelector('details');
        if (nextDet) nextDet.open = wasOpen;
        if (snap) restoreUiState(slot, snap);
    };

    const refreshSubsAndAct = app => {
        const fresh = cur() || app;
        if (!fresh) return;
        refreshSlot('[data-app-subs-slot]', subscriptionsHtml(fresh, api, m, { openMap }));
        refreshSlot('[data-app-act-slot]', activityHtml(fresh, api, m, { openMap }));
    };

    const syncWorldDesignInPlace = (changedEl = null) => {
        const wd = typeof api.getWorldDesign === 'function' ? api.getWorldDesign() : null;
        if (!wd) { draw(); return; }
        const pvSlot = host.querySelector('[data-wd-preview-slot]');
        if (pvSlot) pvSlot.innerHTML = worldDesignPreviewHtml(wd, m);
        for (const [k, rawVal] of Object.entries(wd.palette || {})) {
            if (BAD_KEYS.has(k)) continue;
            const val = safeDesignColor(rawVal, DEFAULT_WORLD_DESIGN.palette[k]);
            const hex = toHex6(val, toHex6(DEFAULT_WORLD_DESIGN.palette[k], '#64748b'));
            const txtEl = host.querySelector(`[data-wd="palette.${k}"]`);
            if (txtEl) txtEl.value = val;
            const hexEl = host.querySelector(`[data-wd-hex="${k}"]`);
            if (hexEl) hexEl.value = hex;
        }
        if (changedEl && changedEl.dataset && changedEl.dataset.wd) {
            const path = changedEl.dataset.wd;
            if (path === 'avoid') {
                const raw = (Array.isArray(wd.avoid) ? wd.avoid : []).join(', ');
                const safe = redactForAuthor(m, raw, { includeSecretNames: true });
                changedEl.value = safe;
                if (safe !== raw) changedEl.dataset.wdRedacted = '1';
                else delete changedEl.dataset.wdRedacted;
            } else if (!path.startsWith('palette.')) {
                const v = getByPath(wd, path);
                if (v !== undefined) {
                    const raw = String(v);
                    const safe = redactForAuthor(m, raw, { includeSecretNames: true });
                    changedEl.value = safe;
                    if (safe !== raw) changedEl.dataset.wdRedacted = '1';
                    else delete changedEl.dataset.wdRedacted;
                }
            }
        }
        const hasCustom = !!(m && isPlain(m.worldDesign));
        const srcBadge = host.querySelector('[data-wd-source-badge]');
        if (srcBadge) srcBadge.textContent = hasCustom ? (wd.source || 'user') : 'default';
        const leftSub = host.querySelector('[data-asel="__design"] small');
        if (leftSub) leftSub.textContent = hasCustom ? (m.worldDesign.source || 'custom') : 'default tokens';
        const resetEl = host.querySelector('[data-aa="wd-reset"]');
        if (resetEl) resetEl.disabled = !hasCustom;
        const genEl = host.querySelector('[data-aa="wd-gen"]');
        if (genEl) genEl.textContent = `✨ ${hasCustom ? 'Refresh with AI' : 'Generate with AI'}`;
        const advDet = host.querySelector('details[data-dkey="wd-adv"]');
        if (advDet) setAdvBadge(advDet, worldDesignAdvChanged(wd));
    };

    const runEdit = async (p, { mode = editState.mode, request = null, errorContext = editState.errorContext, sections = null, base = null, skipDraftConfirm = false, btn = null } = {}) => {
        if (!p || editBusy || !alive() || ui.appSel !== p.id) return;
        const req = (request !== null ? String(request) : (host.querySelector('[data-aedit]')?.value ?? editState.request)).trim();
        if (!req) return;
        const targetId = p.id;
        const mySeq = ++editSeq;
        const stillHere = () => alive() && ui.appSel === targetId && mySeq === editSeq;
        const nextMode = mode === 'rewrite' ? 'rewrite' : 'patch';
        const nextErrCtx = errorContext || null;
        const useBase = (base && typeof base === 'object')
            ? { html: String(base.html ?? ''), css: String(base.css ?? ''), js: String(base.js ?? '') }
            : null;
        setEditBusy(true);
        if (btn) btn.disabled = true;
        let res = null;
        try {
            if (codeDirty) {
                const msg = useBase
                    ? 'Build an AI fix draft on top of your unsaved preview code? Applying it will replace the saved code.'
                    : 'You have unsaved app code changes. Discard them and edit with AI?';
                const ok = await confirmDialog(msg, { okButton: useBase ? 'Fix preview code' : 'Discard & edit', cancelButton: 'Cancel' });
                if (!ok || !stillHere()) return;
            }
            if (!skipDraftConfirm && draftDirty) {
                const msg = useBase
                    ? 'Replace your current unapplied AI edit draft with a fix built on top of it?'
                    : 'Replace your current unapplied AI edit draft with a new edit?';
                const ok = await confirmDialog(msg, { okButton: 'Replace draft', cancelButton: 'Cancel' });
                if (!ok || !stillHere()) return;
            }
            editState.request = req;
            editState.mode = nextMode;
            editState.errorContext = nextErrCtx;
            if (sections && typeof sections === 'object') {
                editState.sections = { html: !!sections.html, css: !!sections.css, js: !!sections.js };
            }
            const ov = parseRunWith(editState.runWith);
            const editOpts = {
                mode: editState.mode,
                sections: selectedSections(),
                includeStory: !!editState.includeStory,
                includeOwner: !!editState.includeOwner,
                preview: true,
                errorContext: editState.errorContext || null,
                tierOverride: ov.tierOverride,
                profileIdOverride: ov.profileIdOverride,
            };
            if (useBase) editOpts.base = useBase;
            res = await api.editApp(targetId, req, editOpts);
        } finally {
            if (mySeq === editSeq) {
                setEditBusy(false);
                if (btn) btn.disabled = false;
            }
        }
        if (!stillHere() || !res || res.aborted) return;
        if (res.ok && res.draft && res.draft.appId && String(res.draft.appId) !== targetId) return;
        editState.result = res;
        if (res.ok && res.draft) {
            unsavedCodeDraft = null;
            markCode(false);
            markDraft(true);
            draw({ keepData: true, forcePreviewSource: 'draft' });
        } else {
            markDraft(false);
            draw({ keepCode: true, keepData: true });
        }
    };

    const handleImportFile = async file => {
        if (!file || !alive()) return;
        const maxBytes = (api.APP_PATCH && Number(api.APP_PATCH.MAX_APP_PACKAGE_BYTES)) || MAX_APP_PACKAGE_BYTES;
        if (typeof file.size === 'number' && file.size > maxBytes) {
            toastr.error(`App package is too large (${Math.round(file.size / 1024)} KB; max ${Math.round(maxBytes / 1024)} KB).`, 'Phone Sim', { escapeHtml: true });
            return;
        }
        const origSel = ui.appSel;
        let raw = '';
        try { raw = await file.text(); }
        catch (err) {
            if (alive()) toastr.error('Could not read file: ' + String((err && err.message) || err), 'Phone Sim', { escapeHtml: true });
            return;
        }
        if (!alive()) return;
        const ins = api.inspectAppImport(raw);
        if (!ins || !ins.ok) {
            toastr.error((ins && ins.error) || 'Invalid app package.', 'Phone Sim', { escapeHtml: true });
            return;
        }
        if (ui.appSel === '__new') captureNewForm();
        const doc = host.ownerDocument || (typeof document !== 'undefined' ? document : null);
        const sumHtml = importSummaryHtml(ins, { owners: previewOwners(m), preselected: newState.installOn });
        let box = null;
        if (doc && typeof doc.createElement === 'function') {
            box = doc.createElement('div');
            box.innerHTML = sumHtml;
        }
        const ok = await confirmDialog(box || sumHtml, { okButton: 'Import app', cancelButton: 'Cancel', wide: true });
        if (!ok || !alive()) return;
        const overwrite = !!(box && typeof box.querySelector === 'function' && box.querySelector('[data-imp-overwrite]')?.checked);
        const allowInvalid = !!(box && typeof box.querySelector === 'function' && box.querySelector('[data-imp-invalid]')?.checked);
        const hasImpBoxes = !!(box && typeof box.querySelectorAll === 'function' && box.querySelectorAll('[data-imp-on]').length > 0);
        const installOn = hasImpBoxes
            ? [...box.querySelectorAll('[data-imp-on]:checked')].map(x => x.dataset.impOn)
            : newState.installOn.slice();
        const res = api.importApp(raw, { installOn, overwrite, allowInvalid });
        if (!res || !res.ok) {
            toastr.error((res && res.error) || 'App import failed.', 'Phone Sim', { escapeHtml: true });
            return;
        }
        newState = freshNewState();
        markBlueprint(false);
        toastr.success(`Imported "${(res.summary && res.summary.label) || res.id}" (permissions reset to Ask / Off).`, 'Phone Sim', { escapeHtml: true });
        if (ui.appSel === origSel || (await canLeave())) {
            if (!alive()) return;
            preview.resetApp();
            resetAppLocalState();
            ui.appSel = res.id;
            draw();
        } else if (alive()) {
            if (ui.appSel === '__new') captureNewForm();
            draw({ keepCode: true, keepData: true });
        }
    };

    const onInput = e => {
        const t = e && e.target; if (!t || !t.dataset || !alive()) return;
        if (t.closest && (t.closest('[data-theme-studio-host]') || t.closest('[data-optin-apps-host]'))) return;
        if (t.dataset.acode !== undefined) { markCode(true); const d = host.querySelector('[data-acode-dirty]'); if (d) d.hidden = false; }
        if (t.dataset.adata !== undefined) { markData(true); const d = host.querySelector('[data-adata-dirty]'); if (d) d.hidden = false; }
        if (t.dataset.aedit !== undefined) { editState.request = t.value; refreshEditEst(cur()); }
        if (t.dataset.wdNote !== undefined) wdState.note = t.value;
        if ((t.dataset.abp !== undefined || t.dataset.abpState !== undefined) && newState.blueprint) markBlueprint(true);
    };

    const onFocusOut = e => {
        const t = e && e.target;
        if (!t || !t.dataset || !alive()) return;
        if (t.type === 'time') {
            if (t.dataset.alv === 'defaultTime' && ((t.validity && t.validity.badInput) || !normalizeBookingTime(String(t.value ?? '')))) {
                restoreLever(t);
            }
            return;
        }
        if (t.type !== 'number' || !badNum(t)) return;
        if (t.dataset.alv) restoreLever(t);
        else if (t.dataset.alim) restoreLimit(t);
        else if (t.dataset.wd) restoreWdNum(t);
    };

    const onChange = async e => {
        e.stopPropagation();
        if (!alive()) return;
        const t = e.target; if (!t || !t.dataset) return;
        if (t.closest && (t.closest('[data-theme-studio-host]') || t.closest('[data-optin-apps-host]'))) return;
        if (t.dataset.codingSrc !== undefined) {
            api.setDashboard('ai.tiers.coding.source', t.value);
            refreshRouting();
            return;
        }
        if (t.dataset.codingProf !== undefined) {
            if (t.dataset.cmManaged !== '1') api.setDashboard('ai.tiers.coding.profileId', t.value);
            syncHostHooks();
            refreshEditEst(cur());
            refreshNewEsts();
            refreshWdEst();
            return;
        }
        if (t.dataset.aimport !== undefined) {
            const file = t.files && t.files[0];
            t.value = '';
            if (file) await handleImportFile(file);
            return;
        }
        if (t.dataset.an === 'runWith' || t.dataset.an === 'bpRunWith') {
            newState[t.dataset.an] = t.value;
            refreshNewEsts();
            return;
        }
        if (t.dataset.wdNote !== undefined) { wdState.note = t.value; return; }
        if (t.dataset.wdRunwith !== undefined) {
            wdState.runWith = t.value;
            refreshWdEst();
            return;
        }
        if (t.dataset.wdHex) {
            const patch = buildWdPatch(`palette.${t.dataset.wdHex}`, t.value);
            if (!patch) return;
            api.saveWorldDesign(patch);
            preview.reload();
            syncWorldDesignInPlace(t);
            return;
        }
        if (t.dataset.wd) {
            if (t.dataset.wdRedacted === '1' && t.value === '[Hidden — spoiler-safe mystery]') return;
            if (t.type === 'number' && badNum(t)) { restoreWdNum(t); return; }
            const patch = buildWdPatch(t.dataset.wd, t.value);
            if (!patch) return;
            api.saveWorldDesign(patch);
            preview.reload();
            syncWorldDesignInPlace(t);
            return;
        }
        if (t.dataset.apvOwner !== undefined) {
            preview.setOwner(t.value);
            return;
        }
        const p = cur(); if (!p) return;
        if (t.dataset.ae) {
            const k = t.dataset.ae;
            if (k === 'mode') editState.mode = t.value === 'rewrite' ? 'rewrite' : 'patch';
            else if (k === 'includeStory') editState.includeStory = !!t.checked;
            else if (k === 'includeOwner') editState.includeOwner = !!t.checked;
            else if (k === 'runWith') editState.runWith = t.value;
            const optsDet = Array.from(host.querySelectorAll('details[data-dkey]')).find(el => el.dataset && el.dataset.dkey === `app-edit-opts:${p.id}`);
            if (optsDet) setAdvBadge(optsDet, (editState.includeStory ? 1 : 0) + (editState.includeOwner ? 1 : 0) + (editState.runWith ? 1 : 0));
            refreshEditEst(p);
            return;
        }
        if (t.dataset.aesec && APP_SECTIONS.includes(t.dataset.aesec)) {
            editState.sections[t.dataset.aesec] = !!t.checked;
            if (!APP_SECTIONS.some(k => editState.sections[k])) {
                editState.sections[t.dataset.aesec] = true;
                t.checked = true;
                toastr.info('Keep at least one section (HTML, CSS, or JS) in scope.', 'Phone Sim');
            }
            refreshEditEst(p);
            return;
        }
        if (t.dataset.aperm) {
            const cap = t.dataset.aperm;
            if (!BAD_KEYS.has(cap) && ['off', 'ask', 'allow'].includes(t.value)) {
                api.saveAppPermissions(p.id, { [cap]: t.value });
                if (cap === 'images') preview.reload();
                const fresh = cur() || p;
                refreshSlot('[data-app-perms-slot]', permissionsHtml(fresh, baseCodeOf(fresh), api, { openMap, idSuffix }));
            }
            return;
        }
        if (t.dataset.alim) {
            const k = t.dataset.alim;
            if (k === 'requireUserGesture') {
                api.saveAppLimits(p.id, { requireUserGesture: !!t.checked });
            } else if (k === 'allowedFlags') {
                const flags = String(t.value || '').split(',').map(x => x.trim()).filter(Boolean);
                api.saveAppLimits(p.id, { allowedFlags: flags });
            } else if (hasOwn(APP_LIMIT_BOUNDS, k)) {
                if (badNum(t)) { restoreLimit(t); return; }
                api.saveAppLimits(p.id, { [k]: Number(t.value) });
            } else return;
            const fresh = cur() || p;
            refreshSlot('[data-app-limits-slot]', limitsHtml(fresh, api, { openMap, simple: isSimple(), idSuffix }));
            return;
        }
        if (t.dataset.ap) {
            if (!AP_FIELDS.has(t.dataset.ap)) return;
            api.saveAppProfile(p.id, { [t.dataset.ap]: t.type === 'checkbox' ? t.checked : t.value });
            if (['disabled', 'label', 'icon', 'color'].includes(t.dataset.ap)) draw({ keepCode: true, keepData: true });
            return;
        }
        if (t.dataset.ainst) {
            if (BAD_KEYS.has(t.dataset.ainst) || !previewOwners(m).some(o => o.id === t.dataset.ainst)) return;
            api.setAppInstalled(p.id, t.dataset.ainst, t.checked); draw({ keepCode: true, keepData: true }); return;
        }
        if (t.dataset.alv) {
            const k = t.dataset.alv;
            const defs = p.kit ? kitLeverDefs(p.kit) : null;
            if (isBadKey(k) || !defs || !hasOwn(defs, k)) return;
            if (t.type === 'number' && badNum(t)) { restoreLever(t); return; }
            let nextVal = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
            let needRedraw = false;
            if (k === 'preset' && hasOwn(KIT_PRESET_MAP, p.kit)) {
                const [vals] = KIT_PRESET_MAP[p.kit];
                const low = String(nextVal || '').toLowerCase();
                if (!vals.includes(low)) { restoreLever(t); return; }
                nextVal = low;
                if (t.value !== low) t.value = low;
            } else if (p.kit === 'forum' && k === 'gateLabel') {
                const raw = String(nextVal ?? '');
                const trimmed = raw.trim();
                const wasRed = t.dataset.alvRedacted === '1';
                if (wasRed && (!trimmed || trimmed === REDACTED_LEVER)) { t.value = ''; return; }
                if (trimmed === REDACTED_LEVER) { restoreLever(t); return; }
                nextVal = raw.slice(0, 60);
                if (t.value !== nextVal) t.value = nextVal;
                const nowRed = !!(nextVal && m && hasTextSpoiler(m, nextVal, { includeSecretNames: true }));
                if (wasRed || nowRed) needRedraw = true;
            } else if (k === 'passphrase') {
                const trimmed = String(nextVal ?? '').trim().slice(0, 120);
                const prevSet = isPlain(p.levers) && String(p.levers.passphrase ?? '').trim().length > 0;
                t.value = '';
                if (!trimmed && prevSet) return;
                nextVal = trimmed;
                needRedraw = true;
            } else if (p.kit === 'game' && k === 'variant') {
                const low = String(nextVal || '').toLowerCase();
                if (!GAME_VARIANTS.includes(low)) { restoreLever(t); return; }
                nextVal = low;
                if (t.value !== low) t.value = low;
            } else if (p.kit === 'game' && k === 'difficulty') {
                const low = String(nextVal || '').toLowerCase();
                if (!GAME_DIFFICULTIES.includes(low)) { restoreLever(t); return; }
                nextVal = low;
                if (t.value !== low) t.value = low;
            } else if (p.kit === 'game' && k === 'seconds') {
                if (badNum(t)) { restoreLever(t); return; }
                nextVal = Math.max(5, Math.min(60, Math.round(Number(t.value))));
                t.value = String(nextVal);
            } else if (p.kit === 'tracker' && k === 'step') {
                nextVal = clampInt(t.value, 1, 100, 5);
                t.value = String(nextVal);
            } else if (p.kit === 'tracker' && k === 'sharedMeters') {
                nextVal = !!t.checked;
            } else if (p.kit === 'bookings' && k === 'maxParty') {
                nextVal = clampInt(t.value, 1, 50, 8);
                t.value = String(nextVal);
            } else if (p.kit === 'bookings' && k === 'defaultTime') {
                const tv = normalizeBookingTime(String(nextVal ?? ''));
                if (!tv) { restoreLever(t); return; }
                nextVal = tv;
                if (t.value !== tv) t.value = tv;
            } else if (p.kit === 'bookings' && k === 'currency') {
                nextVal = cleanBookingCurrency(nextVal);
                if (t.value !== nextVal) t.value = nextVal;
            } else if ((p.kit === 'wiki' || p.kit === 'tracker' || p.kit === 'bookings') && k === 'itemsPerFill') {
                nextVal = clampInt(t.value, 1, p.kit === 'wiki' ? 30 : 24, defs.itemsPerFill || 6);
                t.value = String(nextVal);
            }
            const lv = safeCopy(p.levers);
            lv[k] = nextVal;
            if (k === 'passphrase') {
                if (hasOwn(lv, 'passHash')) delete lv.passHash;
                if (hasOwn(lv, 'gated')) delete lv.gated;
            }
            api.saveAppProfile(p.id, { levers: lv });
            if (needRedraw) {
                draw({ keepCode: true, keepData: true });
                return;
            }
            const fresh = cur() || p;
            preview.updateApp(fresh);
            refreshEditEst(fresh);
        }
    };

    const onClick = async e => {
        if (!alive()) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;
        const jp = t.closest('[data-jump]');
        if (jp) {
            e.preventDefault(); e.stopPropagation();
            if (typeof ui.jump === 'function') ui.jump(jp.dataset.jump);
            else if (typeof api.openManager === 'function') api.openManager(null, parseJump(jp.dataset.jump));
            return;
        }
        if (t.closest('[data-theme-studio-host]') || t.closest('[data-optin-apps-host]')) return;
        const alvClr = t.closest('[data-alv-clear]');
        if (alvClr) {
            e.preventDefault(); e.stopPropagation();
            const k = alvClr.dataset.alvClear;
            const cp = cur();
            if (!cp || !cp.kit || isBadKey(k) || !hasOwn(KIT_LEVERS, cp.kit) || !hasOwn(KIT_LEVERS[cp.kit], k)) return;
            if (k !== 'passphrase' && !(cp.kit === 'forum' && k === 'gateLabel')) return;
            const lv = safeCopy(cp.levers);
            lv[k] = '';
            if (k === 'passphrase') {
                if (hasOwn(lv, 'passHash')) delete lv.passHash;
                if (hasOwn(lv, 'gated')) delete lv.gated;
            }
            api.saveAppProfile(cp.id, { levers: lv });
            draw({ keepCode: true, keepData: true });
            return;
        }
        const s1 = e.target.closest('[data-asel]');
        if (s1) {
            e.stopPropagation();
            if (s1.dataset.asel === ui.appSel) return;
            const leavingNew = ui.appSel === '__new';
            if (leavingNew) captureNewForm();
            const hadBp = leavingNew && bpDirty;
            if (!(await canLeave()) || !alive()) return;
            if (hadBp) newState.blueprint = null;
            preview.resetApp();
            resetAppLocalState();
            ui.appSel = s1.dataset.asel;
            draw();
            return;
        }
        const pvBtn = e.target.closest('[data-apv]');
        if (pvBtn) {
            e.stopPropagation();
            const act = pvBtn.dataset.apv;
            const p = cur();
            if (act === 'toggle') { preview.setCollapsed(!preview.isCollapsed()); draw({ keepCode: true, keepData: true }); return; }
            if (act === 'src') { preview.setSource(pvBtn.dataset.src, currentDraft().draft); return; }
            if (act === 'live') {
                if (pvBtn.disabled) return;
                pvBtn.disabled = true;
                try { await preview.toggleLive(); }
                finally { pvBtn.disabled = preview.isDryRun() && !preview.canTestLive(); }
                return;
            }
            if (act === 'reload') { preview.reload(); return; }
            if (act === 'reset') { preview.resetSandbox(); return; }
            if (act === 'clear') { preview.clearLog(); return; }
            if ((act === 'fix' || act === 'fix-latest') && p) {
                if (editBusy) return;
                const entry = act === 'fix-latest'
                    ? preview.getLatestError()
                    : preview.getErrorEntry(pvBtn.dataset.fixSrc, pvBtn.dataset.fixIdx, pvBtn.dataset.fixKey || '');
                if (!entry) return;
                const d = currentDraft().draft;
                const onDraft = !entry.fromPopout && preview.getSource() === 'draft' && !!d;
                const code = onDraft ? d : baseCodeOf(p);
                const errCtx = buildErrorContext(api, entry, code, m);
                const safeMsg = redactForAuthor(m, errCtx.message, { aboutId: entry.owner || '', includeSecretNames: true });
                await runEdit(p, {
                    mode: 'patch',
                    request: `Fix error: ${safeMsg.slice(0, 200)}`,
                    errorContext: errCtx,
                    sections: { html: true, css: true, js: true },
                    base: onDraft ? { html: String(d.html ?? ''), css: String(d.css ?? ''), js: String(d.js ?? '') } : null,
                    btn: pvBtn,
                });
            }
            return;
        }
        const b = e.target.closest('[data-aa]'); if (!b) return;
        e.stopPropagation();
        const a = b.dataset.aa;
        const p = cur();
        if (a === 'newform') {
            if (ui.appSel === '__new') return;
            if (!(await canLeave()) || !alive()) return;
            preview.resetApp();
            resetAppLocalState();
            if (newState.blueprint) markBlueprint(true);
            ui.appSel = '__new';
            draw();
            return;
        }
        if (a === 'app-ideas') {
            if (newBusy || b.disabled) return;
            const origSel = ui.appSel;
            captureNewForm();
            const about = hiddenMysteryIds(m, newState.installOn);
            b.disabled = true;
            try {
                const res = await openAiPropose(api, 'appIdeas', {
                    title: '✨ App ideas',
                    subtitle: 'Tick ideas to save as clickable starters for Create app.',
                    direction: newState.request.trim(),
                    installOn: newState.installOn.slice(),
                    aboutIds: about,
                });
                if (!alive()) return;
                if (res && (res.applied || res.undone)) {
                    if (typeof ui.refreshBadges === 'function') ui.refreshBadges();
                    if (ui.appSel === origSel) draw();
                }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { b.disabled = !!newBusy; }
            return;
        }
        if (a === 'use-idea') {
            const idx = Number(b.dataset.ideaI);
            const saved = Array.isArray(m && m.appIdeas) ? m.appIdeas.filter(isPlain) : [];
            const idea = Number.isInteger(idx) ? saved[idx] : null;
            if (!idea) return;
            captureNewForm();
            const about = hiddenMysteryIds(m, [idea.ownerId]);
            const sp = { aboutIds: about, includeSecretNames: true };
            let skipped = 0;
            const pickClean = raw => {
                const s = String(raw ?? '');
                if (!s) return '';
                if (hasTextSpoiler(m, s, sp)) { skipped++; return ''; }
                return s;
            };
            newState.request = pickClean(idea.request || idea.summary || '');
            if (idea.label) newState.label = pickClean(idea.label);
            if (idea.vibe) newState.vibe = pickClean(idea.vibe);
            newState.kit = KITS.some(([k]) => k === idea.kit) ? idea.kit : '';
            if (idea.ownerId && previewOwners(m).some(o => o.id === idea.ownerId)) newState.installOn = [idea.ownerId];
            if (skipped) safeToast('warning', `${skipped} spoiler-protected idea field${skipped === 1 ? ' was' : 's were'} left blank.`, api, { aboutIds: about });
            draw();
            return;
        }
        if (a === 'bp-propose') {
            if (newBusy || b.disabled) return;
            const origSel = ui.appSel;
            const myNewSeq = ++newSeq;
            captureNewForm();
            const ov = parseRunWith(newState.bpRunWith);
            const reqAbout = hiddenMysteryIds(m, newState.installOn);
            setNewBusy(true);
            let res = null;
            try {
                res = await openAiPropose(api, 'appBlueprint', {
                    title: '✨ App blueprint',
                    subtitle: 'Review and edit the proposed blueprint before loading it into Create app.',
                    direction: newState.request.trim(),
                    vibe: newState.vibe.trim(),
                    installOn: newState.installOn.slice(),
                    tierOverride: ov.tierOverride,
                    profileIdOverride: ov.profileIdOverride,
                    aboutIds: reqAbout,
                });
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: reqAbout });
                return;
            } finally { if (myNewSeq === newSeq) setNewBusy(false); }
            if (!alive()) return;
            if (res && (res.applied || res.undone) && typeof ui.refreshBadges === 'function') ui.refreshBadges();
            if (myNewSeq !== newSeq || !res || !res.applied) return;
            const draft = isPlain(m.appBlueprintDraft) ? m.appBlueprintDraft : null;
            const rawBp = (isPlain(res.result) && isPlain(res.result.blueprint))
                ? res.result.blueprint
                : (draft && isPlain(draft.blueprint) ? draft.blueprint : null);
            if (rawBp) {
                const about = hiddenMysteryIds(m, [
                    ...(Array.isArray(newState.installOn) ? newState.installOn : []),
                    ...(draft && Array.isArray(draft.installOn) ? draft.installOn : []),
                    draft && draft.ownerId,
                    rawBp.ownerId,
                ]);
                const sp = { aboutIds: about, includeSecretNames: true };
                const bp = Object.assign({}, rawBp);
                const rawIc = String(bp.icon ?? '').trim();
                bp.icon = (rawIc && !hasTextSpoiler(m, rawIc, sp)) ? (sliceGraphemes(rawIc, 1) || '✨') : '✨';
                let skipped = 0;
                if (!newState.label && bp.label) {
                    if (hasTextSpoiler(m, bp.label, sp)) skipped++;
                    else newState.label = String(bp.label);
                }
                if (!newState.vibe && bp.vibe) {
                    if (hasTextSpoiler(m, bp.vibe, sp)) skipped++;
                    else newState.vibe = String(bp.vibe);
                }
                for (const k of ['label', 'vibe', 'summary', 'designNotes']) {
                    if (bp[k] != null && hasTextSpoiler(m, bp[k], sp)) bp[k] = '';
                }
                for (const k of ['screens', 'features']) {
                    if (bp[k] != null) {
                        bp[k] = Array.isArray(bp[k]) ? bp[k].map(x => (hasTextSpoiler(m, x, sp) ? '' : String(x ?? ''))).filter(Boolean) : [];
                    }
                }
                if (bp.stateShape != null) {
                    let stStr = '';
                    try { stStr = typeof bp.stateShape === 'string' ? bp.stateShape : JSON.stringify(bp.stateShape); } catch (_e) { stStr = ''; bp.stateShape = {}; }
                    if (stStr && hasTextSpoiler(m, stStr, sp)) bp.stateShape = {};
                }
                newState.blueprint = bp;
                if (skipped) safeToast('warning', `${skipped} spoiler-protected blueprint field${skipped === 1 ? ' was' : 's were'} left blank.`, api, { aboutIds: about });
                if (ui.appSel === origSel) { markBlueprint(true); draw(); }
                else toastr.info('App blueprint is ready in Create app.', 'Phone Sim', { escapeHtml: true });
            }
            return;
        }
        if (a === 'app-activity' && p) {
            if (b.disabled) return;
            const origSel = ui.appSel;
            b.disabled = true;
            try {
                const res = await openAiPropose(api, 'appActivity', {
                    title: `✨ Suggest activity: ${safeText(m, p.label || p.id, { includeSecretNames: true })}`,
                    appId: p.id,
                });
                if (!alive()) return;
                if (res && (res.applied || res.undone)) {
                    if (typeof ui.refreshBadges === 'function') ui.refreshBadges();
                    if (ui.appSel === origSel) draw({ keepCode: true, keepData: true });
                }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api);
            } finally { b.disabled = false; }
            return;
        }
        if (a === 'wd-gen') {
            if (b.disabled) return;
            const origSel = ui.appSel;
            wdState.note = host.querySelector('[data-wd-note]')?.value ?? wdState.note;
            wdState.runWith = host.querySelector('[data-wd-runwith]')?.value ?? wdState.runWith;
            const ov = parseRunWith(wdState.runWith);
            b.disabled = true;
            try { await api.generateWorldDesign({ note: wdState.note.trim(), tierOverride: ov.tierOverride, profileIdOverride: ov.profileIdOverride }); }
            finally { b.disabled = false; }
            if (!alive()) return;
            preview.reload();
            if (ui.appSel === origSel) draw();
            else {
                const wdSub = host.querySelector('[data-asel="__design"] small');
                if (wdSub) wdSub.textContent = (m && isPlain(m.worldDesign)) ? (m.worldDesign.source || 'custom') : 'default tokens';
            }
            return;
        }
        if (a === 'wd-reset') {
            const origSel = ui.appSel;
            if (!(await confirmWithBtn(b, 'Reset this chat’s World Design Brief to the default tokens?')) || !alive() || ui.appSel !== origSel) return;
            api.saveWorldDesign(null);
            preview.reload();
            toastr.info('World Design Brief reset to default.', 'Phone Sim');
            draw();
            return;
        }
        if (a === 'blueprint') {
            if (newBusy) return;
            const origSel = ui.appSel;
            const myNewSeq = ++newSeq;
            captureNewForm();
            const ov = parseRunWith(newState.bpRunWith);
            setNewBusy(true);
            let res = null;
            try {
                res = await api.blueprintApp({
                    request: newState.request.trim(),
                    vibe: newState.vibe.trim(),
                    installOn: newState.installOn.slice(),
                    tierOverride: ov.tierOverride,
                    profileIdOverride: ov.profileIdOverride,
                });
            } finally { if (myNewSeq === newSeq) setNewBusy(false); }
            if (!alive() || myNewSeq !== newSeq || !res || res.aborted) return;
            if (res.ok && res.blueprint) {
                newState.blueprint = res.blueprint;
                if (ui.appSel === origSel) {
                    markBlueprint(true);
                    draw();
                } else {
                    toastr.info('App blueprint is ready in Create app.', 'Phone Sim');
                }
            }
            return;
        }
        if (a === 'bp-discard') {
            if (newBusy) return;
            captureNewForm();
            newState.blueprint = null;
            markBlueprint(false);
            draw();
            return;
        }
        if (a === 'create' || a === 'bp-build') {
            if (newBusy) return;
            const origSel = ui.appSel;
            const myNewSeq = ++newSeq;
            captureNewForm();
            const bp = a === 'bp-build' ? (newState.blueprint || null) : null;
            const ov = parseRunWith(newState.runWith);
            setNewBusy(true);
            let res = null;
            try {
                res = await api.createApp({
                    request: newState.request.trim(),
                    kit: newState.kit.trim(),
                    label: (bp && bp.label) ? bp.label : newState.label.trim(),
                    vibe: (bp && bp.vibe) ? bp.vibe : newState.vibe.trim(),
                    blueprint: bp,
                    installOn: newState.installOn.slice(),
                    tierOverride: ov.tierOverride,
                    profileIdOverride: ov.profileIdOverride,
                    withMeta: true,
                });
            } finally { if (myNewSeq === newSeq) setNewBusy(false); }
            if (!alive()) return;
            const key = typeof res === 'string' ? res : (res && res.ok ? res.id : null);
            if (key) {
                newState = freshNewState();
                markBlueprint(false);
                if (ui.appSel === origSel || (await canLeave())) {
                    if (!alive()) return;
                    preview.resetApp();
                    resetAppLocalState();
                    ui.appSel = key;
                    draw();
                } else if (alive()) {
                    if (ui.appSel === '__new') captureNewForm();
                    draw({ keepCode: true, keepData: true });
                }
            }
            return;
        }
        if (!p) return;
        if (a === 'openphone') {
            if (p.disabled) { toastr.info('This app is disabled. Enable it first to open it.', 'Phone Sim'); return; }
            const installed = installedOwners(p, previewOwners(m));
            if (!installed.length) { toastr.info('Install this app on a phone first.', 'Phone Sim'); return; }
            const curPov = api.state && api.state.pop ? api.state.pop.pov : '';
            const opts = { screen: p.id };
            if (!curPov || !installed.includes(curPov)) opts.pov = installed[0];
            api.openPopout(opts);
            return;
        }
        if (a === 'fill') {
            if (b.disabled || !isAppFillable(p, api)) return;
            const targetId = p.id;
            if (dataDirty && !(await confirmWithBtn(b, 'You have unsaved app data changes. Discard them and fill content?', { okButton: 'Discard & fill', cancelButton: 'Cancel' }))) return;
            if (!alive() || ui.appSel !== targetId || !isAppFillable(cur(), api)) return;
            b.disabled = true;
            try { await api.fillApp(targetId, (host.querySelector('[data-afill]')?.value || '').trim()); }
            finally { b.disabled = false; }
            if (!alive()) return;
            if (ui.appSel === targetId) { markData(false); draw({ keepCode: true }); }
            return;
        }
        if (a === 'clear-errctx') {
            editState.errorContext = null;
            const chip = host.querySelector('[data-ae-errchip]');
            if (chip && typeof chip.remove === 'function') chip.remove();
            refreshEditEst(p);
            return;
        }
        if (a === 'aiedit') { await runEdit(p, { btn: b }); return; }
        if (a === 'edit-retry') { await runEdit(p, { mode: 'patch', skipDraftConfirm: true, btn: b }); return; }
        if (a === 'edit-rewrite') { await runEdit(p, { mode: 'rewrite', skipDraftConfirm: true, btn: b }); return; }
        if (a === 'draft-apply') {
            if (editBusy) return;
            const draft = editState.result && editState.result.ok ? editState.result.draft : null;
            if (!draft) return;
            if (draft.appId && String(draft.appId) !== p.id) return;
            if (codeDirty) {
                const ok = await confirmWithBtn(b, 'You have unsaved manual code changes. Applying this AI draft will replace them.', { okButton: 'Apply draft', cancelButton: 'Cancel' });
                if (!ok || !alive() || ui.appSel !== p.id || !(editState.result && editState.result.ok && editState.result.draft === draft)) return;
            }
            const safeLabel = redactForAuthor(m, draft.label || editState.request || 'AI edit', { includeSecretNames: true });
            const res = api.applyAppDraft(p.id, draft, { label: safeLabel, mode: draft.mode || editState.mode });
            if (!res || !res.ok) {
                toastr.error((res && res.error) || 'Could not apply draft.', 'Phone Sim', { escapeHtml: true });
                if (res && (res.validation || res.warnings)) {
                    editState.result = Object.assign({}, editState.result, { validation: res.validation, warnings: res.warnings });
                    draw({ keepCode: true, keepData: true });
                }
                return;
            }
            const wasRewrite = (draft.mode || editState.mode) === 'rewrite';
            if (wasRewrite) editState.mode = 'patch';
            editState.result = null;
            editState.errorContext = null;
            unsavedCodeDraft = null;
            codeFeedback = null;
            markDraft(false);
            markCode(false);
            if (res.unchanged) {
                toastr.info(`No changes to apply to ${p.label} (already matches saved code).`, 'Phone Sim', { escapeHtml: true });
            } else {
                const sum = (res.diff && res.diff.summary) ? ` (${res.diff.summary})` : '';
                toastr.success(`Applied edit to ${p.label}${sum}.`, 'Phone Sim', { escapeHtml: true });
            }
            draw({ keepData: true, forcePreviewSource: 'saved' });
            return;
        }
        if (a === 'draft-discard') {
            editState.result = null;
            markDraft(false);
            draw({ keepCode: true, keepData: true, forcePreviewSource: unsavedCodeDraft ? 'draft' : 'saved' });
            return;
        }
        if (a === 'draft-toggle-preview') {
            const aiDraft = editState.result && editState.result.ok ? editState.result.draft : null;
            if (!aiDraft) return;
            if (unsavedCodeDraft || preview.isCollapsed()) {
                unsavedCodeDraft = null;
                if (preview.isCollapsed()) preview.setCollapsed(false);
                draw({ keepCode: true, keepData: true, forcePreviewSource: 'draft' });
                return;
            }
            const next = preview.getSource() === 'draft' ? 'saved' : 'draft';
            preview.setSource(next, aiDraft);
            return;
        }
        if (a === 'previewcode') {
            const g = k => host.querySelector(`[data-acode="${k}"]`)?.value ?? '';
            const code = { html: g('html'), css: g('css'), js: g('js') };
            if (p.kit && !p.html && !p.js && !code.html.trim() && !code.js.trim()) {
                unsavedCodeDraft = null;
                if (preview.isCollapsed()) preview.setCollapsed(false);
                toastr.info('Showing the built-in kit template. Paste custom HTML or JS to override it.', 'Phone Sim');
                draw({ keepCode: true, keepData: true, forcePreviewSource: 'saved' });
                return;
            }
            const valFn = (api.APP_PATCH && typeof api.APP_PATCH.validateAppCode === 'function') ? api.APP_PATCH.validateAppCode : validateAppCode;
            const scanFn = (api.APP_PATCH && typeof api.APP_PATCH.scanAppWarnings === 'function') ? api.APP_PATCH.scanAppWarnings : scanAppWarnings;
            const val = valFn(code);
            if (val && Array.isArray(val.breakouts) && val.breakouts.length) {
                codeFeedback = { error: `Blocked breakout sequence: ${val.breakouts[0].message}`, validation: val, warnings: scanFn(code) };
                toastr.error(codeFeedback.error, 'Phone Sim', { escapeHtml: true });
                draw({ keepCode: true, keepData: true });
                return;
            }
            unsavedCodeDraft = code;
            if (preview.isCollapsed()) preview.setCollapsed(false);
            draw({ keepCode: true, keepData: true, forcePreviewSource: 'draft' });
            return;
        }
        if (a === 'savecode') {
            if (b.disabled) return;
            const g = k => host.querySelector(`[data-acode="${k}"]`)?.value ?? '';
            const code = { html: g('html'), css: g('css'), js: g('js') };
            let res = api.saveAppCode(p.id, code);
            let cancelled = false;
            if (!res || !res.ok) {
                const hasBreakout = !!(res && res.validation && Array.isArray(res.validation.breakouts) && res.validation.breakouts.length);
                if (!hasBreakout && res && res.validation && !res.validation.ok) {
                    const ok = await confirmWithBtn(
                        b,
                        `<h3>Save code with validation errors?</h3>${validationErrorsHtml(res.validation)}<p><small>No breakout sequences were found, but the app may fail to render or run.</small></p>`,
                        { okButton: 'Save anyway', cancelButton: 'Keep editing' },
                    );
                    if (!alive() || ui.appSel !== p.id) return;
                    if (ok) res = api.saveAppCode(p.id, code, { allowInvalid: true });
                    else cancelled = true;
                }
            }
            if (!res || !res.ok) {
                codeFeedback = { error: cancelled ? '' : ((res && res.error) || 'Could not save code.'), validation: res && res.validation, warnings: res && res.warnings };
                if (!cancelled) toastr.error(codeFeedback.error, 'Phone Sim', { escapeHtml: true });
                draw({ keepCode: true, keepData: true });
                return;
            }
            codeFeedback = { error: '', validation: res.validation, warnings: res.warnings || [] };
            unsavedCodeDraft = null;
            markCode(false);
            if (res.unchanged) toastr.info('No code changes to save.', 'Phone Sim');
            else toastr.success('Saved on every phone that has it.', 'Phone Sim');
            draw({ keepData: true, forcePreviewSource: 'saved' });
            return;
        }
        if (a === 'savedata') {
            try {
                const parsed = validateKitData(p.kit, JSON.parse(host.querySelector('[data-adata]').value));
                api.saveAppProfile(p.id, { data: parsed });
                markData(false); toastr.success('Data saved.', 'Phone Sim'); draw({ keepCode: true });
            } catch (err) { toastr.error('That JSON has an error: ' + err.message, 'Phone Sim', { escapeHtml: true }); }
            return;
        }
        if (a === 'revert') {
            const revId = String(b.dataset.rev || '');
            if (!revId) return;
            const extras = [];
            if (codeDirty) extras.push('unsaved code edits');
            if (draftDirty || (editState.result && editState.result.ok && editState.result.draft)) extras.push('your unapplied AI draft');
            const warnExtra = extras.length ? ` This will also discard ${extras.join(' and ')}.` : '';
            if (!(await confirmWithBtn(b, `Revert this app to the selected revision? A backup snapshot of the current code is saved first.${esc(warnExtra)}`, { okButton: 'Revert', cancelButton: 'Cancel' })) || !alive() || ui.appSel !== p.id) return;
            const res = api.revertAppRevision(p.id, revId);
            if (!res || !res.ok) {
                toastr.error((res && res.error) || 'Could not revert revision.', 'Phone Sim', { escapeHtml: true });
                return;
            }
            if (res.unchanged) {
                toastr.info('Already matches that revision.', 'Phone Sim');
                return;
            }
            editState.result = null;
            unsavedCodeDraft = null;
            codeFeedback = null;
            markCode(false);
            markDraft(false);
            toastr.success('Reverted app to selected revision.', 'Phone Sim');
            draw({ keepData: true, forcePreviewSource: 'saved' });
            return;
        }
        if (a === 'limits-reset') {
            const patch = { requireUserGesture: null, allowedFlags: null };
            for (const k of Object.keys(APP_LIMIT_BOUNDS)) patch[k] = null;
            api.saveAppLimits(p.id, patch);
            const fresh = cur() || p;
            refreshSlot('[data-app-limits-slot]', limitsHtml(fresh, api, { openMap, simple: isSimple(), idSuffix }));
            toastr.info('App limits reset to global defaults.', 'Phone Sim');
            return;
        }
        if (a === 'sub-toggle') {
            const subId = String(b.dataset.subid || '');
            const nextOn = b.dataset.on === '1';
            if (!subId) return;
            if (!nextOn && typeof api.unsubscribeApp === 'function') api.unsubscribeApp(subId, { pause: true });
            else if (typeof api.setAutomationOn === 'function') api.setAutomationOn(`cadence|${subId}`, nextOn);
            if (api.redrawBudget) { try { api.redrawBudget(); } catch (_e) { /* */ } }
            refreshSubsAndAct(p);
            return;
        }
        if (a === 'sub-unsub') {
            const subId = String(b.dataset.subid || '');
            if (!subId) return;
            if (!(await confirmWithBtn(b, 'Unsubscribe and remove this newsletter? (Undoable in the App Activity Log.)', { okButton: 'Unsubscribe', cancelButton: 'Cancel' })) || !alive()) return;
            api.unsubscribeApp(subId);
            if (api.redrawBudget) { try { api.redrawBudget(); } catch (_e) { /* */ } }
            if (ui.appSel === p.id) refreshSubsAndAct(p);
            return;
        }
        if (a === 'act-undo') {
            const actId = String(b.dataset.actid || '');
            if (!actId) return;
            const res = api.undoAppActivity(actId);
            if (res && res.ok) {
                toastr.success('Action undone.', 'Phone Sim');
                if (api.redrawBudget) { try { api.redrawBudget(); } catch (_e) { /* */ } }
                if (typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (_e) { /* */ } }
                refreshSubsAndAct(p);
            } else {
                toastr.warning((res && res.error) || 'Could not undo that action.', 'Phone Sim', { escapeHtml: true });
            }
            return;
        }
        if (a === 'export') {
            const includeData = !!host.querySelector('[data-aexp-data]')?.checked;
            const pkg = api.exportApp(p.id, { includeData });
            if (!pkg) { toastr.warning('This app cannot be exported.', 'Phone Sim'); return; }
            const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const doc = host.ownerDocument || document;
            const link = doc.createElement('a');
            link.href = url;
            link.download = `phonesim-app-${slug(p.id.replace(/^x-/, '')) || 'app'}.json`;
            if (typeof link.click === 'function') link.click();
            const tm = setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) { /* */ } }, 2000);
            if (tm && typeof tm.unref === 'function') tm.unref();
            toastr.success(`Exported ${p.label}.`, 'Phone Sim', { escapeHtml: true });
            return;
        }
        if (a === 'delete') {
            const chk = host.querySelector('[data-adel-owned]');
            const removeOwned = chk ? !!chk.checked : true;
            const cnt = ownedCounts(m, p.id);
            const ownedNote = removeOwned
                ? ` Owned subscriptions (${cnt.subs}) and automations (${cnt.removableAutos}) will also be removed${cnt.keptAutos ? ` (${cnt.keptAutos} user-edited or already-run kept; already-run unedited events are disabled)` : ''}, along with revision history.`
                : ` Owned subscriptions (${cnt.subs}) and automations (${cnt.autos}) will be kept (paused/disabled), and revision history will be removed.`;
            if (!(await confirmWithBtn(b, `Delete ${esc(p.label)} from every phone in this chat?${esc(ownedNote)}`, { okButton: 'Delete app', cancelButton: 'Cancel' })) || !alive() || ui.appSel !== p.id) return;
            preview.resetApp();
            api.deleteApp(p.id, { removeOwned });
            resetAppLocalState();
            if (lastAppId === p.id) lastAppId = '';
            ui.appSel = null;
            if (api.redrawBudget) { try { api.redrawBudget(); } catch (_e) { /* */ } }
            draw();
        }
    };

    host.addEventListener('input', onInput);
    host.addEventListener('focusout', onFocusOut);
    host.addEventListener('change', onChange);
    host.addEventListener('click', onClick);

    const cleanup = () => {
        if (disposed) { preview.destroy(); destroyTheme(); destroyOptIn(); return; }
        disposed = true;
        editSeq++;
        newSeq++;
        preview.destroy();
        destroyTheme();
        destroyOptIn();
        clearAllDirty();
        if (ui.refreshAppsRouting === refreshRouting) ui.refreshAppsRouting = null;
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('input', onInput);
            host.removeEventListener('focusout', onFocusOut);
            host.removeEventListener('change', onChange);
            host.removeEventListener('click', onClick);
        }
        if (_hostCleanups.get(host) === cleanup) _hostCleanups.delete(host);
    };
    _hostCleanups.set(host, cleanup);
    if (typeof ui.setCleanup === 'function') ui.setCleanup(cleanup);
    ui.destroyApps = cleanup;
    ui.refreshAppsRouting = refreshRouting;

    draw();
    return { destroy: cleanup, refreshRouting };
}
