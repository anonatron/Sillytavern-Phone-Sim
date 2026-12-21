// Manager tab "Pictures": virtual folder-tree browser, character-matched pictures,
// visual-narrative metadata/trigger/onViewed editor, Inbox, needed/event/generated
// pictures, nested ZIP export, and Storage Health / Safe Migrate / Backup panel.
import { esc } from './engine.js';
import { MEDIA_KINDS, SHARE_LEVELS, KIND_TYPE, schemaName } from './media.js';
import { fileSafe } from './images.js';
import { newRule, ruleSummary } from './rules.js';
import {
    buildVirtualTree, filterAssets, parseDropInFileName, resolveAssetOwner, resolveCharRef,
    getPhotoState, effectiveRevealState, uidForChar,
} from './asset-manifest.js';
import { bindTooltips, bindDetailsMemory, captureUiState, restoreUiState } from './ui-helpers.js';
import { confirmDialog, hiddenMysteryIds, recoveredBackupBannerHtml } from './ui-studio.js';
import { openAiPropose, safeToast } from './ui-propose.js';
import {
    REDACTED, HIDDEN_MYSTERY_LABEL, HIDDEN_KEEP, BAD_KEYS, hasOwn,
    imgSrc, safeDecode, safeDomKey, tokenizeValue, resolveToken, clearPhotoMetaTokens,
    isBadNumber, isHiddenCharRef, isAssetOwnerHidden, photoAboutIds,
    hasStorageSpoiler, redactStorageText, storageAboutFor,
    findMediaItem, saveRefFor, safeCharLabel, visibleCastIds,
    photoMetaEditorHtml, handlePhotoMetaChange, handlePhotoMetaFocusOut, handlePhotoMetaClick,
} from './ui-images-meta.js';
import {
    virtualTreeHtml, safeFolderLabel, mediaToolsBarHtml, runZipExport,
    dropInGuideHtml, triggerResultHtml, storageHealthHtml, mediaStoreErrorBannerHtml,
    clearStorageTokens, handleStorageChange, handleStorageClick,
} from './ui-images-storage.js';

const ctx = () => SillyTavern.getContext();
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
export const UI_MEDIA_KINDS = Object.freeze((() => {
    const seen = new Set();
    const main = [];
    let ignoreEntry = null;
    for (const pair of MEDIA_KINDS) {
        if (!Array.isArray(pair) || !pair[0]) continue;
        const k = String(pair[0]);
        if (seen.has(k)) continue;
        seen.add(k);
        const entry = Object.freeze([k, String(pair[1] || k)]);
        if (k === 'ignore') ignoreEntry = entry;
        else main.push(entry);
    }
    if (ignoreEntry) main.push(ignoreEntry);
    return main;
})());
const kindOptionsFor = (cur, { allowIgnore = true } = {}) => {
    const base = allowIgnore ? UI_MEDIA_KINDS : UI_MEDIA_KINDS.filter(([k]) => k !== 'ignore');
    if (cur && !base.some(([k]) => k === cur)) return [...base, [cur, cur]];
    return base;
};
const KIND_LABEL = Object.assign(Object.create(null), Object.fromEntries(UI_MEDIA_KINDS));
const SRC_LABEL = Object.assign(Object.create(null), { card: 'Character card', persona: 'Persona', des: 'DES portrait', sprite: 'Sprite' });
const PROFILE_KINDS = ['profile', 'wallpaper', 'overlay', 'expression', 'icon', 'map'];
const DOM_TOK_PREFIX = '__im_';
const STATUS_FILTERS = [
    ['all', 'All'],
    ['locked', 'Locked'],
    ['armed', 'Trigger-armed'],
    ['released', 'Released'],
    ['unused', 'Unused'],
    ['duplicates', 'Duplicates'],
];
const B_KEYS = new Set(['kind', 'eventId', 'situation', 'owner', 'desc']);
const CF_KEYS = new Set(['request', 'owner', 'kind', 'eventId', 'scope']);
const PF_KEYS = new Set(['q', 'kind', 'ev', 'show', 'status', 'folder', 'scope']);
const MF_KEYS = new Set(['owner', 'desc', 'role', 'kind', 'share', 'eventId', 'situation', 'notBefore', 'tags', 'chat']);
const META_MF_KEYS = new Set(['owner', 'desc', 'role', 'kind', 'share', 'eventId', 'notBefore', 'tags']);
const _hostCleanups = new WeakMap();

const toast = (kind, msg) => {
    if (typeof toastr !== 'undefined' && typeof toastr[kind] === 'function') {
        toastr[kind](String(msg), 'Phone Sim', { escapeHtml: true });
    }
};

function safeEventName(m, ev) {
    if (!ev) return '';
    return redactStorageText(m, ev.name || ev.id || 'Event', hiddenMysteryIds(m, ev.targets || []));
}

function buildUsedSet(uses) {
    const out = new Set();
    if (uses instanceof Map) {
        for (const [k, v] of uses.entries()) {
            if (Array.isArray(v) ? v.length > 0 : !!v) out.add(String(k).toLowerCase());
        }
    } else if (uses instanceof Set || Array.isArray(uses)) {
        for (const k of uses) out.add(String(k).toLowerCase());
    }
    return out;
}

function itemIsUsed(it, usedSet) {
    const keys = [it.id, it.assetId, it.key, ...(Array.isArray(it.aliases) ? it.aliases : [])];
    return keys.some(k => k && usedSet.has(String(k).toLowerCase()));
}

function itemMatchesEvent(it, evId) {
    const want = String(evId || '').toLowerCase();
    if (!want) return true;
    if (it.eventId && String(it.eventId).toLowerCase() === want) return true;
    return Array.isArray(it.eventIds) && it.eventIds.some(e => String(e || '').toLowerCase() === want);
}

export function renderImagesTab(host, api, ui = {}) {
    const prevCleanup = _hostCleanups.get(host);
    if (typeof prevCleanup === 'function') prevCleanup();

    const M = api.state.memory;
    const m = M && M.mem;
    if (!m) {
        host.innerHTML = '<div class="phx-note">Open a chat to manage its pictures.</div>';
        return { destroy() {} };
    }
    const epoch = api.state.chatEpoch;
    let destroyed = false;
    const alive = () => !destroyed && M.mem === m && api.state.chatEpoch === epoch;
    const s = api.S();
    const lib = api.state.media;
    const nameOf = (id, about = null) => safeCharLabel(api, m, id, { about });
    const castIds = () => visibleCastIds(api, m);
    const tabOf = it => PROFILE_KINDS.includes(it.kind) ? 'profile' : it.role === 'event' ? 'events' : 'saved';
    const vfTokens = new Map();
    const domTokens = new Map();
    const domRev = new Map();
    let lastInboxKeys = [];
    const resolveVf = tok => {
        const s0 = String(tok ?? '');
        if (!s0) return '';
        return vfTokens.has(s0) ? vfTokens.get(s0) : null;
    };
    const tokVal = (raw, sensitive) => {
        const s0 = String(raw ?? '');
        if (!s0) return '';
        if (domRev.has(s0)) return domRev.get(s0);
        const out = tokenizeValue(domTokens, DOM_TOK_PREFIX, s0, sensitive);
        if (out !== s0) domRev.set(s0, out);
        return out;
    };
    const tokId = (raw, extraAbout = []) => tokVal(raw, hasStorageSpoiler(m, raw, extraAbout));
    const evTok = e => tokId(e.id, hiddenMysteryIds(m, e.targets || []));
    const untok = v => resolveToken(domTokens, DOM_TOK_PREFIX, v);
    const toastErr = e => {
        if (!alive()) return;
        const msg = (e && e.message) || e;
        toast('error', redactStorageText(m, msg, storageAboutFor(api, m, { texts: [msg] })));
    };
    const isDiskBusy = () => !!(ui.storage && (ui.storage.loading || ui.storage.busy));
    const isStorageLocked = () => isDiskBusy() || !!(ui.sh && ui.sh.busy);

    ui.picView = ui.picView || 'people';
    ui.b = Object.assign({ kind: 'photo', eventId: '', situation: '', owner: 'shared', desc: '' }, ui.b || {});
    ui.cf = Object.assign({ request: '', owner: '', kind: '', eventId: '', scope: '' }, ui.cf || {});
    ui.pf = Object.assign({ q: '', kind: '', ev: '', show: 'all', status: 'all', folder: '', scope: 'all' }, ui.pf || {});
    ui.zip = Object.assign({ scope: 'chat', includeManifest: true }, ui.zip || {});
    if (ui.vfOpen instanceof Set) ui.vfOpen = new Map([...ui.vfOpen].map(k => [k, true]));
    else if (!(ui.vfOpen instanceof Map)) ui.vfOpen = new Map([['chat', true], ['library', true]]);
    if (!ui.openMap) ui.openMap = new Map();

    const findItem = ref => findMediaItem(api, ref);

    const applyFocusPhoto = ({ final = false } = {}) => {
        if (!ui.focusPhoto) return false;
        const hit = findItem(ui.focusPhoto);
        if (!hit) {
            if (final || lib.scannedAt) ui.focusPhoto = null;
            return false;
        }
        const ownerHidden = isAssetOwnerHidden(m, hit);
        const about = photoAboutIds(m, hit);
        const ownerId = ownerHidden ? '' : resolveAssetOwner(hit, m);
        const inPeople = ownerId === 'shared' || !!(ownerId && castIds().includes(ownerId));
        if (hit.status === 'inbox') ui.picView = 'inbox';
        else if (ownerHidden || !inPeople) ui.picView = 'folders';
        else if (ui.picView !== 'folders') {
            ui.picView = 'people';
            ui.picWho = ownerId;
            ui.picTab = tabOf(hit);
        }
        const pickQ = [hit.assetId, !ownerHidden ? hit.id : '', !ownerHidden ? hit.file : '']
            .find(v => v && !hasStorageSpoiler(m, v, about)) || '';
        ui.pf.q = pickQ;
        ui.pf.kind = '';
        ui.pf.ev = '';
        ui.pf.show = hit.hidden ? 'hidden' : 'all';
        ui.pf.status = hit.dupOf ? 'duplicates' : 'all';
        ui.pf.folder = '';
        ui.pf.scope = 'all';
        ui.metaKey = hit.key;
        ui.focusPhoto = null;
        return true;
    };
    applyFocusPhoto({ final: typeof api.scanMedia !== 'function' && !lib.loading });

    let busy = '';
    let busyTok = null;
    const setBusy = (msg, tok) => { busy = msg || ''; busyTok = busy ? tok : null; };
    const clearBusy = tok => { if (busyTok === tok) { busy = ''; busyTok = null; } };
    let autoScanned = false;
    const refreshBadges = () => {
        if (typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (_e) { /* ignore */ } }
        if (typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (_e) { /* ignore */ } }
    };

    const usesForItem = (uses, it) => {
        if (!uses || typeof uses.get !== 'function' || !it) return [];
        const cands = typeof it === 'string' ? [it] : [it.id, it.assetId, it.key, ...(Array.isArray(it.aliases) ? it.aliases : [])];
        const seenKeys = new Set();
        const seenLists = new Set();
        const seenObjs = new Set();
        const out = [];
        for (const raw of cands) {
            if (!raw) continue;
            const s0 = String(raw);
            for (const k of [s0, s0.toLowerCase()]) {
                if (seenKeys.has(k)) continue;
                seenKeys.add(k);
                const l = uses.get(k);
                if (!Array.isArray(l) || seenLists.has(l)) continue;
                seenLists.add(l);
                for (const u of l) {
                    if (!u) continue;
                    if (typeof u === 'object') {
                        if (seenObjs.has(u)) continue;
                        seenObjs.add(u);
                    }
                    out.push(u);
                }
            }
        }
        return out;
    };

    const usesText = (uses, it, about = []) => {
        const l = usesForItem(uses, it);
        if (!l.length) return 'not used yet';
        const labels = [...new Set(l.map(u => {
            const base = u.title
                ? redactStorageText(m, u.title, about)
                : (Array.isArray(u.members) ? u.members : []).map(x => nameOf(x, about)).join(' & ');
            return base + (u.stamp ? ` (${String(u.stamp).split(' · ')[0]})` : '');
        }))].slice(0, 3).join(', ');
        return `used ${l.length}× · ${labels}`;
    };

    const builderName = () => {
        const ev = ui.b.eventId && Array.isArray(m.events) ? m.events.find(e => e && e.id === ui.b.eventId) : null;
        const ab = ev ? hiddenMysteryIds(m, ev.targets || []) : [];
        if (hasStorageSpoiler(m, ui.b.eventId, ab) || hasStorageSpoiler(m, ui.b.desc, ab) || hasStorageSpoiler(m, ui.b.situation, ab) || isHiddenCharRef(m, ui.b.owner)) {
            return REDACTED;
        }
        const out = schemaName({ kind: ui.b.kind, eventId: ui.b.eventId, situation: String(ui.b.situation || '').split(/[ ,]+/), owner: ui.b.owner, desc: ui.b.desc }) + '.png';
        return redactStorageText(m, out, ab);
    };

    const card = (it, uses, { ownerFirst = false } = {}) => {
        const bDis = busy ? 'disabled' : '';
        const about = photoAboutIds(m, it);
        const ownerHidden = isAssetOwnerHidden(m, it);
        const ownerId = ownerHidden ? HIDDEN_KEEP : resolveAssetOwner(it, m);
        const redOwner = txt => {
            const raw = String(txt == null ? '' : txt);
            return raw ? redactStorageText(m, raw, about) : '';
        };
        const owners = ['', 'shared', ...(ownerHidden ? [HIDDEN_KEEP] : []), ...castIds()];
        const evs = (m.events || []).filter(e => e && e.id);
        const ownerCurTok = ownerId === HIDDEN_KEEP ? HIDDEN_KEEP : tokId(ownerId);
        const ownerSel = `<select class="text_pole" data-mf="owner" title="Whose picture">${owners.map(o => opt(o === HIDDEN_KEEP ? HIDDEN_KEEP : tokId(o), ownerCurTok, o === HIDDEN_KEEP ? `${HIDDEN_MYSTERY_LABEL} (spoiler-safe)` : (o ? nameOf(o) : '— whose? —'))).join('')}</select>`;
        const rawDesc = it.needsDesc ? '' : String(it.desc || '');
        const descHid = (ownerHidden && !!rawDesc.trim()) || hasStorageSpoiler(m, rawDesc, about);
        const rawSit = (it.situation || []).join(', ');
        const sitHid = hasStorageSpoiler(m, rawSit, about);
        const ps = getPhotoState(m, it);
        const rev = effectiveRevealState(it, m, ps);
        const trs = Array.isArray(it.triggers) ? it.triggers : [];
        const trFired = !!(ps && ps.triggerFired);
        const trArmed = trs.length > 0 && !(it.triggerOnce !== false && trFired);
        const ov = it.onViewed;
        const ovOn = !!(ov && ov.enabled && (ov.flag || ov.knows || ov.eventId || ov.beat));
        const isMetaOpen = !!(ui.metaKey && ui.metaKey === it.key);
        const badges = [
            it.assetId ? `<span class="phx-badge phx-badge-est">${esc(it.assetId)}</span>` : '',
            rev === 'locked' ? '<span class="phx-badge phx-badge-err">🔒 locked</span>' : (rev === 'held' ? '<span class="phx-badge phx-badge-warn">⏳ held</span>' : ''),
            trArmed ? `<span class="phx-badge phx-badge-app">⚡ ${esc(trs.length)}</span>` : (trs.length && trFired ? '<span class="phx-badge phx-badge-act">✓ fired</span>' : ''),
            ovOn ? '<span class="phx-badge phx-badge-est">👁 hook</span>' : '',
            it.dupOf ? '<span class="phx-badge phx-badge-warn">dup</span>' : '',
        ].filter(Boolean).join('');
        const rawSrc = it.src === 'folder' || it.src === 'phonesim'
            ? `${it.folder || ''}/${it.file || ''}`
            : `${(hasOwn(SRC_LABEL, it.src) ? SRC_LABEL[it.src] : it.src || 'File')}: ${it.label || it.file || ''}`;
        const schemaDisp = (ownerHidden || descHid || sitHid || hasStorageSpoiler(m, it.desc, about) || hasStorageSpoiler(m, it.eventId, about))
            ? REDACTED
            : redOwner(it.schemaName || '');
        const ruleHtml = it.role === 'event' ? (() => {
            const r = (m.rules || []).find(x => x && x.then && x.then.action === 'photo' && x.then.photo === it.key);
            const nm = Object.create(null);
            for (const c of Object.values(m.cast || {})) if (c && c.id && !BAD_KEYS.has(c.id)) nm[c.id] = nameOf(c.id);
            for (const n of m.networks || []) if (n && n.id && !BAD_KEYS.has(n.id)) nm[n.id] = redactStorageText(m, n.name || n.id);
            return `<div class="phx-prule">${r ? `<small>⚡ ${esc(redactStorageText(m, ruleSummary(r, nm), about))}</small>` : '<small class="phx-warn">No rule yet: it is never sent.</small>'}<button type="button" class="menu_button phx-mini" data-mi="photorule">${r ? 'Edit rule' : '⚡ Add rule'}</button>${r ? '<button type="button" class="menu_button phx-mini" data-mi="unrule" title="Take this photo out of its rule (the rule is turned off)">Remove from rule</button>' : ''}</div>`;
        })() : '';
        const accessHtml = (() => {
            if (typeof api.pictureAccess !== 'function') return '';
            const a = api.pictureAccess(it.key);
            if (!a) return '';
            if (a.ok) {
                const roll = (a.roll || []).map(x => (hasStorageSpoiler(m, x, about) ? HIDDEN_MYSTERY_LABEL : String(x ?? '')));
                return `<small title="The same check the phones use">👁 ${roll.length ? 'In the Photos app of ' + esc(roll.join(', ')) : 'In nobody’s Photos app yet'}${a.ai ? ' · the phone AI may use it' : ''}</small>`;
            }
            return `<small class="phx-warn" title="The same check the phones use">👁 Shown nowhere right now: ${esc(redactStorageText(m, a.why, about))}</small>`;
        })();
        const tokKey = tokId(it.key, about);
        const evOpts = evs.map(e => [evTok(e), '📣 ' + safeEventName(m, e)]);
        const curEvTok = it.eventId ? tokId(it.eventId, about) : '';
        return `<div class="phx-imgcard phx-mcard ${it.status === 'inbox' ? 'is-inbox' : ''} ${isMetaOpen ? 'is-focused' : ''}" data-key="${esc(tokKey)}">
          <img src="${esc(imgSrc(it.url))}" alt="" loading="lazy" data-dim-err="1">
          <div class="phx-mcard-body">
            ${badges ? `<div class="phx-mcard-badges">${badges}</div>` : ''}
            ${ownerFirst ? ownerSel : ''}
            <input class="text_pole" data-mf="desc"${descHid ? ' data-mf-redacted="1"' : ''} value="${esc(descHid ? REDACTED : rawDesc)}" placeholder="${it.needsDesc ? 'What does it show? (2-4 words)' : ''}" title="What it shows (the phone AI reads this)">
            <select class="text_pole" data-mf="role" title="Camera roll: in their Photos app and offered to the AI. Event photo: held (never shown or offered) until its event fires or its photo rule shares it.">${opt('saved', it.role === 'event' ? '' : 'saved', '📁 Camera roll (saved)')}${opt('event', it.role === 'event' ? 'event' : '', '⏳ Event photo (waits for its event)')}</select>
            <div class="phx-row">${ownerFirst ? '' : ownerSel}<select class="text_pole" data-mf="kind" title="Kind">${kindOptionsFor(it.kind).map(([k, l]) => opt(k, it.kind, l)).join('')}</select></div>
            <div class="phx-row"><select class="text_pole" data-mf="share" title="Who may see it">${SHARE_LEVELS.map(([k, l]) => opt(k, it.share, l.split(' (')[0])).join('')}</select>
              <select class="text_pole" data-mf="eventId" title="Belongs to an event (hidden until it fires)">${opt('', curEvTok, 'no event')}${evOpts.map(([v, l]) => opt(v, curEvTok, l)).join('')}</select></div>
            <input class="text_pole" data-mf="situation"${sitHid ? ' data-mf-redacted="1"' : ''} value="${esc(sitHid ? REDACTED : rawSit)}" placeholder="when / where: night, school, rain" title="Situation: place, time, condition (helps the AI pick it for the right moment)">
            ${it.src === 'phonesim' && it.circuit !== 'legacy' ? `<select class="text_pole" data-mwhere ${bDis} title="Where the file lives: this chat's own folder, or the library every chat reads. Moving never makes a second copy.">${it.circuit === 'inbox' ? '<option value="inbox" selected disabled>📥 Inbox (unsorted)</option>' : ''}${opt('chat', it.circuit, '📁 This chat only')}${opt('library', it.circuit, '📚 Library (every chat)')}</select>` : ''}
            <label class="phx-inline" title="Never shown or offered before this story day">Not before day <input class="text_pole" type="number" min="1" style="width:5em" data-mf="notBefore" value="${esc(it.notBefore || '')}"></label>
            ${accessHtml}
            <div class="phx-schema">${it.needsDesc ? '<small class="phx-warn">Needs a description before it can be named</small>' : `<code title="File name by the naming schema">${esc(schemaDisp)}</code>`}${it.named ? ' ✓' : it.needsDesc ? `<button type="button" class="menu_button phx-mini" data-mi="ainame" ${bDis} title="Describe it (reads the picture if Images in AI calls is on)">✨</button>` : `<button type="button" class="menu_button phx-mini" data-mi="rename" ${bDis} title="Save a copy under this name in the phone folders">Rename</button><button type="button" class="menu_button phx-mini" data-mi="ainame" ${bDis} title="Let the phone AI describe and name it">✨</button>`}</div>
            ${ruleHtml}
            ${it.eventId ? `<button type="button" class="menu_button phx-mini" data-mi="openev" data-evid="${esc(curEvTok)}">📣 Open event</button>` : ''}
            <button type="button" class="menu_button phx-mini ${isMetaOpen ? 'is-on' : ''}" data-mi="meta">🧾 Details &amp; triggers</button>
            <small title="${esc(redOwner(it.path || it.url || ''))}">${esc(redOwner(it.id))} · ${esc(usesText(uses, it, about))}</small>
            <small class="phx-dim phx-break">${esc(redOwner(rawSrc))}${it.why ? ' · matched by ' + esc(redactStorageText(m, it.why, about)) : ''}${it.alt ? ' · could also be ' + esc(nameOf(it.alt, about)) : ''}${it.tidiedTo ? ' · copied by Tidy' : ''}</small>
            <div class="phx-row phx-rmrow">${ownerFirst ? `<label class="checkbox_label" title="Tick to give several at once"><input type="checkbox" data-pick="${esc(tokKey)}" ${ui.picked && ui.picked.has(it.key) ? 'checked' : ''}> pick</label>` : ''}${(it.hidden && it.kind !== 'ignore') || it.notHere ? `<button type="button" class="menu_button phx-mini" data-mi="unhide" ${bDis} title="Use it on the phones again">↩ Show again</button>` : `<button type="button" class="menu_button phx-mini" data-mi="hide" ${bDis} title="Hidden in every chat. The file stays.">🚫 Hide</button>${it.circuit === 'chat' ? '' : `<button type="button" class="menu_button phx-mini" data-mi="nothere" ${bDis} title="Not offered in this chat. Other chats keep it. The file stays.">⊘ Not in this chat</button>`}`}${it.src === 'phonesim' ? `<button type="button" class="menu_button phx-mini phx-danger" data-mi="delfile" ${bDis} title="Delete the file from user/images">🗑 Delete file</button>` : ''}${it.manual ? `<button type="button" class="menu_button phx-mini" data-mi="reset" ${bDis} title="Forget your changes to this picture">↺ Reset</button>` : ''}</div>
          </div></div>`;
    };

    const found = () => {
        const pend = typeof api.pendingCast === 'function' ? api.pendingCast() : [];
        const sug = lib.suggestions || [];
        const dismissed = typeof lib.dismissedNames === 'function' ? lib.dismissedNames() : [];
        if (!pend.length && !sug.length && !dismissed.length) return '';
        return `<div class="phx-note phx-found"><b>New characters found</b>
          ${pend.map(c => {
              const cidTok = tokVal(c.id, isHiddenCharRef(m, c.id) || hasStorageSpoiler(m, c.id));
              return `<div class="phx-row"><span>🆕 ${esc(nameOf(c.id))} <small>(from the story)</small></span><button type="button" class="menu_button phx-mini" data-mc="keep" data-id="${esc(cidTok)}">✓ Keep</button><button type="button" class="menu_button phx-mini" data-mc="dismiss" data-id="${esc(cidTok)}">✕ Dismiss</button></div>`;
          }).join('')}
          ${sug.slice(0, 12).map(x => {
              const nmTok = tokId(x.name);
              return `<div class="phx-row"><img class="phx-sugava" src="${esc(imgSrc(x.url))}" alt="" data-dim-err="1"><span>${esc(redactStorageText(m, x.name))} <small>(${x.src === 'card' ? 'character card' : 'persona'})</small></span><button type="button" class="menu_button phx-mini" data-mc="add" data-name="${esc(nmTok)}">＋ Add to cast</button><button type="button" class="menu_button phx-mini" data-mc="nosug" data-name="${esc(nmTok)}" title="Remove from this list (this chat)">✕</button></div>`;
          }).join('')}
          ${pend.length > 1 || sug.length > 1 || dismissed.length ? `<div class="phx-row">${pend.length > 1 ? '<button type="button" class="menu_button phx-mini" data-mc="keepall">✓ Keep all new</button>' : ''}${sug.length > 1 ? `<button type="button" class="menu_button phx-mini" data-mc="nosugall" title="Remove the ${Math.min(12, sug.length)} shown suggestions and show the next ones">✕ Clear these${sug.length > 12 ? ` (${sug.length - 12} more)` : ''}</button>` : ''}${dismissed.length ? `<button type="button" class="menu_button phx-mini" data-mc="sugback">↺ Restore ${dismissed.length} removed</button>` : ''}</div>` : ''}
          <small>Auto-accept new characters: <label class="checkbox_label"><input type="checkbox" data-mc="auto" ${s.autoAcceptCast ? 'checked' : ''}> on</label></small></div>`;
    };

    const runFilter = typeof api.filterAssets === 'function' ? api.filterAssets : filterAssets;
    const runTree = typeof api.buildVirtualTree === 'function' ? api.buildVirtualTree : buildVirtualTree;
    const allOf = (id, { includeDups = false } = {}) => (lib.items || []).filter(it => it && it.circuit !== 'other' && resolveAssetOwner(it, m) === id && (includeDups || !it.dupOf) && it.src !== 'sprite');

    const filtered = (list, uses, { applyScope = false, applyFolder = true, allPool = null } = {}) => {
        const f = ui.pf;
        const wantHidden = f.show === 'hidden';
        const usedIds = buildUsedSet(uses);
        const status = STATUS_FILTERS.some(([k]) => k === f.status) ? f.status : 'all';
        const baseOpts = {
            status,
            folder: applyFolder ? (f.folder || '') : '',
            scope: applyScope ? (f.scope || 'all') : 'all',
            kind: f.kind || '',
            m,
            usedIds,
            includeHidden: wantHidden,
            includeNotes: false,
        };
        let out;
        if (status === 'duplicates' && Array.isArray(allPool) && allPool !== list) {
            const dupKeys = new Set(runFilter(allPool, Object.assign({}, baseOpts, { folder: '', scope: 'all', kind: '' })).map(x => x.key));
            out = runFilter(list, Object.assign({}, baseOpts, { status: 'all' })).filter(it => dupKeys.has(it.key));
        } else {
            out = runFilter(list, baseOpts);
        }
        const q = String(f.q || '').trim().toLowerCase();
        return out.filter(it => {
            if (wantHidden ? !it.hidden : it.hidden) return false;
            if (f.show === 'unused' && itemIsUsed(it, usedIds)) return false;
            if (f.ev && !itemMatchesEvent(it, f.ev)) return false;
            if (q) {
                const about = photoAboutIds(m, it);
                const ownerHidden = isAssetOwnerHidden(m, it);
                const fields = [
                    it.assetId,
                    !ownerHidden ? it.desc : '',
                    !ownerHidden ? it.file : '',
                    !ownerHidden ? it.id : '',
                    it.kind,
                    it.bucket,
                    it.eventId,
                    ...(Array.isArray(it.eventIds) ? it.eventIds : []),
                    ...(Array.isArray(it.situation) ? it.situation : []),
                    ...(Array.isArray(it.tags) ? it.tags : []),
                    ...(!ownerHidden && Array.isArray(it.aliases) ? it.aliases : []),
                    it.appId,
                    it.arcId,
                    !ownerHidden ? it.virtualPath : '',
                ].filter(v => v && !hasStorageSpoiler(m, v, about));
                if (!fields.join(' ').toLowerCase().includes(q)) return false;
            }
            return true;
        });
    };

    const filterBar = (list, { showTreeToggle = false, treeOpen = false, showFolder = true } = {}) => {
        const f = ui.pf;
        const kinds = [...new Set(list.map(it => it.kind).filter(Boolean))];
        const evs = (m.events || []).filter(e => e && e.id);
        const evOpts = evs.map(e => [evTok(e), '📣 ' + safeEventName(m, e)]);
        const curEvTok = f.ev ? tokId(f.ev) : '';
        return `<div class="phx-row phx-pfilter">
          ${showTreeToggle ? `<button type="button" class="menu_button phx-mini ${treeOpen ? 'is-on' : ''}" data-mi="toggletree" aria-pressed="${treeOpen ? 'true' : 'false'}">🗂 ${treeOpen ? 'Hide tree' : 'Folder tree'}</button>` : ''}
          <input class="text_pole" data-pf="q" value="${esc(f.q)}" placeholder="🔍 Search descriptions, files, assetId, places">
          <select class="text_pole" data-pf="kind">${opt('', f.kind, 'any type')}${kinds.map(k => opt(k, f.kind, (hasOwn(KIND_LABEL, k) && KIND_LABEL[k]) || k)).join('')}</select>
          <select class="text_pole" data-pf="ev">${opt('', curEvTok, 'any event')}${evOpts.map(([v, l]) => opt(v, curEvTok, l)).join('')}</select>
          <select class="text_pole" data-pf="show">${opt('all', f.show, 'in use + unused')}${opt('unused', f.show, 'not used yet')}${opt('hidden', f.show, 'hidden / removed')}</select>
        </div>
        <div class="phx-pstats" role="group" aria-label="Status filter">
          ${STATUS_FILTERS.map(([k, l]) => `<button type="button" class="menu_button phx-mini phx-pstat ${f.status === k ? 'is-on' : ''}" data-pstatus="${k}" aria-pressed="${f.status === k ? 'true' : 'false'}">${esc(l)}</button>`).join('')}
          ${showFolder && f.folder ? `<span class="phx-badge phx-badge-app" data-active-folder>📁 ${esc(safeFolderLabel(m, f.folder))}</span><button type="button" class="menu_button phx-mini" data-vfolder="">✕ All folders</button>` : ''}
        </div>`;
    };

    const metaPanelHtml = () => {
        if (!ui.metaKey) return '';
        const it = findItem(ui.metaKey);
        return it ? photoMetaEditorHtml(it, api, ui) : '';
    };

    const dropZone = (who, role, kind, label) => {
        const whoTok = tokId(who);
        return `<label class="phx-drop" data-drop="${esc(whoTok)}" data-role="${esc(role)}" data-kind="${esc(kind)}">⬇ Drop pictures here or click to add ${esc(label)}<input type="file" accept="image/*" multiple hidden data-up="${esc(whoTok)}" data-role="${esc(role)}" data-kind="${esc(kind)}"></label>`;
    };

    const viewFolders = uses => {
        const wantDups = ui.pf.status === 'duplicates';
        const wantHidden = ui.pf.show === 'hidden';
        const pool = (lib.items || []).filter(it => it && it.circuit !== 'other' && it.src !== 'sprite' && (wantDups || !it.dupOf));
        const treeOpen = ui.picFolderTreeOpen !== false;
        const treePool = wantHidden ? pool.filter(it => it.hidden) : pool;
        const tree = treeOpen ? runTree(treePool, { m, scope: ui.pf.scope || 'all', includeHidden: wantHidden }) : null;
        const shown = filtered(pool, uses, { applyScope: true, allPool: pool });
        return `<div class="phx-vtree-layout ${treeOpen ? '' : 'is-no-tree'}">
          ${treeOpen ? virtualTreeHtml(tree, m, { activeFolder: ui.pf.folder, scope: ui.pf.scope || 'all', openSet: ui.vfOpen, tokenMap: vfTokens, showScope: true }) : ''}
          <div class="phx-picmain">
            ${dropZone('', 'saved', '', 'pictures to the Inbox (supports drop-in filename tokens)')}
            ${filterBar(pool, { showTreeToggle: true, treeOpen })}
            ${metaPanelHtml()}
            <div class="phx-imggrid">${shown.slice(0, 120).map(it => card(it, uses)).join('') || `<small>${pool.length ? 'Nothing matches this folder and filter.' : 'No pictures found yet.'}</small>`}</div>
            ${shown.length > 120 ? `<small>…and ${shown.length - 120} more.</small>` : ''}
          </div>
        </div>`;
    };

    const viewPeople = uses => {
        const ids = ['shared', ...castIds()];
        const counts = Object.create(null);
        for (const id of ids) {
            const l = allOf(id).filter(it => !it.hidden);
            counts[id] = {
                saved: l.filter(it => tabOf(it) === 'saved').length,
                events: l.filter(it => tabOf(it) === 'events').length,
                profile: l.filter(it => tabOf(it) === 'profile').length,
            };
        }
        const total = id => counts[id].saved + counts[id].events + counts[id].profile;
        ui.picWho = ui.picWho && ids.includes(ui.picWho) ? ui.picWho : (castIds().find(id => total(id)) || ids[0]);
        const who = ui.picWho;
        const tab = ui.picTab = ui.picTab || 'saved';
        const wantDups = ui.pf.status === 'duplicates';
        const wantHidden = ui.pf.show === 'hidden';
        const mine = allOf(who, { includeDups: wantDups }).filter(it => tabOf(it) === tab);
        const shown = filtered(mine, uses, { allPool: lib.items || [] });
        const c = counts[who];
        const treeOpen = !!ui.picTreeOpen;
        const treePool = wantHidden ? mine.filter(it => it.hidden) : mine;
        const tree = treeOpen ? runTree(treePool, { m, scope: 'all', includeHidden: wantHidden }) : null;
        const tabs = [
            ['saved', `📁 Saved (${c.saved})`, 'Camera roll: shows in their Photos app and is offered to the phone AI'],
            ['events', `⏳ Events (${c.events})`, 'Event photos: kept back until an event or photo rule shares them'],
            ['profile', `🪪 Profile (${c.profile})`, 'Profile photo, wallpaper, overlays, icons, maps'],
        ];
        const drop = tab === 'events' ? dropZone(who, 'event', '', 'event photos for ' + nameOf(who)) : tab === 'profile' ? dropZone(who, 'saved', 'profile', 'a profile photo or wallpaper') : dropZone(who, 'saved', '', 'camera-roll pictures for ' + nameOf(who));
        const kinds = UI_MEDIA_KINDS.map(k => k[0]).filter(k => shown.some(it => it.kind === k));
        const extraKinds = [...new Set(shown.map(it => it.kind).filter(k => k && !kinds.includes(k)))];
        const allKinds = [...kinds, ...extraKinds];
        return `${found()}
          <div class="phx-piclayout">
            <div class="phx-picpeople">${ids.map(id => `<button type="button" class="phx-picperson ${id === who ? 'is-on' : ''}" data-mw="${esc(tokId(id))}"><b>${esc(nameOf(id))}</b><small>${counts[id].saved} saved · ${counts[id].events} events</small></button>`).join('')}</div>
            <div class="phx-picmain">
              <div class="phx-mtabs phx-subtabs">${tabs.map(([k, l, title]) => `<button type="button" class="menu_button phx-mini ${tab === k ? 'is-on' : ''}" data-ptab="${k}" title="${esc(title)}">${esc(l)}</button>`).join('')}</div>
              ${drop}
              ${filterBar(mine, { showTreeToggle: true, treeOpen })}
              ${metaPanelHtml()}
              ${tab === 'events' ? '<small>Event photos wait until their event, trigger condition, or photo rule shares them. Open <b>Details &amp; triggers</b> on any picture to configure triggers or an onViewed hook.</small>' : ''}
              <div class="${treeOpen ? 'phx-vtree-layout' : ''}">
                ${treeOpen ? virtualTreeHtml(tree, m, { activeFolder: ui.pf.folder, scope: 'all', openSet: ui.vfOpen, tokenMap: vfTokens, showScope: false }) : ''}
                <div style="min-width:0">
                  ${allKinds.map(k => `<h4>${esc((hasOwn(KIND_LABEL, k) && KIND_LABEL[k]) || k)} (${shown.filter(it => it.kind === k).length})</h4><div class="phx-imggrid">${shown.filter(it => it.kind === k).map(it => card(it, uses)).join('')}</div>`).join('') || `<small>${mine.length ? 'Nothing matches these filters.' : `No pictures here for ${esc(nameOf(who))} yet. Drop some in above, or name files with their name in any user/images folder.`}</small>`}
                </div>
              </div>
            </div>
          </div>`;
    };

    const viewInbox = uses => {
        const bDis = busy ? 'disabled' : '';
        const wantDups = ui.pf.status === 'duplicates';
        const raw = (lib.items || []).filter(it => it && it.circuit !== 'other' && it.status === 'inbox' && (wantDups || !it.dupOf) && it.src !== 'sprite');
        const list = filtered(raw, uses, { allPool: lib.items || [], applyFolder: false });
        lastInboxKeys = list.slice(0, 120).map(it => it.key);
        ui.picked = ui.picked || new Set();
        const n = ui.picked.size;
        return `<small>Pictures nothing matched to a character. Pick whose they are one by one, tick several and give them all at once, or let the phone AI guess from the folder and file names.</small>
          ${dropZone('', 'saved', '', 'pictures you will sort later')}
          ${filterBar(raw, { showFolder: false })}
          ${metaPanelHtml()}
          ${list.length ? `<div class="phx-row"><button type="button" class="menu_button" data-mi="aimatch" ${bDis}>✨ Sort the Inbox with AI</button><button type="button" class="menu_button" data-mi="inboxname" ${bDis} title="Describe and name the Inbox pictures (reads each picture if Images in AI calls is on); you check every name first">✨ Describe and name</button>
            <span class="phx-bulk">${n ? `${n} picked:` : 'Tick pictures, then:'} <select class="text_pole" data-bulk="owner" ${bDis}>${['', 'shared', ...castIds()].map(o => opt(tokId(o), '', o ? nameOf(o) : 'give to…')).join('')}</select>
            <button type="button" class="menu_button phx-mini" data-mi="pickall">Pick all ${Math.min(list.length, 120)}</button>${n ? '<button type="button" class="menu_button phx-mini" data-mi="picknone">Clear</button>' : ''}</span></div>` : ''}
          <div class="phx-imggrid">${list.slice(0, 120).map(it => card(it, uses, { ownerFirst: true })).join('') || '<small>The Inbox is empty.</small>'}</div>${list.length > 120 ? `<small>…and ${list.length - 120} more.</small>` : ''}`;
    };

    const viewNeeded = () => {
        const bDis = busy ? 'disabled' : '';
        const list = typeof api.neededPhotos === 'function' ? api.neededPhotos() : [];
        return `<small>Photos the phones showed that have no picture yet. Generate one from the post or chat around it, drop in a file, or point it at a picture you already have. It then shows everywhere that photo appears.</small>
          ${list.length > 1 ? `<div class="phx-row"><button type="button" class="menu_button" data-ng="*" ${bDis}>🎨 Generate all ${list.length}</button></div>` : ''}
          ${list.map(x => {
            const owHid = isHiddenCharRef(m, x.owner);
            const about = storageAboutFor(api, m, { refs: [x.owner], texts: [x.id, ...(x.where || [])] });
            const idTok = tokId(x.id, about);
            const owTok = tokVal(x.owner, owHid || hasStorageSpoiler(m, x.owner, about));
            const pool = typeof lib.of === 'function' ? lib.of(x.owner, ['photo', 'selfie', 'post', 'news', 'meme']).slice(0, 80) : [];
            const descTxt = owHid ? REDACTED : redactStorageText(m, x.desc, about);
            return `<div class="phx-imgrow"><div class="phx-imgph">📷</div><div class="phx-imgmain"><b>${esc(descTxt)}</b><small>${esc(nameOf(x.owner))} · in ${esc((x.where || []).map(w => redactStorageText(m, w, about)).join(', '))}${x.stamp ? ' · ' + esc(x.stamp) : ''}</small><small class="phx-dim phx-break">id: ${esc(redactStorageText(m, x.id, about))}</small></div>
              <div class="phx-col"><button type="button" class="menu_button phx-mini" data-ng="${esc(idTok)}" ${bDis} title="The phone AI writes a prompt from the post or chat around it, then the picture is generated">🎨 Generate</button><label class="menu_button phx-mini phx-upload">⬆ Choose file<input type="file" accept="image/*" hidden data-need="${esc(idTok)}" data-owner="${esc(owTok)}"></label>
              ${pool.length ? `<select class="text_pole" data-needpick="${esc(idTok)}">${opt('', '', 'use a picture I have…')}${pool.map(it => {
                  const pAb = photoAboutIds(m, it);
                  const pLbl = isAssetOwnerHidden(m, it) ? REDACTED : redactStorageText(m, it.desc, pAb).slice(0, 50);
                  return opt(tokId(it.key, pAb), '', pLbl);
              }).join('')}</select>` : ''}</div></div>`;
        }).join('') || '<small>Nothing missing. Every photo on the phones has a picture.</small>'}`;
    };

    const viewEvents = uses => {
        const evs = (m.events || []).filter(e => e && e.id);
        const fired = new Set((m.eventLog || []).map(l => l && l.eventId));
        return `<small>Pictures for planned events (news photos, flyers, CCTV stills). They stay hidden from the phone AI until the event fires, then show up in its news or messages. Like events themselves, they can carry subtle clues, never reveals.</small>
          ${metaPanelHtml()}
          ${evs.map(e => {
            const eTok = evTok(e);
            const pics = (lib.items || []).filter(it => it && it.circuit !== 'other' && itemMatchesEvent(it, e.id) && !it.hidden && !it.dupOf);
            return `<div class="phx-row"><h4 style="margin:6px 0;flex:1">📣 ${esc(safeEventName(m, e))} <small>${fired.has(e.id) ? 'fired' : 'not fired yet'} · ${pics.length} picture${pics.length === 1 ? '' : 's'}</small></h4><button type="button" class="menu_button phx-mini" data-mi="openev" data-evid="${esc(eTok)}">Open event</button></div>
              <div class="phx-row"><label class="menu_button phx-mini phx-upload">⬆ Add picture<input type="file" accept="image/*" multiple hidden data-evup="${esc(eTok)}"></label></div>
              <div class="phx-imggrid">${pics.map(it => card(it, uses)).join('')}</div>`;
        }).join('') || '<small>No events yet. Make one in Automations, then attach pictures here or with the event field on any picture.</small>'}`;
    };

    const viewGenerated = () => {
        const bDis = busy ? 'disabled' : '';
        const done = Object.entries(m.images || {}).filter(([, v]) => v && typeof v === 'object').sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
        const wait = m.imageSlots || [];
        const genDkeys = new Map();
        const why = Object.assign(Object.create(null), { limit: 'over the limit', manual: 'waiting for you', later: 'you said later', failed: 'failed last time' });
        return `${s.images && s.images.enabled ? '' : '<div class="phx-note">Picture generation is off. Turn it on in 🎨 Picture generation settings above. You can still manage pictures made earlier.</div>'}
        <h4>Waiting to be generated (${wait.length})</h4>
        ${wait.map((x, i) => {
            const owHid = isHiddenCharRef(m, x.owner);
            const about = storageAboutFor(api, m, { refs: [x.owner] });
            return `<div class="phx-imgrow"><div class="phx-imgph">📷</div><div class="phx-imgmain"><b>${esc(owHid ? REDACTED : redactStorageText(m, x.desc, about))}</b><small>${esc(x.use)} · ${esc(nameOf(x.owner))}’s phone · ${esc((hasOwn(why, x.reason) && why[x.reason]) || '')}</small>${x.near ? `<small class="phx-imgnear">${esc(owHid ? REDACTED : redactStorageText(m, x.near, about))}</small>` : ''}</div>
          <div class="phx-col"><button type="button" class="menu_button" data-im="gen" data-i="${i}" ${bDis}>🎨 Generate</button><button type="button" class="menu_button" data-im="drop" data-i="${i}">Dismiss</button></div></div>`;
        }).join('') || '<small>Nothing waiting.</small>'}
        ${wait.length > 1 ? `<div class="phx-row"><button type="button" class="menu_button" data-im="genall" ${bDis}>🎨 Generate all</button><button type="button" class="menu_button" data-im="dropall" ${bDis}>Dismiss all</button></div>` : ''}
        <h4>Generated in this chat (${done.length})</h4>
        <div class="phx-imggrid">${done.map(([id, v]) => {
            const owHid = isHiddenCharRef(m, v.owner);
            const about = storageAboutFor(api, m, { refs: [v.owner], keys: [v.url] });
            const idTok = tokId(id, about);
            const dk = safeDomKey(id, genDkeys);
            return `<div class="phx-imgcard"><img src="${esc(imgSrc(v.url))}" alt="" loading="lazy" data-dim-err="1"><div><b>${esc(owHid ? REDACTED : redactStorageText(m, v.desc || id, about))}</b><small>${esc(v.use || '')} · ${esc(nameOf(v.owner))} · day ${esc(v.day ?? '?')}</small>
          <details data-dkey="pic-gen-prompt-${esc(dk)}"><summary>Prompt</summary><small>${esc(owHid ? REDACTED : redactStorageText(m, v.prompt || '', about))}</small></details>
          <div class="phx-row"><button type="button" class="menu_button phx-mini" data-im="redo" data-id="${esc(idTok)}" ${bDis}>↻ Redo</button><button type="button" class="menu_button phx-mini" data-im="del" data-id="${esc(idTok)}" ${bDis}>🗑</button></div></div></div>`;
        }).join('') || '<small>No generated pictures yet.</small>'}</div>`;
    };

    function storagePanel(st, curS) {
        if (st.loading) return '<div class="phx-note phx-storage"><small>⏳ Measuring…</small></div>';
        if (st.error) return `<div class="phx-note phx-storage phx-warn">${esc(redactStorageText(m, st.error, storageAboutFor(api, m, { texts: [st.error] })))}</div>`;
        const r = st.report; const f = r.fmt; const p = st.plan;
        const stDis = isStorageLocked() ? 'disabled' : '';
        const red = (txt, opts = {}) => redactStorageText(m, txt, storageAboutFor(api, m, Object.assign({ texts: [txt] }, opts)));
        return `<div class="phx-note phx-storage"><b>🗄 Picture storage</b>
          <div class="phx-grid2"><div>📁 This chat <code>${esc(red(r.chatFolder || '–'))}</code><br><b>${esc(r.chat.files)}</b> files · ${esc(f(r.chat.size))}</div><div>📚 Library <code>PhoneSim_library</code><br><b>${esc(r.library.files)}</b> files · ${esc(f(r.library.size))}</div></div>
          ${r.largest.length ? `<small>Largest: ${r.largest.map(x => `${esc(red(x.file, { keys: [x.key, x.file], refs: [x.owner] }))} (${esc(f(x.size))})`).join(', ')}</small>` : ''}
          <div class="phx-row"><label class="checkbox_label" title="Resize big photos when they are uploaded, generated or moved in. GIFs and transparent pictures keep their format."><input type="checkbox" data-mi="shrink" ${curS.photos.shrink !== false ? 'checked' : ''}> Shrink photos over</label><input class="text_pole" type="number" min="512" max="8192" step="256" style="flex:0 0 6.5em;width:6.5em" data-mi="shrinkmax" value="${esc(curS.photos.shrinkMax || 2048)}"><small>px on the long side</small></div>
          ${r.duplicates ? `<div class="phx-row">⚠ ${esc(r.duplicates)} picture${r.duplicates === 1 ? ' is' : 's are'} stored more than once (${esc(f(r.dupBytes))}). <button type="button" class="menu_button phx-mini" data-mi="dedupe" ${stDis}>Merge duplicates</button></div>` : '<div><small>✓ No duplicates.</small></div>'}
          ${r.legacyFiles ? `<h4>Old layout: ${esc(r.legacyFiles)} files in ${esc(r.legacy.length)} folders</h4>
            <small>Before 4.26 each character had up to four folders. Prefer Safe Migrate above for canonical rename-proof names, or preview the legacy reorganize below.</small>
            ${p ? `<div class="phx-plan"><b>Preview</b><ul>
                <li>${esc(p.toChat)} files → <code>${esc(red(p.chatFolder))}</code></li><li>${esc(p.toLibrary)} files → <code>PhoneSim_library</code></li>
                <li>${esc(p.duplicates)} duplicates merged (${esc(f(p.saved))} freed of ${esc(f(p.total))})</li>
                ${p.idFixes.length ? `<li>Id spellings unified: ${esc(p.idFixes.map(x => red(x)).join(', '))}</li>` : ''}
                ${p.noOwner.length ? `<li>No matching character (kept under that name): ${esc(p.noOwner.map(x => red(x)).join(', '))}</li>` : ''}
                ${p.refs ? `<li>${esc(p.refs)} files are referenced by this chat's phones; those references are updated</li>` : ''}
                ${p.skipped.length ? `<li>Left for later (other chats): ${p.skipped.map(x => esc(red(x.folder, { keys: [x.folder], refs: [x.owner] }))).join(', ')}</li>` : ''}
                ${p.failed.length ? `<li class="phx-warn">${esc(p.failed.length)} files could not be read and stay where they are</li>` : ''}
              </ul>${p.moves.length ? `<button type="button" class="menu_button" data-mi="reorgapply" ${stDis}>✓ Reorganize now</button>` : '<small>Nothing to move for this chat.</small>'}</div>`
            : `<button type="button" class="menu_button" data-mi="reorgplan" ${stDis}>🔍 Preview Reorganize</button>`}` : '<div><small>✓ No files left in the old layout.</small></div>'}
          ${st.last && st.last.errors && st.last.errors.length ? `<details data-dkey="pic-reorg-errors"><summary class="phx-warn">${esc(st.last.errors.length)} files could not be moved</summary><small>${st.last.errors.map(e => esc(red(e))).join('<br>')}</small></details>` : ''}
          ${(r.others || []).length ? `<h4>Other chats' folders</h4>${r.others.map(o => {
              const fTok = tokId(o.folder);
              const delDis = o.exists === false ? stDis : 'disabled title="Could not verify whether this chat still exists"';
              return `<div class="phx-row"><span style="flex:1"><code>${esc(red(o.folder, { keys: [o.folder] }))}</code> · ${esc(o.files)} files · ${esc(red(o.name))}${o.exists === false ? ' · <b class="phx-warn">chat not found</b>' : o.exists === true ? ' · chat exists' : ' · <small>status unknown</small>'}</span>${o.exists === true ? '' : `<button type="button" class="menu_button phx-mini phx-danger" data-mi="delchatfolder" data-folder="${esc(fTok)}" ${delDis}>🗑 Delete</button>`}</div>`;
          }).join('')}` : ''}
          <div class="phx-row"><button type="button" class="menu_button phx-mini" data-mi="split" ${stDis} title="For a branch: copy the shared pictures into a folder for this chat only">✂ Split this chat's pictures from its branch family</button></div>
          ${st.busy ? `<div class="phx-stbusy">⏳ ${esc(st.busy)}</div>` : ''}
        </div>`;
    }

    function createForm() {
        const c = ui.cf;
        const bDis = busy ? 'disabled' : '';
        const evs = (m.events || []).filter(e => e && e.id);
        const evOpts = evs.map(e => [evTok(e), '📣 ' + safeEventName(m, e)]);
        const curEvTok = c.eventId ? tokId(c.eventId) : '';
        const curOwTok = c.owner ? tokId(c.owner) : '';
        return `<div class="phx-note phx-create"><b>＋ Create a picture with AI</b> <small>One phone AI call writes the prompt and the file name, one image call paints it. It is saved under the naming schema.</small>
          <textarea class="text_pole" rows="2" data-cf="request" placeholder="e.g. Maya doing a happy little dance in the school hallway">${esc(c.request)}</textarea>
          <div class="phx-row"><select class="text_pole" data-cf="owner">${opt('', curOwTok, 'whose: let the AI decide')}${['shared', ...castIds()].map(o => opt(tokId(o), curOwTok, nameOf(o))).join('')}</select>
            <select class="text_pole" data-cf="kind">${opt('', c.kind, 'type: let the AI decide')}${Object.keys(KIND_TYPE).filter(k => k !== 'expression').map(k => opt(k, c.kind, KIND_TYPE[k])).join('')}</select>
            <select class="text_pole" data-cf="eventId">${opt('', curEvTok, 'no event')}${evOpts.map(([v, l]) => opt(v, curEvTok, l)).join('')}</select>
            <select class="text_pole" data-cf="scope">${opt('chat', c.scope || s.photos.scope, 'this chat only')}${opt('story', c.scope || s.photos.scope, 'all chats')}</select></div>
          <div class="phx-row"><button type="button" class="menu_button" data-mi="createGo" ${bDis}>🎨 Create</button>${api.estimateCall ? `<span class="phx-est">${esc(api.estimateCall('pictures', { images: 1 }).badge)}</span>` : ''}<button type="button" class="menu_button" data-mi="createX">Cancel</button></div></div>`;
    }

    const draw = () => {
        if (!alive()) return;
        vfTokens.clear();
        domTokens.clear();
        domRev.clear();
        lastInboxKeys = [];
        clearPhotoMetaTokens(ui);
        clearStorageTokens(ui);
        if (!lib.scannedAt && !autoScanned) {
            if (lib.loading) {
                autoScanned = true;
                const finishLoad = () => { if (!alive()) return; applyFocusPhoto({ final: true }); draw(); };
                Promise.resolve(lib.loading).then(finishLoad, finishLoad);
            } else if (typeof api.scanMedia === 'function') {
                autoScanned = true;
                const scanTok = Symbol('scan');
                setBusy('Looking for pictures…', scanTok);
                const finishScan = () => { clearBusy(scanTok); if (!alive()) return; applyFocusPhoto({ final: true }); draw(); };
                Promise.resolve().then(() => api.scanMedia()).then(finishScan, finishScan);
            }
        }
        const snap = captureUiState(host);
        const bDis = busy ? 'disabled' : '';
        const uses = typeof api.photoUses === 'function' ? api.photoUses() : new Map();
        const items = lib.items || [];
        const live = items.filter(it => it && !it.hidden && !it.dupOf && it.src !== 'sprite');
        const matched = live.filter(it => !!resolveAssetOwner(it, m));
        const owners = new Set(matched.map(it => resolveAssetOwner(it, m)).filter(o => o && o !== 'shared'));
        const inbox = (lib.inbox || []).length;
        const needed = typeof api.neededPhotos === 'function' ? api.neededPhotos().length : 0;
        const tidyable = items.filter(it => it && it.src === 'folder' && !!resolveAssetOwner(it, m) && !it.hidden && !it.dupOf && !it.tidiedTo && it.kind !== 'expression').length;
        const storeItems = (lib.store && lib.store.items) || {};
        const copiesFromYours = Object.values(storeItems).some(v => v && v.from && !/^\/?user\/images\/PhoneSim/i.test(safeDecode(v.from)));
        const unnamed = items.filter(it => it && !it.named && !it.hidden && !it.dupOf && (it.src === 'folder' || it.src === 'phonesim') && it.kind !== 'expression' && !/^profile__|^ui__/.test(it.file || '')).length;
        const v = ui.picView;
        const evs = (m.events || []).filter(e => e && e.id);
        const bEvOpts = evs.map(e => [evTok(e), safeEventName(m, e)]);
        const bEvCur = ui.b.eventId ? tokId(ui.b.eventId) : '';
        const bOwCur = ui.b.owner ? tokId(ui.b.owner) : '';
        const tabs = [
            ['people', '👤 People'],
            ['folders', '🗂 Folders'],
            ['inbox', `📥 Inbox (${inbox})`],
            ['needed', `📷 Needed (${needed})`],
            ['events', '📣 Event pictures'],
            ['generated', '🎨 Generated'],
            ['storage', '🗄 Storage & Health'],
        ];
        const zipSkip = ui.zipLast && Array.isArray(ui.zipLast.skipped) && ui.zipLast.skipped.length
            ? `<details class="phx-note" data-dkey="pic-zip-skip"><summary><small>📦 Last ZIP export skipped ${esc(ui.zipLast.skipped.length)} file${ui.zipLast.skipped.length === 1 ? '' : 's'}</small></summary><ul class="phx-sh-list">${ui.zipLast.skipped.map(x => {
                const ab = storageAboutFor(api, m, { keys: [x && x.key], texts: [x && x.reason] });
                return `<li class="phx-break"><code>${esc(redactStorageText(m, (x && x.key) || '', ab))}</code> — ${esc(redactStorageText(m, (x && x.reason) || '', ab))}</li>`;
            }).join('')}</ul></details>`
            : '';
        const bodyHtml = v === 'folders' ? viewFolders(uses)
            : v === 'inbox' ? viewInbox(uses)
            : v === 'needed' ? viewNeeded()
            : v === 'events' ? viewEvents(uses)
            : v === 'generated' ? viewGenerated()
            : v === 'storage' ? storageHealthHtml(api, ui, { diskHtml: ui.storage ? storagePanel(ui.storage, s) : '' })
            : viewPeople(uses);
        host.innerHTML = `
          ${recoveredBackupBannerHtml(api, { showJump: v !== 'storage' })}
          ${v !== 'storage' ? mediaStoreErrorBannerHtml(api, m) : ''}
          <div class="phx-note"><b>${live.length} pictures found</b>, ${matched.length} matched to ${owners.size} characters${inbox ? `, ${inbox} in the Inbox` : ''}${needed ? `, ${needed} photos still need a picture` : ''}.
            <small>Scanned: PhoneSim folders, every folder in user/images, character cards, personas, DES portraits and sprites. Files are never moved by a scan. This chat's pictures live in <code>${esc(redactStorageText(m, (api.state.store && api.state.store.chatFolder) || '(open a chat)'))}</code>; <code>PhoneSim_library</code> holds only what you share with every chat. Each file is stored once.</small>${busy ? `<div><small>⏳ ${esc(busy)}</small></div>` : ''}</div>
          <div class="phx-row">
            <button type="button" class="menu_button" data-mi="rescan" ${bDis}>🔄 Rescan</button>
            <button type="button" class="menu_button" data-mi="create" title="Describe a picture; the phone AI writes the prompt and name, then it is generated and installed">＋ Create with AI</button>
            <button type="button" class="menu_button phx-mini" data-mi="imgstyle" ${bDis} title="Propose an image generation style prompt matching this story's world">✨ Suggest image style</button>
            ${unnamed ? `<button type="button" class="menu_button" data-mi="ainameall" ${bDis} title="The phone AI describes each picture and renames it to the naming schema (copies; originals stay until you remove them)">✨ Name ${unnamed} with AI</button>` : ''}
            <label title="Where new camera-roll pictures (uploads, generated, created) are saved">New camera-roll pictures: <select class="text_pole" data-mi="scope">${opt('chat', s.photos.scope, 'this chat only')}${opt('story', s.photos.scope, 'the library (every chat)')}</select></label>
            <button type="button" class="menu_button" data-mi="tidy" ${tidyable && !busy ? '' : 'disabled'} title="Copy matched pictures from your own folders into this chat's folder with phone names">🧹 Move into this chat (${tidyable})</button>
            ${copiesFromYours ? `<button type="button" class="menu_button" data-mi="restoreorig" ${bDis} title="Older versions deleted the originals after copying. This puts any missing ones back in their own folder from the phone's copy.">♻️ Put back originals</button>` : ''}
            <button type="button" class="menu_button ${v === 'storage' ? 'is-on' : ''}" data-mi="storage" title="Storage health, safe migration, rolling backup, sizes, and legacy folders">🗄 Storage &amp; clean-up</button>
            <label class="checkbox_label" title="The phone AI sees a short list of existing photos and picks one when someone shares a picture"><input type="checkbox" data-mi="offer" ${s.photos.offerToAI ? 'checked' : ''}> Offer these photos to the phone AI</label>
            <label class="checkbox_label" title="Each phone's Photos app also shows that character's own photos and selfies from your folders"><input type="checkbox" data-mi="roll" ${s.photos.rollLibrary ? 'checked' : ''}> Photos app shows saved pictures</label>
          </div>
          ${mediaToolsBarHtml(ui, { disabled: !!busy })}
          ${zipSkip}
          ${triggerResultHtml(ui.trigResult, api, m)}
          ${ui.picCreate ? createForm() : ''}
          ${dropInGuideHtml()}
          <details class="phx-guide" data-dkey="pic-guide"><summary>📛 Legacy naming builder (v4.19)</summary>
            <p><code>TYPE__event-situation-character-short_description.ext</code>, for example <code>GIF__school-maya-happy_dance.gif</code>, <code>SOCIAL__rooftop-night-jordan-city_view.png</code>.</p>
            <div class="phx-row phx-builder">
              <select class="text_pole" data-b="kind">${Object.keys(KIND_TYPE).filter(k => k !== 'expression').map(k => opt(k, ui.b.kind, KIND_TYPE[k])).join('')}</select>
              <select class="text_pole" data-b="eventId">${opt('', bEvCur, 'no event')}${bEvOpts.map(([val, lbl]) => opt(val, bEvCur, lbl)).join('')}</select>
              <input class="text_pole" data-b="situation" value="${esc(ui.b.situation)}" placeholder="situation: school, night">
              <select class="text_pole" data-b="owner">${['shared', ...castIds()].map(o => opt(tokId(o), bOwCur, nameOf(o))).join('')}</select>
              <input class="text_pole" data-b="desc" value="${esc(ui.b.desc)}" placeholder="1-3 words: happy dance">
            </div>
            <div class="phx-row"><code class="phx-bout">${esc(builderName())}</code><button type="button" class="menu_button phx-mini" data-mi="copyname">Copy</button></div>
          </details>
          <div class="phx-mtabs phx-subtabs">${tabs.map(([k, l]) => `<button type="button" class="menu_button phx-mini ${v === k ? 'is-on' : ''}" data-pv="${k}">${esc(l)}</button>`).join('')}</div>
          <div class="phx-picbody">${bodyHtml}</div>`;
        bindDetailsMemory(host, ui.openMap, { apply: true });
        restoreUiState(host, snap);
    };

    const after = () => {
        if (!alive()) return;
        if (typeof api.rebuildEngine === 'function') api.rebuildEngine();
        if (typeof api.refreshPopout === 'function') api.refreshPopout();
        refreshBadges();
        draw();
    };

    const updateBuilderOut = () => {
        const o = typeof host.querySelector === 'function' ? host.querySelector('.phx-bout') : null;
        if (o) o.textContent = builderName();
    };

    const onImgError = ev => {
        const t = ev && ev.target;
        if (!t || String(t.tagName || '').toUpperCase() !== 'IMG') return;
        if (t.dataset && t.dataset.dimErr) {
            if (t.style) t.style.opacity = '0.2';
            if (t.classList) t.classList.add('is-img-err');
        }
    };
    const onFocusOut = ev => {
        if (!alive()) return;
        handlePhotoMetaFocusOut(ev, api, ui);
        const t = ev && ev.target;
        if (!t || !t.dataset || t.type !== 'number') return;
        if (t.dataset.mi === 'shrinkmax' && isBadNumber(t)) t.value = String(s.photos.shrinkMax || 2048);
        if (t.dataset.mf === 'notBefore' && isBadNumber(t, { allowBlank: true })) {
            const cardEl = t.closest && t.closest('[data-key]');
            const ck = cardEl ? untok(cardEl.dataset.key) : null;
            const cur = ck && lib.byKey ? lib.byKey.get(ck) : null;
            t.value = (cur && cur.notBefore) ? String(cur.notBefore) : '';
        }
    };
    const onInput = ev => {
        if (!alive()) return;
        const t = ev && ev.target;
        if (!t || !t.dataset) return;
        if (t.dataset.b && B_KEYS.has(t.dataset.b)) {
            const k = t.dataset.b;
            const v = (k === 'eventId' || k === 'owner') ? untok(t.value) : t.value;
            if (v !== null) { ui.b[k] = v; updateBuilderOut(); }
        }
        if (t.dataset.cf && CF_KEYS.has(t.dataset.cf)) {
            const k = t.dataset.cf;
            const v = (k === 'eventId' || k === 'owner') ? untok(t.value) : t.value;
            if (v !== null) ui.cf[k] = v;
        }
        if (t.dataset.pf === 'q') {
            ui.pf.q = t.value;
            clearTimeout(ui.pfT);
            ui.pfT = setTimeout(() => {
                if (!alive()) return;
                const pos = t.selectionStart;
                draw();
                const q = host.querySelector('[data-pf="q"]');
                if (q && typeof q.focus === 'function') { q.focus(); try { q.setSelectionRange(pos, pos); } catch (_e) { /* ignore */ } }
            }, 300);
            if (ui.pfT && typeof ui.pfT.unref === 'function') ui.pfT.unref();
        }
    };
    const dropOf = ev => ev && ev.target && ev.target.closest && ev.target.closest('.phx-drop');
    const onDragOver = ev => { const d = dropOf(ev); if (!d) return; ev.preventDefault(); ev.stopPropagation(); d.classList.add('is-over'); };
    const onDragLeave = ev => { const d = dropOf(ev); if (d) d.classList.remove('is-over'); };
    const onDrop = async ev => {
        const d = dropOf(ev); if (!d || !alive()) return;
        ev.preventDefault(); ev.stopPropagation(); d.classList.remove('is-over');
        if (busy) return;
        const files = [...((ev.dataTransfer && ev.dataTransfer.files) || [])].filter(f => /^image\//.test(f.type));
        if (!files.length) return toast('info', 'Only picture files can be dropped here.');
        const owner = untok(d.dataset.drop);
        if (owner === null) return;
        let rows = null;
        try {
            rows = await uploadDetails(files, owner, api, m, { role: d.dataset.role || 'saved', kind: d.dataset.kind || '' });
        } catch (e) { toastErr(e); return; }
        if (!rows || !alive() || busy) return;
        const tok = Symbol('drop');
        setBusy(`Uploading ${rows.length}…`, tok); draw();
        try {
            for (const r of rows) { if (!alive()) return; await api.uploadPicture(r.file, Object.assign({ owner }, r)); }
            if (!alive()) return;
            toast('success', 'Saved to your phone pictures.');
        } catch (e) { toastErr(e); }
        finally { clearBusy(tok); }
        after();
    };
    const onChange = async ev => {
        if (!alive()) return;
        const t = ev && ev.target;
        if (!t || !t.dataset) return;
        if (typeof t.closest === 'function' && t.closest('[data-pm-key]')) {
            if (await handlePhotoMetaChange(ev, api, ui, { alive, after })) return;
            if (!alive()) return;
        }
        if (handleStorageChange(ev, api, ui, { alive, draw })) return;
        if (t.dataset.zip === 'scope' && ['chat', 'library', 'all'].includes(t.value)) { ui.zip.scope = t.value; return; }
        if (t.dataset.zip === 'manifest') { ui.zip.includeManifest = !!t.checked; return; }
        const cardEl = t.closest && t.closest('[data-key]');
        if (t.dataset.mwhere !== undefined && cardEl) {
            if (busy) return;
            const key = untok(cardEl.dataset.key);
            if (!key || BAD_KEYS.has(key)) return;
            const tok = Symbol('mwhere');
            setBusy(t.value === 'library' ? 'Moving it to the library…' : 'Moving it into this chat…', tok); draw();
            try { await api.refileMedia(key, t.value); } catch (e) { toastErr(e); }
            finally { clearBusy(tok); }
            if (!alive()) return;
            return after();
        }
        if (t.dataset.mi === 'shrink') { s.photos.shrink = !!t.checked; api.saveSettings(); return; }
        if (t.dataset.mi === 'shrinkmax') {
            if (isBadNumber(t)) { t.value = String(s.photos.shrinkMax || 2048); return; }
            s.photos.shrinkMax = Math.max(512, Math.min(8192, Math.round(Number(t.value))));
            t.value = String(s.photos.shrinkMax);
            api.saveSettings(); return;
        }
        if (t.dataset.mf && cardEl) {
            const f = t.dataset.mf;
            const key = untok(cardEl.dataset.key);
            if (!MF_KEYS.has(f) || !key || BAD_KEYS.has(key)) return;
            if (t.dataset.mfRedacted === '1' && String(t.value ?? '').trim() === REDACTED) return;
            let val = t.value;
            if (f === 'owner') {
                if (val === HIDDEN_KEEP) return;
                val = untok(val);
                if (val === null || BAD_KEYS.has(val)) return;
            } else if (f === 'eventId') {
                val = untok(val);
                if (val === null) return;
            }
            if (f === 'tags' || f === 'situation') val = String(val || '').split(/[,]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
            if (f === 'notBefore') {
                if (isBadNumber(t, { allowBlank: true })) {
                    const cur0 = lib.byKey && lib.byKey.get(key);
                    t.value = (cur0 && cur0.notBefore) ? String(cur0.notBefore) : '';
                    return;
                }
                val = Number(val) > 0 ? Math.round(Number(val)) : null;
            }
            const cur = (lib.byKey && lib.byKey.get(key)) || findItem(key);
            let patch;
            if (f === 'owner') {
                patch = { owner: val, ownerUid: (!val || val === 'shared') ? '' : (uidForChar(m, val) || '') };
            } else if (f === 'eventId') {
                const curEvs = cur && Array.isArray(cur.eventIds) ? cur.eventIds.filter(Boolean) : [];
                if (curEvs.length > 1) {
                    const prevPrimary = (cur && cur.eventId) || curEvs[0] || '';
                    const others = curEvs.filter(x => x !== prevPrimary && x !== val);
                    const nextEvs = val ? [val, ...others] : others;
                    patch = { eventId: nextEvs[0] || '', eventIds: nextEvs };
                } else {
                    patch = { eventId: val };
                }
            } else {
                patch = { [f]: val };
            }
            let savedOk = false;
            t.disabled = true;
            try {
                if (META_MF_KEYS.has(f) && typeof api.saveAssetMeta === 'function') {
                    const ref = saveRefFor(api, cur, key);
                    if (ref) {
                        const res = await api.saveAssetMeta(ref, patch);
                        savedOk = !!(res && (!res.key || res.key === key));
                    } else if (key.includes('?') && typeof lib.setOverride === 'function') {
                        await lib.setOverride(key, patch);
                        savedOk = true;
                    }
                } else {
                    await lib.setOverride(key, patch);
                    savedOk = true;
                }
            } catch (e) {
                toastErr(e);
                if (alive()) draw();
                return;
            } finally {
                t.disabled = false;
            }
            if (!alive()) return;
            if (!savedOk) {
                toast('warning', 'Could not save picture change.');
                draw();
                return;
            }
            if (f === 'chat' && cur && cur.src === 'phonesim') {
                const tok = Symbol('refile');
                setBusy('Moving it to the right folder…', tok); draw();
                try { await api.refileMedia(key); } catch (e) { toastErr(e); }
                finally { clearBusy(tok); }
                if (!alive()) return;
            }
            if (f === 'desc' || f === 'tags') {
                const fresh = (lib.byKey && lib.byKey.get(key)) || cur;
                const ab = fresh ? photoAboutIds(m, fresh) : [];
                const textVal = f === 'tags' ? val.join(', ') : String(val || '');
                const needsRedact = (f === 'desc' && fresh && isAssetOwnerHidden(m, fresh) && !!textVal.trim())
                    || hasStorageSpoiler(m, textVal, ab);
                if (needsRedact) return after();
                delete t.dataset.mfRedacted;
                if (typeof api.rebuildEngine === 'function') api.rebuildEngine();
                return;
            }
            delete t.dataset.mfRedacted;
            return after();
        }
        if (t.dataset.b && B_KEYS.has(t.dataset.b)) {
            const k = t.dataset.b;
            const v = (k === 'eventId' || k === 'owner') ? untok(t.value) : t.value;
            if (v !== null) { ui.b[k] = v; updateBuilderOut(); }
            return;
        }
        if (t.dataset.cf && CF_KEYS.has(t.dataset.cf)) {
            const k = t.dataset.cf;
            const v = (k === 'eventId' || k === 'owner') ? untok(t.value) : t.value;
            if (v !== null) ui.cf[k] = v;
            return;
        }
        if (t.dataset.pf && t.dataset.pf !== 'q' && PF_KEYS.has(t.dataset.pf)) {
            const k = t.dataset.pf;
            const v = k === 'ev' ? untok(t.value) : t.value;
            if (v === null) return;
            ui.pf[k] = v;
            if (k === 'scope' && ui.pf.folder && v !== 'all' && !ui.pf.folder.startsWith(v + '/') && ui.pf.folder !== v) {
                ui.pf.folder = '';
            }
            return draw();
        }
        if (t.dataset.pick) {
            const pk = untok(t.dataset.pick);
            if (!pk) return;
            ui.picked = ui.picked || new Set();
            t.checked ? ui.picked.add(pk) : ui.picked.delete(pk);
            return draw();
        }
        if (t.dataset.bulk === 'owner' && t.value) {
            if (busy) return;
            const targetOwner = untok(t.value);
            if (!targetOwner || BAD_KEYS.has(targetOwner)) return;
            const keys = [...(ui.picked || [])].filter(k => k && !BAD_KEYS.has(k));
            if (!keys.length) { toast('info', 'Tick some pictures first.'); return draw(); }
            const id = lib.chatId || '';
            t.disabled = true;
            try {
                await lib.loadStore();
                if (!alive()) return;
                if (!lib.storeLoaded || lib.loadedFor !== id || (lib.chatId || '') !== id) {
                    toast('warning', 'Media index is not loaded; changes were not saved.');
                    return draw();
                }
                const ownerUid = targetOwner === 'shared' ? '' : (uidForChar(m, targetOwner) || '');
                for (const k of keys) {
                    const prev = hasOwn(lib.store.items, k) ? lib.store.items[k] : {};
                    lib.store.items[k] = Object.assign({}, prev, { owner: targetOwner, ownerUid, at: Date.now() });
                }
                await lib.saveStore({ throwIfUnloaded: true });
                if (!alive()) return;
                lib.rebuild(); ui.picked.clear();
                toast('success', `${keys.length} picture${keys.length === 1 ? '' : 's'} given to ${nameOf(targetOwner)}.`);
            } catch (e) { toastErr(e); }
            finally { t.disabled = false; }
            return after();
        }
        if (t.dataset.mi === 'scope') { s.photos.scope = t.value; api.saveSettings(); return; }
        if (t.dataset.mi === 'evscope') { s.photos.eventScope = t.value; api.saveSettings(); return; }
        if (t.dataset.mi === 'offer') { s.photos.offerToAI = !!t.checked; api.saveSettings(); return; }
        if (t.dataset.mi === 'roll') { s.photos.rollLibrary = !!t.checked; api.saveSettings(); api.refreshPopout(); return; }
        if (t.dataset.mc === 'auto') { s.autoAcceptCast = !!t.checked; api.saveSettings(); return; }
        if (t.dataset.needpick) {
            const needId = untok(t.dataset.needpick);
            const pickKey = untok(t.value);
            if (!needId || !pickKey) return;
            const it = lib.byKey.get(pickKey);
            if (it) {
                t.disabled = true;
                try {
                    await lib.setOverride(it.key, { id: needId });
                    if (!alive()) return;
                    toast('success', 'That picture now shows wherever the photo appears.');
                    after();
                } catch (e) { toastErr(e); }
                finally { t.disabled = false; }
            }
            return;
        }
        const files = t.files && [...t.files]; if (!files || !files.length) return;
        if (busy) { t.value = ''; return; }
        const upTok = Symbol('upload');
        let started = false;
        try {
            if ('up' in t.dataset) {
                const owner = untok(t.dataset.up);
                if (owner === null) return;
                const rows = await uploadDetails(files, owner, api, m, { role: t.dataset.role || 'saved', kind: t.dataset.kind || '' });
                if (!rows || !alive() || busy) return;
                started = true;
                setBusy(`Uploading ${rows.length}…`, upTok); draw();
                for (const r of rows) { if (!alive()) return; await api.uploadPicture(r.file, Object.assign({ owner }, r)); }
            } else if (t.dataset.need) {
                const needId = untok(t.dataset.need);
                const needOwner = untok(t.dataset.owner);
                if (!needId || needOwner === null) return;
                started = true;
                setBusy(`Uploading ${files.length}…`, upTok); draw();
                const safe = fileSafe(needId);
                const url = await api.uploadPicture(files[0], { owner: needOwner || 'shared', name: `photo__${safe}` });
                if (!alive()) return;
                if (url && safe !== needId) await lib.setOverride(url, { id: needId });
            } else if (t.dataset.evup) {
                const evId = untok(t.dataset.evup);
                if (!evId) return;
                started = true;
                setBusy(`Uploading ${files.length}…`, upTok); draw();
                for (const f of files) {
                    if (!alive()) return;
                    const base = 'news__' + String(f.name || 'picture').replace(/\.[a-z0-9]+$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
                    const url = await api.uploadPicture(f, { owner: 'shared', role: 'event', eventId: evId, kind: 'news', desc: base.replace(/^news__/, '').replace(/-/g, ' ') });
                    if (!alive()) return;
                    await lib.setOverride(url, { eventId: evId, kind: 'news', share: 'public' });
                }
            } else {
                return;
            }
            if (!alive()) return;
            toast('success', 'Saved to your phone pictures.');
        } catch (e) { toastErr(e); }
        finally {
            t.value = '';
            clearBusy(upTok);
        }
        if (started) after();
    };
    const onClick = async ev => {
        if (!alive()) return;
        const t = ev && ev.target;
        if (!t || typeof t.closest !== 'function') return;
        if (t.closest('[data-pm-key]') && (t.closest('button[data-ptg-del]') || t.closest('button[data-pma]'))) {
            if (await handlePhotoMetaClick(ev, api, ui, { alive, after, draw })) return;
            if (!alive()) return;
        }
        if (t.closest('button[data-sh]')) {
            if (await handleStorageClick(ev, api, ui, {
                alive, draw, after,
                isHostClosed: () => destroyed || host.isConnected === false,
                onRecovered: () => {
                    if (destroyed || ui.isClosed || host.isConnected === false) return;
                    ui.sh = null; ui.storage = null; ui.picked = null; ui.pf = null;
                    ui.vfOpen = null; ui.picWho = null; ui.ovViewer = null;
                    ui.metaKey = null; ui.trigResult = null; ui.ovPreview = null; ui.zipLast = null;
                    renderImagesTab(host, api, ui);
                },
            })) return;
            if (!alive()) return;
        }

        const jp = t.closest('[data-jump]');
        if (jp) {
            if (typeof ev.preventDefault === 'function') ev.preventDefault();
            if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
            if (jp.dataset.jump === 'apps:images:storage') { ui.picView = 'storage'; return draw(); }
            if (typeof ui.jump === 'function') ui.jump(jp.dataset.jump);
            return;
        }
        const vft = t.closest('[data-vftoggle]');
        if (vft) {
            const full = resolveVf(vft.dataset.vftoggle);
            if (full) {
                const curOpen = ui.vfOpen.has(full)
                    ? !!ui.vfOpen.get(full)
                    : !!(ui.pf.folder && ui.pf.folder.startsWith(full + '/'));
                ui.vfOpen.set(full, !curOpen);
                draw();
            }
            return;
        }
        const vf = t.closest('[data-vfolder]');
        if (vf) {
            const nextFolder = resolveVf(vf.dataset.vfolder);
            if (nextFolder === null) return;
            ui.pf.folder = nextFolder;
            if (nextFolder) {
                const parts = nextFolder.split('/');
                for (let i = 1; i <= parts.length; i++) ui.vfOpen.set(parts.slice(0, i).join('/'), true);
            }
            return draw();
        }
        const pst = t.closest('[data-pstatus]');
        if (pst && STATUS_FILTERS.some(([k]) => k === pst.dataset.pstatus)) {
            ui.pf.status = pst.dataset.pstatus;
            return draw();
        }
        const ng = t.closest('button[data-ng]');
        if (ng) {
            if (ng.disabled || busy) return;
            const rawNg = ng.dataset.ng;
            const targetId = rawNg === '*' ? '*' : untok(rawNg);
            if (!targetId) return;
            const tok = Symbol('ng');
            ng.disabled = true; setBusy('Writing the prompt and painting…', tok); draw();
            try {
                const done = await api.generateNeeded(targetId === '*' ? null : [targetId]);
                if (!alive()) return;
                if (done && done.length) toast('success', `${done.length} picture${done.length === 1 ? '' : 's'} made.`);
            } catch (e) { toastErr(e); }
            finally { clearBusy(tok); ng.disabled = false; }
            return after();
        }
        const pv = t.closest('[data-pv]');
        if (pv) {
            if (pv.dataset.pv !== ui.picView) ui.pf.folder = '';
            ui.picView = pv.dataset.pv;
            return draw();
        }
        const mw = t.closest('[data-mw]');
        if (mw) {
            const nextWho = untok(mw.dataset.mw);
            if (!nextWho) return;
            if (nextWho !== ui.picWho) ui.pf.folder = '';
            ui.picWho = nextWho;
            return draw();
        }
        const pt = t.closest('[data-ptab]');
        if (pt) {
            if (pt.dataset.ptab !== ui.picTab) ui.pf.folder = '';
            ui.picTab = pt.dataset.ptab;
            return draw();
        }
        const mc = t.closest('button[data-mc]');
        if (mc) {
            if (mc.disabled) return;
            const a = mc.dataset.mc;
            try {
                if (a === 'keep' || a === 'dismiss') {
                    const cid = untok(mc.dataset.id);
                    if (!cid) return;
                    if (a === 'keep') api.acceptCast([cid]); else api.dismissCast([cid]);
                } else if (a === 'keepall') {
                    api.acceptCast(api.pendingCast().map(c => c.id));
                } else if (a === 'nosug') {
                    const nm = untok(mc.dataset.name);
                    if (!nm) return;
                    mc.disabled = true;
                    await lib.dismissSuggestions([nm]);
                    if (!alive()) return;
                } else if (a === 'nosugall') {
                    mc.disabled = true;
                    await lib.dismissSuggestions((lib.suggestions || []).slice(0, 12).map(x => x.name));
                    if (!alive()) return;
                } else if (a === 'sugback') {
                    mc.disabled = true;
                    await lib.dismissSuggestions([], true);
                    if (!alive()) return;
                } else if (a === 'add') {
                    const nm = untok(mc.dataset.name);
                    if (!nm) return;
                    api.addSuggestedChar(nm);
                    toast('success', `${redactStorageText(m, nm)} added. Their picture is matched by name.`);
                }
            } catch (e) {
                toastErr(e);
            } finally {
                mc.disabled = false;
            }
            if (!alive()) return;
            refreshBadges();
            return draw();
        }
        const mi = t.closest('button[data-mi]');
        if (mi) {
            if (mi.disabled) return;
            const a = mi.dataset.mi;
            const cardEl = mi.closest('[data-key]');
            const cKey = cardEl ? (untok(cardEl.dataset.key) || '') : '';
            if (a === 'toggletree') {
                if (ui.picView === 'folders') ui.picFolderTreeOpen = ui.picFolderTreeOpen === false;
                else ui.picTreeOpen = !ui.picTreeOpen;
                return draw();
            }
            if (a === 'meta' && cKey) {
                ui.metaKey = ui.metaKey === cKey ? null : cKey;
                ui.ovPreview = null;
                return draw();
            }
            if (a === 'exportzip') { if (busy) return; await runZipExport(api, ui, mi, { alive, draw }); return; }
            if (a === 'trig-clear') { ui.trigResult = null; return draw(); }
            if (a === 'trig-dry' || a === 'trig-run') {
                if (busy || typeof api.evaluatePhotoTriggers !== 'function') return;
                const dryRun = a === 'trig-dry';
                mi.disabled = true;
                try {
                    const res = await api.evaluatePhotoTriggers(dryRun ? { dryRun: true } : { manual: true });
                    if (!alive()) return;
                    if (res && res.busy) { toast('info', 'Photo trigger evaluation is already running.'); return; }
                    ui.trigResult = res;
                    if (dryRun) {
                        draw();
                    } else {
                        const n = (res && Array.isArray(res.fired)) ? res.fired.length : 0;
                        toast('success', `${n} photo trigger${n === 1 ? '' : 's'} fired.`);
                        after();
                    }
                } catch (e) {
                    toastErr(e);
                } finally {
                    mi.disabled = false;
                }
                return;
            }
            if ((a === 'hide' || a === 'unhide' || a === 'nothere') && cKey && !BAD_KEYS.has(cKey)) {
                if (busy) return;
                mi.disabled = true;
                try {
                    const o = (lib.store && hasOwn(lib.store.items, cKey)) ? lib.store.items[cKey] : {};
                    if (a === 'hide') {
                        await lib.setOverride(cKey, { hidden: true });
                    } else if (a === 'unhide') {
                        await lib.setOverride(cKey, { hidden: false, notIn: (o.notIn || []).filter(k => k !== lib.chatKey), kind: o.kind === 'ignore' ? undefined : o.kind });
                    } else {
                        await lib.setOverride(cKey, { notIn: [...new Set([...(o.notIn || []), lib.chatKey])] });
                        if (!alive()) return;
                        toast('info', 'Not offered in this chat any more. Find it again under “hidden / removed”.');
                    }
                } catch (e) {
                    toastErr(e);
                } finally {
                    mi.disabled = false;
                }
                if (!alive()) return;
                return after();
            }
            if (a === 'delfile' && cKey) {
                if (busy) return;
                const it = lib.byKey.get(cKey); if (!it || it.src !== 'phonesim') return;
                mi.disabled = true;
                const tok = Symbol('del');
                let started = false;
                try {
                    const ab = storageAboutFor(api, m, { meta: it, keys: [it.key, it.folder] });
                    const ok = await confirmDialog(`<h3>Delete this file?</h3><p><code>${esc(redactStorageText(m, `${it.folder}/${it.file}`, ab))}</code></p><p>It is removed from user/images for every chat and can't be undone. Photos the phones already showed go back to a placeholder. A photo rule using it is turned off.</p>`);
                    if (!ok || !alive() || busy) return;
                    started = true;
                    setBusy('Deleting…', tok); draw();
                    const r = await api.deleteMediaFile(it.key);
                    if (!alive()) return;
                    if (ui.metaKey === it.key) ui.metaKey = null;
                    toast('success', 'File deleted.' + (r && r.rules ? ` ${r.rules} photo rule turned off.` : ''));
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                if (started && alive()) return after();
                return;
            }
            if (a === 'unrule' && cKey) {
                for (const r of m.rules || []) if (r.then && r.then.action === 'photo' && r.then.photo === cKey) { r.then.photo = ''; r.enabled = false; }
                M.save(); toast('info', 'Removed from the rule. The rule is off until you pick another photo.'); return after();
            }
            if (a === 'pickall') { ui.picked = new Set(lastInboxKeys); return draw(); }
            if (a === 'picknone') { ui.picked = new Set(); return draw(); }
            if (a === 'inboxname') {
                if (busy) return;
                const keys = (ui.picked && ui.picked.size ? [...ui.picked] : (lastInboxKeys.length ? lastInboxKeys : (lib.inbox || []).map(it => it.key))).slice(0, 60);
                mi.disabled = true;
                const tok = Symbol('inboxname');
                let rows = [];
                let started = false;
                try {
                    if (api.S().vision.enabled) {
                        const n = Math.min(20, keys.filter(k => lib.byKey.get(k)).length);
                        if (n > 1) {
                            const est = api.estimateCall('vision', { count: n });
                            const ok = await confirmDialog(`<p>Read and name <b>${n}</b> pictures with your vision model? This sends <b>${n}</b> separate vision calls (capped at 20 per batch).</p><p><span class="phx-est">${esc(est.badge)}</span></p>`, { okButton: `Run ${n} calls`, cancelButton: 'Cancel' });
                            if (!ok || !alive() || busy) return;
                        }
                    }
                    started = true;
                    setBusy(api.S().vision.enabled ? 'Looking at the pictures…' : 'Reading file names…', tok); draw();
                    rows = await api.aiNameMedia(keys);
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                if (!started || !alive()) return;
                draw();
                if (rows && rows.length) await reviewNames(rows, api, lib, m, alive);
                else toast('info', 'Nothing to name.');
                return after();
            }
            if (a === 'reset' && cKey && !BAD_KEYS.has(cKey)) {
                if (busy) return;
                mi.disabled = true;
                try {
                    const id = lib.chatId || '';
                    await lib.loadStore();
                    if (!alive()) return;
                    if (!lib.storeLoaded || lib.loadedFor !== id || (lib.chatId || '') !== id) {
                        toast('warning', 'Media index is not loaded; reset was skipped.');
                        return draw();
                    }
                    if (hasOwn(lib.store.items, cKey)) delete lib.store.items[cKey];
                    await lib.saveStore({ throwIfUnloaded: true });
                    if (!alive()) return;
                    lib.rebuild();
                } catch (e) { toastErr(e); }
                finally { mi.disabled = false; }
                if (!alive()) return;
                return after();
            }
            if (a === 'rename' && cKey) {
                if (busy) return;
                const tok = Symbol('rename');
                mi.disabled = true; setBusy('Renaming…', tok); draw();
                try { await api.applySchemaNames([cKey]); } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                if (!alive()) return;
                return after();
            }
            if (a === 'ainame' && cKey) {
                if (busy) return;
                const tok = Symbol('ainame');
                mi.disabled = true; setBusy(api.S().vision.enabled ? 'Looking at the picture…' : 'Reading the file name…', tok); draw();
                let rows = [];
                try { rows = await api.aiNameMedia([cKey]); } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                if (!alive()) return;
                draw(); if (rows && rows.length) await reviewNames(rows, api, lib, m, alive); return after();
            }
            if (a === 'ainameall') {
                if (busy) return;
                mi.disabled = true;
                const tok = Symbol('ainameall');
                let rows = [];
                let started = false;
                try {
                    if (api.S().vision.enabled) {
                        const n = Math.min(20, (lib.items || []).filter(it => !it.named && !it.hidden && !it.dupOf && (it.src === 'folder' || it.src === 'phonesim') && !['expression', 'profile', 'wallpaper'].includes(it.kind) && !/^profile__|^ui__/.test(it.file)).length);
                        if (n > 1) {
                            const est = api.estimateCall('vision', { count: n });
                            const ok = await confirmDialog(`<p>Read and name <b>${n}</b> pictures with your vision model? This sends <b>${n}</b> separate vision calls (capped at 20 per batch).</p><p><span class="phx-est">${esc(est.badge)}</span></p>`, { okButton: `Run ${n} calls`, cancelButton: 'Cancel' });
                            if (!ok || !alive() || busy) return;
                        }
                    }
                    started = true;
                    setBusy(api.S().vision.enabled ? 'Looking at the pictures…' : 'Reading file names…', tok); draw();
                    rows = await api.aiNameMedia();
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                if (!started || !alive()) return;
                draw(); if (rows && rows.length) await reviewNames(rows, api, lib, m, alive); return after();
            }
            if (a === 'openev' && mi.dataset.evid) {
                const evId = untok(mi.dataset.evid);
                if (!evId) return;
                if (typeof ui.openTab === 'function') ui.openTab('events', evId);
                else if (typeof ui.jump === 'function') ui.jump('plot:events:' + evId);
                else if (typeof api.openManager === 'function') api.openManager(null, { tab: 'events', event: evId });
                return;
            }
            if (a === 'photorule' && cKey) {
                const it = lib.byKey.get(cKey); if (!it) return;
                m.rules = m.rules || [];
                let r = m.rules.find(x => x.then && x.then.action === 'photo' && x.then.photo === it.key);
                if (!r) {
                    const rawDesc = String(it.desc || '').trim();
                    const stripped = rawDesc.replace(/^[^:]*:\s*/, '').trim();
                    const ab = photoAboutIds(m, it);
                    const isHid = isAssetOwnerHidden(m, it) || hasStorageSpoiler(m, rawDesc, ab) || hasStorageSpoiler(m, stripped, ab);
                    const cleanDesc = (isHid || !stripped) ? 'photo' : stripped;
                    r = newRule({ name: 'Share: ' + cleanDesc.slice(0, 40), when: { event: it.eventId || '', chance: 100 }, often: { mode: 'once', n: 1 }, then: { action: 'photo', photo: it.key, photoLabel: cleanDesc, who: 'owner', where: 'dm' } });
                    m.rules.push(r);
                    api.state.memory.save();
                }
                ui.openRule = r.id; ui.focusEvent = 'rule:' + r.id;
                if (typeof ui.openTab === 'function') ui.openTab('events', 'rule:' + r.id);
                else if (typeof ui.jump === 'function') ui.jump('plot:events:rule:' + r.id);
                else if (typeof api.openManager === 'function') api.openManager(null, { tab: 'events', event: 'rule:' + r.id });
                return;
            }
            if (a === 'create') { ui.picCreate = true; return draw(); }
            if (a === 'imgstyle') {
                if (busy || mi.disabled) return;
                mi.disabled = true;
                try {
                    const r = await openAiPropose(api, 'imageStyle', {
                        title: '✨ Suggest image style',
                        subtitle: 'Proposes a shared visual style prompt for generated pictures.',
                    });
                    if (alive() && r && (r.applied || r.undone)) {
                        if (typeof ui.refreshBadges === 'function') ui.refreshBadges();
                        draw();
                    }
                } catch (err) {
                    if (alive()) safeToast('error', (err && err.message) || err, api);
                } finally { mi.disabled = !!busy; }
                return;
            }
            if (a === 'createX') { ui.picCreate = false; return draw(); }
            if (a === 'createGo') {
                if (busy) return;
                const tok = Symbol('create');
                mi.disabled = true; setBusy('Writing the prompt and painting…', tok); draw();
                try {
                    const key = await api.createMedia(ui.cf);
                    if (!alive()) return;
                    if (key) {
                        toast('success', 'Picture created and added to the library.');
                        ui.picCreate = false; ui.cf.request = '';
                        const it = lib.byKey.get(key);
                        const ow = it ? resolveAssetOwner(it, m) : '';
                        if (it && ow && !isAssetOwnerHidden(m, it) && (ow === 'shared' || castIds().includes(ow))) {
                            ui.picView = 'people'; ui.picWho = ow;
                        }
                    }
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                return after();
            }
            if (a === 'copyname') {
                const o = host.querySelector('.phx-bout');
                try { if (o) { await navigator.clipboard.writeText(o.textContent); if (alive()) toast('info', 'Copied.'); } } catch (_e) { /* ignore */ }
                return;
            }
            if (a === 'rescan') {
                if (busy) return;
                const tok = Symbol('rescan');
                mi.disabled = true; setBusy('Looking for pictures…', tok); draw();
                try {
                    await api.state.store.refresh();
                    if (!alive()) return;
                    await api.scanMedia();
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                if (!alive()) return;
                return after();
            }
            if (a === 'aimatch') {
                if (busy) return;
                const tok = Symbol('aimatch');
                mi.disabled = true; setBusy('Asking the phone AI to sort the Inbox…', tok); draw();
                try {
                    const n = await api.aiMatchInbox();
                    if (!alive()) return;
                    toast('success', `${n} pictures sorted. Check them in their character's page.`);
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                return after();
            }
            if (a === 'tidy') {
                if (busy) return;
                const tok = Symbol('tidy');
                mi.disabled = true;
                let started = false;
                try {
                    const list = await api.tidyMedia({ dry: true });
                    if (!alive() || busy) return;
                    const ok = await confirmDialog(`<h3>🧹 Copy ${list.length} pictures into this chat?</h3><p>Each matched picture is copied into <code>user/images/${esc(redactStorageText(m, api.state.store.chatFolder))}/</code> with a phone name. <b>The originals stay where they are</b>: Phone Sim never deletes or moves files outside its own PhoneSim folders, so other extensions (DES, sprites, galleries) keep working. Pictures already saved there are reused. Your descriptions, tags and share settings carry over.</p>`);
                    if (!ok || !alive() || busy) return;
                    started = true;
                    setBusy(`Copying ${list.length} pictures…`, tok); draw();
                    const n = await api.tidyMedia();
                    if (!alive()) return;
                    toast('success', `${n} pictures copied into this chat. Your originals were left in place.`);
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok); mi.disabled = false; }
                if (started && alive()) return after();
                return;
            }
            if (a === 'storage') {
                ui.picView = ui.picView === 'storage' ? 'people' : 'storage';
                return draw();
            }
            if (a === 'measure-storage') {
                if (isStorageLocked()) return;
                mi.disabled = true;
                const stObj = { loading: true };
                ui.storage = stObj; draw();
                try {
                    const report = await api.storageReport();
                    if (!alive()) return;
                    ui.storage = { report };
                } catch (e) {
                    if (!alive()) return;
                    ui.storage = { error: String((e && e.message) || e) };
                } finally {
                    if (ui.storage === stObj && stObj.loading) ui.storage = null;
                    mi.disabled = false;
                }
                return draw();
            }
            if (a === 'reorgplan' && ui.storage) {
                if (isStorageLocked()) return;
                const stObj = ui.storage;
                const stTok = Symbol('reorgplan');
                mi.disabled = true; stObj.busy = 'Checking every old file (fingerprints)…'; stObj._tok = stTok; draw();
                try {
                    const plan = await api.reorganizePlan();
                    if (!alive()) return;
                    stObj.plan = plan;
                } catch (e) { toastErr(e); }
                finally {
                    if (stObj._tok === stTok) { stObj.busy = ''; stObj._tok = null; }
                    mi.disabled = false;
                }
                if (!alive()) return;
                return draw();
            }
            if (a === 'reorgapply' && ui.storage && ui.storage.plan) {
                if (isStorageLocked()) return;
                const stObj = ui.storage;
                const plan = stObj.plan;
                const stTok = Symbol('reorgapply');
                mi.disabled = true;
                let started = false;
                try {
                    const ok = await confirmDialog('Run legacy folder reorganize now? Files are copied and verified before old copies are removed.');
                    if (!ok || !alive() || ui.storage !== stObj || stObj.plan !== plan || isStorageLocked()) return;
                    started = true;
                    stObj.busy = 'Reorganizing…'; stObj._tok = stTok; draw();
                    const r = await api.reorganizeApply(plan, (i, n) => {
                        if (!alive()) return;
                        const el = host.querySelector('.phx-stbusy');
                        if (el) el.textContent = `⏳ Reorganizing ${i} of ${n}…`;
                    });
                    if (!alive()) return;
                    toast('success', `${r.moved} moved, ${r.merged} duplicates merged, ${stObj.report.fmt(r.freed)} freed.${r.errors.length ? ` ${r.errors.length} could not be moved (see the list).` : ''}`);
                    const report = await api.storageReport();
                    if (!alive()) return;
                    ui.storage = { report, last: r };
                } catch (e) { toastErr(e); }
                finally {
                    if (stObj._tok === stTok) { stObj.busy = ''; stObj._tok = null; }
                    mi.disabled = false;
                }
                if (started && alive()) return after();
                return;
            }
            if (a === 'dedupe' && ui.storage) {
                if (isStorageLocked()) return;
                const stObj = ui.storage;
                const stTok = Symbol('dedupe');
                mi.disabled = true;
                let started = false;
                try {
                    const ok = await confirmDialog('Merge duplicate picture files in this chat?');
                    if (!ok || !alive() || ui.storage !== stObj || isStorageLocked()) return;
                    started = true;
                    stObj.busy = 'Merging duplicates…'; stObj._tok = stTok; draw();
                    try {
                        const r = await api.mergeDuplicates();
                        if (!alive()) return;
                        toast('success', `${r.merged} duplicates merged, ${stObj.report.fmt(r.freed)} freed.`);
                    } catch (e) { toastErr(e); }
                    if (!alive()) return;
                    const report = await api.storageReport();
                    if (!alive()) return;
                    ui.storage = { report };
                } catch (e) { toastErr(e); }
                finally {
                    if (stObj._tok === stTok) { stObj.busy = ''; stObj._tok = null; }
                    mi.disabled = false;
                }
                if (started && alive()) return after();
                return;
            }
            if (a === 'delchatfolder' && ui.storage && ui.storage.report) {
                if (isStorageLocked()) return;
                const f = untok(mi.dataset.folder);
                if (!f) return;
                const stObj = ui.storage;
                const row = (stObj.report.others || []).find(x => x.folder === f); if (!row) return;
                const stTok = Symbol('delchatfolder');
                mi.disabled = true;
                let started = false;
                try {
                    const ab = storageAboutFor(api, m, { keys: [f], texts: [row.name] });
                    const ok = await confirmDialog(`<h3>Delete ${esc(row.files)} pictures of “${esc(redactStorageText(m, row.name, ab))}”?</h3><p>This removes <code>${esc(redactStorageText(m, f, ab))}</code> and its picture index. ${row.exists === false ? 'That chat was not found in SillyTavern.' : 'Make sure that chat is really gone: its phones lose these pictures.'} It can't be undone.</p>`);
                    if (!ok || !alive() || ui.storage !== stObj || isStorageLocked()) return;
                    started = true;
                    stObj.busy = 'Deleting folder…'; stObj._tok = stTok; draw();
                    const n = await api.deleteChatFolder(f);
                    if (!alive()) return;
                    toast('success', `${n} files deleted.`);
                    const report = await api.storageReport();
                    if (!alive()) return;
                    ui.storage = { report };
                } catch (e) { toastErr(e); }
                finally {
                    if (stObj._tok === stTok) { stObj.busy = ''; stObj._tok = null; }
                    mi.disabled = false;
                }
                if (started && alive()) return draw();
                return;
            }
            if (a === 'split' && ui.storage && ui.storage.report) {
                if (isStorageLocked()) return;
                const stObj = ui.storage;
                const stTok = Symbol('split');
                mi.disabled = true;
                let started = false;
                try {
                    const ok = await confirmDialog(`<h3>Give this chat its own copy of its pictures?</h3><p>Branches share the folder of the chat they came from, so nothing is stored twice. Splitting copies the ${esc(stObj.report.chat.files)} pictures (${esc(stObj.report.fmt(stObj.report.chat.size))}) into a new folder for this chat only, so the two timelines are fully separate. It uses that much more disk.</p>`);
                    if (!ok || !alive() || ui.storage !== stObj || isStorageLocked()) return;
                    started = true;
                    stObj.busy = 'Copying…'; stObj._tok = stTok; draw();
                    try {
                        const n = await api.splitPictures();
                        if (!alive()) return;
                        toast('success', `${n} pictures copied; this chat now has its own folder.`);
                    } catch (e) { toastErr(e); }
                    if (!alive()) return;
                    const report = await api.storageReport();
                    if (!alive()) return;
                    ui.storage = { report };
                } catch (e) { toastErr(e); }
                finally {
                    if (stObj._tok === stTok) { stObj.busy = ''; stObj._tok = null; }
                    mi.disabled = false;
                }
                if (started && alive()) return after();
                return;
            }
            if (a === 'restoreorig') {
                if (busy) return;
                const tok = Symbol('restoreorig');
                mi.disabled = true; setBusy('Checking which originals are missing…', tok); draw();
                let list = null;
                try {
                    list = await api.restoreOriginals({ dry: true });
                } catch (e) {
                    toastErr(e);
                    clearBusy(tok);
                    if (alive()) draw();
                    return;
                } finally {
                    clearBusy(tok);
                    mi.disabled = false;
                }
                if (!alive()) return;
                if (!Array.isArray(list) || !list.length) { toast('info', 'All originals are still in their folders. Nothing to put back.'); return draw(); }
                const folders = [...new Set(list.map(x => x.folder))];
                const ok = await confirmDialog(`<h3>♻️ Put back ${list.length} originals?</h3><p>These files were deleted from your own folders by an older version after they were copied. Each one is written back under its old name, from the phone's copy, into: ${folders.map(f => '<code>' + esc(redactStorageText(m, f, storageAboutFor(api, m, { keys: [f] }))) + '</code>').join(', ')}. Existing files are not touched.</p>`);
                if (!ok || !alive() || busy) { if (alive()) draw(); return; }
                const tok2 = Symbol('restoreorig2');
                setBusy(`Putting back ${list.length} files…`, tok2); draw();
                try {
                    const r = await api.restoreOriginals();
                    if (!alive()) return;
                    toast('success', `${r.restored} originals put back.${r.errors.length ? ' ' + r.errors.length + ' failed (see console).' : ''}`);
                    if (r.errors.length) console.warn('[Phone Sim] restore', r.errors);
                } catch (e) { toastErr(e); }
                finally { clearBusy(tok2); }
                return after();
            }
        }
        const b = t.closest('[data-im]'); if (!b || b.disabled) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        const a = b.dataset.im; const i = Number(b.dataset.i);
        if (a === 'drop') { m.imageSlots.splice(i, 1); M.save(); refreshBadges(); return draw(); }
        if (a === 'dropall') {
            if (busy) return;
            b.disabled = true;
            try {
                if (!(await confirmDialog('Dismiss all waiting picture generation slots?')) || !alive()) return;
                m.imageSlots = []; M.save(); refreshBadges(); return draw();
            } finally {
                b.disabled = false;
            }
        }
        if (a === 'gen' || a === 'genall') {
            if (busy) return;
            const list = a === 'gen' ? [m.imageSlots[i]] : [...m.imageSlots];
            const tok = Symbol('gen');
            b.disabled = true; setBusy('Generating picture…', tok); draw();
            try {
                await api.generateImages(list.filter(Boolean), { ask: s.images.approval === 'ask' });
            } catch (e) { toastErr(e); }
            finally { clearBusy(tok); b.disabled = false; }
            if (!alive()) return;
            refreshBadges(); return draw();
        }
        if (a === 'redo') {
            if (busy) return;
            const imgId = untok(b.dataset.id);
            if (!imgId) return;
            const tok = Symbol('redo');
            b.disabled = true; setBusy('Regenerating picture…', tok); draw();
            try {
                await api.redoImage(imgId);
            } catch (e) { toastErr(e); }
            finally { clearBusy(tok); b.disabled = false; }
            if (!alive()) return;
            return draw();
        }
        if (a === 'del') {
            if (busy) return;
            const imgId = untok(b.dataset.id);
            if (!imgId) return;
            b.disabled = true;
            try {
                const ok = await confirmDialog('Remove this picture from the phones? (The file stays in your images folder; the photo goes back to its plain placeholder.)');
                if (!ok || !alive()) return;
                api.removeImage(imgId); draw();
            } finally {
                b.disabled = false;
            }
        }
    };

    const tipCtrl = bindTooltips(host);
    const detCtrl = bindDetailsMemory(host, ui.openMap);
    host.addEventListener('error', onImgError, true);
    host.addEventListener('focusout', onFocusOut);
    host.addEventListener('input', onInput);
    host.addEventListener('dragover', onDragOver);
    host.addEventListener('dragleave', onDragLeave);
    host.addEventListener('drop', onDrop);
    host.addEventListener('change', onChange);
    host.addEventListener('click', onClick);

    const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        clearTimeout(ui.pfT);
        vfTokens.clear();
        domTokens.clear();
        domRev.clear();
        lastInboxKeys = [];
        clearPhotoMetaTokens(ui);
        clearStorageTokens(ui);
        if (typeof host.removeEventListener === 'function') {
            host.removeEventListener('error', onImgError, true);
            host.removeEventListener('focusout', onFocusOut);
            host.removeEventListener('input', onInput);
            host.removeEventListener('dragover', onDragOver);
            host.removeEventListener('dragleave', onDragLeave);
            host.removeEventListener('drop', onDrop);
            host.removeEventListener('change', onChange);
            host.removeEventListener('click', onClick);
        }
        if (tipCtrl && typeof tipCtrl.destroy === 'function') tipCtrl.destroy();
        if (detCtrl && typeof detCtrl.destroy === 'function') detCtrl.destroy();
        if (_hostCleanups.get(host) === destroy) _hostCleanups.delete(host);
    };
    _hostCleanups.set(host, destroy);
    if (typeof ui.setCleanup === 'function') ui.setCleanup(destroy);

    draw();
    return { destroy };
}

/** Review list for ✨ Name with AI: nothing is renamed until you apply. Rows without a description are unticked. */
async function reviewNames(rows, api, lib, m, alive = () => true) {
    const names = id => (id ? safeCharLabel(api, m, id) : '— whose? —');
    const owners = ['', 'shared', ...visibleCastIds(api, m)];
    const evs = ((m && m.events) || []).filter(e => e && e.id);
    const revTok = new Map();
    const revMap = new Map();
    const tokId = (raw, extraAbout = []) => {
        const s0 = String(raw ?? '');
        if (!s0) return '';
        if (revMap.has(s0)) return revMap.get(s0);
        const out = tokenizeValue(revTok, '__rn_', s0, hasStorageSpoiler(m, s0, extraAbout));
        if (out !== s0) revMap.set(s0, out);
        return out;
    };
    const untok = v => resolveToken(revTok, '__rn_', v);
    const evOpts = evs.map(e => [tokId(e.id, hiddenMysteryIds(m, e.targets || [])), '📣 ' + safeEventName(m, e)]);
    const rowMeta = (orig, curOwnerRaw = orig.owner) => {
        const origIt = (orig && orig.key && lib && lib.byKey instanceof Map) ? lib.byKey.get(orig.key) : null;
        const origResolved = orig && orig.owner ? (resolveCharRef(m, orig.owner) || String(orig.owner).trim()) : '';
        const curResolved = curOwnerRaw ? (resolveCharRef(m, curOwnerRaw) || String(curOwnerRaw).trim()) : '';
        const hidOwner = isHiddenCharRef(m, curOwnerRaw)
            || isHiddenCharRef(m, curResolved)
            || (curOwnerRaw === orig.owner && (isHiddenCharRef(m, orig && orig.ownerUid) || !!(origIt && isAssetOwnerHidden(m, origIt))));
        const about = [...new Set([
            ...(origIt ? photoAboutIds(m, origIt) : []),
            ...hiddenMysteryIds(m, [curResolved, origResolved, orig && orig.ownerUid ? (resolveCharRef(m, orig.ownerUid) || orig.ownerUid) : ''].filter(Boolean)),
        ])];
        return { curResolved, hidOwner, about };
    };
    const box = document.createElement('div'); box.className = 'phx-namerev';
    const vision = api.S().vision.enabled;
    box.innerHTML = `<h3>✨ Check the new names</h3><small>${vision ? 'Each picture was looked at by the picture reader.' : 'Names come only from words already in the file names. Pictures with nothing to go on need a few words from you (or turn on “Images in AI calls” in settings).'} Nothing changes until you press Apply. Copies go to the PhoneSim folders; originals stay.</small>
      ${rows.map((r, i) => {
          const { curResolved, hidOwner, about } = rowMeta(r);
          const curOwner = hidOwner ? HIDDEN_KEEP : tokId(curResolved);
          const rawDesc = String(r.desc || '');
          const descHid = (hidOwner && !!rawDesc.trim()) || hasStorageSpoiler(m, rawDesc, about);
          const rawSit = (r.situation || []).join(', ');
          const sitHid = (hidOwner && !!rawSit.trim()) || hasStorageSpoiler(m, rawSit, about);
          const evHid = hasStorageSpoiler(m, r.eventId, about);
          const curEvTok = r.eventId ? tokId(r.eventId, about) : '';
          const initName = !r.newName
              ? '(needs a description)'
              : ((hidOwner || descHid || sitHid || evHid) ? REDACTED : redactStorageText(m, r.newName, about));
          return `<div class="phx-nrow" data-n="${i}"><input type="checkbox" data-nk ${r.desc ? 'checked' : ''}><img src="${esc(imgSrc(r.url))}" alt="">
        <div class="phx-ncol"><small class="phx-dim phx-break">${esc(redactStorageText(m, (r.folder ? r.folder + '/' : '') + (r.file || ''), about))}${r.error ? ' · ⚠ ' + esc(redactStorageText(m, r.error, about)) : ''}</small>
          <div class="phx-row"><input class="text_pole" data-nf="desc"${descHid ? ' data-nf-redacted="1"' : ''} value="${esc(descHid ? REDACTED : rawDesc)}" placeholder="what it shows (2-4 words)">
            <select class="text_pole" data-nf="owner">${hidOwner ? opt(HIDDEN_KEEP, curOwner, HIDDEN_MYSTERY_LABEL) : ''}${owners.map(x => opt(tokId(x), curOwner, names(x))).join('')}</select>
            <select class="text_pole" data-nf="kind">${kindOptionsFor(r.kind).map(([k, l]) => opt(k, r.kind, l)).join('')}</select></div>
          <div class="phx-row"><input class="text_pole" data-nf="situation"${sitHid ? ' data-nf-redacted="1"' : ''} value="${esc(sitHid ? REDACTED : rawSit)}" placeholder="when / where">
            <select class="text_pole" data-nf="eventId">${opt('', curEvTok, 'no event')}${evOpts.map(([val, lbl]) => opt(val, curEvTok, lbl)).join('')}</select>
            <select class="text_pole" data-nf="role">${opt('saved', r.role, '📁 Camera roll')}${opt('event', r.role, '⏳ Event photo')}</select></div>
          <code data-nn>${esc(initName)}</code></div></div>`;
      }).join('')}`;
    const readWithFlags = el => {
        const orig = rows[Number(el.dataset.n)] || {};
        const dEl = el.querySelector('[data-nf="desc"]');
        const v = k => el.querySelector(`[data-nf="${k}"]`).value;
        const rawDesc = dEl.value.trim();
        const descKept = dEl.dataset.nfRedacted === '1' && rawDesc === REDACTED;
        const desc = descKept ? String(orig.desc || '') : rawDesc;
        const rawOw = v('owner');
        const ownerKept = rawOw === HIDDEN_KEEP;
        const ow = ownerKept ? orig.owner : (untok(rawOw) ?? '');
        const sEl = el.querySelector('[data-nf="situation"]');
        const rawSit = sEl.value.trim();
        const sitKept = sEl.dataset.nfRedacted === '1' && rawSit === REDACTED;
        const situation = sitKept
            ? (Array.isArray(orig.situation) ? orig.situation.slice() : [])
            : rawSit.split(',').map(x => x.trim()).filter(Boolean).slice(0, 3);
        const eventId = untok(v('eventId')) ?? '';
        return {
            orig,
            data: { desc, owner: ow, kind: v('kind'), situation, eventId, role: v('role') },
            descKept, sitKept, ownerKept,
        };
    };
    const refreshRow = (el, target) => {
        if (target && target.dataset && target.dataset.nfRedacted === '1' && String(target.value ?? '').trim() !== REDACTED) {
            delete target.dataset.nfRedacted;
        }
        const { orig, data: r, descKept, sitKept, ownerKept } = readWithFlags(el);
        const { hidOwner, about } = rowMeta(orig, r.owner);
        const curHidOwner = ownerKept || hidOwner;
        const descHid = descKept || (curHidOwner && !!r.desc) || hasStorageSpoiler(m, r.desc, about);
        const sitHid = sitKept || hasStorageSpoiler(m, r.situation.join(', '), about);
        const evHid = hasStorageSpoiler(m, r.eventId, about);
        const nn = el.querySelector('[data-nn]');
        if (nn) {
            if (!r.desc) nn.textContent = '(needs a description)';
            else if (curHidOwner || descHid || sitHid || evHid) nn.textContent = REDACTED;
            else {
                const candidate = schemaName({ kind: r.kind, eventId: r.eventId, situation: r.situation, owner: r.owner, desc: r.desc.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) });
                nn.textContent = redactStorageText(m, candidate, about);
            }
        }
        if (target && target.dataset && target.dataset.nf === 'desc') {
            const chkEl = el.querySelector('[data-nk]');
            if (chkEl) chkEl.checked = !!r.desc;
        }
    };
    box.addEventListener('input', e => { const el = e.target && e.target.closest && e.target.closest('[data-n]'); if (el) refreshRow(el, e.target); });
    box.addEventListener('change', e => {
        if (!e.target || e.target.tagName !== 'SELECT') return;
        const el = e.target.closest && e.target.closest('[data-n]');
        if (el) refreshRow(el, e.target);
    });
    const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Apply ticked', cancelButton: 'Cancel', wide: true, large: true, allowVerticalScrolling: true });
    if (!ok || !alive()) return 0;
    const keep = [...box.querySelectorAll('[data-n]')].filter(el => el.querySelector('[data-nk]').checked).map(el => Object.assign({}, rows[Number(el.dataset.n)], readWithFlags(el).data)).filter(r => r.desc);
    if (!keep.length) return 0;
    try {
        const n = await api.applyNameProposals(keep);
        if (alive()) toast('success', `${n} picture${n === 1 ? '' : 's'} named and filed.`);
        return n;
    } catch (e) {
        if (alive()) toast('error', redactStorageText(m, (e && e.message) || e));
        return 0;
    }
}

/** Ask what each uploaded picture shows (and whether it is a camera-roll or an event photo) so it gets a real name. */
async function uploadDetails(files, owner, api, m, { role = 'saved', kind = '' } = {}) {
    const evs = ((m && m.events) || []).filter(e => e && e.id);
    const evIds = evs.map(e => e.id);
    const upTok = new Map();
    const upRev = new Map();
    const tokEv = (raw, extraAbout = []) => {
        const s0 = String(raw ?? '');
        if (!s0) return '';
        if (upRev.has(s0)) return upRev.get(s0);
        const out = tokenizeValue(upTok, '__up_', s0, hasStorageSpoiler(m, s0, extraAbout));
        if (out !== s0) upRev.set(s0, out);
        return out;
    };
    const evOpts = evs.map(e => [tokEv(e.id, hiddenMysteryIds(m, e.targets || [])), '📣 ' + safeEventName(m, e)]);
    const ownerLabel = owner === '' ? '' : (owner === 'shared' ? 'anyone' : safeCharLabel(api, m, owner));
    const ownWords = new Set(owner && owner !== 'shared' ? [owner, ...String(ownerLabel).toLowerCase().split(/[^a-z]+/)] : []);
    const baseAbout = owner ? hiddenMysteryIds(m, [resolveCharRef(m, owner) || owner]) : [];
    const guess = (f, about) => {
        const fname = String(f.name || '');
        if (hasStorageSpoiler(m, fname, about)) return '';
        const g = fname.replace(/\.[a-z0-9]+$/i, '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !ownWords.has(w) && !/^(img|image|photo|pic|dsc|screenshot|copy|final|edit)$/.test(w)).slice(0, 4).join(' ');
        return hasStorageSpoiler(m, g, about) ? '' : g;
    };
    const defaultsFor = f => {
        const fname = String((f && f.name) || '');
        let dp = null;
        try { dp = fname ? parseDropInFileName(fname, { m, eventIds: evIds }) : null; } catch (_e) { dp = null; }
        const isDrop = !!(dp && dp.format === 'dropin');
        const about = isDrop ? [...new Set([...baseAbout, ...photoAboutIds(m, dp)])] : baseAbout;
        if (isDrop) {
            const dpHidOwner = isAssetOwnerHidden(m, dp);
            const initDesc = (!dpHidOwner && dp.desc && !hasStorageSpoiler(m, dp.desc, about) && !hasStorageSpoiler(m, fname, about)) ? dp.desc : '';
            const initKind = kind || (dp.kind && dp.kind !== 'ignore' ? dp.kind : '') || (owner === 'shared' ? 'meme' : 'photo');
            const rawEv = dp.eventId || (Array.isArray(dp.eventIds) && dp.eventIds[0]) || '';
            const matchedEv = rawEv ? evs.find(e => e.id === rawEv || e.id.toLowerCase() === String(rawEv).toLowerCase()) : null;
            const initEv = matchedEv ? matchedEv.id : '';
            const initRole = (role === 'event' || rawEv || (Array.isArray(dp.eventIds) && dp.eventIds.length)) ? 'event' : role;
            return { about, initDesc, initKind, initEv, initRole };
        }
        return {
            about,
            initDesc: guess(f, about),
            initKind: kind || (owner === 'shared' ? 'meme' : 'photo'),
            initEv: '',
            initRole: role,
        };
    };
    const box = document.createElement('div'); box.className = 'phx-namerev';
    const previews = [];
    let ok = false;
    try {
        for (const f of files) {
            previews.push(typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : '');
        }
        box.innerHTML = `<h3>⬆ Add ${files.length} picture${files.length === 1 ? '' : 's'} ${owner === '' ? 'to the Inbox' : 'for ' + esc(ownerLabel)}</h3><small>${owner === '' ? 'They go to the PhoneSim_inbox folder until you pick whose they are. ' : ''}A few words on what each shows gives it a name the phone AI understands. Leave blank to describe later.</small>
          ${files.map((f, i) => {
              const df = defaultsFor(f);
              const curEvTok = df.initEv ? tokEv(df.initEv) : '';
              return `<div class="phx-nrow" data-n="${i}"><img src="${esc(imgSrc(previews[i]))}" alt=""><div class="phx-ncol"><small class="phx-dim phx-break">${esc(redactStorageText(m, f.name, df.about))}</small>
            <div class="phx-row"><input class="text_pole" data-nf="desc" value="${esc(df.initDesc)}" placeholder="what it shows (2-4 words)"><select class="text_pole" data-nf="kind">${kindOptionsFor(df.initKind, { allowIgnore: false }).map(([k, l]) => opt(k, df.initKind, l)).join('')}</select></div>
            <div class="phx-row"><input class="text_pole" data-nf="situation" placeholder="when / where (optional)"><select class="text_pole" data-nf="role">${opt('saved', df.initRole, '📁 Camera roll')}${opt('event', df.initRole, '⏳ Event photo')}</select><select class="text_pole" data-nf="eventId">${opt('', curEvTok, 'no event')}${evOpts.map(([val, lbl]) => opt(val, curEvTok, lbl)).join('')}</select></div></div></div>`;
          }).join('')}`;
        ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Upload', cancelButton: 'Cancel', wide: true, allowVerticalScrolling: true });
    } finally {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            previews.forEach(u => { if (u) { try { URL.revokeObjectURL(u); } catch (_e) { /* ignore */ } } });
        }
    }
    if (!ok) return null;
    return [...box.querySelectorAll('[data-n]')].map(el => {
        const v = k => el.querySelector(`[data-nf="${k}"]`).value;
        return {
            file: files[Number(el.dataset.n)],
            desc: v('desc').trim(),
            kind: v('kind'),
            role: v('role'),
            eventId: resolveToken(upTok, '__up_', v('eventId')) ?? '',
            situation: v('situation').split(',').map(x => x.trim()).filter(Boolean).slice(0, 3),
        };
    });
}
