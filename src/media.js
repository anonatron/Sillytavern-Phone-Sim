// Media library: finds every picture SillyTavern already has, matches each one to a character by name and folder,
// and describes it (kind, description, tags, who may share it) so the phone AI can pick the right photo for a moment.
//
// Sources (in priority order): PhoneSim folders, every other folder in user/images/, character card avatars,
// persona avatars, Doom's Enhancement Suite portraits, expression sprites of matched cards.
// Nothing on disk is moved or renamed by a scan. Your corrections are kept per chat in user/files/phonesim-pictures-<chat id>.json
// (library pictures in phonesim-pictures-library.json); the pre-4.26 phonesim-media.json is only read once, to carry them over.

import { LIB_FOLDER, INBOX_FOLDER, CHAT_PREFIX, chatFolder, isNewFolder, tagOwner, splitKey, readJson, writeJson, indexFile, LIB_INDEX } from './vault.js';
const ctx = () => SillyTavern.getContext();
const EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
export const MEDIA_FILE = 'phonesim-media.json';
export const MEDIA_KINDS = [
    ['profile', 'Profile photo'], ['wallpaper', 'Wallpaper'], ['photo', 'Photo'], ['selfie', 'Selfie'], ['post', 'Social post'],
    ['news', 'News / event picture'], ['meme', 'Meme'], ['reaction', 'Reaction GIF / emoji / sticker'], ['scene', 'Scene / place'], ['overlay', 'Screen overlay'], ['expression', 'Expression sprite'], ['ignore', 'Not for the phone'],
];
export const SHARE_LEVELS = [['private', 'Private (camera roll only)'], ['friends', 'Friends (DMs, close group chats)'], ['public', 'Public (posts, anyone)']];
// kinds the phone AI may put into texts / posts / news
export const SHAREABLE = new Set(['photo', 'selfie', 'post', 'news', 'meme', 'reaction', 'scene']);
// Naming schema: TYPE__[event-][situation-]character-short_description.ext   e.g. SOCIAL__night-rooftop-alex-happy_dance.gif
// (any order of event / situation words before the character works; the character is found by name, nickname or id)
export const SCHEMA_TYPES = Object.assign(Object.create(null), { social: 'photo', photo: 'photo', pic: 'photo', selfie: 'selfie', post: 'post', meme: 'meme', gif: 'reaction', emoji: 'reaction', sticker: 'reaction', reaction: 'reaction', scene: 'scene', place: 'scene', news: 'news', profile: 'profile', avatar: 'profile', pfp: 'profile', wallpaper: 'wallpaper', overlay: 'overlay' });
const CHAT_ONLY_ITEM_KEYS = ['released', 'holders'];
export const KIND_TYPE = { photo: 'SOCIAL', selfie: 'SELFIE', post: 'POST', meme: 'MEME', reaction: 'GIF', scene: 'SCENE', news: 'NEWS', profile: 'PROFILE', wallpaper: 'WALLPAPER', overlay: 'OVERLAY', expression: 'GIF' };
const wordsOf = v => (Array.isArray(v) ? v.join(' ') : String(v || '')).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** The schema file name (no extension) for a picture's fields. */
export function schemaName({ kind = 'photo', eventId = '', situation = [], owner = '', desc = '' } = {}) {
    const type = KIND_TYPE[kind] || 'SOCIAL';
    const parts = [...wordsOf(eventId).length ? [wordsOf(eventId).join('')] : [], ...wordsOf(situation), owner && owner !== 'shared' ? String(owner).toLowerCase() : ''].filter(Boolean);
    const d = wordsOf(desc).slice(0, 4).join('_');
    return `${type}__${[...parts, d].filter(Boolean).join('-')}`.slice(0, 120);
}
/** Find the character as a run of tokens; returns { id, start, len, hidden }. */
function findNameAt(toks, index) {
    let best = null;
    for (const c of index) {
        const hiddenSet = c.hiddenSet || new Set();
        for (const p of c.phrases) {
            for (let i = 0; i + p.length <= toks.length; i++) {
                let ok = true; for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) { ok = false; break; }
                if (ok && (!best || p.join('').length > best.score)) best = { id: c.id, start: i, len: p.length, score: p.join('').length, hidden: hiddenSet.has(p.join(' ')) };
            }
        }
    }
    return best;
}
/** Read a schema file name. Returns null when it does not start with a known TYPE__. */
export function parseSchema(file, index, eventIds = []) {
    const stem = String(file || '').replace(EXT_RE, '');
    const m = /^([A-Za-z]+)__(.+)$/.exec(stem); if (!m) return null;
    const type = m[1].toLowerCase(); const kind = SCHEMA_TYPES[type]; if (!kind) return null;
    const rest = m[2];
    if (type === 'profile' && /^(avatar|wallpaper)/i.test(rest)) return null; // PhoneSim profile__avatar / profile__wallpaper-day
    if (rest.includes('__') && ['photo', 'post', 'news', 'meme', 'overlay'].includes(type)) return null; // legacy conditional photo__cond__id
    const toks = rest.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const at = findNameAt(toks, index);
    const before = at ? toks.slice(0, at.start) : [], after = at ? toks.slice(at.start + at.len) : toks;
    const evs = new Set((eventIds || []).map(e => String(e).toLowerCase().replace(/[^a-z0-9]/g, '')));
    let eventId = ''; const situation = [];
    before.forEach(t => { if (!eventId && evs.has(t)) eventId = t; else situation.push(t); });
    const safeId = at && at.hidden ? slugify([...before, at.id, ...after].join('-')) : slugify(rest);
    return { kind, owner: at ? at.id : '', eventId, situation, desc: after, id: safeId, schema: true };
}

/** "AlexRooftop_night-02.png" -> ['alex','rooftop','night','02'] */
export function tokens(s) {
    return String(s || '').replace(EXT_RE, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
export const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const NOISE = new Set(['img', 'image', 'images', 'pic', 'pics', 'photo', 'photos', 'final', 'copy', 'edit', 'edited', 'new', 'old', 'dsc', 'dcim', 'screenshot', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'phonesim', 'shared', 'the', 'and', 'of', 'a', 'an', 'in', 'on', 'at', 'with', 'v', 'ver', 'version', 'upscaled', 'thumb']);
const ROLES = [
    ['wallpaper', /^(wallpapers?|backgrounds?|bgs?|lockscreen|homescreen|backdrop)$/],
    ['profile', /^(avatars?|pfps?|profile|profiles|portraits?|icons?|headshots?|contact)$/],
    ['meme', /^(memes?|reactions?|stickers?|gifs?)$/],
    ['overlay', /^(overlays?|fx|effects?|filters?)$/],
    ['news', /^(news|headlines?|articles?|press|cctv|evidence|breaking|report)$/],
    ['post', /^(social|posts?|insta|instagram|feed|twitter|tiktok|story)$/],
    ['selfie', /^(selfies?|mirror)$/],
    ['photo', /^(photos?|pics?|gallery|camera|roll|snaps?)$/],
];
const PRIVATE_RE = /^(private|nsfw|secret|lewd|spicy|nude|hidden|personal)$/;
const KIND_WORD = { reaction: 'reaction', scene: 'scene', profile: 'profile photo', wallpaper: 'wallpaper', selfie: 'selfie', post: 'social post', news: 'news picture', meme: 'meme', overlay: 'overlay', expression: 'expression' };
const SRC_ORDER = { phonesim: 0, folder: 1, card: 2, persona: 3, des: 4, sprite: 5 };

function roleOf(toks) { for (const [k, re] of ROLES) if (toks.some(t => re.test(t))) return k; return ''; }
const defaultShare = (kind, toks) => toks.some(t => PRIVATE_RE.test(t)) ? 'private' : (!kind || ['photo', 'selfie', 'expression'].includes(kind) ? 'friends' : 'public');

/** Name phrases for each character: full name, first/last name, handle, aliases, how others saved them. */
export function nameIndex(cast) {
    const out = [];
    for (const c of cast || []) {
        if (!c || !c.id) continue;
        const ph = new Set(); const hiddenSet = new Set();
        const add = (v, isHidden = false) => { const t = tokens(v); if (t.length && t.join('').length > 2) { const s = t.join(' '); ph.add(s); if (isHidden) hiddenSet.add(s); } };
        add(c.name); add(String(c.handle || '').replace(/^@/, '')); add(c.id);
        (c.aliases || []).forEach(v => add(v)); (c.nicks || []).forEach(v => add(v)); (c.hidden || []).forEach(v => add(v, true)); // secret names: matched, never shown
        const parts = tokens(c.name); if (parts.length > 1) { if (parts[0].length > 2) ph.add(parts[0]); if (parts[parts.length - 1].length > 3) ph.add(parts[parts.length - 1]); }
        out.push({ id: c.id, name: c.name || c.id, phrases: [...ph].map(p => p.split(' ')), hiddenSet });
    }
    return out;
}
/** Best character for a token list: longest phrase found as a run. Returns { id, score, alt } */
export function matchName(toks, index) {
    let best = null, alt = null;
    for (const c of index) {
        let sc = 0;
        for (const p of c.phrases) {
            for (let i = 0; i + p.length <= toks.length; i++) { let ok = true; for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) { ok = false; break; } if (ok) { sc = Math.max(sc, p.join('').length); break; } }
        }
        if (!sc) continue;
        if (!best || sc > best.score) { alt = best; best = { id: c.id, score: sc, phrase: c.phrases }; } else if (sc === best.score) alt = { id: c.id, score: sc };
    }
    if (!best) return null;
    return { id: best.id, score: best.score, alt: alt && alt.score === best.score ? alt.id : null };
}

/** Parse "PhoneSim_<owner>" / "PhoneSim_<chatKey>_<owner>" -> { owner, chatKey } */
function phoneSimFolder(f, chatKey, castIds) {
    let rest = f.replace(/^PhoneSim_/, ''); let role = 'saved';
    if (/_events$/i.test(rest)) { rest = rest.replace(/_events$/i, ''); role = 'event'; } // PhoneSim_<owner>_events: photos waiting for their event / rule
    if (chatKey && rest.startsWith(chatKey + '_')) return { owner: rest.slice(chatKey.length + 1), scope: 'chat', role };
    if (castIds.has(rest) || rest === 'shared' || !rest.includes('_')) return { owner: rest, scope: 'story', role };
    return null; // another chat's folder
}
/** Kind / id / event from PhoneSim "__" levels. */
function phoneSimLevels(file) {
    const lv = file.replace(EXT_RE, '').toLowerCase().split('__');
    const head = lv[0];
    if (head === 'profile') return { kind: lv.some(x => /wallpaper/.test(x)) ? 'wallpaper' : 'profile', tags: lv.slice(1).filter(x => x !== 'avatar'), night: lv.some(x => /night/.test(x)) };
    if (head === 'photo' || head === 'post' || head === 'news' || head === 'meme' || head === 'overlay') return { kind: head, id: lv[lv.length - 1], tags: tokens(lv[lv.length - 1]), cond: lv.slice(1, -1) };
    if (head === 'event') return { kind: 'news', id: lv[lv.length - 1], eventId: lv[1] || '', tags: tokens(lv[lv.length - 1]) };
    if (head === 'ui') return { kind: 'ignore', tags: [] };
    return { kind: '', tags: tokens(file) };
}

export class MediaLibrary {
    constructor() {
        this.items = []; this.byId = new Map(); this.byKey = new Map();
        this.store = { v: 2, items: {}, tidied: {}, files: {}, redirects: {}, dismissed: {}, registry: {} }; this.storeLoaded = false; this.loadedFor = null;
        this.suggestions = []; this.scannedAt = 0; this.scannedFor = null; this.loading = null; this.loadingFor = null; this._scanGen = 0; this._loadPromise = null; this._loadFor = null; this._loadGen = 0; this._saveChain = Promise.resolve(); this._legacyLibChatState = {}; this.onChange = null; this.chatKey = ''; this.chatId = ''; this.legacyKey = '';
    }
    /** Read this chat's picture index and the library's (first time in a chat: carry over the old global corrections). */
    async loadStore() {
        const id = this.chatId || '';
        if (this.storeLoaded && this.loadedFor === id) return this.store;
        if (this._loadPromise && this._loadFor === id) return this._loadPromise;
        const gen = ++this._loadGen; const legacyKey = this.legacyKey;
        this._loadFor = id;
        const p = (async () => {
            await this._saveChain.catch(() => {});
            if (gen !== this._loadGen || (this.chatId || '') !== id) return null;
            const lib = (await readJson(LIB_INDEX)) || {};
            let chat = id ? await readJson(indexFile(id)) : null; let seeded = false;
            if (id && !chat) {
                const old = (await readJson(MEDIA_FILE)) || {};
                const dis = old.dismissed && (old.dismissed[legacyKey] || old.dismissed[id]);
                chat = { v: 2, items: Object.assign({}, old.items || {}), tidied: Object.assign({}, old.tidied || {}), dismissed: dis ? { [id]: dis } : {} }; seeded = !!(Object.keys(chat.items).length || dis);
            }
            chat = chat || {};
            const mergedItems = {}, legacyLib = {};
            for (const [k, v] of Object.entries(lib.items || {})) {
                const clean = Object.assign({}, v), leg = {};
                // Preserve pre-upgrade shared release/holder keys as defaults without leaking new per-chat writes.
                for (const ck of CHAT_ONLY_ITEM_KEYS) {
                    if (Object.prototype.hasOwnProperty.call(clean, ck)) leg[ck] = JSON.parse(JSON.stringify(clean[ck]));
                }
                if (Object.keys(leg).length) legacyLib[k] = leg;
                mergedItems[k] = clean;
            }
            for (const [k, v] of Object.entries(chat.items || {})) {
                const prev = mergedItems[k] || {};
                const merged = Object.assign({}, prev, v);
                if (Array.isArray(prev.notIn) || Array.isArray(v && v.notIn)) {
                    merged.notIn = [...new Set([...(Array.isArray(prev.notIn) ? prev.notIn : []), ...(Array.isArray(v && v.notIn) ? v.notIn : [])])];
                }
                mergedItems[k] = merged;
            }
            const next = {
                v: 2, items: mergedItems, files: Object.assign({}, lib.files || {}, chat.files || {}),
                tidied: Object.assign({}, chat.tidied || {}), dismissed: chat.dismissed || {}, redirects: Object.assign({}, lib.redirects || {}, chat.redirects || {}),
                registry: lib.registry || {}, log: chat.log || [],
            };
            if (gen === this._loadGen && (this.chatId || '') === id) {
                this._legacyLibChatState = legacyLib;
                this.store = next; this.storeLoaded = true; this.loadedFor = id;
                if (seeded) await this.saveStore();
            }
            return next;
        })();
        this._loadPromise = p;
        try { return await p; } finally { if (this._loadPromise === p) { this._loadPromise = null; this._loadFor = null; } }
    }
    /** Write both indexes: library entries to the library file (without per-chat release/holder state), everything else to this chat's file. */
    saveStore() {
        if (!this.storeLoaded || this.loadedFor == null) return this._saveChain;
        const st = JSON.parse(JSON.stringify(this.store || {}));
        const legacy = JSON.parse(JSON.stringify(this._legacyLibChatState || {}));
        const chatId = this.loadedFor;
        const inLib = k => { const f = (splitKey(k) || {}).folder; return f === LIB_FOLDER || f === INBOX_FOLDER; };
        const part = (obj, lib, by = k => k) => Object.fromEntries(Object.entries(obj || {}).filter(([k, v]) => inLib(by(k, v)) === lib));
        const libItems = {}, chatItems = {};
        for (const [k, v] of Object.entries(st.items || {})) {
            if (!inLib(k)) { chatItems[k] = v; continue; }
            const lv = Object.assign({}, v), cv = {};
            for (const ck of CHAT_ONLY_ITEM_KEYS) if (Object.prototype.hasOwnProperty.call(lv, ck)) { cv[ck] = lv[ck]; delete lv[ck]; }
            if (Object.prototype.hasOwnProperty.call(legacy, k)) Object.assign(lv, legacy[k]);
            if (Object.keys(lv).length) libItems[k] = lv;
            if (chatId && Object.keys(cv).length) chatItems[k] = cv;
        }
        const libObj = { v: 2, items: libItems, files: part(st.files, true), redirects: part(st.redirects, true, (k, v) => v), registry: st.registry || {} };
        const chatObj = chatId ? { v: 2, chat: chatId, items: chatItems, files: part(st.files, false), redirects: part(st.redirects, false, (k, v) => v), tidied: st.tidied || {}, dismissed: st.dismissed || {}, log: (st.log || []).slice(-50) } : null;
        this._saveChain = this._saveChain.catch(() => {}).then(async () => {
            await writeJson(LIB_INDEX, libObj);
            if (chatObj) await writeJson(indexFile(chatId), chatObj);
        });
        return this._saveChain;
    }
    /** Where a key's file is, for the closed circuit: 'chat' (this chat), 'library', 'inbox', 'other' (another chat), 'legacy', 'outside'. */
    circuitOf(k) {
        const p = splitKey(k); if (!p) return 'outside';
        if (p.folder === LIB_FOLDER) return 'library';
        if (p.folder === INBOX_FOLDER) return 'inbox';
        if (p.folder.startsWith(CHAT_PREFIX)) return this.chatId && p.folder === chatFolder(this.chatId) ? 'chat' : 'other';
        return /^PhoneSim_/.test(p.folder) ? 'legacy' : 'outside';
    }
    /** Names dismissed from "New characters found" in this chat. */
    dismissedNames() { const d = (this.store.dismissed || {})[this.chatKey || '_']; return Array.isArray(d) ? d : []; }
    filterSuggestions() { const off = new Set(this.dismissedNames().map(n => n.toLowerCase())); this.suggestions = (this.allSuggestions || this.suggestions || []).filter(x => !off.has(String(x.name).toLowerCase())); }
    async dismissSuggestions(names, restore = false) {
        const id = this.chatId || '';
        await this.loadStore();
        if (!this.storeLoaded || this.loadedFor !== id || (this.chatId || '') !== id) return;
        const k = this.chatKey || '_'; const d = this.store.dismissed || (this.store.dismissed = {});
        const set = new Set(restore ? [] : this.dismissedNames()); (names || []).forEach(n => n && set.add(String(n)));
        if (set.size) d[k] = [...set]; else delete d[k];
        await this.saveStore(); this.filterSuggestions();
    }
    /** Change what the library thinks about one picture (owner, kind, desc, tags, share, eventId, chat, hidden). */
    async setOverride(key, patch) {
        const id = this.chatId || '';
        await this.loadStore();
        if (!this.storeLoaded || this.loadedFor !== id || (this.chatId || '') !== id) return;
        const cur = this.store.items[key] || {};
        this.store.items[key] = Object.assign(cur, patch, { at: Date.now() });
        await this.saveStore();
        this.rebuild();
    }

    /**
     * Scan everything. cast: [{ id, name, handle, aliases, nicks }]. Returns the item list.
     * Re-entrant calls share one scan.
     */
    async scan(cast, { chatKey = '', chatId = '', legacyKey = '' } = {}) {
        if (this.loading && this.loadingFor === chatId) return this.loading;
        const gen = ++this._scanGen;
        this.chatKey = chatKey; this.chatId = chatId; this.legacyKey = legacyKey;
        if (this.scannedFor !== (chatId || '')) this.scannedFor = null;
        this.loadingFor = chatId;
        const job = (async () => {
            try {
                await this.loadStore();
                if (gen !== this._scanGen) return this.items;
                const c = ctx(); const h = c.getRequestHeaders();
                const raw = [];
                const castIds = new Set((cast || []).map(x => x.id));
                // 1-2. folders in user/images (prioritize PhoneSim folders before the 120-folder cap)
                let folders = [];
                try { const r = await fetch('/api/images/folders', { method: 'POST', headers: h, body: '{}' }); folders = r.ok ? (await r.json()).map(String) : []; } catch (e) { /* ignore */ }
                folders = folders.filter(f => !f.startsWith(CHAT_PREFIX) || (chatId && f === chatFolder(chatId)))
                    .sort((a, b) => (/^PhoneSim_/.test(b) ? 1 : 0) - (/^PhoneSim_/.test(a) ? 1 : 0));
                await Promise.all(folders.slice(0, 120).map(async f => {
                    let files = [];
                    try { const x = await fetch('/api/images/list', { method: 'POST', headers: h, body: JSON.stringify({ folder: f }) }); files = x.ok ? (await x.json()).map(String) : []; } catch (e) { /* ignore */ }
                    files.filter(n => EXT_RE.test(n)).slice(0, 600).forEach(file => raw.push({ src: /^PhoneSim_/.test(f) ? 'phonesim' : 'folder', folder: f, file, url: `/user/images/${encodeURIComponent(f)}/${encodeURIComponent(file)}`, path: `user/images/${f}/${file}` }));
                }));
                // 3. character cards, 4. personas
                const cards = (c.characters || []).filter(ch => ch && ch.avatar && ch.avatar !== 'none');
                cards.forEach(ch => raw.push({ src: 'card', label: ch.name, file: ch.avatar, url: `/thumbnail?type=avatar&file=${encodeURIComponent(ch.avatar)}`, full: `/characters/${encodeURIComponent(ch.avatar)}` }));
                const personas = (c.powerUserSettings && c.powerUserSettings.personas) || {};
                Object.entries(personas).forEach(([file, name]) => raw.push({ src: 'persona', label: name, file, url: `/thumbnail?type=persona&file=${encodeURIComponent(file)}` }));
                // 5. Doom's Enhancement Suite portraits
                try {
                    const des = Object.values(c.extensionSettings || {}).find(v => v && typeof v === 'object' && v.npcAvatars && typeof v.npcAvatars === 'object');
                    if (des) Object.entries(des.npcAvatars).forEach(([name, url]) => { if (url && !/^data:/.test(url)) raw.push({ src: 'des', label: name, file: name, url }); });
                } catch (e) { /* ignore */ }
                // 6. expression sprites of cards that match a cast member
                const index = nameIndex(cast);
                await Promise.all(cards.filter(ch => matchName(tokens(ch.name), index)).slice(0, 20).map(async ch => {
                    const folder = String(ch.avatar).replace(EXT_RE, '');
                    try {
                        const r = await fetch(`/api/sprites/get?name=${encodeURIComponent(folder)}`, { headers: h });
                        const list = r.ok ? await r.json() : [];
                        (list || []).forEach(sp => raw.push({ src: 'sprite', label: ch.name, file: sp.label, url: sp.path, spriteOf: ch.name }));
                    } catch (e) { /* ignore */ }
                }));
                if (gen !== this._scanGen) return this.items;
                this.raw = raw; this.cast = cast || []; this.castIds = castIds;
                this.rebuild();
                // characters on cards / personas that are not in the cast yet
                this.suggestions = [...cards.map(ch => ({ name: ch.name, url: `/thumbnail?type=avatar&file=${encodeURIComponent(ch.avatar)}`, src: 'card' })), ...Object.entries(personas).map(([file, name]) => ({ name, url: `/thumbnail?type=persona&file=${encodeURIComponent(file)}`, src: 'persona' }))]
                    .filter(x => x.name && !matchName(tokens(x.name), index));
                this.allSuggestions = this.suggestions;
                this.filterSuggestions();
                this.scannedAt = Date.now();
                this.scannedFor = chatId || '';
            } catch (e) { console.warn('[Phone Sim] media scan', e); } finally { if (this.loading === job) { this.loading = null; this.loadingFor = null; } }
            return this.items;
        })();
        this.loading = job;
        return job;
    }

    /** Turn raw files into described items (cheap; reruns after every override change). */
    rebuild() {
        const raw = this.raw || []; const index = nameIndex(this.cast || []); const castIds = this.castIds || new Set();
        const ov = this.store.items || {}; const tidied = this.store.tidied || {};
        const items = [];
        for (const r of raw) {
            const it = { key: r.url, url: r.url, src: r.src, folder: r.folder || '', file: r.file, path: r.path || '', full: r.full || r.url, label: r.label || '' };
            let owner = '', kind = '', tags = [], id = '', eventId = '', alt = null, scope = 'story', why = '', role = 'saved';
            let situation = [];
            if (ov[it.key] && ov[it.key].redirect) continue;
            if (this.store.redirects && this.store.redirects[it.key] && r.src === 'phonesim') continue; // moved by Reorganize; the old copy is on its way out
            // v4.26 folders: the owner is the first level of the file name
            const nf = r.src === 'phonesim' && isNewFolder(r.folder) ? (() => { if (r.folder === INBOX_FOLDER) return { owner: '', ui: false, rest: r.file, scope: 'chat', role: 'saved' }; if (r.folder !== LIB_FOLDER && r.folder !== chatFolder(this.chatId)) return null; const lv = String(r.file).split('__'); return { owner: tagOwner(lv[0].toLowerCase()), ui: lv[0].toLowerCase() === '_ui', rest: lv.slice(1).join('__') || r.file, scope: r.folder === LIB_FOLDER ? 'story' : 'chat', role: 'saved' }; })() : undefined;
            if (nf === null) continue;
            const fileRest = nf ? nf.rest : r.file;
            const sch = (r.src === 'phonesim' || r.src === 'folder') ? parseSchema(fileRest, index, this.eventIds) : null;
            if (r.src === 'phonesim' && !nf && !phoneSimFolder(r.folder, this.legacyKey || this.chatKey, castIds)) continue;
            if (nf && nf.ui) { it.circuit = this.circuitOf(it.key); Object.assign(it, { owner: 'shared', kind: 'ignore', tags: [], id: 'ui-' + slugify(fileRest), scope: nf.scope, role: 'saved', desc: 'interface picture', share: 'public', status: 'matched', hidden: true, situation: [] }); items.push(it); continue; }
            if (sch) {
                const pf = r.src === 'phonesim' ? (nf || phoneSimFolder(r.folder, this.legacyKey || this.chatKey, castIds)) : null;
                kind = sch.kind; owner = (pf && pf.owner && pf.owner !== 'shared' ? pf.owner : '') || sch.owner || (pf && pf.owner) || (matchName(tokens(r.folder), index) || {}).id || '';
                if (pf) { scope = pf.scope; role = pf.role; }
                if (!owner && ['meme', 'reaction', 'scene', 'news', 'overlay', 'wallpaper'].includes(kind)) owner = 'shared';
                situation = sch.situation; tags = [...sch.situation, ...sch.desc]; eventId = sch.eventId; id = sch.id; why = 'file name (schema)';
                it.schema = true; it.descWords = sch.desc;
            } else if (r.src === 'phonesim') {
                const pf = nf || phoneSimFolder(r.folder, this.legacyKey || this.chatKey, castIds); if (!pf) continue;
                owner = pf.owner; scope = pf.scope; role = pf.role; const lv = phoneSimLevels(fileRest);
                kind = lv.kind || 'photo'; tags = lv.tags || []; id = lv.id || ''; eventId = lv.eventId || ''; why = 'PhoneSim folder';
                if (lv.night) tags.push('night');
                if (lv.cond && lv.cond.length) it.cond = lv.cond;
            } else if (r.src === 'folder') {
                const ft = tokens(r.folder), nt = tokens(r.file);
                const byFile = matchName(nt, index), byFolder = matchName(ft, index);
                const m = byFile || byFolder;
                if (m) { owner = m.id; alt = m.alt; why = byFile ? 'name in file' : 'folder name'; }
                kind = roleOf(nt) || roleOf(ft) || '';
                const nameToks = new Set(m ? index.find(x => x.id === m.id).phrases.flat() : []);
                tags = nt.filter(t => !NOISE.has(t) && !nameToks.has(t) && !/^\d+$/.test(t) && t.length > 1);
                if (!owner && ['meme', 'overlay', 'wallpaper', 'news'].includes(kind)) owner = 'shared';
                if (!kind) kind = owner ? 'photo' : '';
            } else {
                const m = matchName(tokens(r.label), index);
                if (m) { owner = m.id; why = { card: 'character card', persona: 'persona', des: 'DES portrait', sprite: 'sprite folder' }[r.src]; }
                kind = r.src === 'sprite' ? 'expression' : 'profile';
                tags = r.src === 'sprite' ? [String(r.file).toLowerCase()] : [];
            }
            const o = ov[it.key] || {};
            if (owner && this.renamed && this.renamed[owner] && !castIds.has(owner)) owner = this.renamed[owner]; // file written under an old id (v4.30.1)
            if (o.owner != null) { owner = o.owner; why = 'set by you'; }
            if (o.kind) kind = o.kind;
            if (Array.isArray(o.tags)) tags = o.tags;
            if (Array.isArray(o.situation)) situation = o.situation;
            if (o.eventId != null) eventId = o.eventId;
            if (o.chat != null) scope = o.chat ? 'chat' : 'story';
            if (o.role) role = o.role;
            if (o.chat && o.chat !== this.chatKey && o.chat !== this.legacyKey) continue; // pinned to another chat
            tags = [...new Set(tags)].slice(0, 10);
            const words = tags.filter(t => !PRIVATE_RE.test(t));
            if (!id) id = slugify([owner && owner !== 'shared' ? owner : '', ...(words.length ? words : owner ? [kind || 'photo'] : [])].filter(Boolean).join('-')) || slugify(String(r.file).replace(EXT_RE, ''));
            if (o.id) id = slugify(o.id);
            const ownerName = owner && owner !== 'shared' ? ((this.cast || []).find(x => x.id === owner) || {}).name || owner : '';
            Object.assign(it, {
                owner, kind: kind || 'photo', tags, id, eventId, alt, scope, why, situation, role,
                desc: o.desc || (ownerName ? ownerName + ': ' : '') + ((it.descWords && it.descWords.length ? it.descWords : words.filter(w => !situation.includes(w))).join(' ') || (KIND_WORD[kind] || 'picture')) ,
                share: o.share || defaultShare(kind, [...tags, ...(r.src === 'folder' ? tokens(r.folder) : [])]),
                status: owner ? 'matched' : (r.src === 'folder' || r.src === 'phonesim') ? 'inbox' : 'other', manual: !!(o.owner != null || o.kind || o.desc), hidden: !!o.hidden || kind === 'ignore' || (o.notIn || []).includes(this.chatKey) || (!!this.legacyKey && (o.notIn || []).includes(this.legacyKey)), notHere: (o.notIn || []).includes(this.chatKey) || (!!this.legacyKey && (o.notIn || []).includes(this.legacyKey)),
                tidiedTo: tidied[it.key] || '',
                holders: Array.isArray(o.holders) ? o.holders : [], released: !!o.released, notBefore: o.notBefore || null, keepOriginal: !!o.keepOriginal,
                appId: typeof o.appId === 'string' ? o.appId : (o.source && typeof o.source === 'object' && typeof o.source.appId === 'string' ? o.source.appId : ''),
                source: o.source && typeof o.source === 'object' && !Array.isArray(o.source) ? { appId: String(o.source.appId || ''), owner: String(o.source.owner || '') } : null,
                assetId: typeof o.assetId === 'string' ? o.assetId : '',
                aliases: Array.isArray(o.aliases) ? o.aliases.map(String).slice(0, 16) : [],
                hash: ((this.store.files || {})[it.key] || {}).hash || '', size: ((this.store.files || {})[it.key] || {}).size || 0, circuit: this.circuitOf(it.key),
            });
            const dWords = o.desc ? wordsOf(String(o.desc).replace(/^[^:]*:\s*/, '').replace(/\(.*\)/, '')) : (it.descWords && it.descWords.length ? it.descWords : words.filter(w => !situation.includes(w)));
            it.schemaName = schemaName({ kind: it.kind, eventId, situation, owner, desc: dWords });
            // no words that say what the picture shows (IMG_1234.png): it is never renamed until you or vision describe it
            it.needsDesc = !o.desc && !(dWords && dWords.length) && (r.src === 'folder' || r.src === 'phonesim') && !['profile', 'wallpaper', 'expression'].includes(it.kind);
            const norm = x => String(x || '').toLowerCase().replace(/[\s_-]+/g, '_');
            it.named = norm(String(fileRest || '').replace(EXT_RE, '')) === norm(it.schemaName);
            items.push(it);
        }
        // one id per picture: PhoneSim copies win over the originals they were tidied from
        items.sort((a, b) => SRC_ORDER[a.src] - SRC_ORDER[b.src]);
        const seen = new Map(); const byId = new Map(); const byKey = new Map();
        const byHash = new Map();
        for (const it of items) {
            byKey.set(it.key, it);
            if (it.hash) { const first = byHash.get(it.hash); if (first && !first.hidden) { it.dupOf = first.key; continue; } byHash.set(it.hash, it); }
            if (it.tidiedTo && byKey.has(it.tidiedTo)) { it.dupOf = it.tidiedTo; continue; }
            if (it.src === 'sprite' || it.hidden) continue;
            let id = it.id; const prev = seen.get(id);
            if (prev && prev.src === 'phonesim' && it.src === 'folder' && it.tidiedTo) { it.dupOf = prev.key; continue; }
            // an event photo and the camera-roll copy made when it was shared keep one id: the copy is the live one
            if (prev && prev.role === 'event' && it.role !== 'event' && it.src === 'phonesim') { prev.dupOf = it.key; seen.set(id, it); byId.set(id, it); continue; }
            if (prev && prev.role !== 'event' && it.role === 'event') { it.dupOf = prev.key; continue; }
            let n = 2; while (seen.has(id)) id = `${it.id}-${n++}`;
            it.id = id; seen.set(id, it); byId.set(id, it);
        }
        this.items = items; this.byId = byId; this.byKey = byKey;
        if (this.onChange) this.onChange();
    }

    /** Pictures for one owner (live ones only: not hidden, not a tidied duplicate). */
    of(owner, kinds) { return this.items.filter(it => it.owner === owner && !it.hidden && !it.dupOf && (!kinds || kinds.includes(it.kind))); }
    /** Pictures someone holds without owning them (shared with them by a photo rule). */
    heldBy(id) { return this.items.filter(it => !it.hidden && !it.dupOf && it.owner !== id && (it.holders || []).some(h => h.id === id)); }
    get inbox() { return this.items.filter(it => it.status === 'inbox' && !it.hidden && !it.dupOf && it.src !== 'sprite'); }

    /**
     * Engine fallback after the PhoneSim folders: need = ['profile','avatar'] | ['profile','wallpaper-day'|'wallpaper-night'] | ['photo', id]
     */
    find(owner, need) {
        if (!this.items.length || !need || !need.length) return '';
        const [a, b] = need.map(x => String(x).toLowerCase());
        if (a === 'photo') { const it = this.byId.get(b); return it ? it.url : ''; }
        if (a === 'profile' && b === 'avatar') {
            const list = this.of(owner, ['profile']); if (!list.length) return '';
            const pick = list.find(x => x.manual) || list.find(x => x.src === 'phonesim') || list.find(x => x.src === 'folder') || list[0]; return pick.url;
        }
        if (a === 'profile' && /^wallpaper/.test(b || '')) {
            const list = this.of(owner, ['wallpaper']);
            const all = list.length ? list : (owner !== 'shared' ? this.of('shared', ['wallpaper']) : []); if (!all.length) return '';
            const night = /night/.test(b); const pick = all.find(x => night === x.tags.includes('night')) || all[0]; return pick.url;
        }
        return '';
    }
}
