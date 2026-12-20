// Phone memory: one JSON file per SillyTavern chat, saved in the user's data folder (user/files/phonesim-*.json).
// It keeps every phone screen ever generated, each detected character's phone (profile, apps, app content, app state),
// group chats, continuity notes and the phone actions the narrator has not heard about yet.
import { hash32, slug, liftPhoto } from './engine.js';
import { secretOwner, isSecretName, scrubAliases, revealedNames } from './names.js';
const feedKey = it => { const o = it && typeof it === 'object' ? it : { title: it }; const t = String(o.title || o.text || o.q || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return t ? (o.community ? slug(o.community) + '|' : '') + t.slice(0, 80) : ''; };
import { normalizeProfile, REL_REVERSE, kindOf } from './profiles.js';
import { newRule } from './rules.js';

const ctx = () => SillyTavern.getContext();
export const MEMORY_VERSION = 2;

export function emptyMemory(chatId) {
    return {
        version: MEMORY_VERSION, chatId, created: Date.now(), updated: Date.now(), relV: 3,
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
        events: [],         // Events tab (see events.js)
        eventLog: [],       // [{ id, eventId, name, at, turn, summary, recordKeys, publicIds, queueId, knowers }]
        flags: [],          // story flags set by events ("fired:<id>", custom)
        publicFeeds: {},    // appId -> [items] shown on every phone (public events)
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
        inventory: {},      // charId -> [{ name, n, emoji, from, at, day }] (shop orders)
        ruleLog: [],    // [{ at, turn, from, to:[ids], channels, summary, recordKeys }]
    };
}

export function fileNameFor(chatId) {
    const base = String(chatId || 'nochat').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_+/g, '_').slice(0, 80);
    return `phonesim-${base}-${hash32(chatId)}.json`;
}

function toBase64(str) {
    const bytes = new TextEncoder().encode(str); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

export async function loadMemoryFile(name) {
    try {
        const r = await fetch(`/user/files/${encodeURIComponent(name)}?t=${Date.now()}`, { cache: 'no-store', headers: ctx().getRequestHeaders() });
        if (!r.ok) return null;
        const j = await r.json();
        return j && typeof j === 'object' ? j : null;
    } catch (e) { return null; }
}

export async function saveMemoryFile(name, mem) {
    mem.updated = Date.now();
    const r = await fetch('/api/files/upload', {
        method: 'POST', headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ name, data: toBase64(JSON.stringify(mem)) }),
    });
    if (!r.ok) throw new Error('Saving phone memory failed: ' + r.status + ' ' + (await r.text().catch(() => '')));
}

/** Memory for the active chat. Handles renamed/branched chats by forking the file the metadata points to. */
export class PhoneMemory {
    constructor() { this.mem = null; this.chatId = null; this.file = null; this._t = null; this._saving = null; this.listeners = new Set(); this.sharedFeeds = new Set(['news', 'forum']); }

    async open() {
        const c = ctx();
        const chatId = c.getCurrentChatId ? c.getCurrentChatId() : c.chatId;
        this.flush();
        this.chatId = chatId || null;
        if (!chatId) { this.mem = null; this.file = null; return null; }
        const meta = c.chatMetadata || {};
        const pointer = meta.phonesim || {};
        const file = fileNameFor(chatId);
        let mem = await loadMemoryFile(file);
        if (!mem && pointer.file && pointer.file !== file) { // branch or rename: start from the parent's memory
            const parent = await loadMemoryFile(pointer.file);
            if (parent) { mem = parent; mem.forkedFrom = pointer.file; mem.chatId = chatId; }
        }
        if (!mem) mem = emptyMemory(chatId);
        const relV0 = (mem && mem.relV) || 0;
        mem = Object.assign(emptyMemory(chatId), mem);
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
        if (relV0 < 2) { for (const c of Object.values(mem.cast || {})) for (const [o, t] of Object.entries(c.rel || {})) if (REL_REVERSE[t]) c.rel[o] = REL_REVERSE[t]; mem.relV = 2; }
        // v4.36: c.rel[other] means "what other is TO c" (c's own view: the People in c's life list). Flip the one-way types back.
        if ((mem.relV || 0) < 3) { for (const c of Object.values(mem.cast || {})) { for (const [o, t] of Object.entries(c.rel || {})) if (REL_REVERSE[t]) c.rel[o] = REL_REVERSE[t]; for (const v of Object.values(c.netRel || {})) if (v && REL_REVERSE[v.type]) v.type = REL_REVERSE[v.type]; } mem.relV = 3; }
        mem.clock = Object.assign({ day: null, time: null, date: null, updated: null }, mem.clock || {});
        Object.values(mem.cast || {}).forEach(normalizeProfile);
        mem.rules = (mem.rules || []).map(r => newRule(r));
        mem.version = MEMORY_VERSION;
        this.mem = mem; this.file = file;
        // network group chats follow both sides: group members tick the network, network ticks fill the group
        mem.groups = mem.groups || [];
        for (const n of mem.networks || []) { this.netGroups(n); if (!n.noGroup && n.groups.length) this.networkToGroup(n.id); }
        if (pointer.file !== file) { try { c.updateChatMetadata({ phonesim: { file } }, false); c.saveMetadataDebounced(); } catch (e) { /* older ST */ } }
        if (mem.forkedFrom) this.save();
        return mem;
    }

    save(now) {
        if (!this.mem || !this.file) return;
        clearTimeout(this._t);
        const run = () => { const m = this.mem, f = this.file; this._saving = saveMemoryFile(f, m).catch(e => { console.error('[Phone Sim]', e); toastr.error(String(e.message || e), 'Phone Sim'); }); };
        if (now) run(); else this._t = setTimeout(run, 800);
        this.listeners.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
    }
    flush() { if (this._t) { clearTimeout(this._t); this._t = null; if (this.mem && this.file) saveMemoryFile(this.file, this.mem).catch(() => {}); } }
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

    /* ---------- cast ---------- */
    /** Find the cast id for a name, handle, alias, nickname or id (case, spaces and punctuation ignored). '' if nobody matches. */
    resolveId(raw) {
        const cast = (this.mem && this.mem.cast) || {}; const n = slug(raw); if (!n) return '';
        if (cast[n]) return n;
        const merged = (this.mem.mergedIds || {})[n]; if (merged && cast[merged]) return merged;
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
        for (const [k, v] of Object.entries(D)) { if (['id', 'rel', 'nick', 'num', 'aliases', 'networks', 'pending', 'firstSeen', 'source'].includes(k)) continue; if ((K[k] == null || K[k] === '') && v != null && v !== '') K[k] = v; }
        K.aliases = [...new Set([...(K.aliases || []), D.name, D.handle, drop, ...(D.aliases || [])].filter(x => x && slug(x) !== keep))].slice(0, 16);
        for (const f of ['rel', 'nick', 'num']) K[f] = Object.assign({}, D[f] || {}, K[f] || {});
        K.networks = Object.assign({}, D.networks || {}, K.networks || {});
        delete K.rel[keep]; delete K.nick[keep]; if (K.num) delete K.num[keep];
        for (const c of Object.values(m.cast)) for (const f of ['rel', 'nick', 'num']) if (c[f] && Object.prototype.hasOwnProperty.call(c[f], drop)) { if (!Object.prototype.hasOwnProperty.call(c[f], keep)) c[f][keep] = c[f][drop]; delete c[f][drop]; }
        const P = m.phones || {}; if (P[drop]) { const pk = this.phone(keep), pd = P[drop];
            for (const [app, items] of Object.entries(pd.feeds || {})) pk.feeds[app] = [...(pk.feeds[app] || []), ...(items || [])];
            pk.apps = [...(pk.apps || []), ...(pd.apps || []).filter(a => !(pk.apps || []).some(b => b.id === a.id))];
            pk.appState = Object.assign({}, pd.appState || {}, pk.appState || {}); delete P[drop]; }
        if (m.minds && m.minds[drop]) { m.minds[keep] = m.minds[keep] || m.minds[drop]; delete m.minds[drop]; }
        if (m.scene && m.scene.pins) m.scene.pins = [...new Set(m.scene.pins.map(x => x === drop ? keep : x))];
        (m.groups || []).forEach(g => { g.members = [...new Set((g.members || []).map(x => x === drop ? keep : x))]; });
        if (m.hiddenChats && m.hiddenChats[drop]) { m.hiddenChats[keep] = Object.assign({}, m.hiddenChats[drop], m.hiddenChats[keep] || {}); delete m.hiddenChats[drop]; }
        (m.mergedIds = m.mergedIds || {})[drop] = keep;
        for (const [k, v] of Object.entries(m.mergedIds)) if (v === drop) m.mergedIds[k] = keep;
        delete m.cast[drop];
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
        const PROSE = new Set(['text', 'desc', 'bio', 'texting', 'look', 'summary', 'title', 'body', 'content', 'prompt', 'name', 'handle', 'label', 'msg', 'caption', 'brief', 'why', 'note', 'notes', 'html', 'css', 'js', 'raw', 'aliases', 'places', 'area', 'role', 'work']);
        const swapKey = k => { if (k === oldId) return id; if (k.includes('+')) { const pre = k.match(/^[A-Z]:/) ? k.slice(0, 2) : ''; const parts = k.slice(pre.length).split('+'); if (parts.includes(oldId)) return pre + parts.map(x => x === oldId ? id : x).sort().join('+'); } return k; };
        const walk = (o, depth) => {
            if (!o || typeof o !== 'object' || depth > 12) return o;
            if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { if (o[i] === oldId) o[i] = id; else walk(o[i], depth + 1); } return o; }
            for (const k of Object.keys(o)) {
                const v = o[k]; const nk = PROSE.has(k) ? k : swapKey(k);
                if (typeof v === 'string') { if (!PROSE.has(k) && v === oldId) o[k] = id; else if (!PROSE.has(k) && /^[A-Z]:[^ ]*\+/.test(v)) o[k] = swapKey(v); }
                else walk(v, depth + 1);
                if (nk !== k) { if (!(nk in o)) o[nk] = o[k]; delete o[k]; }
            }
            return o;
        };
        const c = m.cast[oldId]; delete m.cast[oldId];
        for (const [k, v] of Object.entries(m)) if (k !== 'cast' && k !== 'renamedIds' && k !== 'mergedIds') walk(v, 0);
        walk(m.cast, 0); // other people's rel/nick/num/feel/knows keyed by this id
        c.id = id; m.cast[id] = c; walk(c, 0);
        c.aliases = (c.aliases || []).filter(a => slug(a) !== oldId);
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
        if (existed && (isSecretName(cur, p.name) || isSecretName(cur, p.handle) || (Array.isArray(p.aliases) && p.aliases.some(a => isSecretName(cur, a))))) { p = Object.assign({}, p); if (isSecretName(cur, p.name)) delete p.name; if (isSecretName(cur, p.handle)) delete p.handle; if (Array.isArray(p.aliases)) p.aliases = p.aliases.filter(a => !isSecretName(cur, a)); }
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
        if (p.kind && ['character', 'npc', 'entity'].includes(p.kind) && !(userOwned && cur.kind)) cur.kind = p.kind;
        if (p.networks && typeof p.networks === 'object') { // AI may give ["net-id"] or { "net-id": { role } }
            const add = Array.isArray(p.networks) ? Object.fromEntries(p.networks.map(n => typeof n === 'string' ? [slug(n), {}] : [slug(n.id || n.name), { role: n.role || '' }]).filter(x => x[0])) : p.networks;
            cur.networks = Object.assign({}, add, cur.networks || {});
        }
        if (p.hasPhone != null && !(userOwned && cur.hasPhone != null)) cur.hasPhone = !!p.hasPhone;
        if (cur.hasPhone == null) cur.hasPhone = cur.kind !== 'entity';
        normalizeProfile(cur);
        this.mem.cast[id] = cur;
        return cur;
    }
    setRelationship(r) {
        if (!r || !r.a || !r.b) return;
        // never creates people as a side effect: both must already be in the cast
        const ia = this.resolveId(r.a), ib = this.resolveId(r.b); if (!ia || !ib || ia === ib) return;
        const a = this.mem.cast[ia], b = this.mem.cast[ib]; a.rel = a.rel || {}; b.rel = b.rel || {}; a.nick = a.nick || {}; b.nick = b.nick || {};
        if (r.type) { if (!b.rel[a.id] || !b.locked) b.rel[a.id] = r.type; if (!a.rel[b.id] || !a.locked) a.rel[b.id] = r.typeBA || REL_REVERSE[r.type] || r.type; } // r.type = what A is to B, stored on B's side
        if (r.nickAforB && (!a.nick[b.id] || !a.locked)) a.nick[b.id] = r.nickAforB;
        if (r.nickBforA && (!b.nick[a.id] || !b.locked)) b.nick[a.id] = r.nickBforA;
        if (r.number != null) { a.num = a.num || {}; b.num = b.num || {}; if (!a.locked || a.num[b.id] == null) a.num[b.id] = !!r.number; if (!b.locked || b.num[a.id] == null) b.num[a.id] = !!r.number; }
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
        const ids = cast.filter(c => c.hasPhone !== false && kindOf(c) !== 'entity').map(c => c.id);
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
        if (!this.mem || !n) return null; const id = slug(n.id || n.name); if (!id) return null;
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
        if (mode === 'history' || mode === 'all') {
            for (const [k, r] of Object.entries(this.mem.blocks)) {
                const involved = r.pov === id || String(r.ckey || '').split(/[:+]/).includes(id);
                if (!involved) continue;
                if (r.kind === 'user' || r.kind === 'action') delete this.mem.blocks[k];
                else r.cleared = true; // narrator-made phone screens: hidden from the phones, the story message stays
            }
        }
        if (mode === 'apps' || mode === 'all') this.mem.phones[id] = { apps: [], feeds: {}, appState: {} };
        if (mode === 'all') { delete this.mem.minds[id]; this.mem.queue = this.mem.queue.filter(q => !(q.status === 'new' && q.by === id)); }
    }
    deleteChar(id, block) {
        if (!this.mem || !id) return;
        delete this.mem.cast[id]; delete this.mem.phones[id]; delete this.mem.minds[id];
        Object.values(this.mem.cast).forEach(c => { if (c.rel) delete c.rel[id]; if (c.nick) delete c.nick[id]; if (c.num) delete c.num[id]; });
        this.mem.scene.pins = this.mem.scene.pins.filter(x => x !== id);
        if (block && !this.mem.blocked.includes(id)) this.mem.blocked.push(id);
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
    }
    phone(id) {
        id = slug(id); const p = this.mem.phones[id] || (this.mem.phones[id] = { apps: [], feeds: {}, appState: {} });
        p.apps = p.apps || []; p.feeds = p.feeds || {}; p.appState = p.appState || {}; return p;
    }
    /** NPCs and people without a phone profile: no app content on their own phone (they can still text). */
    noPhoneContent(id) { const c = this.mem && this.mem.cast && this.mem.cast[id]; return !!(c && (c.kind === 'npc' || c.kind === 'entity' || c.hasPhone === false)); }
    addFeed(owner, appId, items) {
        if (!owner || !appId || !items) return;
        let k = slug(appId) || 'notes'; if (k === 'guild') k = 'jobs';
        if (this.sharedFeeds.has(k)) return this.addPublic(k, items);
        if (this.noPhoneContent(owner)) return; // v4.31: NPCs and people without a phone profile get no app content of their own
        const f = this.phone(owner).feeds;
        f[k] = [...(f[k] || []), ...(Array.isArray(items) ? items : [items]).map(liftPhoto)].slice(-40);
    }
    /** v4.27: News and the forum are one shared feed for everyone (same world, same headlines). Dedupes by title. */
    addPublic(appId, items, extra) {
        if (!this.mem) return []; const k = slug(appId); const pf = this.mem.publicFeeds || (this.mem.publicFeeds = {});
        const list = pf[k] || (pf[k] = []); const seen = new Set(list.map(feedKey).filter(Boolean)); const added = [];
        (Array.isArray(items) ? items : [items]).filter(Boolean).map(liftPhoto).forEach(it => {
            const key = feedKey(it); if (key && seen.has(key)) return; if (key) seen.add(key);
            const o = typeof it === 'object' && !Array.isArray(it) ? Object.assign({}, it, extra || {}) : it; list.push(o); added.push(o);
        });
        pf[k] = list.slice(-(k === 'forum' ? 120 : 60)); return added;
    }
    /** Move items that older versions kept on each phone into the shared feed (once per app). */
    shareFeeds(ids) {
        if (!this.mem) return false; let moved = false; ids = [...new Set((ids || []).map(slug).filter(Boolean))];
        this.sharedFeeds = new Set(ids); const done = this.mem.sharedFeedsDone || (this.mem.sharedFeedsDone = []);
        for (const k of ids) {
            if (done.includes(k)) continue; done.push(k); moved = true;
            for (const ph of Object.values(this.mem.phones || {})) { const f = ph && ph.feeds; if (f && Array.isArray(f[k]) && f[k].length) { this.addPublic(k, f[k]); delete f[k]; } }
        }
        return moved;
    }
    addNotes(notes) { (notes || []).map(String).filter(Boolean).forEach(n => { if (!this.mem.notes.includes(n)) this.mem.notes.push(n); }); this.mem.notes = this.mem.notes.slice(-40); }

    /* ---------- Story Queue ---------- */
    /** Add something that happened on a phone and matters to the story. Checked by default. */
    queue(item) {
        if (!this.mem || !item || !item.text) return null;
        const it = makeQueueItem(item);
        this.mem.queue.push(it);
        // keep delivered history short, never drop undelivered items
        const sent = this.mem.queue.filter(q => q.status !== 'new');
        if (sent.length > 60) { const drop = new Set(sent.slice(0, sent.length - 60).map(q => q.id)); this.mem.queue = this.mem.queue.filter(q => !drop.has(q.id)); }
        (it.knowers || []).forEach(k => { if (k !== 'public' && k !== 'narrator') this.learn(k, it.text, it.id); });
        return it;
    }
    /** Only the user changes checked state; it then stays that way until they change it again. */
    setChecked(id, checked) { const q = this.mem && this.mem.queue.find(x => x.id === id); if (q) { q.checked = !!checked; q.userSet = true; } return q; }
    pending() { return this.mem ? this.mem.queue.filter(q => q.status === 'new' || q.status === 'retract') : []; }
    markSent(ids, forKey) { const set = new Set(ids); (this.mem ? this.mem.queue : []).forEach(q => { if (set.has(q.id)) { q.status = q.status === 'retract' ? 'retracted' : 'sent'; q.sentAt = Date.now(); q.sentFor = forKey || null; } }); }
    resend(id) { const q = this.mem && this.mem.queue.find(x => x.id === id); if (q) { q.status = 'new'; q.checked = true; q.userSet = true; } return q; }
    retract(id) { const q = this.mem && this.mem.queue.find(x => x.id === id); if (q) { q.status = q.status === 'sent' ? 'retract' : 'retracted'; } return q; }
    removeQueued(id) { if (this.mem) this.mem.queue = this.mem.queue.filter(q => q.id !== id); }
    /** legacy name used by older code paths */
    addPending(text) { return this.queue({ text, kind: 'legacy' }); }

    /* ---------- per-character knowledge ---------- */
    learn(charId, text, from) {
        if (!this.mem || !charId || !text) return;
        const m = this.mem.minds[charId] || (this.mem.minds[charId] = { facts: [] });
        if (m.facts.some(f => f.from && f.from === from)) return;
        m.facts.push({ text: String(text).slice(0, 400), at: Date.now(), from: from || null });
        m.facts = m.facts.slice(-40);
    }
}

export function makeQueueItem(o) {
    return {
        id: o.id || 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        kind: o.kind || 'note', text: String(o.text || '').trim(), detail: o.detail || '',
        chars: [...new Set((o.chars || []).filter(Boolean))], knowers: o.knowers ? [...new Set(o.knowers.filter(Boolean))] : null,
        at: o.at || Date.now(), checked: o.checked !== false, userSet: false, status: 'new', sentAt: null, sentFor: null, by: o.by || null,
    };
}
