// Multi-Book / Series Carry-Forward export, spoiler-safe inspect, and async
// import panel and modal ("Start next book / carry forward").
import { esc } from './engine.js';
import { hasOwn, isPlain, isSafeKey, containsArcPremise } from './phone-interactions.js';
import { isMeaningfulMemory } from './asset-manifest.js';
import { parseIso } from './weather.js';
import {
    SERIES_SCHEMA, MAX_SERIES_SNAPSHOT_BYTES, DEFAULT_CARRY_SECTIONS, CARRY_SECTION_KEYS,
} from './series-carry.js';
import { tip, bindTooltips, captureUiState, restoreUiState } from './ui-helpers.js';
import { confirmDialog, containsPathSpoiler, hostAliveGuard } from './ui-studio.js';
import { readMem, readSettings, safeProseText, safeErrorText, safeToast } from './ui-propose.js';

export const SERIES_MAX_BYTES = MAX_SERIES_SNAPSHOT_BYTES;
const MAX_STORY_DAY = 1_000_000;
const DKEY_MAX = 200;
const SELECT_KEY_RE = /^idx:\d+$/;
const REDACTED_TEXT = '[Hidden — spoiler-safe mystery]';
const _encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
let _modalSeq = 0;
const _hostCleanups = new WeakMap();

const SECTION_META = Object.assign(Object.create(null), {
    cast: ['Cast & UIDs', 'Characters, permanent UIDs, groups, networks, and renamed/merged IDs'],
    world: ['World & clock', 'World sheet, world design, weather defaults, and story clock'],
    themes: ['Themes & device', 'Card/chat/phone themes, app skins, home layouts, opt-in apps, and device state'],
    relationships: ['Relationships', 'Relationship web, network ties (netRel), threads, locked threads, and story flags'],
    knowledge: ['Knowledge & lore', 'Knowledge ledger, beliefs, minds, author notes, memory log, and lore map'],
    arcs: ['Arcs, clues & lines', 'Plot arcs, pinned clues, hotlines, and burner lines'],
    apps: ['Apps & automations', 'Custom/kit apps, app flags, cadences, events, and rules (excludes app ideas, blueprint drafts, and schedules)'],
    media: ['Library media', 'Validated references to shared PhoneSim_library files only (not copied or reverted by Undo; chat-scoped images stay behind)'],
    extras: ['Extras & inventory', 'Inventory, opt-in app data (wallet, maps, memos, music, clock), and contacts'],
});

const COUNT_LABELS = Object.assign(Object.create(null), {
    cast: 'Cast',
    mysteries: 'Mysteries',
    world: 'World',
    themes: 'Themes',
    extras: 'Extras',
    groups: 'Groups',
    networks: 'Networks',
    threads: 'Threads',
    lockedThreads: 'Locked threads',
    flags: 'Flags',
    minds: 'Minds',
    knows: 'Knows entries',
    notes: 'Author notes',
    memoryLog: 'Memory log',
    loreMap: 'Lore map',
    arcs: 'Plot arcs',
    clues: 'Clues',
    hotlines: 'Hotlines',
    burners: 'Burners',
    appProfiles: 'App profiles',
    phoneApps: 'Phone apps',
    appCadence: 'App cadences',
    appFlags: 'App flags',
    events: 'Events',
    rules: 'Rules',
    media: 'Library media',
    phoneThemes: 'Phone themes',
    homeLayouts: 'Home layouts',
    deviceState: 'Device states',
    inventory: 'Inventories',
    extraApps: 'Opt-in app owners',
    contacts: 'Contact books',
});

const CONFLICT_LABELS = Object.assign(Object.create(null), {
    castIds: 'Cast IDs',
    castUids: 'Cast UIDs',
    groupNames: 'Groups',
    networkIds: 'Networks',
    arcIds: 'Plot arcs',
    hotlineIds: 'Hotlines',
    burnerIds: 'Burners',
    appIds: 'Apps',
    eventIds: 'Events',
    ruleIds: 'Rules',
});

const EXPORT_OPT_SPECS = Object.freeze([
    ['includePending', 'Include pending cast', false, 'Carry unaccepted characters still waiting in the Review Inbox.'],
    ['includeResolvedArcs', 'Include resolved plot arcs', false, 'Off carries only active/unresolved arcs and their clues.'],
    ['includePasscodes', 'Include device passcodes', false, 'Off strips lock-screen passcodes (story props). Forum passphrases are always stripped and gated.'],
    ['includeVoiceMemoPins', 'Include voice memo PINs', false, 'Off strips memo PINs; locked voice memos remain locked (hasPin = false) until a new PIN is set.'],
    ['keepLedger', 'Keep wallet ledger history', false, 'Carry full transaction history alongside balances and passes.'],
    ['keepAppRuntime', 'Keep kit runtime rows', false, 'Carry shop orders, bookings, and game high scores instead of starting fresh.'],
    ['resetClock', 'Reset story clock on export', false, 'Resets day to 1 and clears time and date in the exported snapshot.'],
    ['includeFlags', 'Include story flags', true, 'Carry active story flags under Relationships.'],
    ['includeAuthorNotes', 'Include author notes', true, 'Carry chat-level author notes under Knowledge.'],
    ['includeMemoryLog', 'Include memory log', true, 'Carry the written character-memory log under Knowledge.'],
    ['includeEvents', 'Include unspent events', true, 'Carry recurring and unfired events (spent one-shot events are dropped).'],
    ['includeRules', 'Include unspent rules', true, 'Carry active and recurring IF/THEN rules (spent once-rules are dropped).'],
    ['resetHotlineDialed', 'Reset hotline dialed state', true, 'Clears hotline dialed counts and last-dialed state in the exported snapshot.'],
]);

const EXP_OPT_KEYS = new Set(EXPORT_OPT_SPECS.map(([k]) => k));
const IMP_BOOL_KEYS = new Set([
    'overwriteMatches', 'resetClock', 'trustPermissions',
    'includePasscodes', 'includeVoiceMemoPins',
    'applyCardTheme', 'forceCardTheme', 'applyCardOptInApps',
    'keepLedger', 'keepAppRuntime', 'resetHotlineDialed',
]);

const scalarStr = (v, fallback = '') => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return fallback;
};
const scalarNum = (v, fallback = null) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
    if (typeof v === 'string') {
        const t = v.trim();
        if (!t) return fallback;
        const n = Number(t);
        return Number.isFinite(n) ? n : fallback;
    }
    return fallback;
};
const chatIdOf = m => (m && typeof m.chatId === 'string') ? m.chatId : '';
const errMsg = (err, fallback) => {
    if (err && typeof err === 'object') {
        const msg = scalarStr(err.message);
        if (msg) return msg;
    }
    return scalarStr(err) || fallback;
};
const normalizeJsonText = raw => scalarStr(raw).replace(/\r\n?/g, '\n');

const cleanSuffix = ui => scalarStr(ui && ui.idSuffix).replace(/[^a-zA-Z0-9_-]/g, '');
const opt = (v, cur, label) => {
    const sv = scalarStr(v);
    return `<option value="${esc(sv)}" ${scalarStr(cur) === sv ? 'selected' : ''}>${esc(scalarStr(label))}</option>`;
};

const srFld = (id, caption, control, extras = '', { cls = '', after = '' } = {}) => {
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}${after}</div>`;
};
const srChk = (input, caption, extras = '', { cls = '' } = {}) =>
    `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label">${input} ${caption}</label>${extras ? ' ' + extras : ''}</div>`;

function byteLengthOf(str) {
    const s = scalarStr(str);
    if (!s) return 0;
    if (s.length > SERIES_MAX_BYTES) return s.length;
    if (_encoder) {
        try { return _encoder.encode(s).byteLength; } catch (_e) { /* fallback */ }
    }
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
        const cp = s.codePointAt(i);
        if (cp <= 0x7f) bytes += 1;
        else if (cp <= 0x7ff) bytes += 2;
        else if (cp <= 0xffff) bytes += 3;
        else { bytes += 4; i++; }
    }
    return bytes;
}

function fmtBytes(n) {
    const b = Math.max(0, scalarNum(n, 0));
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${b} B`;
}

function fmtDateUtc(ms) {
    const n = scalarNum(ms, null);
    if (n === null || n <= 0) return '';
    try { return new Date(n).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'; }
    catch (_e) { return ''; }
}

function safeFileSlug(raw) {
    const s = scalarStr(raw).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    return s || 'snapshot';
}

function hasSpoiler(m, text) {
    const raw = scalarStr(text);
    if (!raw || !m) return false;
    try {
        return !!(containsPathSpoiler(m, raw, { includeSecretNames: true }) || containsArcPremise(m, raw));
    } catch (_e) {
        return true;
    }
}

function displayText(m, text, s) {
    const raw = scalarStr(text);
    if (!raw) return '';
    if (hasSpoiler(m, raw)) return REDACTED_TEXT;
    try {
        const out = safeProseText(m, raw, s);
        return hasSpoiler(m, out) ? REDACTED_TEXT : out;
    } catch (_e) {
        return REDACTED_TEXT;
    }
}

function errorText(m, text, s, fallback = '') {
    const raw = scalarStr(text) || fallback;
    if (!raw) return '';
    if (hasSpoiler(m, raw)) return REDACTED_TEXT;
    try {
        const out = safeErrorText(m, raw, s);
        return hasSpoiler(m, out) ? REDACTED_TEXT : out;
    } catch (_e) {
        return fallback || 'Operation failed.';
    }
}

function emitToast(level, msg, api) {
    const text = scalarStr(msg);
    if (!text) return;
    try { safeToast(level, text, api); } catch (_e) { /* ignore malformed memory */ }
}

function safeToastErr(err, fallback, api) {
    const clean = errorText(readMem(api), err, readSettings(api), fallback);
    if (clean) emitToast('error', clean, api);
    return clean;
}

function msgHtml(attr, msg) {
    if (!msg || !msg.text) return `<div class="phx-wt-msg" ${attr} role="status" aria-live="polite" hidden></div>`;
    const isErr = msg.tone === 'error';
    const tone = isErr ? 'is-error' : msg.tone === 'warn' ? 'is-warn' : 'is-ok';
    return `<div class="phx-wt-msg ${tone}" ${attr} role="${isErr ? 'alert' : 'status'}" aria-live="${isErr ? 'assertive' : 'polite'}">${esc(msg.text)}</div>`;
}

function isOpenInMap(openMap, key, fallback = false) {
    if (!key || !openMap) return !!fallback;
    if (openMap instanceof Map) return openMap.has(key) ? !!openMap.get(key) : !!fallback;
    if (typeof openMap === 'object' && isSafeKey(key, DKEY_MAX) && hasOwn(openMap, key)) return !!openMap[key];
    return !!fallback;
}

function createTokenizer(prefix) {
    const toTok = new Map();
    const toRaw = new Map();
    let seq = 0;
    return {
        tok(raw) {
            const s = scalarStr(raw);
            if (!s) return '';
            if (toTok.has(s)) return toTok.get(s);
            const t = `${prefix}${seq++}`;
            toTok.set(s, t);
            toRaw.set(t, s);
            return t;
        },
        untok(tok) {
            const s = scalarStr(tok);
            if (!s) return '';
            return toRaw.has(s) ? toRaw.get(s) : null;
        },
        clear() {
            toTok.clear();
            toRaw.clear();
        },
    };
}

function validSelectKeys(items) {
    if (!Array.isArray(items)) return [];
    const out = [];
    for (const it of items) {
        if (isPlain(it) && typeof it.selectKey === 'string' && SELECT_KEY_RE.test(it.selectKey)) {
            out.push(it.selectKey);
        }
    }
    return out;
}

function hasLiveExistingData(m) {
    if (!isPlain(m)) return false;
    try {
        const view = Object.assign({}, m, { turn: scalarNum(m.turn, 0) });
        return !!isMeaningfulMemory(view);
    } catch (_e) {
        return true;
    }
}

function defaultSections() {
    const out = Object.create(null);
    for (const k of CARRY_SECTION_KEYS) out[k] = DEFAULT_CARRY_SECTIONS[k] !== false;
    return out;
}

function defaultExportOpts() {
    const out = Object.create(null);
    for (const [k, , def] of EXPORT_OPT_SPECS) out[k] = def;
    return out;
}

function readLibraryMedia(api) {
    if (!api || typeof api.getLibraryMediaItems !== 'function') return [];
    let list;
    try { list = api.getLibraryMediaItems(); } catch (_e) { return []; }
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const it of list) {
        try {
            if (!isPlain(it)) continue;
            if (it.hidden || it.hideFromMe || it.userHidden || it.deleted || it.purged || it.locked || it.revealState === 'locked') continue;
            // Use concrete key/assetId/id (not filtered-array index) because export scans full state.media.items.
            const ref = [it.key, it.assetId, it.id].find(v => typeof v === 'string' && v.trim());
            if (!ref) continue;
            const clean = ref.trim();
            const low = clean.toLowerCase();
            if (seen.has(low)) continue;
            seen.add(low);
            out.push({
                ref: clean,
                label: scalarStr(it.desc) || scalarStr(it.id) || scalarStr(it.assetId) || 'Library image',
                kind: scalarStr(it.kind) || 'photo',
                share: scalarStr(it.share) || 'private',
            });
        } catch (_e) { /* skip malformed item */ }
    }
    return out;
}

function summarizeRecord(obj, m, s) {
    if (!isPlain(obj)) return [];
    const out = [];
    for (const [k, v] of Object.entries(obj)) {
        if (!isSafeKey(k)) continue;
        const lbl = hasOwn(COUNT_LABELS, k) ? COUNT_LABELS[k] : (displayText(m, k, s) || 'Item');
        if (typeof v === 'number' && Number.isFinite(v)) {
            if (v > 0) out.push(`${lbl}: ${v}`);
        } else if (typeof v === 'boolean') {
            if (v) out.push(lbl);
        } else if (Array.isArray(v) && v.length) {
            out.push(`${lbl}: ${v.length}`);
        } else if (typeof v === 'string' && v.trim()) {
            out.push(`${lbl}: ${displayText(m, v, s)}`);
        }
    }
    return out;
}

/**
 * Mount the Series Carry-Forward export/inspect/import panel.
 * Returns `{ refresh, destroy, isBusy, isDirty, getResult }`.
 */
export function renderSeriesPanel(host, api, ui = {}, {
    initialTab = '',
    onImported = null,
    onExported = null,
} = {}) {
    if (!host) return { refresh() {}, destroy() {}, isBusy: () => false, isDirty: () => false, getResult: () => null };
    const prev = _hostCleanups.get(host);
    if (typeof prev === 'function') prev();

    const sfx = cleanSuffix(ui);
    const pfx = `phx-sr${sfx}`;
    const openMap = (ui && ui.openMap) || new Map();
    const isHostAlive = hostAliveGuard(host, ui);
    const initMem = readMem(api);
    const initChatId = chatIdOf(initMem);
    let curEpoch = api && api.state ? api.state.chatEpoch : 0;
    let destroyed = false;
    let impBusy = false;
    let expBusy = false;
    let fileReadSeq = 0;
    let importedAny = false;
    let exportedAny = false;
    let lastResult = null;
    const pendingUrls = new Map();

    const canAct = () => {
        if (destroyed || !isHostAlive()) return false;
        const m = readMem(api);
        const ep = api && api.state ? api.state.chatEpoch : 0;
        if (m !== initMem || ep !== curEpoch) return false;
        if (initMem && chatIdOf(initMem) !== initChatId) return false;
        return true;
    };

    const expMediaTok = createTokenizer('__sre_');
    const impMediaTok = createTokenizer('__sri_');

    const startTab = (initialTab === 'import' || initialTab === 'export')
        ? initialTab
        : (initMem ? 'export' : 'import');

    const st = {
        tab: startTab,
        exp: {
            bookTitle: '',
            nextBookTitle: '',
            notes: '',
            sections: defaultSections(),
            opts: defaultExportOpts(),
            selectedMedia: null, // Set<string> once touched, else all
            mediaTouched: false,
            msg: null,
            summary: null,
        },
        imp: {
            raw: '',
            inspectedRaw: '',
            fromFile: false,
            fileName: '',
            fileBytes: 0,
            inspected: null,
            sections: defaultSections(),
            selectedMedia: new Set(), // exact mediaItems[*].selectKey ('idx:<n>')
            mediaTouched: false,
            mode: 'merge',
            overwriteMatches: false,
            resetClock: false,
            startDate: '',
            startDay: '',
            trustPermissions: false,
            includePasscodes: false,
            includeVoiceMemoPins: false,
            passcodesTouched: false,
            memoPinsTouched: false,
            applyCardTheme: true,
            forceCardTheme: false,
            applyCardOptInApps: true,
            keepLedger: true,
            keepAppRuntime: true,
            resetHotlineDialed: false,
            msg: null,
            result: null,
        },
    };

    const revokeAllUrls = () => {
        for (const [url, timer] of pendingUrls.entries()) {
            clearTimeout(timer);
            try { if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url); } catch (_e) { /* ignore */ }
        }
        pendingUrls.clear();
    };

    const readInputs = () => {
        if (typeof host.querySelectorAll !== 'function') return;
        for (const el of host.querySelectorAll('[data-sr-ef]')) {
            const k = el.dataset && el.dataset.srEf;
            if (k === 'bookTitle' || k === 'nextBookTitle' || k === 'notes') st.exp[k] = scalarStr(el.value);
        }
        const jsonEl = typeof host.querySelector === 'function' ? host.querySelector('[data-sr-json]') : null;
        if (jsonEl) {
            const val = normalizeJsonText(jsonEl.value);
            if (!st.imp.fromFile) {
                st.imp.raw = val;
            } else if (val !== '') {
                st.imp.fromFile = false;
                st.imp.fileName = '';
                st.imp.fileBytes = 0;
                st.imp.raw = val;
            }
        }
        for (const el of host.querySelectorAll('[data-sr-if]')) {
            const k = el.dataset && el.dataset.srIf;
            if (k === 'startDate' || k === 'startDay') st.imp[k] = scalarStr(el.value);
        }
    };

    const renderExportTab = (m, s) => {
        const hasChat = !!m;
        const dis = (!hasChat || expBusy || impBusy) ? ' disabled' : '';
        const e = st.exp;
        const libItems = hasChat ? readLibraryMedia(api) : [];
        const selSet = e.mediaTouched && e.selectedMedia instanceof Set
            ? e.selectedMedia
            : new Set(libItems.map(x => x.ref));
        const optsDkey = `sr-exp-opts${sfx}`;
        const mediaDkey = `sr-exp-media${sfx}`;

        const secHtml = CARRY_SECTION_KEYS.map(k => {
            const [lbl, desc] = SECTION_META[k] || [k, ''];
            return srChk(
                `<input type="checkbox" data-sr-esec="${esc(k)}" ${e.sections[k] ? 'checked' : ''}${dis}>`,
                `<b>${esc(lbl)}</b>`,
                desc ? tip(desc) : '',
            );
        }).join('');

        const optsHtml = EXPORT_OPT_SPECS.map(([k, lbl, , hint]) => srChk(
            `<input type="checkbox" data-sr-eopt="${esc(k)}" ${e.opts[k] ? 'checked' : ''}${dis}>`,
            esc(lbl),
            hint ? tip(hint) : '',
        )).join('');

        const expSelCount = libItems.filter(x => selSet.has(x.ref)).length;
        const expMediaSummary = !hasChat
            ? 'open a chat'
            : (e.mediaTouched ? `${expSelCount}/${libItems.length} visible selected` : `all eligible · ${libItems.length} visible`);
        const mediaHtml = e.sections.media ? `<details class="phx-sec phx-wt-sec" data-dkey="${esc(mediaDkey)}"${isOpenInMap(openMap, mediaDkey, false) ? ' open' : ''}>
          <summary><b>🖼 Library media to carry</b> <small>(${esc(expMediaSummary)})</small></summary>
          <div class="phx-wt-body">
            <small class="phx-dim">Only validated references to shared <code>PhoneSim_library</code> files are exported (files are not copied). Chat-scoped images, prompts, and narrative notes are excluded.</small>
            ${e.mediaTouched ? '<small class="phx-warn" data-sr-exp-media-warn>Custom selection active: hidden or locked library items are excluded. Click Select all to include all eligible items again.</small>' : ''}
            ${libItems.length > 500 ? `<small class="phx-warn" data-sr-exp-media-trunc>Showing the first 500 of ${libItems.length} visible items; items past 500 remain selected unless you click Select none.</small>` : ''}
            ${libItems.length ? `<div class="phx-row phx-wt-acts">
              <button type="button" class="menu_button phx-mini" data-sr-act="exp-media-all"${dis}>Select all</button>
              <button type="button" class="menu_button phx-mini" data-sr-act="exp-media-none"${dis}>Select none</button>
            </div>
            <div class="phx-sr-media-list">${libItems.slice(0, 500).map(it => {
                const tk = expMediaTok.tok(it.ref);
                const lbl = displayText(m, it.label, s) || 'Library image';
                const kindLbl = displayText(m, it.kind, s) || 'photo';
                const shareLbl = displayText(m, it.share, s) || 'private';
                return `<label class="checkbox_label phx-sr-media-row"><input type="checkbox" data-sr-emedia="${esc(tk)}" ${selSet.has(it.ref) ? 'checked' : ''}${dis}> <span>${esc(lbl)} <small class="phx-dim">(${esc(kindLbl)} · ${esc(shareLbl)})</small></span></label>`;
            }).join('')}</div>` : '<small class="phx-dim">No visible library media items found.</small>'}
          </div>
        </details>` : '';

        const sum = e.summary;
        const sumHtml = sum ? `<div class="phx-note" data-sr-exp-summary>
          <small><b>Snapshot ready</b> · <code>${esc(displayText(m, sum.schema, s) || SERIES_SCHEMA)}</code> · ${esc(fmtBytes(sum.bytes))} (max ${esc(fmtBytes(SERIES_MAX_BYTES))})</small>
          ${sum.warnings.length ? `<ul class="phx-sr-list">${sum.warnings.map(w => `<li><small class="phx-warn">${esc(displayText(m, w, s))}</small></li>`).join('')}</ul>` : ''}
        </div>` : '';

        return `<div class="phx-sr-pane" data-sr-pane="export">
          ${!hasChat ? '<div class="phx-note"><small class="phx-dim">Open a chat to export a series carry-forward snapshot.</small></div>' : ''}
          <small class="phx-dim">Exports a clean Book-to-Book snapshot (<code>${esc(SERIES_SCHEMA)}</code>, max 8 MB). Message indices, <code>memCursor</code>, stale backlog, and API keys / custom endpoints are always stripped.</small>
          ${msgHtml('data-sr-emsg', e.msg)}
          <div class="phx-grid2">
            ${srFld(`${pfx}-exp-book`, 'Current book title <small>(optional)</small>', `<input class="text_pole" type="text" maxlength="120" data-sr-ef="bookTitle" data-no-assist="1" value="${esc(e.bookTitle)}" placeholder="e.g. Book 1: Harbor Fog"${dis}>`)}
            ${srFld(`${pfx}-exp-next`, 'Next book title <small>(optional)</small>', `<input class="text_pole" type="text" maxlength="120" data-sr-ef="nextBookTitle" data-no-assist="1" value="${esc(e.nextBookTitle)}" placeholder="e.g. Book 2: Low Tide"${dis}>`)}
            ${srFld(`${pfx}-exp-notes`, 'Carry-forward notes <small>(optional)</small>', `<textarea class="text_pole" rows="2" maxlength="1000" data-sr-ef="notes" data-no-assist="1" placeholder="Time skip, tone shift, or hand-off notes…"${dis}>${esc(e.notes)}</textarea>`, '', { cls: 'phx-span2' })}
          </div>
          <div class="phx-fld">
            <div class="phx-fld-head"><b>Sections to include</b></div>
            <div class="phx-grid2">${secHtml}</div>
          </div>
          <details class="phx-sec phx-wt-sec" data-dkey="${esc(optsDkey)}"${isOpenInMap(openMap, optsDkey, false) ? ' open' : ''}>
            <summary><b>⚙️ Export options</b> <small>passcodes, PINs, ledger, clock &amp; filters</small></summary>
            <div class="phx-wt-body">
              <div class="phx-grid2">${optsHtml}</div>
              ${!e.opts.includeVoiceMemoPins ? '<small class="phx-dim">⚠ Locked voice memos whose PIN is stripped stay locked until a new PIN is set.</small>' : ''}
            </div>
          </details>
          ${mediaHtml}
          <div class="phx-row phx-wt-acts">
            <button type="button" class="menu_button" data-sr-act="download"${dis}>⬇ Download JSON</button>
            <button type="button" class="menu_button phx-mini" data-sr-act="copy"${dis}>📋 Copy JSON</button>
          </div>
          ${sumHtml}
        </div>`;
    };

    const renderImportTab = (m, s) => {
        const hasChat = !!m;
        const anyBusy = impBusy || expBusy;
        const dis = anyBusy ? ' disabled' : '';
        const im = st.imp;
        const ins = im.inspected;

        let previewHtml = '';
        if (ins && ins.ok) {
            const meta = isPlain(ins.meta) ? ins.meta : {};
            const counts = isPlain(ins.counts) ? ins.counts : {};
            const avail = isPlain(ins.sections) ? ins.sections : {};
            const hiddenCounts = isPlain(ins.hiddenCounts) ? ins.hiddenCounts : {};
            const conflicts = isPlain(ins.conflicts) ? ins.conflicts : {};
            const warnings = Array.isArray(ins.warnings) ? ins.warnings : [];
            const mediaItems = Array.isArray(ins.mediaItems) ? ins.mediaItems.filter(isPlain) : [];
            const rawTotalMedia = scalarNum(counts.media, null);
            const totalMedia = rawTotalMedia !== null ? Math.max(0, rawTotalMedia) : mediaItems.length;
            const mediaTruncated = totalMedia > mediaItems.length;

            const countEntries = [];
            for (const [k, v] of Object.entries(counts)) {
                if (!isSafeKey(k)) continue;
                const n = scalarNum(v, null);
                if (n === null) continue;
                if (n > 0 || (k === 'loreMap' && avail.knowledge)) {
                    countEntries.push([k, hasOwn(COUNT_LABELS, k) ? COUNT_LABELS[k] : (displayText(m, k, s) || 'Item'), n]);
                }
            }
            const hiddenTotal = Math.max(0, scalarNum(hiddenCounts.total, 0));
            const hiddenEntries = Object.entries(hiddenCounts)
                .filter(([k, v]) => k !== 'total' && isSafeKey(k) && scalarNum(v, 0) > 0)
                .map(([k, v]) => `${scalarNum(v, 0)} ${hasOwn(COUNT_LABELS, k) ? COUNT_LABELS[k].toLowerCase() : (displayText(m, k, s) || 'items')}`);
            const conflictEntries = Object.entries(conflicts)
                .filter(([k, v]) => isSafeKey(k) && Array.isArray(v) && v.length > 0)
                .map(([k, v]) => ({
                    label: hasOwn(CONFLICT_LABELS, k) ? CONFLICT_LABELS[k] : (displayText(m, k, s) || 'Items'),
                    count: v.length,
                    sample: v.slice(0, 12).map(x => displayText(m, x, s)).filter(Boolean).join(', ') + (v.length > 12 ? ` (+${v.length - 12} more)` : ''),
                }));

            const expDateStr = fmtDateUtc(meta.exportedAt);
            const metaBits = [
                scalarStr(meta.bookTitle) ? `From: ${displayText(m, meta.bookTitle, s)}` : '',
                scalarStr(meta.nextBookTitle) ? `To: ${displayText(m, meta.nextBookTitle, s)}` : '',
                expDateStr ? `Exported: ${expDateStr}` : '',
                scalarStr(meta.cardKey) ? `Card: ${displayText(m, meta.cardKey, s)}` : '',
                meta.hasCardTheme ? 'Includes card theme' : '',
                meta.hasCardOptInApps ? 'Includes card opt-in apps' : '',
            ].filter(Boolean);

            const secHtml = CARRY_SECTION_KEYS.map(k => {
                const [lbl, desc] = SECTION_META[k] || [k, ''];
                const present = avail[k] === true;
                return srChk(
                    `<input type="checkbox" data-sr-isec="${esc(k)}" ${(present && im.sections[k]) ? 'checked' : ''}${(!present || anyBusy) ? ' disabled' : ''}>`,
                    `${esc(lbl)}${present ? '' : ' <small class="phx-dim">(not in file)</small>'}`,
                    desc ? tip(desc) : '',
                );
            }).join('');

            const mediaDkey = `sr-imp-media${sfx}`;
            const impMediaSummary = im.mediaTouched
                ? `${im.selectedMedia.size}/${mediaItems.length} previewed selected${mediaTruncated ? ` of ${totalMedia} total — previewed subset only` : ''}`
                : `all ${totalMedia} selected${mediaTruncated ? ` (${mediaItems.length} previewed)` : ''}`;
            const mediaHtml = (avail.media && im.sections.media && mediaItems.length) ? `<details class="phx-sec phx-wt-sec" data-dkey="${esc(mediaDkey)}"${isOpenInMap(openMap, mediaDkey, false) ? ' open' : ''}>
              <summary><b>🖼 Library media in snapshot</b> <small>(${esc(impMediaSummary)})</small></summary>
              <div class="phx-wt-body">
                <small class="phx-dim">Carries validated references to shared <code>PhoneSim_library</code> files only (files are not copied or reverted by Undo).</small>
                ${mediaTruncated ? `<small class="phx-warn">Preview is capped at ${mediaItems.length} of ${totalMedia} items. ${im.mediaTouched ? 'Only the checked previewed subset will import; click Select all to include all items again.' : `Leave selection untouched (or click Select all) to import all ${totalMedia}, or toggle items to import only the checked subset.`}</small>` : ''}
                <div class="phx-row phx-wt-acts">
                  <button type="button" class="menu_button phx-mini" data-sr-act="imp-media-all"${dis}>Select all</button>
                  ${mediaTruncated ? `<button type="button" class="menu_button phx-mini" data-sr-act="imp-media-previewed"${dis}>Select previewed</button>` : ''}
                  <button type="button" class="menu_button phx-mini" data-sr-act="imp-media-none"${dis}>Select none</button>
                </div>
                <div class="phx-sr-media-list">${mediaItems.map(it => {
                    const hasKey = typeof it.selectKey === 'string' && SELECT_KEY_RE.test(it.selectKey);
                    const sk = hasKey ? it.selectKey : '';
                    const tk = hasKey ? impMediaTok.tok(sk) : '';
                    const lbl = it.hidden ? 'Hidden media item' : (displayText(m, scalarStr(it.label) || 'Library image', s) || 'Library image');
                    const kindLbl = displayText(m, scalarStr(it.kind) || 'photo', s) || 'photo';
                    const rawOwner = (!it.hidden) ? scalarStr(it.owner) : '';
                    const owner = rawOwner ? ` · ${displayText(m, rawOwner, s)}` : '';
                    const chk = hasKey
                        ? `<input type="checkbox" data-sr-imedia="${esc(tk)}" ${im.selectedMedia.has(sk) ? 'checked' : ''}${dis}>`
                        : '<input type="checkbox" disabled>';
                    return `<label class="checkbox_label phx-sr-media-row">${chk} <span>${esc(lbl)} <small class="phx-dim">(${esc(kindLbl)}${esc(owner)}${hasKey ? '' : ' · unselectable'})</small></span></label>`;
                }).join('')}</div>
              </div>
            </details>` : '';

            const optsDkey = `sr-imp-opts${sfx}`;
            const schemaLbl = displayText(m, scalarStr(ins.schema) || SERIES_SCHEMA, s) || SERIES_SCHEMA;
            const metaNotes = scalarStr(meta.notes);
            const hiddenLine = (hiddenEntries.length || hiddenTotal > 0)
                ? `<small class="phx-dim" data-sr-hidden-counts style="display:block;margin-top:4px">🔒 Masked hidden items (${hiddenTotal > 0 ? `${esc(hiddenTotal)} total, ` : ''}counts only)${hiddenEntries.length ? `: ${esc(hiddenEntries.join(', '))}` : ''}</small>`
                : '';
            previewHtml = `<div class="phx-sr-preview" data-sr-preview>
              <div class="phx-sec">
                <div class="phx-row"><b style="flex:1">🔍 Snapshot preview</b><span class="phx-badge phx-badge-est">${esc(schemaLbl)}</span></div>
                ${metaBits.length ? `<small class="phx-dim phx-break" style="display:block">${esc(metaBits.join(' · '))}</small>` : ''}
                ${metaNotes ? `<div class="phx-sr-notes"><small>${esc(displayText(m, metaNotes, s))}</small></div>` : ''}
                ${ins.hasExistingData ? '<div class="phx-wt-msg is-warn" data-sr-existing-warn style="margin-top:6px">This chat already contains Phone Sim data. Choose <b>Merge</b> to preserve it, or <b>Replace</b> to start clean.</div>' : ''}
                ${countEntries.length ? `<div class="phx-sr-counts" data-sr-counts>${countEntries.map(([k, lbl, n]) => `<span class="phx-badge phx-badge-est" data-sr-count="${esc(k)}">${esc(lbl)}: <b>${esc(n)}</b></span>`).join('')}</div>` : '<small class="phx-dim">No counted items in this snapshot.</small>'}
                ${hiddenLine}
                ${conflictEntries.length ? `<div class="phx-sr-conflicts" data-sr-conflicts><small><b>⚠ Matching IDs / conflicts:</b></small><ul class="phx-sr-list">${conflictEntries.map(cf => `<li><small>${esc(cf.label)} (${esc(cf.count)}): ${esc(cf.sample)}</small></li>`).join('')}</ul></div>` : ''}
                ${warnings.length ? `<div class="phx-sr-warns" data-sr-warnings><small class="phx-warn"><b>Warnings:</b></small><ul class="phx-sr-list">${warnings.map(w => `<li><small class="phx-warn">${esc(displayText(m, w, s))}</small></li>`).join('')}</ul></div>` : ''}
              </div>
              <div class="phx-fld">
                <div class="phx-fld-head"><b>Sections to import</b></div>
                <div class="phx-grid2">${secHtml}</div>
              </div>
              ${mediaHtml}
              <div class="phx-grid2">
                ${srFld(`${pfx}-imp-mode`, 'Import mode', `<select class="text_pole" data-sr-if="mode"${dis}>${opt('merge', im.mode, 'Merge (keep existing chat state)')}${opt('replace', im.mode, 'Replace (fresh book reset)')}</select>`)}
                ${srChk(`<input type="checkbox" data-sr-iopt="overwriteMatches" ${im.overwriteMatches ? 'checked' : ''}${(anyBusy || im.mode !== 'merge') ? ' disabled' : ''}>`, 'Overwrite matching items (merge)', tip('When merging, replace existing records that share a UID or ID instead of skipping them.'))}
              </div>
              ${im.mode === 'replace' ? '<div class="phx-wt-msg is-error" data-sr-replace-warn role="alert"><b>⚠ Replace mode wipes ephemeral chat state</b> (phone message blocks, backlog, Story Queue, turn counter, <code>memCursor</code>, active alerts, snoop log, photo-callback cooldowns, app ideas/drafts, app schedules, chat images, photo state, and public feeds) <b>even when only one section is checked</b>.</div>' : ''}
              <div class="phx-wt-form">
                ${srChk(`<input type="checkbox" data-sr-iopt="resetClock" ${im.resetClock ? 'checked' : ''}${dis}>`, 'Reset story clock', tip('Resets day to 1 and clears time and date unless you set a Start date / Start day below.'))}
                <small class="phx-dim">Note: enabling <b>Reset story clock</b> clears the story <code>date</code> unless <b>Start date</b> is set below.</small>
                <div class="phx-grid2">
                  ${srFld(`${pfx}-imp-date`, 'Start date <small>(YYYY-MM-DD, optional)</small>', `<input class="text_pole" type="text" maxlength="10" data-sr-if="startDate" data-no-assist="1" value="${esc(im.startDate)}" placeholder="e.g. 2026-09-01"${dis}>`)}
                  ${srFld(`${pfx}-imp-day`, 'Start day <small>(optional, 1–1,000,000)</small>', `<input class="text_pole" type="number" min="1" max="${MAX_STORY_DAY}" step="1" data-sr-if="startDay" value="${esc(im.startDay)}" placeholder="1"${dis}>`)}
                </div>
              </div>
              <details class="phx-sec phx-wt-sec" data-dkey="${esc(optsDkey)}"${isOpenInMap(openMap, optsDkey, true) ? ' open' : ''}>
                <summary><b>🛡 Trust, passcodes &amp; card options</b></summary>
                <div class="phx-wt-body">
                  <div class="phx-grid2">
                    ${srChk(`<input type="checkbox" data-sr-iopt="trustPermissions" ${im.trustPermissions ? 'checked' : ''}${dis}>`, 'Trust custom-app permissions', tip('Off by default. Untrusted imports downgrade custom-app permissions to Ask/Off, keep wallet off, and require a user gesture. Only enable for your own snapshots.'), { cls: 'phx-span2' })}
                    ${srChk(`<input type="checkbox" data-sr-iopt="includePasscodes" ${im.includePasscodes ? 'checked' : ''}${dis}>`, 'Import device passcodes', tip('Defaults to match Trust custom-app permissions. Uncheck to strip lock-screen passcodes on import.'))}
                    ${srChk(`<input type="checkbox" data-sr-iopt="includeVoiceMemoPins" ${im.includeVoiceMemoPins ? 'checked' : ''}${dis}>`, 'Import voice memo PINs', tip('Defaults to match Trust custom-app permissions. Uncheck to strip voice memo PINs on import.'))}
                    ${srChk(`<input type="checkbox" data-sr-iopt="applyCardTheme" ${im.applyCardTheme ? 'checked' : ''}${dis}>`, 'Apply card theme (if present)', tip('Saved separately on the active card/group and not reverted by Studio’s ↶ Undo.'))}
                    ${srChk(`<input type="checkbox" data-sr-iopt="forceCardTheme" ${im.forceCardTheme ? 'checked' : ''}${(anyBusy || !im.applyCardTheme) ? ' disabled' : ''}>`, 'Force card theme write', tip('Overwrites the card theme file even if a newer or conflicting revision exists on disk. Not reverted by ↶ Undo.'))}
                    ${srChk(`<input type="checkbox" data-sr-iopt="applyCardOptInApps" ${im.applyCardOptInApps ? 'checked' : ''}${dis}>`, 'Apply card opt-in apps (if present)', tip('Saved separately on the active card/group and not reverted by Studio’s ↶ Undo.'))}
                    ${srChk(`<input type="checkbox" data-sr-iopt="keepLedger" ${im.keepLedger ? 'checked' : ''}${dis}>`, 'Keep wallet ledger (if in snapshot)')}
                    ${srChk(`<input type="checkbox" data-sr-iopt="keepAppRuntime" ${im.keepAppRuntime ? 'checked' : ''}${dis}>`, 'Keep kit runtime rows (if in snapshot)')}
                    ${srChk(`<input type="checkbox" data-sr-iopt="resetHotlineDialed" ${im.resetHotlineDialed ? 'checked' : ''}${dis}>`, 'Reset hotline dialed state', tip('Clears hotline dialed counts and last-dialed state on import.'))}
                  </div>
                  ${!im.includeVoiceMemoPins ? '<div class="phx-wt-msg is-warn" data-sr-pin-warn>⚠ Stripped-PIN locked voice memos stay locked (<code>hasPin = false</code>) until a new PIN is set.</div>' : ''}
                </div>
              </details>
              <div class="phx-row phx-wt-acts">
                <button type="button" class="menu_button${im.mode === 'replace' ? ' phx-red' : ''}" data-sr-act="import"${(!hasChat || anyBusy) ? ' disabled' : ''}>${impBusy ? 'Importing…' : `⬆ Import snapshot (${esc(im.mode)})`}</button>
                ${!hasChat ? '<small class="phx-dim">Open a chat to apply this snapshot.</small>' : ''}
              </div>
            </div>`;
        }

        const r = im.result;
        let resultHtml = '';
        if (r && r.ok) {
            const appList = summarizeRecord(r.applied, m, s);
            const skipList = summarizeRecord(r.skipped, m, s);
            const rWarns = Array.isArray(r.warnings) ? r.warnings : [];
            const rMode = scalarStr(r.mode) || im.mode;
            const hasMediaApplied = isPlain(r.applied) && scalarNum(r.applied.media, 0) > 0;
            resultHtml = `<div class="phx-wt-msg is-ok" data-sr-result>
              <b>✓ Series snapshot imported (${esc(rMode)}).</b>
              <div style="margin-top:4px"><small><b>Undo is available:</b> use Studio’s <b>↶ Undo</b> button to revert chat-memory changes from this import.${(r.cardThemeSaved || r.cardOptInAppsSaved) ? ' (Card-level theme and card opt-in app changes are saved separately on the card and are not reverted by ↶ Undo.)' : ''}</small></div>
              ${appList.length ? `<div style="margin-top:4px"><small><b>Applied:</b> ${esc(appList.join(' · '))}</small></div>` : ''}
              ${hasMediaApplied ? '<div style="margin-top:2px"><small class="phx-dim">Library media counts are validated references to shared <code>PhoneSim_library</code> files (not copied and not reverted by ↶ Undo).</small></div>' : ''}
              ${skipList.length ? `<div style="margin-top:2px"><small><b>Skipped:</b> ${esc(skipList.join(' · '))}</small></div>` : ''}
              ${rWarns.length ? `<ul class="phx-sr-list">${rWarns.map(w => `<li><small class="phx-warn">${esc(displayText(m, w, s))}</small></li>`).join('')}</ul>` : ''}
            </div>`;
        }

        const fileBadge = im.fromFile
            ? `<span class="phx-badge phx-badge-act phx-break" data-sr-file-badge>📄 ${esc(displayText(m, im.fileName || 'snapshot.json', s))} (${esc(fmtBytes(im.fileBytes))}) · raw JSON hidden</span>`
            : (im.fileName ? `<small class="phx-dim phx-break">${esc(displayText(m, im.fileName, s))}</small>` : '');
        const jsonPh = im.fromFile
            ? 'File loaded (raw JSON hidden for spoiler safety). Paste JSON here to replace it.'
            : `{"schema":"${SERIES_SCHEMA}","v":1,...}`;

        return `<div class="phx-sr-pane" data-sr-pane="import">
          <small class="phx-dim">Upload a <code>.json</code> snapshot (max 8 MB) or paste JSON below to preview it safely before importing. Hidden mysteries, arc premises, and secret names stay masked in the preview.</small>
          ${msgHtml('data-sr-imsg', im.msg)}
          ${resultHtml}
          <div class="phx-row phx-wt-acts">
            <label class="menu_button phx-mini" aria-disabled="${anyBusy ? 'true' : 'false'}">📂 Choose .json file<input type="file" accept=".json,application/json" data-sr-file hidden${dis}></label>
            ${fileBadge}
            <button type="button" class="menu_button phx-mini" data-sr-act="inspect"${dis}>🔍 Inspect snapshot</button>
            ${(im.raw || im.inspected) ? `<button type="button" class="menu_button phx-mini" data-sr-act="clear-imp"${dis}>Clear</button>` : ''}
          </div>
          ${srFld(`${pfx}-imp-json`, 'Snapshot JSON', `<textarea class="text_pole phx-mono" rows="5" data-sr-json data-no-assist="1" placeholder="${esc(jsonPh)}"${dis}></textarea>`)}
          ${previewHtml}
        </div>`;
    };

    const draw = ({ keepFocus = true } = {}) => {
        if (!canAct()) return;
        const m = readMem(api);
        const s = readSettings(api) || {};
        const anyBusy = impBusy || expBusy;
        const snap = keepFocus && host.innerHTML ? captureUiState(host) : null;
        host.innerHTML = `<div class="phx-sr-panel" data-series-panel data-sr-active="${esc(st.tab)}">
          <div class="phx-row phx-imm-tabs" role="tablist" aria-label="Series carry-forward">
            <button type="button" role="tab" aria-selected="${st.tab === 'export' ? 'true' : 'false'}" class="menu_button phx-mini${st.tab === 'export' ? ' is-on' : ''}" data-sr-tab="export"${anyBusy ? ' disabled' : ''}>⬇ Export snapshot</button>
            <button type="button" role="tab" aria-selected="${st.tab === 'import' ? 'true' : 'false'}" class="menu_button phx-mini${st.tab === 'import' ? ' is-on' : ''}" data-sr-tab="import"${anyBusy ? ' disabled' : ''}>⬆ Import &amp; Preview</button>
          </div>
          ${st.tab === 'import' ? renderImportTab(m, s) : renderExportTab(m, s)}
        </div>`;
        if (st.tab === 'import' && typeof host.querySelector === 'function') {
            const jsonEl = host.querySelector('[data-sr-json]');
            if (jsonEl) jsonEl.value = st.imp.fromFile ? '' : st.imp.raw;
        }
        if (snap) restoreUiState(host, snap);
    };

    const runInspect = rawText => {
        const raw = normalizeJsonText(rawText);
        st.imp.result = null;
        if (!raw.trim()) {
            st.imp.inspected = null;
            st.imp.inspectedRaw = '';
            st.imp.msg = { tone: 'error', text: 'Choose a .json file or paste a snapshot first.' };
            draw();
            return;
        }
        const bytes = byteLengthOf(raw);
        if (bytes > SERIES_MAX_BYTES) {
            st.imp.inspected = null;
            st.imp.inspectedRaw = '';
            st.imp.msg = { tone: 'error', text: `Snapshot exceeds the 8 MB limit (${fmtBytes(bytes)}).` };
            emitToast('error', st.imp.msg.text, api);
            draw();
            return;
        }
        if (!api || typeof api.inspectSeriesSnapshot !== 'function') {
            st.imp.inspected = null;
            st.imp.inspectedRaw = '';
            st.imp.msg = { tone: 'error', text: 'Series inspection is unavailable.' };
            draw();
            return;
        }
        let ins = null;
        try {
            ins = api.inspectSeriesSnapshot(raw);
        } catch (err) {
            ins = { ok: false, error: errMsg(err, 'Could not inspect snapshot.') };
        }
        if (!ins || !ins.ok) {
            st.imp.inspected = null;
            st.imp.inspectedRaw = '';
            st.imp.msg = { tone: 'error', text: safeToastErr(ins && ins.error, 'Invalid series snapshot.', api) };
            draw();
            return;
        }
        st.imp.inspected = ins;
        st.imp.inspectedRaw = raw;
        const secs = Object.create(null);
        for (const k of CARRY_SECTION_KEYS) secs[k] = !!(isPlain(ins.sections) && ins.sections[k] === true);
        st.imp.sections = secs;
        st.imp.selectedMedia = new Set(validSelectKeys(ins.mediaItems));
        st.imp.mediaTouched = false;
        st.imp.mode = ins.hasExistingData ? 'merge' : 'replace';
        st.imp.trustPermissions = false;
        st.imp.includePasscodes = false;
        st.imp.includeVoiceMemoPins = false;
        st.imp.passcodesTouched = false;
        st.imp.memoPinsTouched = false;
        st.imp.msg = { tone: 'ok', text: 'Snapshot inspected. Review the preview and options below before importing.' };
        draw();
    };

    const buildExportJson = () => {
        readInputs();
        const e = st.exp;
        if (!api || typeof api.exportSeriesSnapshot !== 'function') {
            throw new Error('Series export is unavailable.');
        }
        const opts = Object.assign({
            bookTitle: e.bookTitle.trim(),
            nextBookTitle: e.nextBookTitle.trim(),
            notes: e.notes.trim(),
            sections: Object.assign({}, e.sections),
        }, e.opts);
        if (e.sections.media && e.mediaTouched && e.selectedMedia instanceof Set) {
            opts.selectedMediaKeys = [...e.selectedMedia];
        }
        const snap = api.exportSeriesSnapshot(opts);
        if (!isPlain(snap)) {
            throw new Error('Series export returned an invalid snapshot.');
        }
        let json = JSON.stringify(snap, null, 1);
        let bytes = byteLengthOf(json);
        if (bytes > SERIES_MAX_BYTES) {
            json = JSON.stringify(snap);
            bytes = byteLengthOf(json);
        }
        if (bytes > SERIES_MAX_BYTES) {
            throw new Error(`Exported snapshot exceeds the 8 MB limit (${fmtBytes(bytes)}).`);
        }
        return { snap, json, bytes };
    };

    const onToggle = e => {
        const d = e && e.target;
        if (!d || !d.dataset || !d.dataset.dkey) return;
        if (openMap instanceof Map) openMap.set(d.dataset.dkey, !!d.open);
        else if (isSafeKey(d.dataset.dkey, DKEY_MAX)) openMap[d.dataset.dkey] = !!d.open;
    };

    const applyJsonEdit = rawVal => {
        const next = normalizeJsonText(rawVal);
        if (st.imp.fromFile && next === '') return;
        if (st.imp.fromFile || next !== st.imp.raw) {
            fileReadSeq++;
            const wasFile = st.imp.fromFile;
            st.imp.fromFile = false;
            st.imp.fileName = '';
            st.imp.fileBytes = 0;
            st.imp.raw = next;
            if (st.imp.inspected || wasFile) {
                st.imp.inspected = null;
                st.imp.inspectedRaw = '';
                st.imp.msg = null;
                draw();
            }
        }
    };

    const onInput = e => {
        if (!canAct() || impBusy || expBusy) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        if (t.dataset.srEf) {
            const k = t.dataset.srEf;
            if (k === 'bookTitle' || k === 'nextBookTitle' || k === 'notes') st.exp[k] = scalarStr(t.value);
        } else if (t.dataset.srJson !== undefined) {
            applyJsonEdit(t.value);
        } else if (t.dataset.srIf === 'startDate' || t.dataset.srIf === 'startDay') {
            st.imp[t.dataset.srIf] = scalarStr(t.value);
        }
    };

    const onChange = async e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || !t.dataset) return;
        if (impBusy || expBusy) {
            if (t.dataset.srFile !== undefined) t.value = '';
            return;
        }
        if (t.dataset.srFile !== undefined) {
            const file = t.files && t.files[0];
            t.value = '';
            if (!file) return;
            const seq = ++fileReadSeq;
            if (typeof file.size === 'number' && file.size > SERIES_MAX_BYTES) {
                st.imp.inspected = null;
                st.imp.inspectedRaw = '';
                st.imp.msg = { tone: 'error', text: `File exceeds the 8 MB limit (${fmtBytes(file.size)}).` };
                emitToast('error', st.imp.msg.text, api);
                draw();
                return;
            }
            let rawFileText = '';
            try { rawFileText = await file.text(); }
            catch (err) {
                if (!canAct() || impBusy || expBusy || seq !== fileReadSeq) return;
                st.imp.msg = { tone: 'error', text: 'Could not read that file.' };
                safeToastErr(errMsg(err, 'Could not read file.'), 'Could not read file.', api);
                draw();
                return;
            }
            if (!canAct() || impBusy || expBusy || seq !== fileReadSeq) return;
            const text = typeof rawFileText === 'string' ? rawFileText : '';
            const bytes = byteLengthOf(text);
            if (bytes > SERIES_MAX_BYTES) {
                st.imp.inspected = null;
                st.imp.inspectedRaw = '';
                st.imp.msg = { tone: 'error', text: `File exceeds the 8 MB limit (${fmtBytes(bytes)}).` };
                emitToast('error', st.imp.msg.text, api);
                draw();
                return;
            }
            const norm = normalizeJsonText(text);
            st.imp.raw = norm;
            st.imp.fromFile = true;
            st.imp.fileName = scalarStr(file.name) || 'snapshot.json';
            st.imp.fileBytes = bytes;
            runInspect(norm);
            return;
        }
        if (t.dataset.srEf) {
            const k = t.dataset.srEf;
            if (k === 'bookTitle' || k === 'nextBookTitle' || k === 'notes') st.exp[k] = scalarStr(t.value);
            return;
        }
        if (t.dataset.srJson !== undefined) {
            applyJsonEdit(t.value);
            return;
        }
        if (t.dataset.srEsec && CARRY_SECTION_KEYS.includes(t.dataset.srEsec)) {
            st.exp.sections[t.dataset.srEsec] = !!t.checked;
            if (t.dataset.srEsec === 'media') { readInputs(); draw(); }
            return;
        }
        if (t.dataset.srEopt && EXP_OPT_KEYS.has(t.dataset.srEopt)) {
            st.exp.opts[t.dataset.srEopt] = !!t.checked;
            if (t.dataset.srEopt === 'includeVoiceMemoPins') { readInputs(); draw(); }
            return;
        }
        if (t.dataset.srEmedia) {
            const ref = expMediaTok.untok(t.dataset.srEmedia);
            if (!ref) return;
            if (!st.exp.mediaTouched || !(st.exp.selectedMedia instanceof Set)) {
                st.exp.selectedMedia = new Set(readLibraryMedia(api).map(x => x.ref));
                st.exp.mediaTouched = true;
            }
            if (t.checked) st.exp.selectedMedia.add(ref);
            else st.exp.selectedMedia.delete(ref);
            readInputs();
            draw();
            return;
        }
        if (t.dataset.srIsec && CARRY_SECTION_KEYS.includes(t.dataset.srIsec)) {
            st.imp.sections[t.dataset.srIsec] = !!t.checked;
            if (t.dataset.srIsec === 'media') { readInputs(); draw(); }
            return;
        }
        if (t.dataset.srImedia) {
            const sk = impMediaTok.untok(t.dataset.srImedia);
            if (!sk || !SELECT_KEY_RE.test(sk)) return;
            st.imp.mediaTouched = true;
            if (t.checked) st.imp.selectedMedia.add(sk);
            else st.imp.selectedMedia.delete(sk);
            readInputs();
            draw();
            return;
        }
        if (t.dataset.srIf === 'mode') {
            st.imp.mode = t.value === 'replace' ? 'replace' : 'merge';
            readInputs();
            draw();
            return;
        }
        if (t.dataset.srIf === 'startDate' || t.dataset.srIf === 'startDay') {
            st.imp[t.dataset.srIf] = scalarStr(t.value);
            return;
        }
        if (t.dataset.srIopt && IMP_BOOL_KEYS.has(t.dataset.srIopt)) {
            const k = t.dataset.srIopt;
            const on = !!t.checked;
            st.imp[k] = on;
            if (k === 'trustPermissions') {
                if (!st.imp.passcodesTouched) st.imp.includePasscodes = on;
                if (!st.imp.memoPinsTouched) st.imp.includeVoiceMemoPins = on;
                readInputs();
                draw();
            } else if (k === 'includePasscodes') {
                st.imp.passcodesTouched = true;
            } else if (k === 'includeVoiceMemoPins') {
                st.imp.memoPinsTouched = true;
                readInputs();
                draw();
            } else if (k === 'applyCardTheme') {
                readInputs();
                draw();
            }
        }
    };

    const onClick = async e => {
        if (!canAct()) return;
        const t = e && e.target;
        if (!t || typeof t.closest !== 'function') return;

        const tabBtn = t.closest('[data-sr-tab]');
        if (tabBtn) {
            e.preventDefault();
            if (impBusy || expBusy || tabBtn.disabled) return;
            const next = tabBtn.dataset.srTab === 'import' ? 'import' : 'export';
            if (next !== st.tab) { readInputs(); st.tab = next; draw({ keepFocus: false }); }
            return;
        }

        const btn = t.closest('[data-sr-act]');
        if (!btn) return;
        e.preventDefault();
        if (btn.disabled || impBusy || expBusy) return;
        const a = btn.dataset.srAct;

        if (a === 'exp-media-all' || a === 'exp-media-none') {
            readInputs();
            if (a === 'exp-media-all') {
                st.exp.mediaTouched = false;
                st.exp.selectedMedia = null;
            } else {
                st.exp.mediaTouched = true;
                st.exp.selectedMedia = new Set();
            }
            draw();
            return;
        }
        if (a === 'imp-media-all' || a === 'imp-media-previewed' || a === 'imp-media-none') {
            readInputs();
            const items = (st.imp.inspected && Array.isArray(st.imp.inspected.mediaItems)) ? st.imp.inspected.mediaItems : [];
            if (a === 'imp-media-all') {
                st.imp.mediaTouched = false;
                st.imp.selectedMedia = new Set(validSelectKeys(items));
            } else if (a === 'imp-media-previewed') {
                st.imp.mediaTouched = true;
                st.imp.selectedMedia = new Set(validSelectKeys(items));
            } else {
                st.imp.mediaTouched = true;
                st.imp.selectedMedia = new Set();
            }
            draw();
            return;
        }
        if (a === 'download' || a === 'copy') {
            if (!readMem(api)) return;
            expBusy = true;
            try {
                const { snap, json, bytes } = buildExportJson();
                const schema = scalarStr(snap.schema) || SERIES_SCHEMA;
                const warnings = (isPlain(snap.meta) && Array.isArray(snap.meta.warnings)) ? snap.meta.warnings.slice() : [];
                st.exp.summary = { schema, bytes, warnings };
                if (a === 'download') {
                    const blob = new Blob([json], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const revokeNow = () => {
                        try { if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url); } catch (_e) { /* ignore */ }
                    };
                    try {
                        const doc = host.ownerDocument || (typeof document !== 'undefined' ? document : null);
                        const link = doc && typeof doc.createElement === 'function' ? doc.createElement('a') : null;
                        if (!link || typeof link.click !== 'function') {
                            throw new Error('Download link is unavailable in this browser. Use Copy JSON instead.');
                        }
                        link.href = url;
                        link.download = `phonesim-series-${safeFileSlug(st.exp.nextBookTitle || st.exp.bookTitle)}.json`;
                        link.click();
                    } catch (dlErr) {
                        revokeNow();
                        throw dlErr;
                    }
                    const timer = setTimeout(() => {
                        pendingUrls.delete(url);
                        revokeNow();
                    }, 2000);
                    if (timer && typeof timer.unref === 'function') timer.unref();
                    pendingUrls.set(url, timer);
                    st.exp.msg = { tone: 'ok', text: `Downloaded series snapshot (${fmtBytes(bytes)}).` };
                    emitToast('success', st.exp.msg.text, api);
                } else {
                    const clip = typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function'
                        ? navigator.clipboard : null;
                    if (!clip) throw new Error('Clipboard access is unavailable in this browser. Use Download JSON instead.');
                    await clip.writeText(json);
                    if (!canAct()) return;
                    st.exp.msg = { tone: 'ok', text: `Copied series snapshot JSON (${fmtBytes(bytes)}).` };
                    emitToast('success', st.exp.msg.text, api);
                }
                exportedAny = true;
                if (typeof onExported === 'function') onExported({ bytes, schema });
            } catch (err) {
                if (!canAct()) return;
                st.exp.msg = { tone: 'error', text: safeToastErr(errMsg(err, 'Series export failed.'), 'Series export failed.', api) };
            } finally {
                expBusy = false;
            }
            if (canAct()) draw();
            return;
        }
        if (a === 'inspect') {
            fileReadSeq++;
            readInputs();
            runInspect(st.imp.raw);
            return;
        }
        if (a === 'clear-imp') {
            fileReadSeq++;
            st.imp.raw = '';
            st.imp.inspectedRaw = '';
            st.imp.fromFile = false;
            st.imp.fileName = '';
            st.imp.fileBytes = 0;
            st.imp.inspected = null;
            st.imp.msg = null;
            st.imp.result = null;
            draw();
            return;
        }
        if (a === 'import') {
            if (!st.imp.inspected || !st.imp.inspected.ok) return;
            const m0 = readMem(api);
            if (!m0 || typeof api?.importSeriesSnapshot !== 'function') return;
            fileReadSeq++;
            readInputs();
            const ins = st.imp.inspected;
            const raw = st.imp.raw;
            if (raw !== st.imp.inspectedRaw) {
                st.imp.inspected = null;
                st.imp.inspectedRaw = '';
                st.imp.msg = { tone: 'warn', text: 'Snapshot JSON changed. Inspect it again before importing.' };
                draw();
                return;
            }
            if (byteLengthOf(raw) > SERIES_MAX_BYTES) {
                st.imp.msg = { tone: 'error', text: 'Snapshot exceeds the 8 MB limit.' };
                draw();
                return;
            }
            const startDateRaw = scalarStr(st.imp.startDate).trim();
            if (startDateRaw && !parseIso(startDateRaw)) {
                st.imp.msg = { tone: 'error', text: 'Start date must be a valid YYYY-MM-DD date.' };
                draw();
                return;
            }
            let startDayVal;
            const dayEl = typeof host.querySelector === 'function' ? host.querySelector('[data-sr-if="startDay"]') : null;
            const dayBad = !!(dayEl && dayEl.validity && dayEl.validity.badInput);
            const startDayRaw = scalarStr(st.imp.startDay).trim();
            if (dayBad || startDayRaw !== '') {
                const n = dayBad ? null : scalarNum(startDayRaw, null);
                if (n === null || !Number.isInteger(n) || n < 1 || n > MAX_STORY_DAY) {
                    st.imp.msg = { tone: 'error', text: 'Start day must be a whole number between 1 and 1,000,000.' };
                    draw();
                    return;
                }
                startDayVal = n;
            }

            impBusy = true;
            st.imp.msg = null;
            draw();

            if (st.imp.mode === 'replace' && (ins.hasExistingData || hasLiveExistingData(m0))) {
                let ok = false;
                try {
                    ok = await confirmDialog(
                        'Replace mode wipes ephemeral chat state (messages, backlog, Story Queue, turn counter, memCursor, alerts, snoop log, photo-callback cooldowns, app ideas/drafts, app schedules, chat images, photo state, and public feeds) even when only one section is checked. Continue? (↶ Undo reverts chat memory only; card-level theme and card opt-in app changes, and shared PhoneSim_library files, are not reverted by Undo.)',
                        { okButton: 'Replace & import', cancelButton: 'Cancel' },
                    );
                } catch (_e) { ok = false; }
                if (!canAct()) { impBusy = false; return; }
                if (!ok) { impBusy = false; draw(); return; }
                if (st.imp.inspected !== ins || st.imp.raw !== raw) {
                    impBusy = false;
                    st.imp.msg = { tone: 'warn', text: 'Snapshot changed while confirming. Inspect it again before importing.' };
                    draw();
                    return;
                }
            }

            const opts = {
                sections: Object.assign({}, st.imp.sections),
                mode: st.imp.mode === 'replace' ? 'replace' : 'merge',
                overwriteMatches: st.imp.mode === 'merge' && !!st.imp.overwriteMatches,
                resetClock: !!st.imp.resetClock,
                trustPermissions: !!st.imp.trustPermissions,
                includePasscodes: st.imp.passcodesTouched ? !!st.imp.includePasscodes : !!st.imp.trustPermissions,
                includeVoiceMemoPins: st.imp.memoPinsTouched ? !!st.imp.includeVoiceMemoPins : !!st.imp.trustPermissions,
                applyCardTheme: !!st.imp.applyCardTheme,
                forceCardTheme: !!st.imp.applyCardTheme && !!st.imp.forceCardTheme,
                applyCardOptInApps: !!st.imp.applyCardOptInApps,
                keepLedger: !!st.imp.keepLedger,
                keepAppRuntime: !!st.imp.keepAppRuntime,
                resetHotlineDialed: !!st.imp.resetHotlineDialed,
            };
            if (startDateRaw) opts.startDate = startDateRaw;
            if (startDayVal !== undefined) opts.startDay = startDayVal;
            if (st.imp.sections.media && isPlain(ins.sections) && ins.sections.media && st.imp.mediaTouched) {
                opts.selectedMediaKeys = [...st.imp.selectedMedia];
            }

            const epoch0 = curEpoch;
            let postSyncEpoch = epoch0;
            let awaited = false;
            let res = null;
            let threw = null;
            try {
                const p = api.importSeriesSnapshot(raw, opts);
                // importSeriesSnapshot calls resetChatTransientState() synchronously on
                // success before awaiting card-theme persistence, bumping chatEpoch once.
                const epNow = api && api.state ? api.state.chatEpoch : epoch0;
                if (epNow === epoch0 + 1 && readMem(api) === m0 && chatIdOf(m0) === initChatId) {
                    postSyncEpoch = epNow;
                }
                awaited = true;
                res = await p;
            } catch (err) {
                if (!awaited) {
                    const epNow = api && api.state ? api.state.chatEpoch : epoch0;
                    if (epNow === epoch0 + 1 && readMem(api) === m0 && chatIdOf(m0) === initChatId) {
                        postSyncEpoch = epNow;
                    }
                }
                threw = err || new Error('Series import failed.');
            } finally {
                impBusy = false;
            }

            if (destroyed || !isHostAlive()) return;
            const liveMem = readMem(api);
            const liveEpoch = api && api.state ? api.state.chatEpoch : epoch0;
            if (liveMem !== m0 || chatIdOf(m0) !== initChatId) return;
            const resEpoch = (!threw && res && Number.isInteger(res.chatEpoch) && (res.chatEpoch === epoch0 || res.chatEpoch === epoch0 + 1))
                ? res.chatEpoch
                : null;
            if (!threw && res && res.aborted) {
                const abortEpoch = resEpoch !== null ? resEpoch : postSyncEpoch;
                if (liveEpoch !== abortEpoch) return;
                curEpoch = abortEpoch;
                const warn = errorText(liveMem, res.error, readSettings(api), 'Series import was cancelled.');
                st.imp.msg = {
                    tone: 'warn',
                    text: abortEpoch === epoch0 + 1
                        ? `${warn} Chat memory may already be updated; Undo is available in Studio (card-level changes are not reverted by Undo).`
                        : warn,
                };
                draw();
                return;
            }
            const okRes = !threw && !!(res && res.ok);
            if (!okRes) {
                const committed = postSyncEpoch === epoch0 + 1 && liveEpoch === postSyncEpoch;
                if (!committed && liveEpoch !== epoch0) return;
                if (committed) curEpoch = postSyncEpoch;
                const rawErr = threw ? errMsg(threw, 'Series import failed.') : (scalarStr(res && res.error) || 'Series import failed.');
                const cleanErr = errorText(liveMem, rawErr, readSettings(api), 'Series import failed.');
                const text = committed
                    ? `${cleanErr} Chat memory may already be updated; Undo is available in Studio (card-level changes are not reverted by Undo).`
                    : cleanErr;
                st.imp.msg = { tone: 'error', text };
                emitToast('error', text, api);
                draw();
                return;
            }
            const expectedEpoch = resEpoch !== null ? resEpoch : postSyncEpoch;
            if (liveEpoch !== expectedEpoch) return;
            curEpoch = expectedEpoch;

            importedAny = true;
            lastResult = res;
            st.imp.result = res;
            st.imp.inspected = null;
            st.imp.inspectedRaw = '';
            st.imp.msg = null;
            const toastMsg = (res.cardThemeSaved || res.cardOptInAppsSaved)
                ? 'Series snapshot imported. Undo reverts chat memory only; card theme and card opt-in app changes are not reverted.'
                : 'Series snapshot imported. Undo is available in Studio for chat memory.';
            emitToast('success', toastMsg, api);
            if (typeof onImported === 'function') onImported(res);
            if (canAct()) draw();
        }
    };

    if (typeof host.addEventListener === 'function') {
        host.addEventListener('input', onInput);
        host.addEventListener('change', onChange);
        host.addEventListener('click', onClick);
        host.addEventListener('toggle', onToggle, true);
    }

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        expMediaTok.clear();
        impMediaTok.clear();
        revokeAllUrls();
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('input', onInput);
            host.removeEventListener('change', onChange);
            host.removeEventListener('click', onClick);
            host.removeEventListener('toggle', onToggle, true);
        }
        if (_hostCleanups.get(host) === destroy) _hostCleanups.delete(host);
    };
    _hostCleanups.set(host, destroy);
    draw({ keepFocus: false });
    return {
        refresh: () => { if (canAct()) { readInputs(); draw({ keepFocus: true }); } },
        destroy,
        isBusy: () => impBusy || expBusy,
        isDirty: () => !!(
            (st.imp.raw && !importedAny)
            || (!exportedAny && (st.exp.bookTitle.trim() || st.exp.nextBookTitle.trim() || st.exp.notes.trim() || st.exp.mediaTouched))
        ),
        getResult: () => ({ imported: importedAny, exported: exportedAny, result: lastResult }),
    };
}

/**
 * Open the Multi-Book / Series Carry-Forward modal via SillyTavern's `callGenericPopup`.
 */
export async function openSeriesCarry(api, { tab = '', onImported = null, onExported = null } = {}) {
    const c = typeof SillyTavern !== 'undefined' && SillyTavern.getContext ? SillyTavern.getContext() : null;
    if (!c || typeof c.callGenericPopup !== 'function' || !c.POPUP_TYPE) {
        return { imported: false, exported: false, result: null };
    }
    const seq = ++_modalSeq;
    const box = document.createElement('div');
    box.className = 'phx-series-modal';
    box.innerHTML = '<div class="phx-row"><h3 style="margin:0;flex:1">📖 Start next book / Series carry-forward</h3></div><div data-sr-modal-host></div>';
    const slot = box.querySelector('[data-sr-modal-host]') || box;
    const openMap = new Map();
    const ui = { idSuffix: `-srm${seq}`, openMap, isClosed: false };
    let ctrl = null;
    let tipsCtrl = null;
    try {
        ctrl = renderSeriesPanel(slot, api, ui, { initialTab: tab, onImported, onExported });
        tipsCtrl = bindTooltips(box);
        await c.callGenericPopup(box, c.POPUP_TYPE.TEXT, '', {
            wide: true,
            large: true,
            allowVerticalScrolling: true,
            okButton: 'Close',
            onClosing: () => {
                if (ctrl && ctrl.isBusy()) {
                    emitToast('warning', 'Please wait for the series carry-forward operation to finish.', api);
                    return false;
                }
                return true;
            },
        });
    } finally {
        ui.isClosed = true;
        ctrl?.destroy();
        tipsCtrl?.destroy();
    }
    return ctrl ? ctrl.getResult() : { imported: false, exported: false, result: null };
}
