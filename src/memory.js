// Phone memory: one JSON file per SillyTavern chat, saved in the user's data folder (user/files/phonesim-*.json).
// It keeps every phone screen ever generated, each detected character's phone (profile, apps, app content, app state),
// group chats, continuity notes and the phone actions the narrator has not heard about yet.
import { slug, liftPhoto } from './engine.js';
import { secretOwner, isSecretName, containsSecretName, scrubAliases, revealedNames } from './names.js';
const hasSecretName = (c, v) => isSecretName(c, v) || !!containsSecretName(c, v);
import {
    APPS_SCHEMA, sanitizeJsonObject, chatFiles, legacyMemoryFile,
    splitMemoryApps, mergeMemoryApps, isValidAppsDoc,
    isMeaningfulMemory, buildBackupSnapshotAsync, verifyBackupSnapshot,
    isCharUid, ensureCastUids, usedCharUids, freshCharUid,
    normalizePhotoState, normalizePhotoSuggestions, rewritePhotoStateChar, prunePhotoStateChar,
} from './asset-manifest.js';
import { writeJsonText, readJsonDetailed, isSafeAssetFileName, sha256TextAsync } from './vault.js';
export { sanitizeJsonObject };
const BACKUP_MIN_INTERVAL_MS = 5 * 60 * 1000;
const BACKUP_EVERY_N_SAVES = 10;
const MEMORY_FILE_RE = /^phonesim[_-].*\.json$/;
const newSaveState = (metaRef = null) => ({
    lastAppsSig: null, hadAppsFile: false,
    lastBackupAt: 0, lastBackupSave: 0, lastBackupSig: '',
    saveCount: 0, pointerSynced: false, metaRef,
});
const feedKey = it => { const o = it && typeof it === 'object' ? it : { title: it }; const t = String(o.title || o.text || o.q || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return t ? (o.community ? slug(o.community) + '|' : '') + t.slice(0, 80) : ''; };
import { normalizeProfile, REL_REVERSE, mirrorRel, kindOf } from './profiles.js';
import { normalizeNarrativeProfile, mergeNarrativeProfiles, sanitizeProposedNarrativeField, NARRATIVE_FIELD_KEYS, isNarrativeMasked } from './narrative-handoff.js';
import { newRule } from './rules.js';
import { normalizeArc, normalizeThread, threadParties } from './arcs.js';
import { NOTIF_VERSION, migrateNotifications, bumpSharedSeq, bumpPrivateSeq, onShareFeedMove, mergePhoneNotif, isSafeKey } from './notifications.js';
import { normalizeAppHistory, pruneOrphanAppHistory } from './app-patch.js';
import { normalizeWorldDesign } from './world-design.js';
import { normalizeAppActivity, normalizeAppFlags, rewriteAppActivityChar, pruneAppActivityChar, isSubscriptionCadence, appSourceIdOf } from './app-bridge.js';
import { isBadKey, normalizeAppStateMap, normalizeHotlines, normalizeSocialStories, rewriteInteractionsCharId, pruneInteractionsChar, resetInteractionsChar } from './phone-interactions.js';
import { sanitizeWeatherStore } from './weather.js';
import * as PM from './phone-mechanics.js';
import * as PEA from './phone-extra-apps.js';
import * as PC from './photo-callbacks.js';

function forEachEventLogCallbacks(m, fn) {
    if (!m || !Array.isArray(m.eventLog)) return;
    for (const l of m.eventLog) {
        if (!l || typeof l !== 'object') continue;
        for (const k of ['prevPhotoCallbacks', 'afterPhotoCallbacks']) {
            if (l[k] && typeof l[k] === 'object' && !Array.isArray(l[k])) {
                const box = { photoCallbacks: l[k] };
                if (fn(box)) l[k] = box.photoCallbacks;
            }
        }
    }
}

function pruneKitDataForChar(m, id, { clearEntries = false, clearMeters = true } = {}) {
    if (!m || !id || !m.appProfiles || typeof m.appProfiles !== 'object') return;
    for (const ap of Object.values(m.appProfiles)) {
        if (!ap || typeof ap !== 'object' || !ap.data || typeof ap.data !== 'object') continue;
        const d = ap.data;
        if (Array.isArray(d.bookings)) d.bookings = d.bookings.filter(b => !(b && typeof b === 'object' && b.by === id));
        if (Array.isArray(d.logs)) d.logs = d.logs.filter(l => !(l && typeof l === 'object' && l.by === id));
        if (clearMeters && d.metersByOwner && typeof d.metersByOwner === 'object' && !Array.isArray(d.metersByOwner) && Object.prototype.hasOwnProperty.call(d.metersByOwner, id)) {
            delete d.metersByOwner[id];
        }
        if (clearEntries && Array.isArray(d.entries)) {
            for (const e of d.entries) {
                if (e && typeof e === 'object' && !e.anon && e.by === id) e.by = '';
            }
        }
    }
}

const ctx = () => SillyTavern.getContext();
export const MEMORY_VERSION = 2;

export function emptyMemory(chatId) {
    return {
        version: MEMORY_VERSION, chatId, created: Date.now(), updated: Date.now(), relV: 3, notifV: NOTIF_VERSION,
        world: {},          // networkName, chatAppName, socialAppName, location overrides found by the AI
        cast: {},           // id -> character profile (only characters introduced in THIS chat)
        groups: [],         // [{ name, members }]
        blocks: {},         // key -> { key, sendDate, idx, srcHash, kind:'tag'|'legacy'|'user'|'action', order, script, summary, pov, ckey, at }
        phones: {},         // charId -> { apps:[customApp], feeds:{appId:[items]}, appState:{appId:state} }
        notes: [],          // continuity notes
        pending: [],        // (v1, migrated into queue)
        queue: [],          // Story Queue: [{ id, kind, text, detail, chars, knowers, at, checked, userSet, status:'new'|'sent'|'retracted', sentAt, sentFor }]
        scene: { pins: [], excludes: [] }, // scene ranker overrides (character ids)
        minds: {},          // charId -> { facts:[{text, at, from}] } things this character learned on their phone
        blocked: [],        // character ids the user deleted and does not want re-added automatically
        clock: { day: null, time: null, date: null, updated: null }, // story clock
        turn: 0,            // user turns seen (events use it for cooldowns and timing)
        worldSheet: null,   // World tab (see world.js)
        worldDesign: null,  // World Design Brief token contract (see world-design.js)
        phoneTheme: null,   // chat-level theme overrides (see phone-theme.js)
        phoneThemes: {},    // charId -> per-phone theme overrides (see phone-theme.js)
        homeLayouts: {},    // charId -> per-phone { items, dock, widgets, launcher } (see phone-shell.js)
        deviceState: {},    // charId -> persistent device state incl. per-phone blocked contacts (see phone-shell.js)
        appState: {},       // charId -> per-phone base-app interaction store (see phone-interactions.js)
        hotlines: [],       // dialable in-world numbers & secret plot hotlines (see phone-interactions.js)
        socialStories: [],  // ephemeral 24h story-time social stories (see phone-interactions.js)
        events: [],         // Events tab (see events.js)
        eventLog: [],       // [{ id, eventId, name, at, turn, summary, recordKeys, publicIds, queueId, knowers }]
        flags: [],          // story flags set by events ("fired:<id>", custom)
        publicFeeds: {},    // appId -> [items] shown on every phone (public events)
        sharedSeq: {},      // appId -> monotonic sequence/version counter for publicFeeds + weather (author UI only)
        sharedSeen: {},     // appId -> shared author read watermark across all phones (never in-world knowledge)
        suggestions: [],    // suggest-only events waiting in the Plot app
        quests: [],         // Quests tab (see quests.js)
        loreInbox: [],      // lorebook drafts waiting for approval: [{ id, source, charId, book, entry, knowers, ref, at }]
        loreMap: {},        // "book::uid" -> { knowers, source, charId, ref } for entries this extension wrote
        images: {},         // photo id (lowercase) -> { url, prompt, use, owner, at, day, turn }  (generated pictures)
        imageSlots: [],     // photos waiting for a picture: [{ id, use, owner, desc, near, at, reason }]
        networks: [],       // [{ id, name, type, about, color, group }] – memberships live on each profile (cast[id].networks)
        outreachLog: [],
        rules: [],          // IF/THEN rules (see rules.js)
        appProfiles: {},    // appId (library id, or 'x-<id>' for custom/kit apps) -> { label, icon, about, context, triggers, conditions, feedsStory, disabled, installedOn, levers, data, kit, html, css, js }
        appHistory: {},     // appId -> last 10 revisions [{ id, at, label, mode, html, css, js, meta, stats }] (see app-patch.js)
        appActivity: [],    // undoable PHX capability bridge activity log, capped at 100 (see app-bridge.js)
        appFlags: {},       // app-namespaced (app:<appId>:<key>) and permitted typed flag values (see app-bridge.js)
        inventory: {},      // charId -> [{ name, n, emoji, from, at, day }] (shop orders)
        ruleLog: [],    // [{ at, turn, from, to:[ids], channels, summary, recordKeys }]
        deferred: [],   // persistent budget-deferred background AI jobs (see budget.js)
        photoState: {}, // assetId|key|id -> per-chat { revealState, holders, never, offeredToAi, triggerFired, triggerFiredAt, viewedBy, onViewedBy, onViewedFired }
        photoSuggestions: [], // suggest-in-inbox photo trigger items awaiting author review
        optInApps: {},  // appId -> boolean chat-level opt-in app overrides (see phone-extra-apps.js)
        phoneOptInApps: {}, // charId -> { [appId]: boolean } per-phone opt-in app overrides
        extraApps: {},  // charId -> { wallet, maps, voicememos, music, clock }
        extraShared: PEA.emptyExtraShared(), // shared map image/pins/places/stations/episodes/playlists
        burners: [],    // secondary lines & alt-account handles (see phone-mechanics.js)
        alerts: [],     // emergency / broadcast alerts (see phone-mechanics.js)
        clues: [],      // in-world pinned clue / evidence collection (see phone-mechanics.js)
        snoopLog: [],   // snooping / borrowed-phone audit log (see phone-mechanics.js)
        photoCallbacks: PC.emptyPhotoCallbacks(), // living-world photo-bank callback cooldowns & history
    };
}

export const legacyFileNameFor = legacyMemoryFile;
export function fileNameFor(chatId) {
    return chatFiles(chatId).memory;
}

export class MemoryLoadError extends Error {
    constructor(message, { status = 0, cause = null, corrupt = false } = {}) { super(message); this.name = 'MemoryLoadError'; this.status = status; this.cause = cause; this.corrupt = !!corrupt; }
}

export async function loadMemoryFile(name, { expectedChatId = '' } = {}) {
    if (!isSafeAssetFileName(name) || !MEMORY_FILE_RE.test(name)) {
        throw new MemoryLoadError(`Refused invalid memory file name: ${String(name || '').slice(0, 120)}`, { status: 0 });
    }
    let r;
    try {
        r = await fetch(`/user/files/${encodeURIComponent(name)}?t=${Date.now()}`, { cache: 'no-store', headers: ctx().getRequestHeaders() });
    } catch (e) {
        throw new MemoryLoadError(`Network error reading ${name}: ${e.message || e}`, { cause: e });
    }
    if (!r) throw new MemoryLoadError(`No response reading ${name}`, { status: 0 });
    if (r.status === 404) return null;
    if (!r.ok) throw new MemoryLoadError(`Server returned ${r.status} reading ${name}`, { status: r.status });
    let j;
    try { j = await r.json(); } catch (e) { throw new MemoryLoadError(`Invalid JSON in ${name}: ${e.message || e}`, { status: r.status || 200, cause: e, corrupt: true }); }
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new MemoryLoadError(`Unexpected data in ${name}`, { status: r.status || 200, corrupt: true });
    if (j.schema === 'phonesim-backup/v1' && Object.prototype.hasOwnProperty.call(j, 'checksum') && Object.prototype.hasOwnProperty.call(j, 'memory')) {
        const vr = verifyBackupSnapshot(j, expectedChatId);
        if (!vr.ok) throw new MemoryLoadError(`Checksum failed in ${name}: ${vr.error}`, { status: r.status || 200, corrupt: true });
        return vr.apps ? mergeMemoryApps(vr.memory, vr.apps) : vr.memory;
    }
    return j;
}

async function uploadMemoryJson(name, jsonStr) {
    try {
        await writeJsonText(name, jsonStr);
    } catch (e) {
        throw new Error('Saving phone memory failed: ' + (e && e.message ? e.message : e));
    }
}

export async function saveMemoryFile(name, mem) {
    mem.updated = Date.now();
    await uploadMemoryJson(name, JSON.stringify(mem));
}

/** Schema-aware character ID rewrite shared by rekeyChar and mergeChar. Never touches prose, secret.names, or unrelated config keys. */
export function rewriteCharId(m, oldId, newId, { merge = false, keepHadRel = null, keepHadFeel = null } = {}) {
    if (!m || !oldId || !newId || oldId === newId) return;
    const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const sw = x => (x === oldId ? newId : x);
    const swArr = arr => Array.isArray(arr) ? [...new Set(arr.map(sw))] : arr;
    const swPair = s => {
        const parts = String(s).split('+');
        return parts.includes(oldId) ? [...new Set(parts.map(sw))].sort().join('+') : s;
    };
    const swCkey = k => {
        if (typeof k !== 'string') return k;
        const mm = /^(c:)?([DG]):(.*)$/.exec(k);
        if (!mm) return k;
        const [, cp = '', typ, rest] = mm;
        if (typ === 'D') return rest === oldId ? `${cp}D:${newId}` : (rest.includes('+') ? `${cp}D:${swPair(rest)}` : k);
        if (typ === 'G' && rest.includes('+')) return `${cp}G:${swPair(rest)}`;
        return k;
    };
    const oldSlug = slug(oldId), newSlug = slug(newId);
    const swAppScopedId = s => {
        if (typeof s !== 'string' || !oldSlug || !newSlug || oldSlug === newSlug) return s;
        const mm = /^(app|sub)-([a-z0-9]+)-([a-z0-9]+)-(.+)$/.exec(s);
        if (mm && mm[3] === oldSlug) return `${mm[1]}-${mm[2]}-${newSlug}-${mm[4]}`;
        return s;
    };
    const swEventId = s => {
        if (typeof s !== 'string') return s;
        if (s.startsWith('fired:')) return 'fired:' + swEventId(s.slice(6));
        if (s.startsWith('outreach:')) return 'outreach:' + sw(s.slice(9));
        if (s.startsWith('offlife:')) return 'offlife:' + swPair(s.slice(8));
        if (s.startsWith('batch:')) return 'batch:' + s.slice(6).split('+').map(swEventId).join('+');
        return swAppScopedId(s);
    };
    const swUserSet = k => {
        const mm = /^(rel|num|nick|feel|know):(.+)$/.exec(k);
        if (mm) return `${mm[1]}:${sw(mm[2])}`;
        if (k.startsWith('thread:')) return 'thread:' + swPair(k.slice(7));
        return k;
    };
    const swWatchKey = k => {
        if (typeof k !== 'string') return k;
        const p = k.split('|'); if (p.length < 5) return k;
        p[1] = sw(p[1]); p[2] = sw(p[2]);
        if (p[0] === 'thread' && p[3]) {
            const parts = [...new Set(swPair(p[3]).split('+').filter(Boolean))].sort();
            if (parts.length > 2) { p[1] = parts[0]; p[2] = parts[1]; p[3] = parts.join('+'); }
            else {
                if (p[1] === p[2] && parts.length >= 2) { p[1] = parts[0]; p[2] = parts[1]; }
                p[3] = '';
            }
        }
        return p.join('|');
    };
    const swConflictKey = k => {
        if (typeof k !== 'string') return k;
        return k.replace(/^rel:([^:|]+):([^:|]+)/, (_, a, b) => `rel:${sw(a)}:${sw(b)}`);
    };
    const swMap = (obj, fn = sw, combine = null) => {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
        for (const k of Object.keys(obj)) {
            const nk = fn(k); if (nk === k) continue;
            const val = obj[k]; delete obj[k];
            if (!has(obj, nk)) obj[nk] = val;
            else if (combine) obj[nk] = combine(obj[nk], val);
        }
    };
    const swTrig = t => {
        if (!t || typeof t !== 'object') return;
        for (const f of ['a', 'b', 'who', 'char']) if (typeof t[f] === 'string') t[f] = sw(t[f]);
        if (t.type === 'phone') {
            if (typeof t.to === 'string') t.to = sw(t.to);
            if (typeof t.target === 'string') t.target = sw(t.target);
        }
        if (t.type === 'fired' && typeof t.id === 'string') t.id = swEventId(t.id);
        for (const f of ['ids', 'present', 'absent']) if (Array.isArray(t[f])) t[f] = swArr(t[f]);
    };
    const swSrcOwner = o => { if (o && o.source && typeof o.source === 'object' && o.source.owner) o.source.owner = sw(o.source.owner); };
    const swFeeds = feeds => {
        for (const list of Object.values(feeds || {})) {
            if (!Array.isArray(list)) continue;
            for (const it of list) {
                if (!it || typeof it !== 'object') continue;
                if (!it.anon && typeof it.by === 'string') it.by = sw(it.by);
                if (!it.anon && typeof it.from === 'string') it.from = sw(it.from);
                if (!it.anon && typeof it.fromId === 'string') it.fromId = sw(it.fromId);
                if (typeof it.to === 'string') it.to = sw(it.to); else if (Array.isArray(it.to)) it.to = swArr(it.to);
                if (typeof it.subId === 'string') it.subId = swAppScopedId(it.subId);
                if (Array.isArray(it.comments)) it.comments.forEach(cm => { if (cm && !cm.anon && typeof cm.by === 'string') cm.by = sw(cm.by); });
                swSrcOwner(it);
            }
        }
    };
    let effKeepRel = keepHadRel;
    let effKeepFeel = keepHadFeel;
    if (merge && (!effKeepRel || !effKeepFeel)) {
        effKeepRel = effKeepRel || new Set();
        effKeepFeel = effKeepFeel || new Set();
        for (const [cid, ch] of Object.entries(m.cast || {})) {
            if (!ch || typeof ch !== 'object' || cid === oldId) continue;
            if (cid === newId) {
                for (const b of Object.keys(ch.rel || {})) effKeepRel.add(`${newId}|${b}`);
                for (const b of Object.keys(ch.feel || {})) effKeepFeel.add(`${newId}|${b}`);
            } else {
                if (ch.rel && has(ch.rel, newId)) effKeepRel.add(`${cid}|${newId}`);
                if (ch.feel && has(ch.feel, newId)) effKeepFeel.add(`${cid}|${newId}`);
            }
        }
    }
    if (m.currentPov === oldId) m.currentPov = newId;
    if (merge && m.cast && has(m.cast, oldId) && has(m.cast, newId)) {
        const kc = m.cast[newId], dc = m.cast[oldId];
        if (kc && typeof kc === 'object' && dc && typeof dc === 'object' && (kc.narrative !== undefined || dc.narrative !== undefined)) {
            if (kc.kind === 'entity') {
                delete kc.narrative;
            } else {
                const mn = mergeNarrativeProfiles(kc.narrative, dc.narrative);
                if (mn) kc.narrative = mn; else delete kc.narrative;
            }
        }
    }
    for (const c of Object.values(m.cast || {})) {
        if (!c || typeof c !== 'object') continue;
        for (const f of ['rel', 'nick', 'num', 'feel', 'lastSeen']) swMap(c[f]);
        swMap(c.knows, sw, (keep, drop) => [...(keep || []), ...(drop || [])].slice(-20));
        for (const list of Object.values(c.knows || {})) if (Array.isArray(list)) list.forEach(k => {
            if (!k || typeof k !== 'object') return;
            if (Array.isArray(k.with)) k.with = swArr(k.with);
            if (typeof k.from === 'string') {
                const pref = 'snoop:' + oldId;
                if (k.from === pref || k.from.startsWith(pref + ':')) k.from = 'snoop:' + newId + k.from.slice(pref.length);
            }
            swSrcOwner(k);
        });
        swMap(c.relHistory, sw, (keep, drop) => [...(drop || []), ...(keep || [])].slice(-30));
        swMap(c.userSet, swUserSet);
        if (Array.isArray(c.beliefs)) c.beliefs.forEach(b => { if (b && b.about) b.about = sw(b.about); });
        if (c.secret && Array.isArray(c.secret.knownBy)) c.secret.knownBy = swArr(c.secret.knownBy);
        if (c.mystery) {
            if (c.mystery.linkedTo) c.mystery.linkedTo = sw(c.mystery.linkedTo);
            if (c.mystery.leaning === oldId) c.mystery.leaning = newId;
            if (Array.isArray(c.mystery.candidates)) c.mystery.candidates.forEach(x => { if (x && x.id) x.id = sw(x.id); });
        }
        if (c.outreach && Array.isArray(c.outreach.picked)) c.outreach.picked = swArr(c.outreach.picked);
        if (c.id === newId) for (const f of ['rel', 'nick', 'num', 'feel', 'knows', 'lastSeen']) if (c[f]) delete c[f][newId];
    }
    swMap(m.phones, sw, (pk, pd) => {
        pk.feeds = pk.feeds || {};
        const prevKeepLens = Object.create(null);
        for (const [app, items] of Object.entries(pd.feeds || {})) {
            prevKeepLens[app] = Array.isArray(pk.feeds[app]) ? pk.feeds[app].length : 0;
            pk.feeds[app] = [...(pk.feeds[app] || []), ...(items || [])];
        }
        mergePhoneNotif(pk, pd, prevKeepLens);
        pk.apps = [...(pk.apps || []), ...(pd.apps || []).filter(a => !(pk.apps || []).some(b => b.id === a.id))];
        pk.appState = Object.assign({}, pd.appState || {}, pk.appState || {});
        if (pd.seen) pk.seen = Object.assign({}, pd.seen, pk.seen || {});
        if (!pk.lastScreen && pd.lastScreen && typeof pd.lastScreen === 'object') pk.lastScreen = Object.assign({}, pd.lastScreen);
        return pk;
    });
    for (const ph of Object.values(m.phones || {})) {
        if (!ph || typeof ph !== 'object') continue;
        swMap(ph.seen, swCkey, (a, b) => Math.max(Number(a) || 0, Number(b) || 0));
        swMap(ph.seenSeq, swCkey, (a, b) => (Number(a) || 0) + (Number(b) || 0));
        if (ph.lastScreen && typeof ph.lastScreen === 'object' && ph.lastScreen.ckey) ph.lastScreen.ckey = swCkey(ph.lastScreen.ckey);
        swFeeds(ph.feeds);
    }
    swFeeds(m.publicFeeds);
    swMap(m.hiddenChats, sw, (a, b) => Object.assign({}, b, a));
    for (const hc of Object.values(m.hiddenChats || {})) swMap(hc, swCkey, (a, b) => Math.max(Number(a) || 0, Number(b) || 0));
    swMap(m.minds, sw, (a, b) => {
        const fa = (a && a.facts) || [], fb = (b && b.facts) || [];
        const seen = new Set(fa.map(x => x.from || x.text));
        return { facts: [...fa, ...fb.filter(x => !seen.has(x.from || x.text))].slice(-40) };
    });
    swMap(m.inventory, sw, (a, b) => [...(a || []), ...(b || [])]);
    if (m.backlog && typeof m.backlog === 'object') {
        const swLines = v => { const ls = Array.isArray(v) ? v : (v && Array.isArray(v.lines) ? v.lines : null); if (ls) ls.forEach(l => { if (l && l.by) l.by = sw(l.by); }); };
        const mergeEntry = (a, b) => (a && b && typeof a === 'object' && typeof b === 'object' && (b.at || 0) > (a.at || 0)) ? b : a;
        if (m.backlog.pairs && typeof m.backlog.pairs === 'object') {
            swMap(m.backlog.pairs, swPair, mergeEntry);
            for (const [pk, entry] of Object.entries(m.backlog.pairs)) {
                const parts = pk.split('+');
                if (parts.length !== 2 || parts[0] === parts[1]) { delete m.backlog.pairs[pk]; continue; }
                swLines(entry);
            }
        }
        if (m.backlog.groups && typeof m.backlog.groups === 'object') {
            swMap(m.backlog.groups, swCkey, mergeEntry);
            for (const entry of Object.values(m.backlog.groups)) swLines(entry);
        }
        swMap(m.backlog, k => (k === 'pairs' || k === 'groups') ? k : (k.includes('+') ? swPair(k) : sw(k)), (a, b) => (a && typeof a === 'object' && !Array.isArray(a) && b && typeof b === 'object' && !Array.isArray(b)) ? Object.assign({}, b, a) : a);
        for (const [bk, bl] of Object.entries(m.backlog)) {
            if (bk === 'pairs' || bk === 'groups' || !bl || typeof bl !== 'object') continue;
            if (bl.dms) swMap(bl.dms);
            if (bl.groups) { swMap(bl.groups, swCkey); for (const lines of Object.values(bl.groups)) swLines(lines); }
            swLines(bl);
        }
    }
    if (m.scene) { if (m.scene.pins) m.scene.pins = swArr(m.scene.pins); if (m.scene.excludes) m.scene.excludes = swArr(m.scene.excludes); if (m.scene.present) m.scene.present = swArr(m.scene.present); }
    (m.groups || []).forEach(g => { if (g && Array.isArray(g.members)) g.members = swArr(g.members); });
    (m.networks || []).forEach(n => { if (n && n.groupOut) for (const k of Object.keys(n.groupOut)) n.groupOut[k] = swArr(n.groupOut[k]); });
    for (const r of Object.values(m.blocks || {})) {
        if (!r || typeof r !== 'object') continue;
        if (r.pov) r.pov = sw(r.pov);
        if (r.ckey) r.ckey = swCkey(r.ckey);
        swSrcOwner(r);
    }
    (m.queue || []).forEach(q => { if (!q) return; if (q.by) q.by = sw(q.by); if (q.chars) q.chars = swArr(q.chars); if (q.knowers) q.knowers = swArr(q.knowers); swSrcOwner(q); });
    (m.threads || []).forEach(t => {
        if (!t) return;
        const parties = swArr(threadParties(t));
        t.parties = parties; t.a = parties[0] || ''; t.b = parties[1] || '';
        if (Array.isArray(t.knowers)) t.knowers = swArr(t.knowers);
        swSrcOwner(t);
    });
    if (merge && Array.isArray(m.threads)) m.threads = m.threads.filter(t => t && threadParties(t).length >= 2);
    const swEv = ev => {
        if (!ev || typeof ev !== 'object') return;
        if (ev.id) ev.id = swEventId(ev.id);
        if (ev.outreachFrom) ev.outreachFrom = sw(ev.outreachFrom);
        if (Array.isArray(ev.targets)) ev.targets = swArr(ev.targets);
        if (Array.isArray(ev.knowIds)) ev.knowIds = swArr(ev.knowIds);
        if (Array.isArray(ev.excludeKnowers)) ev.excludeKnowers = swArr(ev.excludeKnowers);
        if (ev.conditions) { if (Array.isArray(ev.conditions.present)) ev.conditions.present = swArr(ev.conditions.present); if (Array.isArray(ev.conditions.absent)) ev.conditions.absent = swArr(ev.conditions.absent); if (Array.isArray(ev.conditions.chars)) ev.conditions.chars = swArr(ev.conditions.chars); }
        (ev.triggers || []).forEach(swTrig);
        swSrcOwner(ev);
    };
    const origKeepEvIds = merge && Array.isArray(m.events) ? new Set(m.events.filter(ev => ev && typeof ev.id === 'string' && ev.id.startsWith('app-') && swAppScopedId(ev.id) === ev.id).map(ev => ev.id)) : null;
    const droppedEvIds = new Set();
    if (merge && Array.isArray(m.events)) {
        m.events = m.events.filter(ev => {
            if (!ev || typeof ev.id !== 'string' || !ev.id.startsWith('app-')) return true;
            const nextId = swAppScopedId(ev.id);
            if (nextId !== ev.id && origKeepEvIds.has(nextId)) { droppedEvIds.add(ev.id); return false; }
            return true;
        });
    }
    (m.events || []).forEach(swEv);
    (m.eventLog || []).forEach(el => { if (!el) return; if (el.eventId) el.eventId = swEventId(el.eventId); if (Array.isArray(el.eventIds)) el.eventIds = el.eventIds.map(swEventId); if (Array.isArray(el.flags)) el.flags = [...new Set(el.flags.map(swEventId))]; if (Array.isArray(el.knowers)) el.knowers = swArr(el.knowers); });
    if (Array.isArray(m.flags)) m.flags = [...new Set(m.flags.map(swEventId))];
    (m.rules || []).forEach(r => {
        if (!r) return;
        if (r.scope && r.scope.kind === 'profile') r.scope.id = sw(r.scope.id);
        if (r.when) { if (Array.isArray(r.when.present)) r.when.present = swArr(r.when.present); if (Array.isArray(r.when.absent)) r.when.absent = swArr(r.when.absent); }
        if (r.then) {
            for (const f of ['from', 'sender', 'to']) if (typeof r.then[f] === 'string') r.then[f] = sw(r.then[f]);
            for (const f of ['whoIds', 'toIds', 'never', 'to', 'sendTo']) if (Array.isArray(r.then[f])) r.then[f] = swArr(r.then[f]);
            if (typeof r.then.eventId === 'string') r.then.eventId = swEventId(r.then.eventId);
        }
        (r.triggers || []).forEach(swTrig);
        swSrcOwner(r);
    });
    const wasOldSub = new WeakSet();
    const origSubId = new WeakMap();
    (m.appCadence || []).forEach(cd => {
        if (!cd) return;
        const isSub = isSubscriptionCadence(cd);
        if (isSub && (cd.target === oldId || cd.who === oldId)) { wasOldSub.add(cd); origSubId.set(cd, cd.id); }
        if (cd.who && (cd.who !== 'ai' || isSub)) cd.who = sw(cd.who);
        if (cd.target) cd.target = sw(cd.target);
        if (cd.owner) cd.owner = sw(cd.owner);
        if (isSub && typeof cd.id === 'string') cd.id = swAppScopedId(cd.id);
        swSrcOwner(cd);
        if (Array.isArray(cd.triggers)) cd.triggers.forEach(swTrig);
    });
    if (merge && Array.isArray(m.appCadence)) {
        const subKeyOf = cd => `${appSourceIdOf(cd)}|${cd.subId || cd.name || cd.id}|${cd.target || cd.who || ''}`;
        const keepSubKeys = new Set();
        for (const cd of m.appCadence) {
            if (cd && isSubscriptionCadence(cd) && !wasOldSub.has(cd)) keepSubKeys.add(subKeyOf(cd));
        }
        const seenSubs = new Set();
        m.appCadence = m.appCadence.filter(cd => {
            if (!cd || !isSubscriptionCadence(cd)) return true;
            const sk = subKeyOf(cd);
            if (wasOldSub.has(cd) && keepSubKeys.has(sk)) { const oid = origSubId.get(cd); if (oid) droppedEvIds.add(oid); return false; }
            if (seenSubs.has(sk)) { const oid = origSubId.get(cd); if (oid) droppedEvIds.add(oid); return false; }
            seenSubs.add(sk);
            return true;
        });
    }
    (m.quests || []).forEach(q => {
        if (!q) return;
        if (Array.isArray(q.targets)) q.targets = swArr(q.targets);
        if (Array.isArray(q.revealTo)) q.revealTo = swArr(q.revealTo);
        if (Array.isArray(q.linkedMysteries)) q.linkedMysteries = swArr(q.linkedMysteries);
        if (Array.isArray(q.linkedEvents)) q.linkedEvents = [...new Set(q.linkedEvents.map(swEventId))];
        if (q.pov) q.pov = sw(q.pov);
        (q.clues || []).forEach(cl => {
            if (!cl) return;
            if (cl.pinnedBy) cl.pinnedBy = sw(cl.pinnedBy);
            if (Array.isArray(cl.knowers)) cl.knowers = swArr(cl.knowers);
        });
        (q.stages || []).forEach(st => {
            if (!st) return;
            if (Array.isArray(st.targets)) st.targets = swArr(st.targets);
            if (st.pov) st.pov = sw(st.pov);
            if (st.linkedEventId) st.linkedEventId = swEventId(st.linkedEventId);
            (st.triggers || []).forEach(swTrig);
        });
    });
    const swLore = v => { if (!v || typeof v !== 'object') return; if (v.charId) v.charId = sw(v.charId); if (Array.isArray(v.knowers)) v.knowers = swArr(v.knowers); if (Array.isArray(v.prevKnowers)) v.prevKnowers = swArr(v.prevKnowers); if (typeof v.ref === 'string' && v.ref === 'char:' + oldId) v.ref = 'char:' + newId; swSrcOwner(v); };
    (m.loreInbox || []).forEach(swLore);
    Object.values(m.loreMap || {}).forEach(swLore);
    (m.memoryInbox || []).forEach(x => { if (x && x.who) x.who = sw(x.who); });
    (m.memoryLog || []).forEach(x => { if (x && x.who) x.who = sw(x.who); });
    Object.values(m.images || {}).forEach(x => { if (!x) return; if (x.owner) x.owner = sw(x.owner); swSrcOwner(x); });
    (m.imageSlots || []).forEach(x => { if (x && x.owner) x.owner = sw(x.owner); });
    (m.outreachLog || []).forEach(x => { if (!x) return; if (x.from) x.from = sw(x.from); if (Array.isArray(x.to)) x.to = swArr(x.to); });
    (m.ruleLog || []).forEach(x => { if (!x) return; if (x.from) x.from = sw(x.from); if (Array.isArray(x.to)) x.to = swArr(x.to); });
    const isPlainObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    for (const ap of Object.values(m.appProfiles || {})) {
        if (!ap || typeof ap !== 'object') continue;
        if (Array.isArray(ap.installedOn)) ap.installedOn = swArr(ap.installedOn);
        if (ap.levers) {
            if (Array.isArray(ap.levers.activeIds)) ap.levers.activeIds = swArr(ap.levers.activeIds);
            else if (typeof ap.levers.activeIds === 'string') ap.levers.activeIds = [...new Set(ap.levers.activeIds.split(',').map(x => x.trim()).filter(Boolean).map(sw))].join(', ');
        }
        if (ap.data && typeof ap.data === 'object') {
            if (Array.isArray(ap.data.scores)) ap.data.scores.forEach(s => { if (s && typeof s === 'object' && s.by) s.by = sw(s.by); });
            if (Array.isArray(ap.data.orders)) ap.data.orders.forEach(o => { if (o && typeof o === 'object' && o.by) o.by = sw(o.by); });
            if (Array.isArray(ap.data.bookings)) ap.data.bookings.forEach(b => { if (b && typeof b === 'object' && b.by) b.by = sw(b.by); });
            if (Array.isArray(ap.data.logs)) ap.data.logs.forEach(l => { if (l && typeof l === 'object' && l.by) l.by = sw(l.by); });
            if (Array.isArray(ap.data.entries)) ap.data.entries.forEach(e => { if (e && typeof e === 'object' && e.by && !e.anon) e.by = sw(e.by); });
            if (isPlainObj(ap.data.metersByOwner)) {
                swMap(ap.data.metersByOwner, sw, (keep, drop) => {
                    if (!isPlainObj(keep)) return drop;
                    if (!isPlainObj(drop)) return keep;
                    const hasOwn = Object.prototype.hasOwnProperty;
                    const dropKeys = Object.keys(drop).filter(k => !isBadKey(k) && !hasOwn.call(keep, k));
                    const keepKeys = Object.keys(keep).filter(k => !isBadKey(k));
                    const ordered = [...dropKeys, ...keepKeys].slice(-40);
                    const merged = {};
                    for (const k of ordered) merged[k] = hasOwn.call(keep, k) ? keep[k] : drop[k];
                    return merged;
                });
            }
            if (Array.isArray(ap.data.boards)) ap.data.boards.forEach(b => {
                if (!b || !Array.isArray(b.threads)) return;
                b.threads.forEach(th => {
                    if (!th || typeof th !== 'object') return;
                    if (th.by && !th.anon) th.by = sw(th.by);
                    if (Array.isArray(th.posts)) th.posts.forEach(p => { if (p && typeof p === 'object' && p.by && !p.anon) p.by = sw(p.by); });
                });
            });
        }
    }
    if (Array.isArray(m.appSchedule)) {
        if (merge) {
            const keepSched = new Set(m.appSchedule.filter(s => s && s.owner === newId && s.evId).map(s => s.evId));
            m.appSchedule = m.appSchedule.filter(s => {
                if (!s || s.owner !== oldId || !s.evId) return true;
                if (droppedEvIds.has(s.evId) || keepSched.has(swEventId(s.evId))) { droppedEvIds.add(s.evId); return false; }
                return true;
            });
        }
        m.appSchedule.forEach(s => { if (!s) return; if (s.owner) s.owner = sw(s.owner); if (s.evId) s.evId = swEventId(s.evId); if (Array.isArray(s.with)) s.with = swArr(s.with); swSrcOwner(s); });
    }
    if (Array.isArray(m.appActivity)) rewriteAppActivityChar(m.appActivity, oldId, newId, { merge, swEventId, swTrig, keepHadRel: effKeepRel, keepHadFeel: effKeepFeel, droppedScopedIds: droppedEvIds });
    if (Array.isArray(m.appIdeas)) m.appIdeas.forEach(x => { if (x && typeof x === 'object' && typeof x.ownerId === 'string' && x.ownerId) x.ownerId = sw(x.ownerId); });
    if (m.appBlueprintDraft && typeof m.appBlueprintDraft === 'object') {
        if (typeof m.appBlueprintDraft.ownerId === 'string' && m.appBlueprintDraft.ownerId) m.appBlueprintDraft.ownerId = sw(m.appBlueprintDraft.ownerId);
        if (Array.isArray(m.appBlueprintDraft.installOn)) m.appBlueprintDraft.installOn = swArr(m.appBlueprintDraft.installOn);
        if (m.appBlueprintDraft.blueprint && typeof m.appBlueprintDraft.blueprint === 'object' && typeof m.appBlueprintDraft.blueprint.ownerId === 'string' && m.appBlueprintDraft.blueprint.ownerId) {
            m.appBlueprintDraft.blueprint.ownerId = sw(m.appBlueprintDraft.blueprint.ownerId);
        }
    }
    const swW = e => {
        if (!e || typeof e !== 'object') return;
        if (e.a) e.a = sw(e.a); if (e.b) e.b = sw(e.b);
        if (Array.isArray(e.parties)) {
            e.parties = swArr(e.parties);
            if (e.kind === 'thread' && e.parties.length >= 2) { e.a = e.parties[0]; e.b = e.parties[1]; }
        }
        if (Array.isArray(e.knowers)) e.knowers = swArr(e.knowers);
        if (Array.isArray(e.with)) e.with = swArr(e.with);
        if (e.key) e.key = swWatchKey(e.key);
        (e.before || []).forEach(b => { if (!b) return; if (b.id) b.id = sw(b.id); if (merge && b.field === 'person' && b.key === oldId) b.created = false; if (['rel', 'num', 'nick', 'feel', 'knows', 'lastSeen', 'person'].includes(b.field) && b.key) b.key = sw(b.key); });
    };
    if (m.watcher) {
        (m.watcher.log || []).forEach(swW); (m.watcher.pending || []).forEach(swW); (m.watcher.flags || []).forEach(swW);
        if (merge && Array.isArray(m.watcher.pending)) {
            m.watcher.pending = m.watcher.pending.filter(e => !e || e.kind !== 'thread' || threadParties(e).length >= 2);
        }
        if (Array.isArray(m.watcher.rejected)) m.watcher.rejected = [...new Set(m.watcher.rejected.map(swWatchKey))];
    }
    (m.conflicts || []).forEach(x => { if (!x) return; if (x.a) x.a = sw(x.a); if (x.b) x.b = sw(x.b); if (x.key) x.key = swConflictKey(x.key); });
    for (const f of ['sceneSeen', 'npcSeen', 'npcUsed']) swMap(m[f]);
    if (Array.isArray(m.npcPromoteNo)) m.npcPromoteNo = swArr(m.npcPromoteNo);
    if (m.trigPrev && typeof m.trigPrev === 'object') {
        const unionArr = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])];
        const mergeSeenMap = (keep, drop) => {
            const out = Object.assign({}, keep || {});
            for (const [k, v] of Object.entries(drop || {})) out[k] = unionArr(out[k], v);
            return out;
        };
        for (const f of ['rel', 'feel', 'knows', 'knowsSeen', 'nets']) {
            if (!m.trigPrev[f]) continue;
            if (f === 'knowsSeen') {
                swMap(m.trigPrev[f], sw, mergeSeenMap);
                for (const sub of Object.values(m.trigPrev[f])) swMap(sub, sw, unionArr);
            } else {
                swMap(m.trigPrev[f]);
                if (f !== 'nets') for (const sub of Object.values(m.trigPrev[f])) swMap(sub);
            }
        }
    }
    if (Array.isArray(m.deferred)) {
        m.deferred.forEach(d => {
            if (!d) return;
            if (d.charId) d.charId = sw(d.charId);
            if (d.dedupeKey && /^(outreach|mystery|offscreen|backlog):/.test(d.dedupeKey)) {
                const parts = d.dedupeKey.split(':');
                parts[1] = sw(parts[1]);
                d.dedupeKey = parts.join(':');
            } else if (d.dedupeKey && d.dedupeKey.startsWith('event:')) {
                d.dedupeKey = 'event:' + swEventId(d.dedupeKey.slice(6));
            } else if (d.dedupeKey && d.dedupeKey.startsWith('cadence:')) {
                d.dedupeKey = 'cadence:' + swAppScopedId(d.dedupeKey.slice(8));
            } else if (d.dedupeKey && d.dedupeKey.startsWith('lore:')) {
                const parts = d.dedupeKey.split(':');
                const src = parts[1] || ''; const tail = parts.slice(2).join(':');
                if (tail === oldId) d.dedupeKey = `lore:${src}:${newId}`;
                else if (tail === 'char:' + oldId) d.dedupeKey = `lore:${src}:char:${newId}`;
            }
            const p = d.payload;
            if (p && typeof p === 'object') {
                if (p.charId) p.charId = sw(p.charId);
                if (p.actorId) p.actorId = sw(p.actorId);
                if (p.id && ['outreach', 'mystery', 'backlog', 'offscreen'].includes(d.type)) p.id = sw(p.id);
                if (p.id && d.type === 'cadence') p.id = swAppScopedId(p.id);
                if (p.evId) p.evId = swEventId(p.evId);
                if (p.ref === 'char:' + oldId) p.ref = 'char:' + newId;
                if (Array.isArray(p.ids)) p.ids = swArr(p.ids);
                if (Array.isArray(p.knowers)) p.knowers = swArr(p.knowers);
                if (p.ev && typeof p.ev === 'object') swEv(p.ev);
                if (Array.isArray(p.entries)) p.entries.forEach(swW);
            }
        });
        if (merge) {
            const byKey = new Map(); const deduped = [];
            for (const d of m.deferred) {
                if (!d) continue;
                const k = d.dedupeKey;
                if (!k || !byKey.has(k)) { if (k) byKey.set(k, d); deduped.push(d); continue; }
                const cur = byKey.get(k);
                cur.attempts = Math.max(Number(cur.attempts) || 1, Number(d.attempts) || 1);
                cur.est = Math.max(Number(cur.est) || 0, Number(d.est) || 0);
                cur.lastDeferredTurn = Math.max(Number(cur.lastDeferredTurn) || 0, Number(d.lastDeferredTurn) || 0);
                if (cur.approvedPrompt == null && d.approvedPrompt != null) cur.approvedPrompt = d.approvedPrompt;
                if (cur.payload && d.payload) {
                    if (Array.isArray(cur.payload.ids) && Array.isArray(d.payload.ids)) cur.payload.ids = [...new Set([...cur.payload.ids, ...d.payload.ids])];
                    if (Array.isArray(cur.payload.entries) && Array.isArray(d.payload.entries)) cur.payload.entries = [...cur.payload.entries, ...d.payload.entries].slice(-24);
                }
            }
            m.deferred = deduped;
        }
    }
    (m.acts || []).forEach(a => { if (!a) return; if (a.who) a.who = sw(a.who); if (Array.isArray(a.to)) a.to = swArr(a.to); else if (a.to) a.to = sw(a.to); if (typeof a.target === 'string' && a.target) a.target = sw(a.target); if (a.pov) a.pov = sw(a.pov); });
    (m.activityLog || []).forEach(x => { if (!x) return; if (x.holder) x.holder = sw(x.holder); if (x.roll && x.roll.owner) x.roll.owner = sw(x.roll.owner); });
    if (Array.isArray(m.lastOffscreenShown)) m.lastOffscreenShown.forEach(x => { if (x && x.id) x.id = sw(x.id); });
    if (Array.isArray(m.notDupes)) m.notDupes = [...new Set(m.notDupes.map(swPair))].filter(k => k.includes('+'));
    if (Array.isArray(m.blocked)) m.blocked = swArr(m.blocked);
    if (isPlainObj(m.phoneThemes)) {
        swMap(m.phoneThemes, sw, (keep, drop) => {
            if (!isPlainObj(keep)) return drop;
            if (!isPlainObj(drop)) return keep;
            const out = Object.assign({}, drop, keep);
            for (const sub of ['palette', 'fonts', 'variants']) {
                if (isPlainObj(drop[sub]) || isPlainObj(keep[sub])) out[sub] = Object.assign({}, isPlainObj(drop[sub]) ? drop[sub] : {}, isPlainObj(keep[sub]) ? keep[sub] : {});
            }
            for (const sub of ['appSkins', 'terms']) {
                if (!isPlainObj(drop[sub]) && !isPlainObj(keep[sub])) continue;
                const merged = Object.assign({}, isPlainObj(drop[sub]) ? drop[sub] : {});
                for (const [k, v] of Object.entries(isPlainObj(keep[sub]) ? keep[sub] : {})) {
                    merged[k] = (Object.prototype.hasOwnProperty.call(merged, k) && isPlainObj(merged[k]) && isPlainObj(v)) ? Object.assign({}, merged[k], v) : v;
                }
                out[sub] = merged;
            }
            return out;
        });
    }
    if (isPlainObj(m.homeLayouts)) swMap(m.homeLayouts);
    if (isPlainObj(m.deviceState)) {
        swMap(m.deviceState, sw, (keep, drop) => {
            if (!isPlainObj(keep)) return drop;
            if (!isPlainObj(drop)) return keep;
            const out = {};
            for (const src of [drop, keep]) {
                for (const [k, v] of Object.entries(src)) {
                    if (!isBadKey(k)) out[k] = v;
                }
            }
            if (Array.isArray(drop.blocked) || Array.isArray(keep.blocked)) {
                out.blocked = [...new Set([...(Array.isArray(keep.blocked) ? keep.blocked : []), ...(Array.isArray(drop.blocked) ? drop.blocked : [])])];
            }
            if (Array.isArray(drop.lockedApps) || Array.isArray(keep.lockedApps)) {
                out.lockedApps = [...new Set([...(Array.isArray(keep.lockedApps) ? keep.lockedApps : []), ...(Array.isArray(drop.lockedApps) ? drop.lockedApps : [])].filter(x => typeof x === 'string' && x))].slice(0, 40);
            }
            const passStr = v => (typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''));
            const samePass = passStr(out.passcode) === passStr(drop.passcode);
            const keepHint = typeof keep.passcodeHint === 'string' && keep.passcodeHint.trim() ? keep.passcodeHint : '';
            const dropHint = typeof drop.passcodeHint === 'string' && drop.passcodeHint.trim() ? drop.passcodeHint : '';
            if (keepHint) out.passcodeHint = keepHint;
            else if (samePass && dropHint) out.passcodeHint = dropHint;
            else if (Object.prototype.hasOwnProperty.call(keep, 'passcodeHint') || Object.prototype.hasOwnProperty.call(drop, 'passcodeHint')) out.passcodeHint = '';
            if (Array.isArray(drop.dismissed) || Array.isArray(keep.dismissed)) {
                const keepList = Array.isArray(keep.dismissed) ? keep.dismissed : [];
                const dropList = Array.isArray(drop.dismissed) ? drop.dismissed : [];
                const keepSet = new Set(keepList);
                out.dismissed = [...new Set(dropList.filter(x => !keepSet.has(x))), ...keepSet];
            }
            return out;
        });
        for (const [oid, ds] of Object.entries(m.deviceState)) {
            if (!isPlainObj(ds)) continue;
            if (Array.isArray(ds.blocked)) ds.blocked = swArr(ds.blocked).filter(x => x && x !== oid).slice(0, 200);
            if (Array.isArray(ds.dismissed)) {
                const mapped = ds.dismissed.map(x => {
                    if (typeof x !== 'string' || !x.startsWith('chat:')) return x;
                    const rest = x.slice(5);
                    const mm = /^([DG]:[^:]+)(:.*)$/.exec(rest);
                    return mm ? 'chat:' + swCkey(mm[1]) + mm[2] : 'chat:' + swCkey(rest);
                });
                const seen = new Set();
                const rev = [];
                for (let i = mapped.length - 1; i >= 0; i--) {
                    if (!seen.has(mapped[i])) { seen.add(mapped[i]); rev.push(mapped[i]); }
                }
                ds.dismissed = rev.reverse().slice(-200);
            }
        }
    }
    if (m.groupBeat) { if (m.groupBeat.lastKey) m.groupBeat.lastKey = swCkey(m.groupBeat.lastKey); swMap(m.groupBeat.seen, swCkey); }
    rewritePhotoStateChar(m, oldId, newId);
    rewriteInteractionsCharId(m, oldId, newId);
    PM.rewriteMechanicsCharId(m, oldId, newId);
    PEA.rewriteExtraAppsCharId(m, oldId, newId);
    PC.rewritePhotoCallbacksCharId(m, oldId, newId);
    forEachEventLogCallbacks(m, box => PC.rewritePhotoCallbacksCharId(box, oldId, newId));
}

/** Memory for the active chat. Handles renamed/branched chats by forking the file the metadata points to. */
export class PhoneMemory {
    constructor() {
        this.mem = null; this.chatId = null; this.file = null; this.files = null; this.loadError = null;
        this.recoveredFromBackup = false; this.recoveryInfo = null; this.loadedFromLegacy = false;
        this._t = null; this._saving = Promise.resolve(); this._openEpoch = 0;
        this._saveState = newSaveState();
        this.listeners = new Set(); this.sharedFeeds = new Set(['news', 'forum']);
    }

    _writeChatPointer(pointerObj, metaRef = null) {
        try {
            const c = ctx();
            if (metaRef && c.chatMetadata !== metaRef) return false;
            if (typeof c.updateChatMetadata === 'function') c.updateChatMetadata({ phonesim: pointerObj }, false);
            else if (c.chatMetadata && typeof c.chatMetadata === 'object') c.chatMetadata.phonesim = pointerObj;
            if (typeof c.saveMetadataDebounced === 'function') c.saveMetadataDebounced();
            return true;
        } catch (e) { return false; /* older ST */ }
    }

    async inspectBackup(chatIdArg = null) {
        const cid = chatIdArg || this.chatId || '';
        if (!cid) return { exists: false, valid: false, at: 0, v: 0, chatId: '', checksum: '', error: 'No active chat.', file: '' };
        const file = chatFiles(cid).backup;
        const r = await readJsonDetailed(file);
        if (r.status === 404) return { exists: false, valid: false, at: 0, v: 0, chatId: cid, checksum: '', error: '', file };
        if (!r.ok) return { exists: true, valid: false, at: 0, v: 0, chatId: cid, checksum: '', error: r.error || 'Unreadable backup.', file };
        const vr = verifyBackupSnapshot(r.data, cid);
        return { exists: true, valid: vr.ok, at: vr.at || 0, v: vr.v || 0, chatId: cid, checksum: vr.checksum || '', error: vr.error || '', file };
    }

    async _loadVerifiedBackup(backupFile, chatId) {
        const r = await readJsonDetailed(backupFile);
        if (!r.ok || !r.data) return { ok: false, error: r.error || 'Backup missing.' };
        return verifyBackupSnapshot(r.data, chatId);
    }

    _hydrateMemory(rawMem, chatId) {
        let mem = rawMem;
        if (!mem) mem = emptyMemory(chatId);
        else sanitizeJsonObject(mem);
        const relV0 = (mem && mem.relV) || 0;
        const notifV0 = (mem && mem.notifV) || 0;
        mem = Object.assign(emptyMemory(chatId), mem);
        delete mem.appsSplit;
        if (Array.isArray(mem.pending) && mem.pending.length) { // v1 -> v2
            mem.pending.forEach(p => mem.queue.push(makeQueueItem({ text: p.text, at: p.at, kind: 'legacy' })));
            mem.pending = [];
        }
        mem.scene = Object.assign({ pins: [], excludes: [] }, mem.scene || {});
        // the job-board app is called 'jobs' now (was 'guild')
        for (const ph of Object.values(mem.phones || {})) { const f = ph && ph.feeds; if (f && f.guild) { f.jobs = [...(f.jobs || []), ...f.guild]; delete f.guild; } }
        if (mem.publicFeeds && mem.publicFeeds.guild) { mem.publicFeeds.jobs = [...(mem.publicFeeds.jobs || []), ...mem.publicFeeds.guild]; delete mem.publicFeeds.guild; }
        // photo tags written inside post / news text become real pictures
        for (const ph of Object.values(mem.phones || {})) for (const l of Object.values((ph && ph.feeds) || {})) (l || []).forEach(liftPhoto);
        for (const l of Object.values(mem.publicFeeds || {})) (l || []).forEach(liftPhoto);
        // v4.20: c.rel[other] now means "what c is TO other" (it used to mean "what other is to c"): flip the one-way types
        if (relV0 < 2) { for (const c of Object.values(mem.cast || {})) for (const [o, t] of Object.entries(c.rel || {})) if (Object.hasOwn(REL_REVERSE, t)) c.rel[o] = REL_REVERSE[t]; mem.relV = 2; }
        // v4.36: c.rel[other] means "what other is TO c" (c's own view: the People in c's life list). Flip the one-way types back.
        if ((mem.relV || 0) < 3) { for (const c of Object.values(mem.cast || {})) { for (const [o, t] of Object.entries(c.rel || {})) if (Object.hasOwn(REL_REVERSE, t)) c.rel[o] = REL_REVERSE[t]; for (const v of Object.values(c.netRel || {})) if (v && Object.hasOwn(REL_REVERSE, v.type)) v.type = REL_REVERSE[v.type]; } mem.relV = 3; }
        mem.clock = Object.assign({ day: null, time: null, date: null, updated: null }, mem.clock || {});
        Object.values(mem.cast || {}).forEach(normalizeProfile);
        ensureCastUids(mem);
        mem.rules = (mem.rules || []).map(r => newRule(r));
        mem.quests = (Array.isArray(mem.quests) ? mem.quests : []).map(q => normalizeArc(q));
        if (Array.isArray(mem.threads)) mem.threads = mem.threads.map(t => normalizeThread(t));
        mem.appHistory = normalizeAppHistory(mem.appHistory);
        mem.appActivity = normalizeAppActivity(mem.appActivity);
        mem.appFlags = normalizeAppFlags(mem.appFlags);
        mem.photoState = normalizePhotoState(mem.photoState, mem);
        mem.photoSuggestions = normalizePhotoSuggestions(mem.photoSuggestions);
        mem.appState = normalizeAppStateMap(mem.appState);
        mem.hotlines = normalizeHotlines(mem.hotlines);
        mem.socialStories = normalizeSocialStories(mem.socialStories);
        PM.normalizeMechanics(mem);
        PEA.normalizeExtraApps(mem);
        mem.photoCallbacks = PC.normalizePhotoCallbacks(mem.photoCallbacks);
        if (mem.weather != null) {
            const sw = sanitizeWeatherStore(mem.weather);
            if (sw) mem.weather = sw;
            else delete mem.weather;
        }
        mem.worldDesign = mem.worldDesign && typeof mem.worldDesign === 'object' && !Array.isArray(mem.worldDesign) ? normalizeWorldDesign(mem.worldDesign) : null;
        migrateNotifications(mem, { forceLegacy: notifV0 < NOTIF_VERSION });
        mem.version = MEMORY_VERSION;
        return mem;
    }

    async open(chatIdArg = null) {
        const c = ctx();
        const chatId = (typeof chatIdArg === 'string' && chatIdArg) ? chatIdArg : (c.getCurrentChatId ? c.getCurrentChatId() : c.chatId);
        const flushing = this.flush();
        const epoch = ++this._openEpoch;
        this.mem = null; this.file = null; this.files = null; this.loadError = null;
        this.recoveredFromBackup = false; this.recoveryInfo = null; this.loadedFromLegacy = false;
        const ss = newSaveState();
        this._saveState = ss;
        this.chatId = chatId || null;
        await flushing;
        if (epoch !== this._openEpoch) return null;
        if (!chatId) return null;
        const meta = c.chatMetadata || {};
        ss.metaRef = c.chatMetadata || null;
        const pointer = meta.phonesim || {};
        const files = chatFiles(chatId);
        const file = files.memory;
        let mem = null;
        let canonicalExists = false;
        let loadedAppsFromOwnFile = false;
        let recovered = false;
        let recoveredHadApps = false;
        let recoveryInfo = null;
        let recoveredChecksum = '';
        let fromLegacy = false;
        const tryRecover = async reason => {
            const vr = await this._loadVerifiedBackup(files.backup, chatId);
            if (!vr.ok) return null;
            const recMem = vr.apps ? mergeMemoryApps(vr.memory, vr.apps) : vr.memory;
            recovered = true;
            recoveredHadApps = !!vr.apps;
            recoveredChecksum = vr.checksum;
            recoveryInfo = { from: files.backup, at: vr.at, checksum: vr.checksum, reason: String(reason || '') };
            return recMem;
        };
        const recoverAppsFromBackup = async (backupFile, expectedCid, reason) => {
            if (!backupFile) return null;
            const vr = await this._loadVerifiedBackup(backupFile, expectedCid);
            if (epoch !== this._openEpoch) return null;
            if (!vr.ok || !isValidAppsDoc(vr.apps)) return null;
            return { apps: vr.apps, at: vr.at, checksum: vr.checksum, reason };
        };
        try {
            try {
                mem = await loadMemoryFile(file, { expectedChatId: chatId });
                if (mem) canonicalExists = true;
            } catch (err) {
                if (epoch !== this._openEpoch) return null;
                if (err && err.corrupt) {
                    const rec = await tryRecover(err.message);
                    if (epoch !== this._openEpoch) return null;
                    if (!rec) throw err;
                    mem = rec;
                } else throw err;
            }
            if (epoch !== this._openEpoch) return null;
            if (mem && !recovered && mem.appsSplit === 1) {
                let appsDoc = null;
                try {
                    appsDoc = await loadMemoryFile(files.apps);
                    if (appsDoc) loadedAppsFromOwnFile = true;
                } catch (appsErr) {
                    if (epoch !== this._openEpoch) return null;
                    if (!(appsErr && appsErr.corrupt)) throw appsErr;
                    const rec = await recoverAppsFromBackup(files.backup, chatId, `apps.json: ${appsErr.message}`);
                    if (epoch !== this._openEpoch) return null;
                    if (!rec) throw appsErr;
                    appsDoc = rec.apps; recovered = true; recoveredHadApps = true; recoveredChecksum = rec.checksum;
                    recoveryInfo = { from: files.backup, at: rec.at, checksum: rec.checksum, reason: rec.reason };
                }
                if (epoch !== this._openEpoch) return null;
                if (appsDoc && !isValidAppsDoc(appsDoc)) {
                    loadedAppsFromOwnFile = false;
                    if (typeof appsDoc.schema === 'string' && appsDoc.schema !== APPS_SCHEMA) {
                        throw new MemoryLoadError(`Unsupported apps schema "${appsDoc.schema}" in ${files.apps}`, { status: 200, corrupt: false });
                    }
                    const rec = await recoverAppsFromBackup(files.backup, chatId, 'apps.json invalid schema');
                    if (epoch !== this._openEpoch) return null;
                    if (!rec) throw new MemoryLoadError(`Invalid apps schema in ${files.apps}`, { status: 200, corrupt: true });
                    appsDoc = rec.apps; recovered = true; recoveredHadApps = true; recoveredChecksum = rec.checksum;
                    recoveryInfo = { from: files.backup, at: rec.at, checksum: rec.checksum, reason: rec.reason };
                }
                if (!appsDoc) {
                    const rec = await recoverAppsFromBackup(files.backup, chatId, 'apps.json missing');
                    if (epoch !== this._openEpoch) return null;
                    if (!rec) throw new MemoryLoadError(`Missing split apps file ${files.apps} (no verified backup available).`, { status: 404, corrupt: true });
                    appsDoc = rec.apps; recovered = true; recoveredHadApps = true; recoveredChecksum = rec.checksum;
                    recoveryInfo = { from: files.backup, at: rec.at, checksum: rec.checksum, reason: rec.reason };
                }
                mergeMemoryApps(mem, appsDoc);
            }
            if (!mem) {
                try {
                    mem = await loadMemoryFile(files.legacyMemory, { expectedChatId: chatId });
                    if (mem) fromLegacy = true;
                } catch (err) {
                    if (epoch !== this._openEpoch) return null;
                    if (err && err.corrupt) {
                        const rec = await tryRecover(err.message);
                        if (epoch !== this._openEpoch) return null;
                        if (!rec) throw err;
                        mem = rec;
                    } else throw err;
                }
            }
            if (epoch !== this._openEpoch) return null;
            const ptrFile = (typeof pointer.file === 'string' && pointer.file && pointer.file !== file && pointer.file !== files.legacyMemory) ? pointer.file : '';
            const ptrLegacy = (typeof pointer.legacyFile === 'string' && pointer.legacyFile && pointer.legacyFile !== file && pointer.legacyFile !== files.legacyMemory && pointer.legacyFile !== ptrFile) ? pointer.legacyFile : '';
            if (!mem && (ptrFile || ptrLegacy)) { // branch or rename: start from the parent's memory
                let usedParent = ptrFile;
                let parent = ptrFile ? await loadMemoryFile(ptrFile) : null;
                if (epoch !== this._openEpoch) return null;
                if (parent == null && ptrLegacy) {
                    usedParent = ptrLegacy;
                    parent = await loadMemoryFile(ptrLegacy);
                    if (epoch !== this._openEpoch) return null;
                }
                if (parent != null) {
                    if (typeof parent !== 'object' || Array.isArray(parent)) throw new MemoryLoadError(`Invalid JSON root in ${usedParent}`, { corrupt: true });
                    if (parent.appsSplit === 1) {
                        const parentAppsFile = (typeof pointer.appsFile === 'string' && pointer.appsFile)
                            || (/__memory\.json$/.test(usedParent) ? usedParent.replace(/__memory\.json$/, '__apps.json') : '');
                        const parentBackupFile = /__memory\.json$/.test(usedParent) ? usedParent.replace(/__memory\.json$/, '__backup.json') : '';
                        const parentCid = String(parent.chatId || '');
                        let parentApps = null;
                        if (parentAppsFile) {
                            try {
                                parentApps = await loadMemoryFile(parentAppsFile);
                            } catch (appsErr) {
                                if (epoch !== this._openEpoch) return null;
                                if (!(appsErr && appsErr.corrupt)) throw appsErr;
                                const rec = await recoverAppsFromBackup(parentBackupFile, parentCid, `parent apps.json: ${appsErr.message}`);
                                if (epoch !== this._openEpoch) return null;
                                if (!rec) throw appsErr;
                                parentApps = rec.apps;
                            }
                            if (epoch !== this._openEpoch) return null;
                        }
                        if (parentApps && !isValidAppsDoc(parentApps)) {
                            if (typeof parentApps.schema === 'string' && parentApps.schema !== APPS_SCHEMA) {
                                throw new MemoryLoadError(`Unsupported apps schema "${parentApps.schema}" in ${parentAppsFile}`, { status: 200, corrupt: false });
                            }
                            parentApps = null;
                        }
                        if (!parentApps && parentBackupFile) {
                            const rec = await recoverAppsFromBackup(parentBackupFile, parentCid, 'parent apps.json missing');
                            if (epoch !== this._openEpoch) return null;
                            if (rec) parentApps = rec.apps;
                        }
                        if (!isValidAppsDoc(parentApps)) {
                            throw new MemoryLoadError(`Missing or invalid parent split apps file ${parentAppsFile || '(none)'}.`, { status: 404, corrupt: true });
                        }
                        mergeMemoryApps(parent, parentApps);
                    }
                    const prevId = parent.chatId;
                    mem = parent; mem.forkedFrom = usedParent;
                    mem.ancestorChatIds = [...new Set([...(Array.isArray(parent.ancestorChatIds) ? parent.ancestorChatIds : []), ...(prevId && prevId !== chatId ? [prevId] : [])])];
                    mem.chatId = chatId;
                }
            }
            if (mem != null && (typeof mem !== 'object' || Array.isArray(mem))) throw new MemoryLoadError(`Invalid JSON root in ${file}`, { corrupt: true });
        } catch (err) {
            if (epoch !== this._openEpoch) return null;
            this.loadError = err; this.mem = null; this.file = null; this.files = null;
            this.recoveredFromBackup = false; this.recoveryInfo = null;
            console.error('[Phone Sim] Could not load memory (leaving file untouched):', err);
            try { toastr.error(`Could not read ${file} (${err.message}). Your saved file was NOT overwritten; reload or check the server.`, 'Phone Sim', { timeOut: 12000, escapeHtml: true }); } catch (e) { /* no toastr */ }
            return null;
        }
        mem = this._hydrateMemory(mem, chatId);
        let initialAppsSig = null;
        if (loadedAppsFromOwnFile && !recovered) {
            const sp = splitMemoryApps(mem, { computeSig: false });
            initialAppsSig = sp.hasApps ? await sha256TextAsync(sp.appsJson) : '';
            if (epoch !== this._openEpoch) return null;
        }
        this.mem = mem; this.file = file; this.files = files;
        this.recoveredFromBackup = recovered; this.recoveryInfo = recoveryInfo; this.loadedFromLegacy = fromLegacy;
        if (loadedAppsFromOwnFile && !recovered) {
            ss.lastAppsSig = initialAppsSig;
            ss.hadAppsFile = true;
        } else if (recoveredHadApps) {
            ss.hadAppsFile = true;
        }
        if (recoveredChecksum) {
            ss.lastBackupSig = recoveredChecksum;
            ss.lastBackupAt = Date.now();
            ss.lastBackupSave = ss.saveCount;
        }
        if (recovered) {
            try { toastr.warning(`Recovered phone memory from verified backup (${files.backup}). Review and save to repair the primary file.`, 'Phone Sim', { timeOut: 12000, escapeHtml: true }); } catch (e) { /* no toastr */ }
        }
        // network group chats follow both sides: group members tick the network, network ticks fill the group
        mem.groups = mem.groups || [];
        for (const n of mem.networks || []) { this.netGroups(n); if (!n.noGroup && n.groups.length) this.networkToGroup(n.id); }
        const wasForked = !!mem.forkedFrom;
        if (wasForked) delete mem.forkedFrom;
        if (canonicalExists && !recovered) {
            if (pointer.file !== file) this._writeChatPointer({ file, appsFile: files.apps }, ss.metaRef);
            ss.pointerSynced = true;
        } else if (fromLegacy) {
            // Keep metadata pointing at the existing legacy file until canonical memory.json is written.
            if (pointer.file !== files.legacyMemory || pointer.legacyFile !== files.legacyMemory) {
                this._writeChatPointer({ file: files.legacyMemory, legacyFile: files.legacyMemory, appsFile: files.apps }, ss.metaRef);
            }
            ss.pointerSynced = false;
        } else {
            ss.pointerSynced = false;
        }
        if (wasForked) this.save();
        return mem;
    }

    /** Explicitly restore the active chat's memory from its checksum-verified rolling backup. */
    async recoverFromBackup(chatIdArg = null, { save = false, isAlive = null } = {}) {
        const c = ctx();
        const openId = this.chatId || (this.mem && this.mem.chatId) || '';
        const reqId = (typeof chatIdArg === 'string' && chatIdArg) ? chatIdArg : '';
        if (reqId && openId && reqId !== openId) {
            return { ok: false, error: 'Refused: cannot recover a different chat while another chat is open.' };
        }
        const chatId = reqId || openId || (c.getCurrentChatId ? c.getCurrentChatId() : c.chatId);
        if (!chatId) return { ok: false, error: 'No active chat.' };
        const prevHadApps = !!(this._saveState && this._saveState.hadAppsFile);
        const hadPendingTimer = !!this._t;
        if (this._t) { clearTimeout(this._t); this._t = null; }
        const epoch = ++this._openEpoch;
        const alive = () => epoch === this._openEpoch && (typeof isAlive !== 'function' || isAlive());
        const files = chatFiles(chatId);
        const vr = await this._loadVerifiedBackup(files.backup, chatId);
        if (!alive()) return { ok: false, aborted: true, error: 'Chat changed.' };
        if (!vr.ok) {
            if (hadPendingTimer && this.mem && this.file && !this.loadError) this.save();
            return { ok: false, error: vr.error || 'Backup verification failed.' };
        }
        if (this._t) { clearTimeout(this._t); this._t = null; }
        const raw = vr.apps ? mergeMemoryApps(vr.memory, vr.apps) : vr.memory;
        const mem = this._hydrateMemory(raw, chatId);
        const ss = newSaveState(c.chatMetadata || null);
        ss.lastAppsSig = null;
        ss.hadAppsFile = prevHadApps || !!vr.apps;
        ss.lastBackupSig = vr.checksum;
        ss.lastBackupAt = Date.now();
        ss.lastBackupSave = ss.saveCount;
        this._saveState = ss;
        this.chatId = chatId; this.mem = mem; this.file = files.memory; this.files = files;
        this.loadError = null; this.recoveredFromBackup = true; this.loadedFromLegacy = false;
        this.recoveryInfo = { from: files.backup, at: vr.at, checksum: vr.checksum, reason: 'manual' };
        mem.groups = mem.groups || [];
        for (const n of mem.networks || []) { this.netGroups(n); if (!n.noGroup && n.groups.length) this.networkToGroup(n.id); }
        if (save) {
            try {
                await this.save(true, { throwOnError: true });
            } catch (e) {
                if (!alive()) return { ok: false, aborted: true, error: 'Chat changed.' };
                return { ok: false, saved: false, restoredInMemory: true, error: String((e && e.message) || e), at: vr.at, checksum: vr.checksum, file: files.backup, mem };
            }
            if (!alive()) return { ok: false, aborted: true, error: 'Chat changed.' };
        } else {
            this.listeners.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
        }
        return { ok: true, saved: !!save, at: vr.at, checksum: vr.checksum, file: files.backup, mem };
    }

    /** Force a checksum-verified rolling backup of the current in-memory chat (never writes empty/corrupt data). */
    writeBackup() {
        const mem = this.mem;
        if (!mem || this.loadError) return Promise.resolve({ ok: false, skipped: 'no-memory' });
        const chatId = this.chatId || mem.chatId || '';
        const files = this.files || (chatId ? chatFiles(chatId) : null);
        if (!files || !isMeaningfulMemory(mem)) return Promise.resolve({ ok: false, skipped: 'empty' });
        const sp = splitMemoryApps(mem, { computeSig: false });
        const memoryJson = JSON.stringify(sp.slim);
        const appsJson = sp.hasApps ? sp.appsJson : '';
        const ss = this._saveState;
        const at = Date.now();
        const job = (this._saving || Promise.resolve()).catch(() => {}).then(async () => {
            const snap = await buildBackupSnapshotAsync({ chatId, memoryJson, appsJson, v: MEMORY_VERSION, at });
            await uploadMemoryJson(files.backup, JSON.stringify(snap));
            ss.lastBackupAt = Date.now();
            ss.lastBackupSave = ss.saveCount;
            ss.lastBackupSig = snap.checksum;
            return { ok: true, file: files.backup, checksum: snap.checksum, at: snap.at };
        });
        this._saving = job.catch(() => {});
        return job;
    }

    _enqueueSave(file, mem, { forceBackup = false, throwOnError = false } = {}) {
        if (!file || !mem) return throwOnError ? Promise.reject(new Error('No active memory file to save.')) : this._saving;
        mem.updated = Date.now();
        const files = (this.files && this.files.memory === file) ? this.files : null;
        const wrapJob = job => {
            const reported = job.catch(e => {
                console.error('[Phone Sim]', e);
                try { toastr.error(String(e.message || e), 'Phone Sim', { escapeHtml: true }); } catch (x) { /* no toastr */ }
                throw e;
            });
            this._saving = reported.catch(() => {});
            return throwOnError ? reported : this._saving;
        };
        if (!files) {
            const payload = JSON.stringify(mem);
            return wrapJob((this._saving || Promise.resolve()).catch(() => {}).then(() => uploadMemoryJson(file, payload)));
        }
        const chatId = this.chatId || mem.chatId || '';
        const epoch = this._openEpoch;
        const ss = this._saveState;
        const sp = splitMemoryApps(mem, { computeSig: false });
        const memoryJson = JSON.stringify(sp.slim);
        const meaningful = isMeaningfulMemory(mem);
        const saveNum = ++ss.saveCount;
        const now = Date.now();
        const job = (this._saving || Promise.resolve()).catch(() => {}).then(async () => {
            const appsSig = sp.hasApps ? await sha256TextAsync(sp.appsJson) : '';
            if (sp.hasApps) {
                if (appsSig !== ss.lastAppsSig) {
                    await uploadMemoryJson(files.apps, sp.appsJson);
                    ss.lastAppsSig = appsSig;
                    ss.hadAppsFile = true;
                }
                await uploadMemoryJson(files.memory, memoryJson);
            } else {
                // Upload slim memory.json (without appsSplit) before clearing apps.json so a failed write never orphans split memory.
                await uploadMemoryJson(files.memory, memoryJson);
                if (ss.hadAppsFile && ss.lastAppsSig !== '') {
                    await uploadMemoryJson(files.apps, sp.appsJson);
                    ss.lastAppsSig = '';
                    ss.hadAppsFile = true;
                }
            }
            if (!ss.pointerSynced && epoch === this._openEpoch) {
                if (this._writeChatPointer({ file: files.memory, appsFile: files.apps }, ss.metaRef)) {
                    ss.pointerSynced = true;
                }
            }
            const wantBackup = meaningful && (
                forceBackup
                || ss.lastBackupAt === 0
                || (saveNum - ss.lastBackupSave) >= BACKUP_EVERY_N_SAVES
                || (now - ss.lastBackupAt) >= BACKUP_MIN_INTERVAL_MS
            );
            if (wantBackup) {
                const snap = await buildBackupSnapshotAsync({ chatId, memoryJson, appsJson: sp.hasApps ? sp.appsJson : '', v: MEMORY_VERSION, at: now });
                if (snap.checksum !== ss.lastBackupSig) {
                    await uploadMemoryJson(files.backup, JSON.stringify(snap));
                    ss.lastBackupAt = now;
                    ss.lastBackupSave = saveNum;
                    ss.lastBackupSig = snap.checksum;
                }
            }
        });
        return wrapJob(job);
    }
    save(now, opts = null) {
        const throwOnError = !!(opts && opts.throwOnError);
        if (!this.mem || !this.file || this.loadError) {
            return throwOnError ? Promise.reject(this.loadError || new Error('No active memory to save.')) : (this._saving || Promise.resolve());
        }
        clearTimeout(this._t); this._t = null;
        const forceBackup = !!(opts && opts.backup);
        let p;
        const run = shouldThrow => { this._t = null; return this._enqueueSave(this.file, this.mem, { forceBackup, throwOnError: shouldThrow }); };
        if (now) p = run(throwOnError); else this._t = setTimeout(() => run(false), 800);
        this.listeners.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
        return p || this._saving;
    }
    flush() {
        if (this._t) { clearTimeout(this._t); this._t = null; if (this.mem && this.file && !this.loadError) this._enqueueSave(this.file, this.mem); }
        return this._saving || Promise.resolve();
    }
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

    /* ---------- cast ---------- */
    /** Find the cast id for a name, handle, alias, nickname or id (case, spaces and punctuation ignored). '' if nobody matches. */
    resolveId(raw) {
        const cast = (this.mem && this.mem.cast) || {}; const n = slug(raw); if (!n) return '';
        if (cast[n]) return n;
        const merged = ((this.mem && this.mem.mergedIds) || {})[n]; if (merged && cast[merged]) return merged;
        for (const c of Object.values(cast)) if ([c.name, c.handle, ...(c.aliases || []), ...revealedNames(c)].some(x => slug(x) === n)) return c.id;
        { const sid = secretOwner(cast, raw); if (sid) return sid; } // a secret real name still finds its person
        for (const c of Object.values(cast)) for (const [oid, nk] of Object.entries(c.nick || {})) if (cast[oid] && slug(nk) === n) return oid;
        return '';
    }
    /** Pairs that look like the same person (a shared name part or alias). Skips pairs marked "not the same". */
    possibleDuplicates() {
        const cast = Object.values((this.mem && this.mem.cast) || {}); const no = new Set((this.mem && this.mem.notDupes) || []); const out = [];
        const STOP = new Set(['the', 'mr', 'mrs', 'ms', 'dr', 'miss', 'sir', 'lady', 'unknown', 'anon', 'anonymous', 'news', 'app', 'bot', 'official']);
        const words = c => new Set([c.id, c.name, c.handle, ...(c.aliases || [])].flatMap(x => String(x || '').toLowerCase().split(/[^a-z0-9]+/)).filter(w => w.length >= 3 && !STOP.has(w)));
        const full = c => new Set([c.id, c.name, c.handle, ...(c.aliases || [])].map(slug).filter(Boolean));
        for (let i = 0; i < cast.length; i++) for (let j = i + 1; j < cast.length; j++) {
            const a = cast[i], b = cast[j]; const key = [a.id, b.id].sort().join('+'); if (no.has(key)) continue;
            const fa = full(a), fb = full(b); const wa = words(a), wb = words(b);
            const shared = [...fa].filter(x => fb.has(x)); const sharedW = [...wa].filter(x => wb.has(x));
            if (shared.length || sharedW.length) out.push({ a: a.id, b: b.id, key, why: shared.length ? 'same name or alias' : `both called “${sharedW[0]}”` });
        }
        return out;
    }
    notDuplicate(a, b) { if (!this.mem) return; const k = [a, b].sort().join('+'); (this.mem.notDupes = this.mem.notDupes || []).includes(k) || this.mem.notDupes.push(k); }
    /** Merge `drop` into `keep`: profile fields fill blanks, phones and feeds move, every reference is renamed, and the old id keeps resolving. */
    mergeChar(keep, drop) {
        const m = this.mem; if (!m || !m.cast[keep] || !m.cast[drop] || keep === drop) return false;
        const K = m.cast[keep], D = m.cast[drop];
        const keepHadRel = new Set();
        const keepHadFeel = new Set();
        const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
        for (const [cid, ch] of Object.entries(m.cast)) {
            if (!ch || typeof ch !== 'object' || cid === drop) continue;
            if (cid === keep) {
                for (const b of Object.keys(ch.rel || {})) keepHadRel.add(`${keep}|${b}`);
                for (const b of Object.keys(ch.feel || {})) keepHadFeel.add(`${keep}|${b}`);
            } else {
                if (hasOwn(ch.rel, keep)) keepHadRel.add(`${cid}|${keep}`);
                if (hasOwn(ch.feel, keep)) keepHadFeel.add(`${cid}|${keep}`);
            }
        }
        const skip = new Set(['id', 'uid', 'mergedUids', 'rel', 'nick', 'num', 'feel', 'knows', 'lastSeen', 'relHistory', 'userSet', 'netRel', 'beliefs', 'persona', 'narrative', 'secret', 'mystery', 'memories', 'offscreen', 'aliases', 'networks', 'pending', 'firstSeen', 'source']);
        ensureCastUids(m);
        const keepUid = K.uid;
        const dropUids = [D.uid, ...(Array.isArray(D.mergedUids) ? D.mergedUids : [])].filter(u => isCharUid(u) && u !== keepUid);
        if (dropUids.length || (Array.isArray(K.mergedUids) && K.mergedUids.length)) {
            const merged = [...new Set([...(Array.isArray(K.mergedUids) ? K.mergedUids.filter(u => isCharUid(u) && u !== keepUid) : []), ...dropUids])];
            if (merged.length) K.mergedUids = merged;
        }
        for (const [k, v] of Object.entries(D)) { if (skip.has(k)) continue; if ((K[k] == null || K[k] === '') && v != null && v !== '') K[k] = JSON.parse(JSON.stringify(v)); }
        const keepNarr = normalizeNarrativeProfile(K.narrative);
        const dropNarr = normalizeNarrativeProfile(D.narrative);
        const prevKUserSet = K.userSet && typeof K.userSet === 'object' ? Object.assign({}, K.userSet) : null;
        for (const f of ['rel', 'nick', 'num', 'feel', 'lastSeen', 'userSet', 'netRel', 'networks']) if (D[f] || K[f]) K[f] = Object.assign({}, D[f] || {}, K[f] || {});
        if (K.userSet && typeof K.userSet === 'object') {
            for (const uk of Object.keys(K.userSet)) {
                if (!uk.startsWith('narrative:')) continue;
                if (K.kind === 'entity') { delete K.userSet[uk]; continue; }
                if (prevKUserSet && Object.prototype.hasOwnProperty.call(prevKUserSet, uk)) continue;
                const fk = uk.slice('narrative:'.length);
                const kHad = !!(keepNarr && Object.prototype.hasOwnProperty.call(keepNarr, fk) && keepNarr[fk]);
                const dHad = !!(dropNarr && Object.prototype.hasOwnProperty.call(dropNarr, fk) && dropNarr[fk]);
                if (kHad || !dHad) delete K.userSet[uk];
            }
        }
        if (D.knows) { K.knows = K.knows || {}; for (const [k, list] of Object.entries(D.knows)) K.knows[k] = [...(K.knows[k] || []), ...(list || [])].slice(-20); }
        if (D.relHistory) { K.relHistory = K.relHistory || {}; for (const [k, list] of Object.entries(D.relHistory)) K.relHistory[k] = [...(list || []), ...(K.relHistory[k] || [])].slice(-30); }
        if (Array.isArray(D.beliefs) && D.beliefs.length) {
            const have = new Set((K.beliefs || []).map(b => String((b && b.text) || '').toLowerCase()));
            K.beliefs = [...(K.beliefs || []), ...D.beliefs.filter(b => b && !have.has(String(b.text || '').toLowerCase()))].slice(-30);
        }
        if (D.persona) { K.persona = K.persona || {}; for (const [k, v] of Object.entries(D.persona)) if (!K.persona[k] && v) K.persona[k] = v; }
        if (K.narrative !== undefined || D.narrative !== undefined) {
            if (K.kind === 'entity') {
                delete K.narrative;
            } else {
                const mn = mergeNarrativeProfiles(K.narrative, D.narrative);
                if (mn) K.narrative = mn; else delete K.narrative;
            }
        }
        if (D.secret && !K.secret) K.secret = JSON.parse(JSON.stringify(D.secret));
        else if (D.secret && K.secret) {
            const toArr = s => Array.isArray(s) ? s : String(s || '').split(',').map(x => x.trim()).filter(Boolean);
            K.secret.names = [...new Set([...toArr(K.secret.names), ...toArr(D.secret.names)])];
            K.secret.knownBy = [...new Set([...(K.secret.knownBy || []), ...(D.secret.knownBy || [])])];
        }
        if (D.mystery && !K.mystery) K.mystery = JSON.parse(JSON.stringify(D.mystery));
        if (D.memories && !K.memories) K.memories = JSON.parse(JSON.stringify(D.memories));
        if (Array.isArray(D.offscreen) && D.offscreen.length) K.offscreen = [...(K.offscreen || []), ...D.offscreen].slice(-20);
        K.aliases = [...new Set([...(K.aliases || []), D.name, D.handle, drop, ...(D.aliases || [])].filter(x => x && slug(x) !== keep))].slice(0, 16);
        scrubAliases(K);
        delete m.cast[drop];
        rewriteCharId(m, drop, keep, { merge: true, keepHadRel, keepHadFeel });
        (m.mergedIds = m.mergedIds || {})[drop] = keep;
        for (const [k, v] of Object.entries(m.mergedIds)) if (v === drop) m.mergedIds[k] = keep;
        for (const [k, v] of Object.entries(m.renamedIds || {})) if (v === drop) m.renamedIds[k] = keep;
        return true;
    }
    /**
     * Give a character a new id (v4.30.1): when the name was changed, the old id kept showing up in prompts, file names and
     * picture matching. Every reference in this chat's phone memory is rewritten. The old id is NOT kept as another name
     * (it may belong to someone else); m.renamedIds[old] = new only lets old phone records and picture files find them.
     */
    rekeyChar(oldId, newId) {
        const m = this.mem; if (!m || !m.cast[oldId]) return '';
        let id = slug(newId); if (!id) return ''; if (id === oldId) return oldId;
        if (m.cast[id]) { let i = 2; while (m.cast[id + i]) i++; id = id + i; }
        const c = m.cast[oldId];
        const prevUid = isCharUid(c.uid) ? c.uid : freshCharUid(usedCharUids(m, c));
        delete m.cast[oldId];
        c.id = id; c.uid = prevUid; m.cast[id] = c;
        rewriteCharId(m, oldId, id, { merge: false });
        c.aliases = (c.aliases || []).filter(a => slug(a) !== oldId);
        scrubAliases(c);
        const R = m.renamedIds = m.renamedIds || {}; R[oldId] = id; for (const [k, v] of Object.entries(R)) if (v === oldId) R[k] = id;
        for (const [k, v] of Object.entries(m.mergedIds || {})) if (v === oldId) m.mergedIds[k] = id;
        return id;
    }
    /** People whose id no longer fits their name (left over from an earlier name). */
    staleIds() {
        const m = this.mem; if (!m) return [];
        return Object.values(m.cast || {}).filter(c => c.name && !c.virtual && !['user', 'unknown'].includes(c.id)).filter(c => {
            const words = String(c.name).toLowerCase().replace(/['"]/g, '').split(/[^a-z0-9]+/).filter(Boolean); const full = slug(c.name);
            return !(c.id === full || words.includes(c.id) || full.startsWith(c.id) || (c.handle && slug(c.handle) === c.id) || /\d$/.test(c.id) && full.startsWith(c.id.replace(/\d+$/, '')));
        }).map(c => ({ id: c.id, name: c.name, suggest: slug(String(c.name).split(/\s+/)[0]) || slug(c.name) }));
    }
    upsertChar(p, source) {
        if (!this.mem || !p) return null;
        // one identity per person: reuse whoever already answers to this id, name or any alias
        let id = (p.id && this.resolveId(p.id)) || (p.name && this.resolveId(p.name)) || (Array.isArray(p.aliases) ? p.aliases.map(a => this.resolveId(a)).find(Boolean) : '') || slug(p.id || p.name);
        if (!id) return null;
        { const R = this.mem.renamedIds || {}; if (!this.mem.cast[id] && R[id] && this.mem.cast[R[id]]) { const o = id; id = R[id]; p = Object.assign({}, p); if (slug(p.name) === o) delete p.name; if (slug(p.handle) === o) delete p.handle; if (Array.isArray(p.aliases)) p.aliases = p.aliases.filter(a => slug(a) !== o); } } // an old id never brings back a second person
        if (!this.mem.cast[id] && (this.mem.blocked || []).includes(id) && source !== 'user') return null;
        let cur = this.mem.cast[id]; const existed = !!cur;
        if (!cur) { // first time this character shows up in this chat: start from the library entry if there is one
            const seed = this.librarySeed ? this.librarySeed(id) : null;
            cur = Object.assign({ rel: {}, nick: {}, aliases: [] }, seed ? JSON.parse(JSON.stringify(seed)) : {}, { id, firstSeen: Date.now(), source: seed ? 'library' : (source || 'ai') });
            if (!seed && source === 'ai' && this.autoAccept && !this.autoAccept()) cur.pending = true; // waits for the user's OK (still usable in the story)
        }
        const userOwned = cur.locked; // the user edited it by hand: AI only fills blanks
        // a secret real name never renames anyone and never becomes a visible other name
        if (existed && (hasSecretName(cur, p.name) || hasSecretName(cur, p.handle) || (Array.isArray(p.aliases) && p.aliases.some(a => hasSecretName(cur, a))))) { p = Object.assign({}, p); if (hasSecretName(cur, p.name)) delete p.name; if (hasSecretName(cur, p.handle)) delete p.handle; if (Array.isArray(p.aliases)) p.aliases = p.aliases.filter(a => !hasSecretName(cur, a)); }
        // a known person mentioned under another name keeps their name; the new one becomes another name for them
        if (existed && p.name && slug(p.name) !== slug(cur.name || id) && !(cur.aliases || []).some(x => slug(x) === slug(p.name)) || (existed && p.name && cur.name && slug(p.name) !== slug(cur.name))) { cur.aliases = [...new Set([...(cur.aliases || []), String(p.name)])].slice(0, 12); p = Object.assign({}, p); delete p.name; if (p.handle && cur.handle) delete p.handle; }
        for (const k of ['name', 'handle', 'texting', 'bio', 'emoji', 'work', 'avatar', 'bgDay', 'bgNight', 'avatarId', 'colors', 'overlays', 'look']) {
            if (p[k] == null || p[k] === '') continue;
            if (userOwned && cur[k]) continue;
            cur[k] = p[k];
        }
        if (Array.isArray(p.aliases)) cur.aliases = [...new Set([...(cur.aliases || []), ...p.aliases.map(String).filter(Boolean)])].slice(0, 12);
        scrubAliases(cur);
        if (p.rel) cur.rel = Object.assign({}, p.rel, cur.rel || {});
        if (p.nick) cur.nick = Object.assign({}, p.nick, cur.nick || {});
        if (p.kind && ['character', 'npc', 'entity', 'mystery'].includes(p.kind) && !(userOwned && cur.kind) && !(cur.kind === 'mystery' && source !== 'user')) cur.kind = p.kind;
        if (p.networks && typeof p.networks === 'object') { // AI may give ["net-id"] or { "net-id": { role } }
            const add = Array.isArray(p.networks) ? Object.fromEntries(p.networks.map(n => typeof n === 'string' ? [slug(n), {}] : [slug(n.id || n.name), { role: n.role || '' }]).filter(x => x[0])) : p.networks;
            cur.networks = Object.assign({}, add, cur.networks || {});
        }
        if (cur.kind === 'entity') {
            delete cur.narrative;
        } else if (Object.prototype.hasOwnProperty.call(p, 'narrative') && p.narrative !== undefined) {
            const pn = p.narrative;
            const isPlainNarr = !!pn && typeof pn === 'object' && !Array.isArray(pn)
                && (Object.getPrototypeOf(pn) === Object.prototype || Object.getPrototypeOf(pn) === null);
            if (pn === null) {
                if (source === 'user') delete cur.narrative;
            } else if (isPlainNarr) {
                if (source === 'user') {
                    const base = normalizeNarrativeProfile(cur.narrative, { keepEmpty: true });
                    for (const k of Object.keys(pn)) {
                        if (isBadKey(k)) continue;
                        const v = pn[k];
                        if (v === undefined) continue;
                        if (k === 'enabled') {
                            if (typeof v === 'boolean') base.enabled = v;
                            continue;
                        }
                        if (v === null || typeof v === 'string') base[k] = v === null ? '' : v;
                    }
                    const nn = normalizeNarrativeProfile(base);
                    if (nn) cur.narrative = nn; else delete cur.narrative;
                } else if (source !== 'ai' || !isNarrativeMasked(cur, { id })) {
                    const incoming = {};
                    if (source !== 'ai' && Object.prototype.hasOwnProperty.call(pn, 'enabled') && typeof pn.enabled === 'boolean') {
                        incoming.enabled = pn.enabled;
                    }
                    const us = cur.userSet && typeof cur.userSet === 'object' ? cur.userSet : null;
                    for (const k of NARRATIVE_FIELD_KEYS) {
                        if (!Object.prototype.hasOwnProperty.call(pn, k)) continue;
                        if (us && ((Object.prototype.hasOwnProperty.call(us, `narrative:${k}`) && us[`narrative:${k}`])
                            || (Object.prototype.hasOwnProperty.call(us, k) && us[k]))) continue;
                        const v = pn[k];
                        if (typeof v !== 'string' || !v.trim()) continue;
                        if (source === 'ai') {
                            const chk = sanitizeProposedNarrativeField(k, v, { m: this.mem });
                            if (chk.ok && chk.text) incoming[k] = chk.text;
                        } else {
                            incoming[k] = v;
                        }
                    }
                    const mn = mergeNarrativeProfiles(cur.narrative, incoming);
                    if (mn) cur.narrative = mn; else delete cur.narrative;
                }
            }
        }
        if (p.hasPhone != null && !(userOwned && cur.hasPhone != null)) cur.hasPhone = !!p.hasPhone;
        if (cur.hasPhone == null) cur.hasPhone = cur.kind !== 'entity' && cur.kind !== 'mystery';
        const prevUid = existed && isCharUid(cur.uid) ? cur.uid : '';
        normalizeProfile(cur);
        const used = usedCharUids(this.mem, cur);
        if (prevUid) {
            cur.uid = prevUid;
        } else if (!isCharUid(cur.uid) || used.has(cur.uid)) {
            cur.uid = (!existed && isCharUid(p.uid) && !used.has(p.uid)) ? p.uid : freshCharUid(used);
        }
        if (Array.isArray(cur.mergedUids)) {
            const seenM = new Set([cur.uid]);
            const cleanM = cur.mergedUids.filter(u => isCharUid(u) && !used.has(u) && !seenM.has(u) && (seenM.add(u), true));
            if (cleanM.length) cur.mergedUids = cleanM; else delete cur.mergedUids;
        } else if (cur.mergedUids !== undefined) {
            delete cur.mergedUids;
        }
        this.mem.cast[id] = cur;
        return cur;
    }
    setRelationship(r) {
        if (!r || !r.a || !r.b) return;
        // never creates people as a side effect: both must already be in the cast
        const ia = this.resolveId(r.a), ib = this.resolveId(r.b); if (!ia || !ib || ia === ib) return;
        const a = this.mem.cast[ia], b = this.mem.cast[ib]; a.rel = a.rel || {}; b.rel = b.rel || {}; a.nick = a.nick || {}; b.nick = b.nick || {};
        if (r.type) {
            if (!b.rel[a.id] || !b.locked) b.rel[a.id] = r.type;
            const back = r.typeBA || mirrorRel(r.type);
            if (back && (!a.rel[b.id] || !a.locked)) a.rel[b.id] = back;
        } // r.type = what A is to B, stored on B's side
        if (r.nickAforB && !hasSecretName(b, r.nickAforB) && (!a.nick[b.id] || !a.locked)) a.nick[b.id] = r.nickAforB;
        if (r.nickBforA && !hasSecretName(a, r.nickBforA) && (!b.nick[a.id] || !b.locked)) b.nick[a.id] = r.nickBforA;
        if (r.number != null) {
            const hasNum = typeof r.number === 'string' ? !/^(no|false|0|off|)$/i.test(r.number.trim()) : !!r.number;
            a.num = a.num || {}; b.num = b.num || {};
            if (!a.locked || a.num[b.id] == null) a.num[b.id] = hasNum;
            if (!b.locked || b.num[a.id] == null) b.num[a.id] = hasNum;
        }
    }
    /** From the AI: adds members and fills a blank description/vibe; never overrides what the user set. */
    addGroup(g) {
        if (!this.mem || !g || !g.name) return;
        const key = String(g.name).toLowerCase();
        const ex = this.mem.groups.find(x => String(x.name).toLowerCase() === key);
        const members = [...new Set((g.members || []).map(slug).filter(Boolean))];
        if (ex) {
            if (!ex.locked) ex.members = [...new Set([...(ex.members || []), ...members])];
            if (g.desc && !ex.desc && !ex.descLocked) ex.desc = String(g.desc).slice(0, 400);
            if (g.vibe && !ex.vibe) ex.vibe = String(g.vibe);
        } else if (members.length >= 2) this.mem.groups.push({ name: g.name, members, vibe: g.vibe || '', desc: g.desc || '', rules: '' });
    }
    /** From the user: full replace of one group (rename allowed via oldName). */
    setGroup(g, oldName) {
        if (!this.mem || !g || !g.name) return;
        const k = String(oldName || g.name).toLowerCase();
        const i = this.mem.groups.findIndex(x => String(x.name).toLowerCase() === k);
        const v = { name: String(g.name).trim(), members: [...new Set((g.members || []).map(slug).filter(Boolean))], vibe: g.vibe || '', desc: g.desc || '', rules: g.rules || '', descLocked: !!g.descLocked, locked: true, icon: g.icon || '', muted: !!g.muted };
        if (i >= 0) this.mem.groups[i] = v; else this.mem.groups.push(v);
        if (!g._fromNet) this.groupToNetwork(v, oldName);
        return v;
    }
    /** Group chats linked to a network (n.groups; older chats used one n.group). */
    netGroups(n) { if (!n) return []; if (!Array.isArray(n.groups)) n.groups = n.group ? [n.group] : []; delete n.group; return n.groups; }
    netsOfGroup(name) { const k = String(name || '').toLowerCase(); return (this.mem.networks || []).filter(n => this.netGroups(n).some(g => String(g).toLowerCase() === k)); }
    netMembers(netId) {
        const cast = Object.values(this.mem.cast).filter(c => c.networks && c.networks[netId]);
        const ids = cast.filter(c => c.hasPhone !== false && !['entity', 'mystery'].includes(kindOf(c))).map(c => c.id);
        const admin = cast.find(c => kindOf(c) === 'entity'); if (admin) ids.unshift(admin.id);
        return ids;
    }
    /** Members edited in a group (Group chats tab or a profile tick): someone from a linked network taken out stays out
     *  (an opt-out), someone put back is in again. Network ticks on profiles are not touched. */
    groupToNetwork(g, oldName) {
        const nets = [...new Set([...this.netsOfGroup(oldName || g.name), ...this.netsOfGroup(g.name)])];
        const inGroup = new Set(g.members);
        for (const n of nets) {
            const gs = this.netGroups(n); const i = gs.findIndex(x => String(x).toLowerCase() === String(oldName || g.name).toLowerCase());
            if (i >= 0) gs[i] = g.name;
            n.groupOut = n.groupOut || {}; const oldK = String(oldName || g.name).toLowerCase(), k = String(g.name).toLowerCase();
            const out = new Set(n.groupOut[oldK] || []); delete n.groupOut[oldK];
            for (const id of this.netMembers(n.id)) { if (inGroup.has(id)) out.delete(id); else out.add(id); }
            if (out.size) n.groupOut[k] = [...out];
        }
    }
    /** Network ticks → every linked group chat gets the network's members (minus anyone taken out of that group by hand).
     *  left: someone who just left the network leaves its groups too (unless another linked network keeps them in). */
    networkToGroup(netId, left = null) {
        const n = (this.mem.networks || []).find(x => x.id === netId); if (!n || n.noGroup) return null;
        const gs = this.netGroups(n); const members = this.netMembers(netId);
        if (!gs.length) {
            if (members.length < 2) return null;
            const vibe = ({ family: 'family', friends: 'friends', company: 'work', agency: 'work', guild: 'team', team: 'team', school: 'friends', fandom: 'fandom', club: 'interest' })[n.type] || 'open';
            const g = this.setGroup({ name: n.name, members, vibe, desc: n.about || `${n.name} members`, _fromNet: true }); gs.push(g.name); return g;
        }
        let last = null;
        for (const name of gs) {
            const cur = this.mem.groups.find(x => String(x.name).toLowerCase() === String(name).toLowerCase());
            const out = new Set(((n.groupOut || {})[String(name).toLowerCase()]) || []);
            const set = new Set(cur ? cur.members : []);
            members.filter(id => !out.has(id)).forEach(id => set.add(id));
            if (left && set.has(left) && !this.netsOfGroup(name).some(o => o.id !== n.id && this.netMembers(o.id).includes(left))) set.delete(left);
            if (!cur && set.size < 2) continue;
            last = this.setGroup(Object.assign({ vibe: 'open', desc: n.about || '' }, cur || {}, { name: cur ? cur.name : name, members: [...set], _fromNet: true }), cur ? cur.name : undefined);
        }
        return last;
    }
    /** Link or unlink a group chat to a network. Linking adds the network's members to it. */
    linkGroup(netId, name, on = true) {
        const n = (this.mem.networks || []).find(x => x.id === netId); if (!n || !name) return;
        const gs = this.netGroups(n); const k = String(name).toLowerCase(); const i = gs.findIndex(x => String(x).toLowerCase() === k);
        if (on && i < 0) { gs.push(name); n.noGroup = false; this.networkToGroup(netId); }
        if (!on && i >= 0) { gs.splice(i, 1); if (n.groupOut) delete n.groupOut[k]; }
    }
    /** networks: add or update one; returns it */
    setNetwork(n) {
        if (!this.mem || !n) return null; const id = slug(n.id || n.name); if (!id || id === '__proto__' || id === 'constructor' || id === 'prototype') return null;
        const list = this.mem.networks || (this.mem.networks = []);
        let cur = list.find(x => x.id === id);
        if (!cur) { cur = { id, name: n.name || id, type: 'other', about: '', color: '#8b5cf6', groups: [] }; list.push(cur); }
        for (const k of ['name', 'type', 'about', 'color']) if (n[k] != null && n[k] !== '') cur[k] = n[k];
        if (n.group) this.linkGroup(id, n.group, true);
        return cur;
    }
    removeNetwork(id) { if (!this.mem) return; this.mem.networks = (this.mem.networks || []).filter(x => x.id !== id); Object.values(this.mem.cast).forEach(c => { if (c.networks) delete c.networks[id]; if (c.netRel) delete c.netRel[id]; }); }
    join(charId, netId, role) { const c = this.mem && this.mem.cast[charId]; if (!c) return; c.networks = c.networks || {}; c.networks[netId] = Object.assign({}, c.networks[netId] || {}, role != null ? { role } : {}); this.networkToGroup(netId); }
    leave(charId, netId) { const c = this.mem && this.mem.cast[charId]; if (c && c.networks) { delete c.networks[netId]; this.networkToGroup(netId, charId); } }
    /** Tick / untick one person in a group chat (from their profile). Library groups are copied into this chat first. */
    setInGroup(charId, group, on) {
        const g = JSON.parse(JSON.stringify(group)); const old = g.name;
        g.members = (g.members || []).filter(x => x !== charId); if (on) g.members.push(charId);
        return this.setGroup(g, old);
    }
    removeGroup(name) { if (this.mem) this.mem.groups = this.mem.groups.filter(x => String(x.name).toLowerCase() !== String(name).toLowerCase()); }

    /* ---------- per-character reset / delete ---------- */
    /** mode: 'history' | 'apps' | 'all' (everything except the profile). Story chat messages are never touched. */
    resetChar(id, mode) {
        if (!this.mem || !id) return;
        const clearedCkeys = new Set();
        if (mode === 'history' || mode === 'all') {
            for (const [k, r] of Object.entries(this.mem.blocks || {})) {
                if (!r || typeof r !== 'object') continue;
                const involved = r.pov === id || String(r.ckey || '').split(/[:+]/).includes(id);
                if (!involved) continue;
                if (r.ckey) clearedCkeys.add(String(r.ckey));
                if (['user', 'action', 'event', 'rule'].includes(r.kind) || String(k).startsWith('u:')) delete this.mem.blocks[k];
                else r.cleared = true; // narrator-made phone screens: hidden from the phones, the story message stays
            }
        }
        if (mode === 'history') {
            const surviving = new Set();
            for (const r of Object.values(this.mem.blocks || {})) {
                if (r && !r.cleared && r.ckey) surviving.add(String(r.ckey));
            }
            const shouldDrop = ck => {
                if (!ck || surviving.has(ck)) return false;
                if (clearedCkeys.has(ck)) return true;
                return ck.startsWith('D:') && ck.slice(2).split('+').includes(id);
            };
            const ph = this.mem.phones && Object.prototype.hasOwnProperty.call(this.mem.phones, id) ? this.mem.phones[id] : null;
            if (ph && typeof ph === 'object') {
                if (ph.seenSeq) {
                    for (const k of Object.keys(ph.seenSeq)) if (k.startsWith('c:') && shouldDrop(k.slice(2))) delete ph.seenSeq[k];
                    delete ph.seenSeq['a:phone'];
                }
                if (ph.seen) {
                    for (const k of Object.keys(ph.seen)) if (k.startsWith('c:') && shouldDrop(k.slice(2))) delete ph.seen[k];
                    delete ph.seen.phone;
                }
                if (ph.lastScreen && typeof ph.lastScreen === 'object') {
                    ph.lastScreen.ckey = '';
                    if (ph.lastScreen.screen === 'chat') ph.lastScreen.screen = 'chats';
                }
            }
            const ds = this.mem.deviceState && Object.prototype.hasOwnProperty.call(this.mem.deviceState, id) ? this.mem.deviceState[id] : null;
            if (ds && typeof ds === 'object' && Array.isArray(ds.dismissed)) {
                ds.dismissed = ds.dismissed.filter(x => typeof x === 'string'
                    && !/^(?:msg|call|alert):/.test(x)
                    && !x.startsWith('app:phone:')
                    && !(x.startsWith('chat:') && (() => {
                        const rest = x.slice(5);
                        const ck = /^[DG]:/.test(rest) ? rest.replace(/^([DG]:[^:]+):.*$/, '$1') : rest.replace(/:[^:]*$/, '');
                        return shouldDrop(ck);
                    })()));
            }
            if (mode === 'history') resetInteractionsChar(this.mem, id, 'history', { shouldDropCkey: shouldDrop });
        }
        if (mode === 'apps' || mode === 'all') { this.mem.phones[id] = { apps: [], feeds: {}, appState: {} }; pruneOrphanAppHistory(this.mem, slug); if (mode === 'apps') resetInteractionsChar(this.mem, id, 'apps'); }
        if (mode === 'all') {
            delete this.mem.minds[id];
            this.mem.queue = this.mem.queue.filter(q => !(q.status === 'new' && q.by === id));
            for (const f of ['deviceState', 'homeLayouts']) {
                if (this.mem[f] && typeof this.mem[f] === 'object' && Object.prototype.hasOwnProperty.call(this.mem[f], id)) delete this.mem[f][id];
            }
            resetInteractionsChar(this.mem, id, 'all');
        }
        if (mode === 'history' || mode === 'apps' || mode === 'all') {
            PM.resetMechanicsChar(this.mem, id, mode);
            PEA.resetExtraAppsChar(this.mem, id, mode);
            if (mode === 'history' || mode === 'all') {
                PC.resetPhotoCallbacksChar(this.mem, id, mode);
                forEachEventLogCallbacks(this.mem, box => PC.resetPhotoCallbacksChar(box, id, mode));
            }
            pruneKitDataForChar(this.mem, id, { clearEntries: mode === 'all', clearMeters: mode !== 'history' });
        } else if (mode === 'phone') {
            // Scoped to 6C per-phone state only; pass 'apps', 'history', or 'all' to also reset base phones/blocks.
            PM.resetMechanicsChar(this.mem, id, 'apps');
            PEA.resetExtraAppsChar(this.mem, id, 'apps');
            PC.resetPhotoCallbacksChar(this.mem, id, 'phone');
            forEachEventLogCallbacks(this.mem, box => PC.resetPhotoCallbacksChar(box, id, 'phone'));
            pruneKitDataForChar(this.mem, id, { clearEntries: false, clearMeters: true });
        }
        if (mode === 'profile') {
            const ch = this.mem.cast && Object.prototype.hasOwnProperty.call(this.mem.cast, id) ? this.mem.cast[id] : null;
            if (ch && typeof ch === 'object') {
                delete ch.narrative;
                if (ch.userSet && typeof ch.userSet === 'object') {
                    for (const uk of Object.keys(ch.userSet)) {
                        if (uk.startsWith('narrative:')) delete ch.userSet[uk];
                    }
                }
            }
        }
        if (typeof this.onResetChar === 'function') { try { this.onResetChar(id, mode); } catch (e) { /* ignore */ } }
    }
    deleteChar(id, block) {
        const m = this.mem; if (!m || !id) return;
        const dropped = m.cast && Object.prototype.hasOwnProperty.call(m.cast, id) ? m.cast[id] : null;
        const droppedUid = dropped && isCharUid(dropped.uid) ? dropped.uid : '';
        const droppedMerged = dropped && Array.isArray(dropped.mergedUids) ? dropped.mergedUids.filter(isCharUid) : [];
        // Prune extra apps before removing m.cast[id] so hidden-character status remains visible.
        PEA.pruneExtraAppsChar(m, id);
        delete m.cast[id]; delete m.phones[id]; delete m.minds[id];
        prunePhotoStateChar(m, id, droppedUid, droppedMerged);
        pruneInteractionsChar(m, id);
        PM.pruneMechanicsChar(m, id);
        PC.prunePhotoCallbacksChar(m, id);
        forEachEventLogCallbacks(m, box => PC.prunePhotoCallbacksChar(box, id));
        pruneKitDataForChar(m, id, { clearEntries: true, clearMeters: true });
        pruneOrphanAppHistory(m, slug);
        for (const ph of Object.values(m.phones || {})) {
            if (!ph || typeof ph !== 'object' || !ph.lastScreen || typeof ph.lastScreen !== 'object') continue;
            const ck = String(ph.lastScreen.ckey || '');
            if (ck.startsWith('D:') && ck.slice(2).split('+').includes(id)) {
                ph.lastScreen.ckey = '';
                if (ph.lastScreen.screen === 'chat') ph.lastScreen.screen = 'chats';
            }
        }
        if (typeof this.onDeleteChar === 'function') { try { this.onDeleteChar(id); } catch (e) { /* ignore */ } }
        if (m.hiddenChats) delete m.hiddenChats[id];
        if (m.inventory) delete m.inventory[id];
        for (const f of ['phoneThemes', 'homeLayouts', 'deviceState']) {
            if (m[f] && typeof m[f] === 'object' && Object.prototype.hasOwnProperty.call(m[f], id)) delete m[f][id];
        }
        if (m.deviceState && typeof m.deviceState === 'object') {
            for (const ds of Object.values(m.deviceState)) {
                if (!ds || typeof ds !== 'object') continue;
                if (Array.isArray(ds.blocked)) ds.blocked = ds.blocked.filter(x => x !== id);
                if (Array.isArray(ds.dismissed)) ds.dismissed = ds.dismissed.filter(x => !(typeof x === 'string' && x.startsWith('chat:D:') && x.slice(7).split(':', 1)[0].split('+').includes(id)));
            }
        }
        if (m.backlog) {
            if (id !== 'pairs' && id !== 'groups') delete m.backlog[id];
            if (m.backlog.pairs && typeof m.backlog.pairs === 'object') for (const k of Object.keys(m.backlog.pairs)) if (k.split('+').includes(id)) delete m.backlog.pairs[k];
            for (const k of Object.keys(m.backlog)) if (k.includes('+') && k.split('+').includes(id)) delete m.backlog[k];
        }
        for (const f of ['sceneSeen', 'npcSeen', 'npcUsed']) if (m[f]) delete m[f][id];
        if (Array.isArray(m.npcPromoteNo)) m.npcPromoteNo = m.npcPromoteNo.filter(x => x !== id);
        if (m.currentPov === id) m.currentPov = '';
        Object.values(m.cast).forEach(c => {
            for (const f of ['rel', 'nick', 'num', 'feel', 'knows', 'lastSeen', 'relHistory']) if (c[f]) delete c[f][id];
            for (const list of Object.values(c.knows || {})) if (Array.isArray(list)) list.forEach(k => {
                if (!k || typeof k !== 'object') return;
                if (Array.isArray(k.with)) k.with = k.with.filter(x => x !== id);
                if (typeof k.from === 'string' && (k.from === 'snoop:' + id || k.from.startsWith('snoop:' + id + ':'))) k.from = 'snoop';
                if (k.source && typeof k.source === 'object' && k.source.owner === id) k.source.owner = '';
            });
            if (c.userSet) for (const k of Object.keys(c.userSet)) {
                if (/^(rel|num|nick|feel|know):/.test(k) && k.split(':')[1] === id) delete c.userSet[k];
                else if (k.startsWith('thread:') && k.slice(7).split('+').includes(id)) {
                    const val = c.userSet[k];
                    delete c.userSet[k];
                    const rem = [...new Set(k.slice(7).split('+').filter(x => x && x !== id))].sort();
                    if (rem.length >= 2) c.userSet['thread:' + rem.join('+')] = val;
                }
            }
            if (Array.isArray(c.beliefs)) c.beliefs.forEach(b => { if (b && b.about === id) b.about = ''; });
            if (c.secret && Array.isArray(c.secret.knownBy)) c.secret.knownBy = c.secret.knownBy.filter(x => x !== id);
            if (c.mystery && c.mystery.linkedTo === id) c.mystery.linkedTo = '';
            if (c.outreach && Array.isArray(c.outreach.picked)) c.outreach.picked = c.outreach.picked.filter(x => x !== id);
        });
        if (Array.isArray(m.threads)) {
            m.threads = m.threads.filter(t => {
                if (!t) return false;
                const parties = threadParties(t).filter(x => x !== id);
                if (parties.length < 2) return false;
                t.parties = parties; t.a = parties[0]; t.b = parties[1];
                if (Array.isArray(t.knowers) && t.knowers.length) {
                    t.knowers = t.knowers.filter(x => x !== id);
                    if (!t.knowers.length) t.knowers = ['__none__'];
                }
                return true;
            });
        }
        (m.quests || []).forEach(q => {
            if (!q) return;
            let emptiedScope = false;
            if (Array.isArray(q.targets) && q.targets.length) {
                q.targets = q.targets.filter(x => x !== id);
                if (!q.targets.length) emptiedScope = true;
            }
            if (Array.isArray(q.revealTo) && q.revealTo.length) {
                q.revealTo = q.revealTo.filter(x => x !== id);
                if (!q.revealTo.length) {
                    q.revealUnlocked = false;
                    if (q.status === 'climax') q.status = 'active';
                }
            }
            if (Array.isArray(q.linkedMysteries)) q.linkedMysteries = q.linkedMysteries.filter(x => x !== id);
            if (q.pov === id) {
                q.pov = '';
                if (!(Array.isArray(q.targets) && q.targets.length)) emptiedScope = true;
            }
            if (emptiedScope && q.status !== 'resolved') {
                q.status = 'dormant';
                q.enabled = false;
            }
            (q.clues || []).forEach(cl => {
                if (!cl) return;
                if (cl.pinnedBy === id) cl.pinnedBy = '';
                if (Array.isArray(cl.knowers) && cl.knowers.length) {
                    cl.knowers = cl.knowers.filter(x => x !== id);
                    if (!cl.knowers.length) cl.knowers = ['__none__'];
                }
            });
            (q.stages || []).forEach(st => {
                if (!st) return;
                if (Array.isArray(st.targets)) st.targets = st.targets.filter(x => x !== id);
                if (st.pov === id) st.pov = '';
            });
        });
        const clrSrcOwner = o => { if (o && o.source && typeof o.source === 'object' && o.source.owner === id) o.source.owner = ''; };
        if (Array.isArray(m.appSchedule)) m.appSchedule.forEach(s => { if (!s) return; if (s.owner === id) s.owner = ''; if (Array.isArray(s.with)) s.with = s.with.filter(x => x !== id); clrSrcOwner(s); });
        if (Array.isArray(m.appCadence)) m.appCadence.forEach(cd => {
            if (!cd) return;
            clrSrcOwner(cd);
            if (isSubscriptionCadence(cd) && (cd.target === id || cd.who === id || cd.owner === id)) {
                if (cd.target === id) cd.target = '';
                if (cd.who === id) cd.who = '';
                if (cd.owner === id) cd.owner = '';
                if (!cd.target && !cd.who) { cd.enabled = false; cd.paused = true; }
            }
        });
        (m.events || []).forEach(clrSrcOwner);
        (m.rules || []).forEach(clrSrcOwner);
        Object.values(m.blocks || {}).forEach(clrSrcOwner);
        (m.threads || []).forEach(clrSrcOwner);
        Object.values(m.images || {}).forEach(clrSrcOwner);
        (m.queue || []).forEach(clrSrcOwner);
        const clrFeedSrc = feeds => { for (const list of Object.values(feeds || {})) if (Array.isArray(list)) list.forEach(clrSrcOwner); };
        for (const ph of Object.values(m.phones || {})) if (ph && ph.feeds) clrFeedSrc(ph.feeds);
        clrFeedSrc(m.publicFeeds);
        if (Array.isArray(m.appActivity)) pruneAppActivityChar(m.appActivity, id);
        if (Array.isArray(m.appIdeas)) m.appIdeas.forEach(x => { if (x && typeof x === 'object' && x.ownerId === id) x.ownerId = ''; });
        if (m.appBlueprintDraft && typeof m.appBlueprintDraft === 'object') {
            if (m.appBlueprintDraft.ownerId === id) m.appBlueprintDraft.ownerId = '';
            if (Array.isArray(m.appBlueprintDraft.installOn)) m.appBlueprintDraft.installOn = m.appBlueprintDraft.installOn.filter(x => x !== id);
            if (m.appBlueprintDraft.blueprint && typeof m.appBlueprintDraft.blueprint === 'object' && m.appBlueprintDraft.blueprint.ownerId === id) {
                m.appBlueprintDraft.blueprint.ownerId = '';
            }
        }
        if (m.watcher && Array.isArray(m.watcher.pending)) {
            m.watcher.pending = m.watcher.pending.filter(e => {
                if (!e || e.kind !== 'thread') return true;
                const ps = threadParties(e).filter(x => x !== id);
                if (ps.length < 2) return false;
                e.parties = ps; e.a = ps[0]; e.b = ps[1];
                if (Array.isArray(e.knowers) && e.knowers.length) {
                    e.knowers = e.knowers.filter(x => x !== id);
                    if (!e.knowers.length) e.knowers = ['__none__'];
                }
                return true;
            });
        }
        (m.groups || []).forEach(g => { if (g && Array.isArray(g.members)) g.members = g.members.filter(x => x !== id); });
        (m.networks || []).forEach(n => { if (n && n.groupOut) for (const k of Object.keys(n.groupOut)) n.groupOut[k] = (n.groupOut[k] || []).filter(x => x !== id); });
        for (const v of Object.values(m.loreMap || {})) { clrSrcOwner(v); if (v && Array.isArray(v.knowers) && v.knowers.length) { v.knowers = v.knowers.filter(x => x !== id); if (!v.knowers.length) v.knowers = ['__none__']; } }
        if (Array.isArray(m.loreInbox)) {
            m.loreInbox = m.loreInbox.filter(x => x && x.charId !== id);
            m.loreInbox.forEach(x => { clrSrcOwner(x); if (Array.isArray(x.knowers) && x.knowers.length) { x.knowers = x.knowers.filter(k => k !== id); if (!x.knowers.length) x.knowers = ['__none__']; } });
        }
        if (Array.isArray(m.memoryInbox)) m.memoryInbox = m.memoryInbox.filter(x => x && x.who !== id);
        if (Array.isArray(m.deferred)) {
            m.deferred = m.deferred.filter(x => {
                if (!x) return false;
                if (x.charId === id) return false;
                const p = x.payload;
                if (p && typeof p === 'object') {
                    if (p.charId === id || p.actorId === id) return false;
                    if (p.id === id && ['outreach', 'mystery', 'backlog', 'offscreen'].includes(x.type)) return false;
                    if (Array.isArray(p.ids) && p.ids.length) { p.ids = p.ids.filter(v => v !== id); if (!p.ids.length) return false; }
                    if (Array.isArray(p.knowers) && p.knowers.length) {
                        p.knowers = p.knowers.filter(v => v !== id);
                        if (!p.knowers.length) { if (x.type === 'lore') return false; p.knowers = ['__none__']; }
                    }
                }
                return true;
            });
        }
        m.scene.pins = (m.scene.pins || []).filter(x => x !== id);
        m.scene.excludes = (m.scene.excludes || []).filter(x => x !== id);
        if (block && !m.blocked.includes(id)) m.blocked.push(id);
    }
    unblock(id) { if (this.mem) this.mem.blocked = this.mem.blocked.filter(x => x !== id); }

    /* ---------- story clock ---------- */
    /** Move the clock forward only (a smaller time on the same day means the next day). */
    tick({ day, time, date, dateText } = {}) {
        if (!this.mem) return;
        const c = this.mem.clock; const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
        const day0 = c.day;
        if (date) c.date = date;
        if (dateText !== undefined) c.dateText = dateText ? String(dateText).slice(0, 60) : null;
        if (Number.isFinite(day) && day > 0 && (c.day == null || day >= c.day)) { if (day > (c.day || 0)) c.time = null; c.day = day; }
        if (time && toMin(time) != null) {
            const dayGiven = Number.isFinite(day) && day > 0;
            if (c.time && !dayGiven && toMin(time) < toMin(c.time) - 360) { c.day = (c.day || 1) + 1; c.time = time; }
            else if (!c.time || dayGiven || toMin(time) >= toMin(c.time)) c.time = time;
        }
        if (c.day == null) c.day = 1;
        // v4.32: a known calendar date moves with the story day when nothing else set it
        if (!date && c.date && day0 != null && c.day > day0) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.date); if (m) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + (c.day - day0))); c.date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; c.dateText = null; } }
        c.updated = Date.now();
        if (typeof this.onClockTick === 'function') { try { this.onClockTick(c); } catch (e) { /* ignore */ } }
    }
    phone(id) {
        id = slug(id); const p = this.mem.phones[id] || (this.mem.phones[id] = { apps: [], feeds: {}, appState: {} });
        p.apps = p.apps || []; p.feeds = p.feeds || {}; p.appState = p.appState || {}; return p;
    }
    /** NPCs and people without a phone profile: no app content on their own phone (they can still text). */
    noPhoneContent(id) { const c = this.mem && this.mem.cast && this.mem.cast[id]; return !!(c && (c.kind === 'npc' || c.kind === 'entity' || c.kind === 'mystery' || c.hasPhone === false)); }
    addFeed(owner, appId, items) {
        if (!owner || !appId || !items || !isSafeKey(String(owner)) || !isSafeKey(String(appId))) return [];
        let k = slug(appId) || 'notes'; if (k === 'guild') k = 'jobs';
        if (!isSafeKey(k)) return [];
        if (this.sharedFeeds.has(k)) return this.addPublic(k, items);
        if (this.noPhoneContent(owner)) return []; // v4.31: NPCs and people without a phone profile get no app content of their own
        const added = (Array.isArray(items) ? items : [items]).filter(Boolean).map(it => liftPhoto(it && typeof it === 'object' && !Array.isArray(it) ? Object.assign({}, it) : it));
        if (!added.length) return [];
        const oid = slug(owner);
        if (!isSafeKey(oid)) return [];
        const ph = this.phone(oid);
        const f = ph.feeds;
        const prev = Array.isArray(f[k]) ? f[k] : [];
        bumpPrivateSeq(ph, k, added.length, { prevLen: prev.length, items: added, mem: this.mem, pov: oid });
        const combined = [...prev, ...added];
        if (k === 'camera' && combined.length > 40) {
            const evicted = Array.isArray(ph.camEvicted) ? ph.camEvicted : (ph.camEvicted = []);
            const seenEv = new Set(evicted);
            for (const it of combined.slice(0, combined.length - 40)) {
                const img = it && typeof it === 'object' && it.img ? String(it.img).trim().toLowerCase() : '';
                if (img && !seenEv.has(img)) { seenEv.add(img); evicted.push(img); }
            }
            if (evicted.length > 500) {
                const drop = evicted.length - 500;
                evicted.splice(0, drop);
                ph.camEvictedBase = (Number(ph.camEvictedBase) || 0) + drop;
            }
        }
        f[k] = combined.slice(-40);
        return added;
    }
    /** v4.27: News and the forum are one shared feed for everyone (same world, same headlines). Dedupes by title. */
    addPublic(appId, items, extra) {
        if (!this.mem || !isSafeKey(String(appId || ''))) return [];
        let k = slug(appId); if (k === 'guild') k = 'jobs';
        if (!isSafeKey(k)) return [];
        const pf = this.mem.publicFeeds || (this.mem.publicFeeds = {});
        const list = Array.isArray(pf[k]) ? pf[k] : (pf[k] = []);
        const prevLen = list.length;
        const seen = new Set(list.map(feedKey).filter(Boolean)); const added = [];
        (Array.isArray(items) ? items : [items]).filter(Boolean).map(liftPhoto).forEach(it => {
            const key = feedKey(it); if (key && seen.has(key)) return; if (key) seen.add(key);
            const o = typeof it === 'object' && !Array.isArray(it) ? Object.assign({}, it, extra || {}) : it; list.push(o); added.push(o);
        });
        if (added.length) bumpSharedSeq(this.mem, k, added.length, { prevLen, items: added });
        pf[k] = list.slice(-(k === 'forum' ? 120 : 60)); return added;
    }
    /** Move items that older versions kept on each phone into the shared feed (once per app). */
    shareFeeds(ids) {
        if (!this.mem) return false; let moved = false; ids = [...new Set((ids || []).filter(isSafeKey).map(slug).filter(isSafeKey))];
        this.sharedFeeds = new Set(ids); const done = this.mem.sharedFeedsDone || (this.mem.sharedFeedsDone = []);
        for (const k of ids) {
            if (done.includes(k)) continue; done.push(k); moved = true;
            for (const ph of Object.values(this.mem.phones || {})) {
                const f = ph && ph.feeds;
                if (f && Array.isArray(f[k]) && f[k].length) {
                    const prevPrivLen = f[k].length;
                    const added = this.addPublic(k, f[k]);
                    delete f[k];
                    onShareFeedMove(this.mem, ph, k, added.length, prevPrivLen);
                }
            }
        }
        return moved;
    }
    addNotes(notes) { (notes || []).map(String).filter(Boolean).forEach(n => { if (!this.mem.notes.includes(n)) this.mem.notes.push(n); }); this.mem.notes = this.mem.notes.slice(-40); }

    /* ---------- Story Queue ---------- */
    /** Add something that happened on a phone and matters to the story. Checked by default. */
    queue(item) {
        if (!this.mem || !item || !item.text) return null;
        const it = makeQueueItem(item);
        const mesId = item.mesId != null && Number.isFinite(Number(item.mesId)) ? Number(item.mesId) : null;
        if (mesId != null) it.mesId = mesId;
        this.mem.queue.push(it);
        // keep delivered history short, never drop undelivered items
        const sent = this.mem.queue.filter(q => q.status !== 'new');
        if (sent.length > 60) { const drop = new Set(sent.slice(0, sent.length - 60).map(q => q.id)); this.mem.queue = this.mem.queue.filter(q => !drop.has(q.id)); }
        (it.knowers || []).forEach(k => { if (k !== 'public' && k !== 'narrator') this.learn(k, it.text, it.id, mesId); });
        return it;
    }
    /** Only the user changes checked state; it then stays that way until they change it again. */
    setChecked(id, checked) { const q = this.mem && this.mem.queue.find(x => x.id === id); if (q) { q.checked = !!checked; q.userSet = true; } return q; }
    pending() { return this.mem ? this.mem.queue.filter(q => q.status === 'new' || q.status === 'retract') : []; }
    markSent(ids, forKey) { const set = new Set(ids); (this.mem ? this.mem.queue : []).forEach(q => { if (set.has(q.id)) { q.status = q.status === 'retract' ? 'retracted' : 'sent'; q.sentAt = Date.now(); q.sentFor = forKey || null; } }); }
    resend(id) { const q = this.mem && this.mem.queue.find(x => x.id === id); if (q) { q.status = 'new'; q.checked = true; q.userSet = true; } return q; }
    retract(id) { const q = this.mem && this.mem.queue.find(x => x.id === id); if (q) { q.status = q.status === 'sent' ? 'retract' : 'retracted'; this.unlearnFrom(id); } return q; }
    removeQueued(id) { if (this.mem) { this.mem.queue = this.mem.queue.filter(q => q.id !== id); this.unlearnFrom(id); } }
    /** legacy name used by older code paths */
    addPending(text) { return this.queue({ text, kind: 'legacy' }); }

    /* ---------- per-character knowledge ---------- */
    learn(charId, text, from, mesId = null) {
        if (!this.mem || !charId || !text) return;
        const m = this.mem.minds[charId] || (this.mem.minds[charId] = { facts: [] });
        if (from && m.facts.some(f => f.from && f.from === from)) return;
        m.facts.push({ text: String(text).slice(0, 400), at: Date.now(), from: from || null, ...(mesId != null ? { mesId } : {}) });
        m.facts = m.facts.slice(-40);
    }
    unlearnFrom(from) {
        if (!this.mem || !from) return 0; let n = 0;
        for (const md of Object.values(this.mem.minds || {})) {
            if (!md || !Array.isArray(md.facts)) continue;
            const before = md.facts.length; md.facts = md.facts.filter(f => !f || f.from !== from); n += before - md.facts.length;
        }
        return n;
    }
    unlearnFromMes(mesId, keepFrom = null) {
        if (!this.mem || mesId == null) return 0; let n = 0;
        const keep = keepFrom instanceof Set ? keepFrom : (Array.isArray(keepFrom) ? new Set(keepFrom) : null);
        for (const md of Object.values(this.mem.minds || {})) {
            if (!md || !Array.isArray(md.facts)) continue;
            const before = md.facts.length; md.facts = md.facts.filter(f => !(f && f.mesId != null && f.mesId >= mesId && !(keep && f.from && keep.has(f.from)))); n += before - md.facts.length;
        }
        return n;
    }
}

export function makeQueueItem(o) {
    const it = {
        id: o.id || 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        kind: o.kind || 'note', text: String(o.text || '').trim(), detail: o.detail || '',
        chars: [...new Set((o.chars || []).filter(Boolean))], knowers: o.knowers ? [...new Set(o.knowers.filter(Boolean))] : null,
        at: o.at || Date.now(), checked: o.checked !== false, userSet: false, status: 'new', sentAt: null, sentFor: null, by: o.by || null,
    };
    if (o.source && typeof o.source === 'object' && !Array.isArray(o.source)) {
        const appId = String(o.source.appId || o.source.app || '').trim();
        if (appId) it.source = { appId, owner: String(o.source.owner || '').trim() };
    }
    return it;
}
