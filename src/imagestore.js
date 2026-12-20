// Image store: knows which files exist in the PhoneSim folders and picks the best one for a request.
//
// Folders (v4.26, see vault.js): PhoneSim_chat_<chat id>/ (this chat) and PhoneSim_library/ (opt-in, every chat).
// File names start with the owner: <owner>__<levels>. Pre-4.26 folders (PhoneSim_<chatKey>_<owner>, PhoneSim_<owner>)
// are still read, after the new ones, until Reorganize moves their files.
// Levels are joined by "__". A request names the levels it needs (e.g. ["profile", "avatar"]);
// any extra level in a file name is a condition (app id, day/night, screen effect, event id, quest stage…)
// that must be active for the file to be used. The file with the most matching conditions wins.

import { chatFolder, LIB_FOLDER, isNewFolder, ownerTag, keyOf } from './vault.js';
const ctx = () => SillyTavern.getContext();
const EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

export function chatKeyFor(chatId) {
    const raw = String(chatId || 'nochat');
    let h = 0; for (let i = 0; i < raw.length; i++) h = (Math.imul(31, h) + raw.charCodeAt(i)) | 0;
    const tag = (h >>> 0).toString(36).slice(0, 4);
    const name = raw.replace(/\s*-\s*\d{4}-\d{1,2}-\d{1,2}.*$/, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'chat';
    return `${name}-${tag}`;
}
export const folderFor = (scope, owner, chatKey) => scope === 'chat' ? `PhoneSim_${chatKey}_${owner || 'shared'}` : `PhoneSim_${owner || 'shared'}`;

export class ImageStore {
    constructor() { this.folders = null; this.files = new Map(); this.loading = null; this.chatKey = ''; this.chatId = ''; this.onChange = null; this.aliases = new Map(); }
    /** Other names a stored file answers to (one file, several roles: e.g. a photo that is also someone's avatar). files index: { key: { aliases: [name.ext] } } */
    setAliases(filesIndex) { const a = new Map(); for (const [k, f] of Object.entries(filesIndex || {})) { if (!f || !Array.isArray(f.aliases) || !f.aliases.length) continue; let s = String(k).replace(/^\/user\/images\//, ''); try { s = decodeURIComponent(s); } catch (e) { /* keep */ } const i = s.indexOf('/'); if (i < 0) continue; const folder = s.slice(0, i), real = s.slice(i + 1); const m = a.get(folder) || new Map(); f.aliases.forEach(n => m.set(n, real)); a.set(folder, m); } this.aliases = a; }
    /** chatKey: the pre-4.26 key (old folders); chatId: the picture id kept in the chat's metadata. */
    setChat(chatKey, chatId = '') { this.chatKey = chatKey; this.chatId = chatId; }
    get chatFolder() { return this.chatId ? chatFolder(this.chatId) : ''; }
    /** Read which PhoneSim folders exist and their files (one request per existing folder). */
    async refresh() {
        if (this.loading) return this.loading;
        this.loading = (async () => {
            try {
                const c = ctx(); const h = c.getRequestHeaders();
                const r = await fetch('/api/images/folders', { method: 'POST', headers: h, body: '{}' });
                const all = r.ok ? await r.json() : [];
                const mine = (all || []).map(String).filter(f => /^PhoneSim_/.test(f));
                const files = new Map();
                await Promise.all(mine.map(async f => {
                    try { const x = await fetch('/api/images/list', { method: 'POST', headers: h, body: JSON.stringify({ folder: f }) }); files.set(f, x.ok ? (await x.json()).map(String) : []); } catch (e) { files.set(f, []); }
                }));
                this.folders = new Set(mine); this.files = files;
                if (this.onChange) this.onChange();
            } catch (e) { console.warn('[Phone Sim] image folders', e); } finally { this.loading = null; }
        })();
        return this.loading;
    }
    get ready() { return !!this.folders; }
    /** Remember a file we just saved without re-reading the folder. */
    add(folder, file) { if (!this.folders) return; this.folders.add(folder); const l = this.files.get(folder) || []; if (!l.includes(file)) l.push(file); this.files.set(folder, l); }
    /**
     * Best file for `need` levels (e.g. ['profile','avatar'] or ['photo','beach-selfie']) for an owner.
     * tokens: active conditions (lowercase). Returns a URL path or ''.
     */
    find(owner, need, tokens = []) {
        if (!this.folders) return '';
        const want = need.map(x => String(x).toLowerCase());
        const act = new Set(tokens.map(t => String(t).toLowerCase()));
        const tag = ownerTag(owner);
        // [folder, owner level the file name must start with ('' = none: pre-4.26 folders)]
        const order = [];
        if (this.chatFolder) order.push([this.chatFolder, tag]);
        order.push([LIB_FOLDER, tag]);
        if (tag !== '_shared') { if (this.chatFolder) order.push([this.chatFolder, '_shared']); order.push([LIB_FOLDER, '_shared']); }
        const lo = owner && owner !== 'shared' ? owner : 'shared';
        order.push([folderFor('chat', lo, this.chatKey), ''], [folderFor('story', lo), '']);
        if (lo !== 'shared') order.push([folderFor('chat', 'shared', this.chatKey), ''], [folderFor('story', 'shared'), '']);
        // the file with the most matching conditions wins; on a tie, the earlier folder (this chat, then library, then old folders)
        let win = null, winScore = -1;
        for (const [f, own] of order) {
            const al = this.aliases.get(f); const list = al ? [...(this.files.get(f) || []), ...[...al.keys()].filter(n => (this.files.get(f) || []).includes(al.get(n)))] : this.files.get(f); if (!list || !list.length) continue;
            let best = null, bestScore = -1;
            for (const file of list) {
                let parts = file.replace(EXT_RE, '').toLowerCase().split('__');
                if (own) { if (parts[0] !== own) continue; parts = parts.slice(1); }
                const pool = [...parts]; let ok = true;
                for (const w of want) { const i = pool.indexOf(w); if (i < 0) { ok = false; break; } pool.splice(i, 1); }
                if (!ok) continue;
                if (pool.some(p => !act.has(p))) continue; // a condition that isn't active
                if (pool.length > bestScore) { best = file; bestScore = pool.length; }
            }
            if (best && bestScore > winScore) { win = keyOf(f, (al && al.get(best)) || best); winScore = bestScore; }
        }
        return win || '';
    }
    /** Every file in the new-layout folders this chat reads: [{ folder, file, key }]. */
    mine() { const out = []; for (const f of [this.chatFolder, LIB_FOLDER]) if (f) (this.files.get(f) || []).forEach(file => out.push({ folder: f, file, key: keyOf(f, file) })); return out; }
    has(folder, file) { return (this.files.get(folder) || []).includes(file); }
    remove(folder, file) { const l = this.files.get(folder); if (l) this.files.set(folder, l.filter(x => x !== file)); }
}