// Image store: knows which files exist in the PhoneSim folders and picks the best one for a request.
//
// Folders (SillyTavern's image API allows one level, so the scope is in the folder name):
//   PhoneSim_<chatKey>_<owner>/   this chat (owner = character id or "shared")
//   PhoneSim_<owner>/             the story / all chats
//   PhoneSim_shared/              global (memes, overlays, ui)
// File names are levels joined by "__". A request names the levels it needs (e.g. ["profile", "avatar"]);
// any extra level in a file name is a condition (app id, day/night, screen effect, event id, quest stage…)
// that must be active for the file to be used. The file with the most matching conditions wins.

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
    constructor() { this.folders = null; this.files = new Map(); this.loading = null; this.chatKey = ''; this.onChange = null; }
    setChat(chatKey) { if (chatKey !== this.chatKey) { this.chatKey = chatKey; } }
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
        const order = [folderFor('chat', owner, this.chatKey), folderFor('story', owner)];
        if (owner !== 'shared') order.push(folderFor('chat', 'shared', this.chatKey), folderFor('story', 'shared'));
        // the file with the most matching conditions wins; on a tie, the more specific folder (this chat first)
        let win = null, winScore = -1;
        for (const f of order) {
            const list = this.files.get(f); if (!list || !list.length) continue;
            let best = null, bestScore = -1;
            for (const file of list) {
                const parts = file.replace(EXT_RE, '').toLowerCase().split('__');
                const pool = [...parts]; let ok = true;
                for (const w of want) { const i = pool.indexOf(w); if (i < 0) { ok = false; break; } pool.splice(i, 1); }
                if (!ok) continue;
                if (pool.some(p => !act.has(p))) continue; // a condition that isn't active
                if (pool.length > bestScore) { best = file; bestScore = pool.length; }
            }
            if (best && bestScore > winScore) { win = `/user/images/${encodeURIComponent(f)}/${encodeURIComponent(best)}`; winScore = bestScore; }
        }
        return win || '';
    }
}
