// Media library: finds every picture SillyTavern already has, matches each one to a character by name and folder,
// and describes it (kind, description, tags, who may share it) so the phone AI can pick the right photo for a moment.
//
// Sources (in priority order): PhoneSim folders, every other folder in user/images/, character card avatars,
// persona avatars, Doom's Enhancement Suite portraits, expression sprites of matched cards.
// Nothing on disk is moved or renamed by a scan. Your corrections are kept per chat in user/files/phonesim-pictures-<chat id>.json
// (library pictures in phonesim-pictures-library.json); the pre-4.26 phonesim-media.json is only read once, to carry them over.

import { LIB_FOLDER, INBOX_FOLDER, CHAT_PREFIX, chatFolder, isNewFolder, tagOwner, splitKey, keyOf, readJsonDetailed, readMediaIndex, MediaIndexError, writeJson, indexFile, LIB_INDEX } from './vault.js';
import {
    MANIFEST_VERSION, CHAT_ONLY_ITEM_KEYS, SCHEMA_TYPES,
    tokens, slugify, nameIndex, matchName, parseSchema, phoneSimLevels,
    parseDropInFileName, parseCanonicalFileName, canonicalFileName,
    sanitizeJsonObject, cloneSanitized, normalizeAliasesMap, isAssetId, assetIdFromHash, assetIdIndex,
    isCharUid, charIdByUid, uidForChar, resolveAssetSubjects, inferBucket,
    sanitizeVirtualPath, defaultVirtualPath, normalizeTriggers, normalizeOnViewed,
    REVEAL_STATES, TRIGGER_ACTIONS,
} from './asset-manifest.js';
import { pool } from './perf.js';
export { SCHEMA_TYPES, tokens, slugify, nameIndex, matchName, parseSchema };
const SCAN_CONCURRENCY = 6;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const LEGACY_LIB_CHAT_KEYS = ['released', 'holders'];
const ctx = () => SillyTavern.getContext();
const EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
export const MEDIA_FILE = 'phonesim-media.json';
export const MEDIA_KINDS = [
    ['profile', 'Profile photo'], ['wallpaper', 'Wallpaper'], ['photo', 'Photo'], ['selfie', 'Selfie'], ['post', 'Social post'],
    ['news', 'News / event picture'], ['meme', 'Meme'], ['reaction', 'Reaction GIF / emoji / sticker'], ['scene', 'Scene / place'], ['overlay', 'Screen overlay'], ['expression', 'Expression sprite'], ['icon', 'Icon'], ['map', 'Map'], ['ignore', 'Not for the phone'],
];
export const SHARE_LEVELS = [['private', 'Private (camera roll only)'], ['friends', 'Friends (DMs, close group chats)'], ['public', 'Public (posts, anyone)']];
// kinds the phone AI may put into texts / posts / news
export const SHAREABLE = new Set(['photo', 'selfie', 'post', 'news', 'meme', 'reaction', 'scene']);
// Naming schema: TYPE__[event-][situation-]character-short_description.ext   e.g. SOCIAL__night-rooftop-alex-happy_dance.gif
// (any order of event / situation words before the character works; the character is found by name, nickname or id)
export const KIND_TYPE = { photo: 'SOCIAL', selfie: 'SELFIE', post: 'POST', meme: 'MEME', reaction: 'GIF', scene: 'SCENE', news: 'NEWS', profile: 'PROFILE', wallpaper: 'WALLPAPER', overlay: 'OVERLAY', expression: 'GIF', icon: 'ICON', map: 'MAP' };
const wordsOf = v => (Array.isArray(v) ? v.join(' ') : String(v || '')).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** The legacy schema file name (no extension) for a picture's fields (kept for UI compatibility). */
export function schemaName({ kind = 'photo', eventId = '', situation = [], owner = '', desc = '' } = {}) {
    const type = KIND_TYPE[kind] || 'SOCIAL';
    const parts = [...wordsOf(eventId).length ? [wordsOf(eventId).join('')] : [], ...wordsOf(situation), owner && owner !== 'shared' ? String(owner).toLowerCase() : ''].filter(Boolean);
    const d = wordsOf(desc).slice(0, 4).join('_');
    return `${type}__${[...parts, d].filter(Boolean).join('-')}`.slice(0, 120);
}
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
const KIND_WORD = { reaction: 'reaction', scene: 'scene', profile: 'profile photo', wallpaper: 'wallpaper', selfie: 'selfie', post: 'social post', news: 'news picture', meme: 'meme', overlay: 'overlay', expression: 'expression', icon: 'icon', map: 'map' };
const SRC_ORDER = { phonesim: 0, folder: 1, card: 2, persona: 3, des: 4, sprite: 5 };

function roleOf(toks) { for (const [k, re] of ROLES) if (toks.some(t => re.test(t))) return k; return ''; }
const defaultShare = (kind, toks) => toks.some(t => PRIVATE_RE.test(t)) ? 'private' : (!kind || ['photo', 'selfie', 'expression'].includes(kind) ? 'friends' : 'public');

/** Parse "PhoneSim_<owner>" / "PhoneSim_<chatKey>_<owner>" -> { owner, chatKey } */
function phoneSimFolder(f, chatKey, castIds) {
    let rest = f.replace(/^PhoneSim_/, ''); let role = 'saved';
    if (/_events$/i.test(rest)) { rest = rest.replace(/_events$/i, ''); role = 'event'; } // PhoneSim_<owner>_events: photos waiting for their event / rule
    if (chatKey && rest.startsWith(chatKey + '_')) return { owner: rest.slice(chatKey.length + 1), scope: 'chat', role };
    if (castIds.has(rest) || rest === 'shared' || !rest.includes('_')) return { owner: rest, scope: 'story', role };
    return null; // another chat's folder
}

export class MediaLibrary {
    constructor() {
        this.items = []; this.byId = new Map(); this.byKey = new Map(); this.byAssetId = new Map(); this.byAlias = new Map();
        this.store = { v: MANIFEST_VERSION, items: {}, tidied: {}, files: {}, redirects: {}, aliases: {}, dismissed: {}, registry: {} }; this.storeLoaded = false; this.loadedFor = null; this.loadError = null;
        this.suggestions = []; this.scannedAt = 0; this.scannedFor = null; this.loading = null; this.loadingFor = null; this._loadingGen = 0; this._scanGen = 0; this._loadPromise = null; this._loadFor = null; this._loadGen = 0; this._saveChain = Promise.resolve(); this._legacyLibChatState = {}; this._libAliases = {}; this.onChange = null; this.chatKey = ''; this.chatId = ''; this.legacyKey = ''; this.uidCast = null;
    }
    /** Read this chat's picture index and the library's (first time in a chat: carry over the old global corrections). */
    async loadStore({ allowSeedSave = true } = {}) {
        const id = this.chatId || '';
        if (this.storeLoaded && this.loadedFor === id) return this.store;
        if (this._loadPromise && this._loadFor === id) return this._loadPromise;
        const gen = ++this._loadGen; const legacyKey = this.legacyKey;
        this._loadFor = id;
        const p = (async () => {
            await this._saveChain.catch(() => {});
            if (gen !== this._loadGen || (this.chatId || '') !== id) return null;
            let libRes, chatRes, old = {};
            try {
                libRes = await readMediaIndex('');
                if (gen !== this._loadGen || (this.chatId || '') !== id) return null;
                chatRes = id ? await readMediaIndex(id) : null;
                if (gen !== this._loadGen || (this.chatId || '') !== id) return null;
                if (id && !chatRes) {
                    const oldRes = await readJsonDetailed(MEDIA_FILE);
                    if (oldRes.ok) {
                        if (!oldRes.data || typeof oldRes.data !== 'object' || Array.isArray(oldRes.data)) {
                            throw new MediaIndexError(`Unexpected data in ${MEDIA_FILE}`, { status: oldRes.status || 200, corrupt: true, file: MEDIA_FILE });
                        }
                        old = sanitizeJsonObject(oldRes.data);
                    } else if (oldRes.status !== 404) {
                        throw new MediaIndexError(`Could not read ${MEDIA_FILE}: ${oldRes.error || ('HTTP ' + (oldRes.status || 0))}`, { status: oldRes.status || 0, corrupt: !!oldRes.corrupt, file: MEDIA_FILE });
                    }
                }
            } catch (err) {
                if (gen === this._loadGen && (this.chatId || '') === id) {
                    this.storeLoaded = false;
                    this.loadedFor = null;
                    this.loadError = err;
                }
                throw err;
            }
            const lib = sanitizeJsonObject((libRes && libRes.data) || {});
            let chat = chatRes ? sanitizeJsonObject(chatRes.data) : null; let seeded = false;
            if (id && !chat) {
                const dis = old.dismissed && (old.dismissed[legacyKey] || old.dismissed[id]);
                chat = { v: MANIFEST_VERSION, items: Object.assign({}, old.items || {}), tidied: Object.assign({}, old.tidied || {}), dismissed: dis ? { [id]: dis } : {} }; seeded = !!(Object.keys(chat.items).length || dis);
            }
            chat = chat || {};
            const mergedItems = {}, legacyLib = {};
            for (const [k, v] of Object.entries(lib.items || {})) {
                if (BAD_KEYS.has(k) || !v || typeof v !== 'object') continue;
                const clean = Object.assign({}, v), leg = {};
                // Preserve pre-upgrade shared release/holder keys as defaults without leaking new per-chat writes.
                for (const ck of CHAT_ONLY_ITEM_KEYS) {
                    if (hasOwn(clean, ck)) {
                        if (LEGACY_LIB_CHAT_KEYS.includes(ck)) leg[ck] = JSON.parse(JSON.stringify(clean[ck]));
                        else delete clean[ck];
                    }
                }
                if (Object.keys(leg).length) legacyLib[k] = leg;
                mergedItems[k] = clean;
            }
            for (const [k, v] of Object.entries(chat.items || {})) {
                if (BAD_KEYS.has(k) || !v || typeof v !== 'object') continue;
                const prev = hasOwn(mergedItems, k) ? mergedItems[k] : {};
                const merged = Object.assign({}, prev, v);
                if (Array.isArray(prev.notIn) || Array.isArray(v && v.notIn)) {
                    merged.notIn = [...new Set([...(Array.isArray(prev.notIn) ? prev.notIn : []), ...(Array.isArray(v && v.notIn) ? v.notIn : [])])];
                }
                mergedItems[k] = merged;
            }
            const libAl = normalizeAliasesMap(lib.aliases);
            const chatAl = normalizeAliasesMap(chat.aliases);
            const aliasScope = {};
            for (const k of Object.keys(libAl)) aliasScope[k] = 'library';
            for (const k of Object.keys(chatAl)) aliasScope[k] = 'chat';
            const mergedAliases = Object.assign({}, libAl, chatAl);
            const next = {
                v: MANIFEST_VERSION, items: mergedItems, files: Object.assign({}, lib.files || {}, chat.files || {}),
                tidied: Object.assign({}, chat.tidied || {}), dismissed: chat.dismissed || {}, redirects: Object.assign({}, lib.redirects || {}, chat.redirects || {}),
                aliases: mergedAliases, _aliasScope: aliasScope,
                registry: lib.registry || {}, log: chat.log || [],
            };
            if (gen === this._loadGen && (this.chatId || '') === id) {
                this._legacyLibChatState = legacyLib;
                this._libAliases = Object.assign({}, libAl);
                this.loadError = null;
                this.store = next; this.storeLoaded = true; this.loadedFor = id;
                if (seeded && allowSeedSave) await this.saveStore();
            }
            return next;
        })();
        this._loadPromise = p;
        try { return await p; } finally { if (this._loadPromise === p) { this._loadPromise = null; this._loadFor = null; } }
    }
    /** Write both indexes: library entries to the library file (without per-chat release/holder state), everything else to this chat's file. */
    saveStore({ throwIfUnloaded = false } = {}) {
        if (!this.storeLoaded || this.loadedFor == null) {
            return throwIfUnloaded ? Promise.reject(this.loadError || new Error('Media store is not loaded.')) : this._saveChain;
        }
        const st = JSON.parse(JSON.stringify(this.store || {}));
        const legacy = JSON.parse(JSON.stringify(this._legacyLibChatState || {}));
        const prevLibAliases = Object.assign({}, this._libAliases || {});
        const chatId = this.loadedFor;
        const inLib = k => { const f = (splitKey(k) || {}).folder; return f === LIB_FOLDER || f === INBOX_FOLDER; };
        const isChatPath = k => { const f = (splitKey(k) || {}).folder; return !!(f && f.startsWith(CHAT_PREFIX)); };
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
        const libFiles = part(st.files, true);
        const chatFilesObj = part(st.files, false);
        const libAssetIds = new Set();
        const chatAssetIds = new Set();
        for (const v of Object.values(libItems)) if (v && isAssetId(v.assetId)) libAssetIds.add(v.assetId);
        for (const v of Object.values(libFiles)) if (v && isAssetId(v.assetId)) libAssetIds.add(v.assetId);
        for (const v of Object.values(chatItems)) if (v && isAssetId(v.assetId)) chatAssetIds.add(v.assetId);
        for (const v of Object.values(chatFilesObj)) if (v && isAssetId(v.assetId)) chatAssetIds.add(v.assetId);
        const allAliases = normalizeAliasesMap(st.aliases);
        const aliasScope = (st._aliasScope && typeof st._aliasScope === 'object' && !Array.isArray(st._aliasScope)) ? st._aliasScope : {};
        const rootOf = start => {
            let cur = start;
            const seen = new Set();
            for (let i = 0; i < 8 && cur && !seen.has(cur) && hasOwn(allAliases, cur); i++) {
                seen.add(cur);
                cur = allAliases[cur];
            }
            return cur;
        };
        const libAliases = {}, chatAliases = {};
        for (const [ak, av] of Object.entries(allAliases)) {
            const sc = hasOwn(aliasScope, ak) ? aliasScope[ak] : '';
            const pk = splitKey(ak);
            let isLibAlias = false;
            if (isChatPath(ak) || sc === 'chat') {
                isLibAlias = false;
            } else if (sc === 'library') {
                isLibAlias = true;
            } else if (pk) {
                isLibAlias = inLib(ak);
            } else {
                const root = rootOf(av);
                if (inLib(root)) isLibAlias = true;
                else if (libAssetIds.has(root) && (!chatAssetIds.has(root) || !chatId)) isLibAlias = true;
                else if (hasOwn(aliasScope, av) && aliasScope[av] === 'library') isLibAlias = true;
                else if (hasOwn(aliasScope, root) && aliasScope[root] === 'library') isLibAlias = true;
            }
            if (isLibAlias) {
                libAliases[ak] = av;
            } else if (chatId) {
                chatAliases[ak] = av;
                if (hasOwn(prevLibAliases, ak)) libAliases[ak] = prevLibAliases[ak];
            }
        }
        const libRedirects = {}, chatRedirects = {};
        for (const [rk, rv] of Object.entries(st.redirects || {})) {
            if (BAD_KEYS.has(rk)) continue;
            if (inLib(rv) && !isChatPath(rk)) libRedirects[rk] = rv;
            else chatRedirects[rk] = rv;
        }
        const libObj = { v: MANIFEST_VERSION, items: libItems, files: libFiles, redirects: libRedirects, aliases: libAliases, registry: st.registry || {} };
        const chatObj = chatId ? { v: MANIFEST_VERSION, chat: chatId, items: chatItems, files: chatFilesObj, redirects: chatRedirects, aliases: chatAliases, tidied: st.tidied || {}, dismissed: st.dismissed || {}, log: (st.log || []).slice(-50) } : null;
        this._saveChain = this._saveChain.catch(() => {}).then(async () => {
            await writeJson(LIB_INDEX, libObj);
            if (this.loadedFor === chatId) this._libAliases = Object.assign({}, libAliases);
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
        if (!key || BAD_KEYS.has(key) || !patch || typeof patch !== 'object') return;
        const id = this.chatId || '';
        await this.loadStore();
        if (!this.storeLoaded || this.loadedFor !== id || (this.chatId || '') !== id) return;
        const cleanPatch = cloneSanitized(patch);
        if (hasOwn(cleanPatch, 'owner') && !hasOwn(cleanPatch, 'ownerUid')) {
            const ow = String(cleanPatch.owner || '').trim();
            const uidSrc = { cast: this.uidCast || this.cast || [], renamedIds: this.renamed || {} };
            cleanPatch.ownerUid = (!ow || ow === 'shared') ? '' : uidForChar(uidSrc, ow);
        }
        const cur = (hasOwn(this.store.items, key) && this.store.items[key]) || {};
        this.store.items[key] = Object.assign(cur, cleanPatch, { at: Date.now() });
        await this.saveStore();
        this.rebuild();
    }

    /**
     * Scan everything. cast: [{ id, name, handle, aliases, nicks }]. Returns the item list.
     * Re-entrant calls share one scan.
     */
    async scan(cast, { chatKey = '', chatId = '', legacyKey = '' } = {}) {
        if (this.loading && this.loadingFor === chatId && this._loadingGen === this._scanGen) return this.loading;
        const gen = ++this._scanGen;
        this.chatKey = chatKey; this.chatId = chatId; this.legacyKey = legacyKey;
        if (this.scannedFor !== (chatId || '')) this.scannedFor = null;
        this.loadingFor = chatId;
        this._loadingGen = gen;
        const job = (async () => {
            try {
                await this.loadStore();
                if (gen !== this._scanGen) return this.items;
                const c = ctx(); const h = c.getRequestHeaders();
                const raw = [];
                const castIds = new Set((cast || []).map(x => x.id));
                // 1-2. folders in user/images (prioritize current chat, library, inbox, matching PhoneSim_*, then other PhoneSim_* before the 120-folder cap)
                let folders = [];
                try { const r = await fetch('/api/images/folders', { method: 'POST', headers: h, body: '{}' }); folders = r.ok ? (await r.json()).map(String) : []; } catch (e) { /* ignore */ }
                if (gen !== this._scanGen) return this.items;
                const curChatFolder = chatId ? chatFolder(chatId) : '';
                const legacyMatchKey = legacyKey || chatKey;
                const folderRank = f => {
                    if (curChatFolder && f === curChatFolder) return 0;
                    if (f === LIB_FOLDER) return 1;
                    if (f === INBOX_FOLDER) return 2;
                    if (/^PhoneSim_/.test(f)) return phoneSimFolder(f, legacyMatchKey, castIds) ? 3 : 4;
                    return 5;
                };
                folders = folders.filter(f => !f.startsWith(CHAT_PREFIX) || (curChatFolder && f === curChatFolder))
                    .sort((a, b) => folderRank(a) - folderRank(b));
                const folderBatches = await pool(folders.slice(0, 120), SCAN_CONCURRENCY, async f => {
                    let files = [];
                    try { const x = await fetch('/api/images/list', { method: 'POST', headers: h, body: JSON.stringify({ folder: f }) }); files = x.ok ? (await x.json()).map(String) : []; } catch (e) { /* ignore */ }
                    if (gen !== this._scanGen) return [];
                    const src = /^PhoneSim_/.test(f) ? 'phonesim' : 'folder';
                    return files.filter(n => EXT_RE.test(n)).slice(0, 600).map(file => ({ src, folder: f, file, url: `/user/images/${encodeURIComponent(f)}/${encodeURIComponent(file)}`, path: `user/images/${f}/${file}` }));
                }, { shouldAbort: () => gen !== this._scanGen });
                if (gen !== this._scanGen) return this.items;
                for (const batch of folderBatches) if (Array.isArray(batch)) for (const row of batch) raw.push(row);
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
                const spriteCards = cards.filter(ch => matchName(tokens(ch.name), index)).slice(0, 20);
                const spriteBatches = await pool(spriteCards, SCAN_CONCURRENCY, async ch => {
                    const folder = String(ch.avatar).replace(EXT_RE, '');
                    try {
                        const r = await fetch(`/api/sprites/get?name=${encodeURIComponent(folder)}`, { headers: h });
                        const list = r.ok ? await r.json() : [];
                        if (gen !== this._scanGen) return [];
                        return (Array.isArray(list) ? list : []).filter(sp => sp && typeof sp === 'object').map(sp => ({ src: 'sprite', label: ch.name, file: sp.label, url: sp.path, spriteOf: ch.name }));
                    } catch (e) { return []; }
                }, { shouldAbort: () => gen !== this._scanGen });
                if (gen !== this._scanGen) return this.items;
                for (const batch of spriteBatches) if (Array.isArray(batch)) for (const row of batch) raw.push(row);
                this.raw = raw; this.cast = cast || []; this.castIds = castIds;
                this.rebuild();
                // characters on cards / personas that are not in the cast yet
                this.suggestions = [...cards.map(ch => ({ name: ch.name, url: `/thumbnail?type=avatar&file=${encodeURIComponent(ch.avatar)}`, src: 'card' })), ...Object.entries(personas).map(([file, name]) => ({ name, url: `/thumbnail?type=persona&file=${encodeURIComponent(file)}`, src: 'persona' }))]
                    .filter(x => x.name && !matchName(tokens(x.name), index));
                this.allSuggestions = this.suggestions;
                this.filterSuggestions();
                this.scannedAt = Date.now();
                this.scannedFor = chatId || '';
            } catch (e) { console.warn('[Phone Sim] media scan', e); } finally { if (this.loading === job) { this.loading = null; this.loadingFor = null; this._loadingGen = 0; } }
            return this.items;
        })();
        this.loading = job;
        return job;
    }

    /** Turn raw files into described items (cheap; reruns after every override change). */
    rebuild() {
        const raw = this.raw || []; const index = nameIndex(this.cast || []); const castIds = this.castIds || new Set();
        const uidCastSrc = this.uidCast || this.cast || [];
        const hasPopulatedCast = Array.isArray(uidCastSrc) ? uidCastSrc.length > 0 : !!(uidCastSrc && typeof uidCastSrc === 'object' && Object.keys(uidCastSrc).length > 0);
        const uidSource = { cast: uidCastSrc, renamedIds: this.renamed || {} };
        const ov = this.store.items || {}; const tidied = this.store.tidied || {};
        const existingIds = assetIdIndex(this.store);
        const items = [];
        for (const r of raw) {
            const it = { key: r.url, url: r.url, src: r.src, folder: r.folder || '', file: r.file, path: r.path || '', full: r.full || r.url, label: r.label || '' };
            let owner = '', kind = '', tags = [], id = '', eventId = '', alt = null, scope = 'story', why = '', role = 'saved';
            let situation = [];
            let parsedDrop = null;
            if (hasOwn(ov, it.key) && ov[it.key] && ov[it.key].redirect) continue;
            if (this.store.redirects && hasOwn(this.store.redirects, it.key) && this.store.redirects[it.key] && r.src === 'phonesim') continue; // moved by Reorganize/Migrate; the old copy is on its way out
            // Canonical & v4.26 folders
            const nf = r.src === 'phonesim' && isNewFolder(r.folder) ? (() => {
                if (r.folder === INBOX_FOLDER) return { owner: '', ui: false, rest: r.file, scope: 'chat', role: 'saved', inbox: true };
                if (r.folder !== LIB_FOLDER && r.folder !== chatFolder(this.chatId)) return null;
                const sc = r.folder === LIB_FOLDER ? 'story' : 'chat';
                const canon = parseCanonicalFileName(r.file);
                if (canon) return { owner: (canon.bucket === 'shared' || canon.bucket === 'world' || (canon.bucket === 'ui' && ['icon', 'map', 'wallpaper', 'overlay', 'ui'].includes(canon.kind))) ? 'shared' : '', ui: false, rest: r.file, scope: sc, role: 'saved', canon };
                const lv = String(r.file).split('__');
                return { owner: tagOwner(lv[0].toLowerCase()), ui: lv[0].toLowerCase() === '_ui', rest: lv.slice(1).join('__') || r.file, scope: sc, role: 'saved' };
            })() : undefined;
            if (nf === null) continue;
            const fileRest = nf ? nf.rest : r.file;
            if (nf && !nf.ui) {
                const dp = parseDropInFileName(r.file, { cast: this.cast || [], eventIds: this.eventIds, m: uidSource });
                if (dp && (dp.format === 'canonical' || dp.format === 'dropin')) parsedDrop = dp;
            }
            const sch = (!parsedDrop && (r.src === 'phonesim' || r.src === 'folder')) ? parseSchema(fileRest, index, this.eventIds) : null;
            if (r.src === 'phonesim' && !nf && !phoneSimFolder(r.folder, this.legacyKey || this.chatKey, castIds)) continue;
            if (nf && nf.ui) { it.circuit = this.circuitOf(it.key); Object.assign(it, { owner: 'shared', kind: 'ignore', bucket: 'ui', virtualPath: 'ui/assets', tags: [], id: 'ui-' + slugify(fileRest), scope: nf.scope, role: 'saved', desc: 'interface picture', share: 'public', status: 'matched', hidden: true, situation: [] }); items.push(it); continue; }
            if (parsedDrop) {
                kind = parsedDrop.kind || 'photo';
                owner = parsedDrop.owner || (nf.canon ? nf.owner : '');
                scope = nf.scope;
                role = parsedDrop.eventIds.length ? 'event' : 'saved';
                eventId = parsedDrop.eventId || '';
                tags = parsedDrop.tags.length ? parsedDrop.tags.slice() : (parsedDrop.slug && parsedDrop.slug !== 'item' ? parsedDrop.slug.split('-').filter(Boolean) : []);
                id = parsedDrop.id || parsedDrop.assetId || '';
                why = parsedDrop.format === 'canonical' ? 'canonical file name' : 'drop-in file name';
                it.schema = true;
                it.canonical = parsedDrop.format === 'canonical';
                it.descWords = parsedDrop.desc && parsedDrop.desc !== 'item' ? parsedDrop.desc.split(/\s+/).filter(Boolean) : [];
            } else if (sch) {
                const pf = r.src === 'phonesim' ? (nf || phoneSimFolder(r.folder, this.legacyKey || this.chatKey, castIds)) : null;
                kind = sch.kind; owner = (pf && pf.owner && pf.owner !== 'shared' ? pf.owner : '') || sch.owner || (pf && pf.owner) || (matchName(tokens(r.folder), index) || {}).id || '';
                if (pf) { scope = pf.scope; role = pf.role; }
                if (!owner && ['meme', 'reaction', 'scene', 'news', 'overlay', 'wallpaper', 'icon', 'map'].includes(kind)) owner = 'shared';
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
            const o = (hasOwn(ov, it.key) && ov[it.key]) || {};
            const fileRec = (this.store.files && hasOwn(this.store.files, it.key) && this.store.files[it.key]) || {};
            const circuit = this.circuitOf(it.key);
            if (owner && this.renamed && hasOwn(this.renamed, owner) && !castIds.has(owner)) owner = this.renamed[owner]; // file written under an old id (v4.30.1)
            const hasExplicitOwner = o.owner != null || hasOwn(o, 'ownerUid');
            if (o.owner != null) { owner = o.owner; why = 'set by you'; }
            const ownerUid = isCharUid(o.ownerUid)
                ? o.ownerUid
                : (!hasExplicitOwner && parsedDrop && isCharUid(parsedDrop.ownerUid)
                    ? parsedDrop.ownerUid
                    : (!hasOwn(o, 'ownerUid') && owner && owner !== 'shared' ? uidForChar(uidSource, owner) : ''));
            if (ownerUid) {
                const byUid = charIdByUid(uidSource, ownerUid);
                if (byUid) { owner = byUid; if (o.ownerUid) why = 'set by you'; }
                else if (circuit !== 'library' && hasPopulatedCast) { owner = ''; }
            }
            if (owner && owner !== 'shared' && this.renamed && hasOwn(this.renamed, owner) && !castIds.has(owner)) owner = this.renamed[owner];
            const rawSubjects = Array.isArray(o.subjects) ? o.subjects : (parsedDrop && parsedDrop.subjects.length ? parsedDrop.subjects : []);
            const subjects = [...new Set(rawSubjects.map(s => isCharUid(s) ? s : (uidForChar(uidSource, s) || String(s || '').trim())).filter(s => s && s !== 'shared' && !BAD_KEYS.has(s)))].slice(0, 24);
            const subjectIds = resolveAssetSubjects({ subjects }, uidSource);
            if (o.kind) kind = o.kind;
            if (Array.isArray(o.tags)) tags = o.tags;
            if (Array.isArray(o.situation)) situation = o.situation;
            const eventIds = [...new Set([
                ...(Array.isArray(o.eventIds) ? o.eventIds : (parsedDrop ? parsedDrop.eventIds : [])),
                ...(o.eventId != null ? [o.eventId] : [eventId]),
            ].map(x => String(x || '').trim()).filter(Boolean))].slice(0, 16);
            eventId = o.eventId != null && o.eventId !== '' ? String(o.eventId) : (eventIds[0] || '');
            if (o.eventId === '' && !Array.isArray(o.eventIds)) { eventId = ''; eventIds.length = 0; }
            if (o.chat != null) scope = o.chat ? 'chat' : 'story';
            if (o.role) role = o.role;
            if (o.chat && o.chat !== this.chatKey && o.chat !== this.legacyKey) continue; // pinned to another chat
            tags = [...new Set(tags)].slice(0, 24);
            const words = tags.filter(t => !PRIVATE_RE.test(t));
            const hash = String(fileRec.hash || o.sha256 || '').toLowerCase();
            const size = Number(fileRec.size ?? o.bytes ?? 0) || 0;
            const assetId = isAssetId(o.assetId) ? o.assetId : (isAssetId(fileRec.assetId) ? fileRec.assetId : (hash ? assetIdFromHash(hash, existingIds) : (parsedDrop && isAssetId(parsedDrop.assetId) ? parsedDrop.assetId : '')));
            if (assetId && !existingIds.has(assetId)) existingIds.set(assetId, hash);
            if (!id) id = slugify([owner && owner !== 'shared' ? owner : '', ...(words.length ? words : owner ? [kind || 'photo'] : [])].filter(Boolean).join('-')) || slugify(String(r.file).replace(EXT_RE, ''));
            if (o.id) id = slugify(o.id);
            const ownerName = owner && owner !== 'shared' ? ((this.cast || []).find(x => x.id === owner) || {}).name || owner : '';
            const appId = typeof o.appId === 'string' && o.appId ? o.appId : (o.source && typeof o.source === 'object' && typeof o.source.appId === 'string' && o.source.appId ? o.source.appId : (parsedDrop ? parsedDrop.appId : ''));
            const arcId = typeof o.arcId === 'string' ? o.arcId : (parsedDrop ? parsedDrop.arcId : '');
            const stageRaw = o.stage !== undefined ? o.stage : (parsedDrop ? parsedDrop.stage : null);
            const stage = (stageRaw !== null && stageRaw !== '' && Number.isInteger(Number(stageRaw)) && Number(stageRaw) >= 0) ? Number(stageRaw) : null;
            const triggers = Array.isArray(o.triggers) ? normalizeTriggers(o.triggers) : (parsedDrop && parsedDrop.triggers.length ? normalizeTriggers(parsedDrop.triggers) : []);
            const triggerMatch = o.triggerMatch === 'any' ? 'any' : 'all';
            const triggerAction = TRIGGER_ACTIONS.includes(o.triggerAction) ? o.triggerAction : (triggers.length ? 'unlock' : '');
            const triggerEventId = typeof o.triggerEventId === 'string' ? o.triggerEventId : '';
            const triggerTargets = Array.isArray(o.triggerTargets) ? o.triggerTargets.map(String).filter(x => x && !BAD_KEYS.has(x)).slice(0, 24) : [];
            const triggerOnce = o.triggerOnce !== false;
            const onViewed = normalizeOnViewed(o.onViewed);
            const bucket = inferBucket({ bucket: o.bucket || (parsedDrop && parsedDrop.bucket) || '', kind: kind || 'photo', appId, eventId, eventIds, role, owner, ownerUid, triggers, arcId });
            const customVp = sanitizeVirtualPath(o.virtualPath);
            const status = owner ? 'matched' : (r.src === 'folder' || r.src === 'phonesim') ? 'inbox' : 'other';
            const virtualPath = customVp || defaultVirtualPath({ bucket, kind: kind || 'photo', appId, eventId, eventIds, arcId, owner, ownerUid, circuit, folder: it.folder, status }, uidSource);
            const dropDefaultReveal = (parsedDrop && (parsedDrop.revealState === 'locked' || parsedDrop.revealState === 'held')) ? parsedDrop.revealState : '';
            const defaultRevealState = (o.defaultRevealState === 'locked' || o.defaultRevealState === 'held')
                ? o.defaultRevealState
                : ((circuit === 'library' || circuit === 'inbox') && !hasOwn(o, 'defaultRevealState') ? dropDefaultReveal : '');
            const revealState = REVEAL_STATES.includes(o.revealState)
                ? o.revealState
                : (parsedDrop && REVEAL_STATES.includes(parsedDrop.revealState) && circuit !== 'library' && circuit !== 'inbox' ? parsedDrop.revealState : '');
            const assetScope = appId && o.scope === 'app' ? 'app' : (circuit === 'library' || scope === 'story' ? 'library' : 'chat');
            Object.assign(it, {
                owner, ownerUid, subjects, subjectIds, kind: kind || 'photo', tags, id, eventId, eventIds, alt, scope, assetScope, why, situation, role,
                bucket, virtualPath, virtualPathCustom: !!customVp, arcId, stage,
                desc: o.desc || (ownerName ? ownerName + ': ' : '') + ((it.descWords && it.descWords.length ? it.descWords : words.filter(w => !situation.includes(w))).join(' ') || (KIND_WORD[kind] || 'picture')),
                narrativeNote: typeof o.narrativeNote === 'string' ? o.narrativeNote : '',
                share: o.share || (parsedDrop && parsedDrop.share) || defaultShare(kind, [...tags, ...(r.src === 'folder' ? tokens(r.folder) : [])]),
                status, manual: !!(o.owner != null || o.ownerUid || o.kind || o.desc), hidden: !!o.hidden || kind === 'ignore' || (o.notIn || []).includes(this.chatKey) || (!!this.legacyKey && (o.notIn || []).includes(this.legacyKey)), notHere: (o.notIn || []).includes(this.chatKey) || (!!this.legacyKey && (o.notIn || []).includes(this.legacyKey)),
                tidiedTo: (hasOwn(tidied, it.key) && tidied[it.key]) || '',
                holders: Array.isArray(o.holders) ? o.holders : [], never: Array.isArray(o.never) ? o.never.map(String).filter(x => x && !BAD_KEYS.has(x)) : [],
                released: !!o.released || revealState === 'released', revealState, defaultRevealState, offeredToAi: !!o.offeredToAi,
                notBefore: o.notBefore || null, keepOriginal: !!o.keepOriginal,
                triggers, triggerMatch, triggerAction, triggerEventId, triggerTargets, triggerOnce, onViewed,
                appId,
                source: o.source && typeof o.source === 'object' && !Array.isArray(o.source) ? { appId: String(o.source.appId || ''), owner: String(o.source.owner || '') } : null,
                assetId,
                aliases: Array.isArray(o.aliases) ? o.aliases.map(String).filter(x => x && !BAD_KEYS.has(x)).slice(0, 32) : [],
                hash, sha256: hash, size, bytes: size, circuit,
            });
            const rawDesc = typeof o.desc === 'string' ? o.desc.trim() : '';
            const dWords = rawDesc
                ? (() => {
                    let cleaned = rawDesc;
                    const low = cleaned.toLowerCase();
                    if (ownerName && low.startsWith(ownerName.toLowerCase() + ':')) cleaned = cleaned.slice(ownerName.length + 1).trim();
                    else if (owner && low.startsWith(String(owner).toLowerCase() + ':')) cleaned = cleaned.slice(String(owner).length + 1).trim();
                    cleaned = cleaned.replace(/\([^)]*\)/g, ' ');
                    const ws = wordsOf(cleaned);
                    return ws.length ? ws : wordsOf(rawDesc);
                })()
                : (it.descWords && it.descWords.length ? it.descWords : words.filter(w => !situation.includes(w)));
            it.schemaName = schemaName({ kind: it.kind, eventId, situation, owner, desc: dWords });
            const ext0 = String(r.file || '').split('.').pop().toLowerCase();
            const canonHash = hash || (parsedDrop && parsedDrop.hash) || '';
            if (canonHash) {
                try { it.canonicalName = canonicalFileName({ bucket, kind: it.kind, desc: dWords.join(' '), hash: canonHash, ext: ext0, m: uidSource }); } catch (e) { it.canonicalName = ''; }
            } else {
                it.canonicalName = '';
            }
            // no words that say what the picture shows (IMG_1234.png): it is never renamed until you or vision describe it
            it.needsDesc = !rawDesc && !(dWords && dWords.length) && (r.src === 'folder' || r.src === 'phonesim') && !['profile', 'wallpaper', 'expression'].includes(it.kind);
            const norm = x => String(x || '').toLowerCase().split('__').map(p => p.replace(/[\s_-]+/g, '_').replace(/^_+|_+$/g, '')).filter(Boolean).join('__');
            const rawStem = String(r.file || '').replace(EXT_RE, '');
            const restStem = String(fileRest || '').replace(EXT_RE, '');
            const rawParts = rawStem.split('__');
            const prefixMatchesOwner = prefix => {
                if (!owner || !prefix) return false;
                const pOwner = tagOwner(String(prefix).toLowerCase());
                if (pOwner === owner) return true;
                return !!(this.renamed && hasOwn(this.renamed, pOwner) && this.renamed[pOwner] === owner && !castIds.has(pOwner));
            };
            const hasOwnerPrefix = rawParts.length > 2 && prefixMatchesOwner(rawParts[0]);
            const canTrustRest = restStem === rawStem || (rawParts.length > 1 && prefixMatchesOwner(rawParts[0]));
            const strippedStem = hasOwnerPrefix ? rawParts.slice(1).join('__') : rawStem;
            const wantSchema = norm(it.schemaName);
            const schemaMatch = !it.needsDesc && !!wantSchema && (
                norm(rawStem) === wantSchema
                || (canTrustRest && norm(restStem) === wantSchema)
                || (hasOwnerPrefix && norm(strippedStem) === wantSchema)
            );
            const canonStem = it.canonicalName ? norm(String(it.canonicalName).replace(EXT_RE, '')) : '';
            const normRaw = norm(rawStem);
            const hasCanonOverride = !!(rawDesc || o.kind || o.bucket || o.owner != null);
            const canonMatch = !!it.canonical && !it.needsDesc && (!hasCanonOverride || (!!canonStem && (normRaw === canonStem || normRaw.startsWith(canonStem))));
            it.named = canonMatch || schemaMatch;
            items.push(it);
        }
        // one id per picture: PhoneSim copies win over the originals they were tidied from
        items.sort((a, b) => SRC_ORDER[a.src] - SRC_ORDER[b.src]);
        const seen = new Map(); const byId = new Map(); const byKey = new Map();
        const byAssetId = new Map(); const byAlias = new Map();
        const byHash = new Map();
        const assetRank = x => {
            if (!x) return -1;
            const vis = (!x.hidden && !x.dupOf && x.src !== 'sprite') ? 10 : 0;
            const circ = x.circuit === 'chat' ? 3 : x.circuit === 'library' ? 2 : x.circuit === 'inbox' ? 1 : 0;
            return vis + circ;
        };
        const putAssetId = x => {
            if (!x || !x.assetId) return;
            const cur = byAssetId.get(x.assetId);
            if (!cur || assetRank(x) > assetRank(cur)) byAssetId.set(x.assetId, x);
        };
        for (const it of items) {
            byKey.set(it.key, it);
            putAssetId(it);
            if (it.hash) {
                const hk = (it.circuit === 'chat' || it.circuit === 'library') ? `${it.circuit}|${it.hash}` : it.hash;
                const first = byHash.get(hk);
                if (first && !first.hidden) { it.dupOf = first.key; continue; }
                byHash.set(hk, it);
            }
            if (it.tidiedTo && byKey.has(it.tidiedTo)) { it.dupOf = it.tidiedTo; continue; }
            if (it.src === 'sprite' || it.hidden) continue;
            let id = it.id; const prev = seen.get(id);
            if (prev && prev.src === 'phonesim' && it.src === 'folder' && it.tidiedTo) { it.dupOf = prev.key; continue; }
            // an event photo and the camera-roll copy made when it was shared keep one id: the copy is the live one
            if (prev && prev.role === 'event' && it.role !== 'event' && it.src === 'phonesim') { prev.dupOf = it.key; seen.set(id, it); byId.set(id, it); putAssetId(it); continue; }
            if (prev && prev.role !== 'event' && it.role === 'event') { it.dupOf = prev.key; continue; }
            let n = 2; while (seen.has(id)) id = `${it.id}-${n++}`;
            it.id = id; seen.set(id, it); byId.set(id, it);
            putAssetId(it);
        }
        const addAliasIdx = (a, it) => {
            if (!a || typeof a !== 'string' || BAD_KEYS.has(a) || !it) return;
            if (!byAlias.has(a)) byAlias.set(a, it);
            const al = a.toLowerCase();
            if (!byAlias.has(al)) byAlias.set(al, it);
        };
        for (const it of items) {
            if (it.dupOf) continue;
            for (const a of it.aliases || []) addAliasIdx(a, it);
        }
        for (const [a, target] of Object.entries(this.store.aliases || {})) {
            if (BAD_KEYS.has(a) || typeof target !== 'string') continue;
            const hit = byAssetId.get(target) || byKey.get(target) || byId.get(target) || byId.get(target.toLowerCase());
            if (hit) addAliasIdx(a, hit);
        }
        this.items = items; this.byId = byId; this.byKey = byKey; this.byAssetId = byAssetId; this.byAlias = byAlias;
        if (this.onChange) this.onChange();
    }

    /** Resolve an asset by `assetId`, `key`, `id`, `url`, `redirects`, or persistent `aliases` (prototype-safe). */
    resolve(idOrKey, { includeHidden = false } = {}) {
        if (typeof idOrKey !== 'string') return null;
        const raw = idOrKey.split('#')[0].trim();
        if (!raw || BAD_KEYS.has(raw)) return null;
        const ok = it => !!(it && (includeHidden || (!it.hidden && !it.dupOf)));
        const rawSlash = (!raw.startsWith('/') && !/^[a-z][a-z0-9+.-]*:/i.test(raw))
            ? '/' + raw
            : (raw.startsWith('/') && !raw.startsWith('//') ? raw.slice(1) : '');
        if (this.byKey) {
            const exact = this.byKey.get(raw) || (rawSlash ? this.byKey.get(rawSlash) : null);
            if (exact) return ok(exact) ? exact : null;
        }
        if (raw.includes('?')) {
            for (const it of this.items || []) {
                if (!it) continue;
                const uk = String(it.key || '').split('#')[0];
                const uu = String(it.url || '').split('#')[0];
                if (uk === raw || uu === raw || (rawSlash && (uk === rawSlash || uu === rawSlash))) return ok(it) ? it : null;
            }
        }
        const start = raw.split('?')[0].trim();
        if (!start || BAD_KEYS.has(start)) return null;
        // Query-keyed endpoints like /thumbnail?type=avatar&file=... must never collapse to the first card.
        const isThumb = raw.includes('?') && /^\/?thumbnail$/i.test(start);
        const direct = q => {
            if (!q || BAD_KEYS.has(q)) return null;
            const ql = q.toLowerCase();
            const rel = q.replace(/^.*?\/user\/images\//i, '').replace(/^user\/images\//i, '');
            const pk = splitKey(rel) || splitKey(q);
            const ck = pk ? keyOf(pk.folder, pk.file) : '';
            const live = x => (x && ((this.byKey && this.byKey.get(x.key) === x) || (this.byId && this.byId.get(x.id) === x) || (this.items && this.items.includes(x)))) ? x : null;
            const hit = live(this.byAssetId && (this.byAssetId.get(q) || this.byAssetId.get(ql)))
                || (this.byKey && (this.byKey.get(q) || (ck && this.byKey.get(ck)) || (rel && this.byKey.get(rel))))
                || (this.byId && (this.byId.get(q) || this.byId.get(ql)))
                || live(this.byAlias && (this.byAlias.get(q) || this.byAlias.get(ql) || (ck && this.byAlias.get(ck))));
            if (hit) return hit;
            for (const it of this.items || []) {
                if (!it) continue;
                const uRaw = String(it.url || '').split('#')[0];
                const u = uRaw.split('?')[0];
                const urlHit = uRaw === q || (!/^\/?thumbnail$/i.test(u) && u === q);
                if (it.assetId === q || (it.assetId && it.assetId.toLowerCase() === ql) || it.key === q || (ck && it.key === ck) || it.id === q || (it.id && it.id.toLowerCase() === ql) || urlHit) return it;
                if (Array.isArray(it.aliases) && it.aliases.some(a => a === q || String(a).toLowerCase() === ql)) return it;
            }
            return null;
        };
        const redirects = (this.store && this.store.redirects) || null;
        const aliases = (this.store && this.store.aliases) || null;
        let cur = isThumb ? raw : start;
        const seen = new Set();
        for (let hop = 0; hop < 6; hop++) {
            if (!cur || seen.has(cur) || BAD_KEYS.has(cur)) break;
            seen.add(cur);
            const hit = direct(cur);
            if (hit) return ok(hit) ? hit : null;
            const rel = cur.replace(/^.*?\/user\/images\//i, '').replace(/^user\/images\//i, '');
            const pk = splitKey(rel) || splitKey(cur);
            const ck = pk ? keyOf(pk.folder, pk.file) : '';
            const cl = cur.toLowerCase();
            const pick = map => {
                if (!map || typeof map !== 'object') return '';
                for (const k of [cur, ck, rel, cl]) {
                    if (k && !BAD_KEYS.has(k) && hasOwn(map, k) && typeof map[k] === 'string' && map[k]) return map[k];
                }
                return '';
            };
            const next = pick(redirects) || pick(aliases);
            if (!next) break;
            const nextNoHash = next.split('#')[0].trim();
            cur = /^\/?thumbnail\?/i.test(nextNoHash) ? nextNoHash : nextNoHash.split('?')[0].trim();
        }
        return null;
    }

    /** Pictures for one owner (live ones only: not hidden, not a tidied duplicate). */
    of(owner, kinds) { return this.items.filter(it => it.owner === owner && !it.hidden && !it.dupOf && (!kinds || kinds.includes(it.kind))); }
    /** Pictures someone holds without owning them (shared with them by a photo rule). */
    heldBy(id) { return this.items.filter(it => !it.hidden && !it.dupOf && it.owner !== id && (it.holders || []).some(h => (typeof h === 'string' ? h : h && h.id) === id)); }
    get inbox() { return this.items.filter(it => it.status === 'inbox' && !it.hidden && !it.dupOf && it.src !== 'sprite'); }

    /**
     * Engine fallback after the PhoneSim folders: need = ['profile','avatar'] | ['profile','wallpaper-day'|'wallpaper-night'] | ['photo', id]
     */
    find(owner, need) {
        if ((!this.items.length && !this.byId.size) || !need || !need.length) return '';
        const [a, b] = need.map(x => String(x).toLowerCase());
        if (a === 'photo') { const it = this.resolve(String(need[1] ?? b), { includeHidden: true }); return it ? (it.url || it.key || '') : ''; }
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
