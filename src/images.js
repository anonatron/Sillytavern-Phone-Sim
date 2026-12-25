// Optional picture generation (OFF by default). Finds photo slots in phone content, writes prompts, and
// generates them through SillyTavern's own Image Generation extension (/imagine) or an OpenAI-compatible endpoint.

export const IMAGE_USES = [
    ['photos', 'Photos sent in chats ([SOCIAL:…])'],
    ['posts', 'Social posts with a picture'],
    ['news', 'News & app pictures'],
    ['portraits', 'Contact portraits (on request)'],
    ['wallpapers', 'Wallpapers (on request)'],
];
export const IMAGE_BACKENDS = [['st', 'SillyTavern Image Generation (/imagine)'], ['custom', 'OpenAI-compatible endpoint']];
export const IMAGE_APPROVAL = [['ask', 'Ask me first (edit the prompt)'], ['auto', 'Generate automatically'], ['manual', 'Only when I press Generate']];

export function defaultImageSettings() {
    return {
        enabled: false,
        backend: 'st', customUrl: '', customKey: '', customModel: '', size: '768x1024',
        uses: { photos: true, posts: true, news: false, portraits: true, wallpapers: true },
        approval: 'ask',
        perTurn: 1, perDay: 6,
        promptMode: 'ai',           // ai = the phone AI writes the prompt; template = style + description + looks
        style: 'candid smartphone photo, natural light, realistic',
        negative: 'text, watermark, logo, deformed hands, extra fingers, blurry',
        folder: 'PhoneSim',
        autoMissing: false,         // v4.52: make a picture for any [SOCIAL:id] / [EMOJI:id] tag that has none
        autoMissingMax: 2,          // most missing pictures made per message
        adultNameTag: true,         // v4.59: "1girl"/"1boy" is followed by "adult <name>" in picture prompts
        queue: false,               // add "a photo was generated" to the Story Queue (off: the photo's text already is)
    };
}

/** "alex-rooftop-selfie" -> "alex rooftop selfie" */
export const idToWords = id => String(id || '').replace(/\.(png|jpe?g|webp)$/i, '').replace(/[-_]+/g, ' ').trim();
const isPath = v => /[/.]/.test(String(v || ''));

/**
 * Photo slots in parsed threads + feeds that have no picture yet.
 * threads: [{ owner, lines:[{ kind, social, text, cfg }] }] (engine parse output), feeds: { owner: { app: [items] } }
 */
export function findSlots({ threads = [], feeds = {}, images = {}, uses = {}, exists = null }) {
    const out = new Map();
    const hasOwn = (o, k) => !!(o && Object.prototype.hasOwnProperty.call(o, k) && o[k]);
    const add = (id, use, owner, near) => {
        const k = String(id || '').trim().toLowerCase(); if (!k || isPath(k) || hasOwn(images, k) || (exists && exists(k, owner)) || out.has(k) || !uses[use]) return;
        out.set(k, { id: k, use, owner, desc: idToWords(k), near: String(near || '').slice(0, 400) });
    };
    for (const th of threads) {
        const msgs = th.messages || [];
        msgs.forEach((m, i) => {
            if (m.kind !== 'social' || !m.social || m.social.type !== 'IMAGE') return;
            const near = msgs.slice(Math.max(0, i - 3), i + 3).filter(x => x.kind === 'text').map(x => `${(x.cfg && x.cfg.handle) || ''}: ${x.text}`).join('\n');
            add(m.social.trigger, 'photos', (m.cfg && m.cfg.id) || (th.owner && th.owner.id), near);
        });
    }
    for (const [owner, apps] of Object.entries(feeds || {})) {
        for (const [app, items] of Object.entries(apps || {})) {
            (items || []).forEach(it => {
                if (!it || typeof it !== 'object' || !it.img) return;
                const use = app === 'social' ? 'posts' : (app === 'gallery' || app === 'camera' ? 'photos' : 'news');
                add(it.img, use, it.by || owner, [it.title, it.text, it.body, it.caption].filter(Boolean).join(' · '));
            });
        }
    }
    return [...out.values()];
}

/** Prompt without an AI call. */
export function templatePrompt(slot, s, looks) {
    return [s.style, slot.desc, looks].filter(Boolean).join(', ').replace(/\s+/g, ' ').trim();
}

/** Within the caps? log = [{ turn, day }] */
export function underCaps(log, s, { turn, day }) {
    const t = (log || []).filter(x => x.turn === turn).length;
    const d = (log || []).filter(x => x.day === day).length;
    return (!s.perTurn || t < s.perTurn) && (!s.perDay || d < s.perDay);
}

/** /imagine is a slash command; keep the prompt from breaking the command line or injecting leading named args. */
export function slashSafe(t) {
    const s = String(t || '').replace(/\\/g, ' ').replace(/[|]/g, ',').replace(/\{/g, '(').replace(/\}/g, ')').replace(/"/g, "'").replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const parts = s.split(' ');
    for (let i = 0; i < parts.length; i++) {
        if (/^[a-zA-Z0-9_.-]+=/.test(parts[i])) {
            const bareEq = /^[a-zA-Z0-9_.-]+=$/.test(parts[i]);
            parts[i] = parts[i].replace(/=/g, ':');
            if (bareEq && parts[i + 1] && !/^[a-zA-Z0-9_.-]+=/.test(parts[i + 1])) i++;
        } else if (parts[i + 1] && parts[i + 1].startsWith('=') && /^[a-zA-Z0-9_.-]+$/.test(parts[i])) {
            const bareEq = parts[i + 1] === '=';
            parts[i + 1] = parts[i + 1].replace(/=/g, ':');
            i += (bareEq && parts[i + 2] && !/^[a-zA-Z0-9_.-]+=/.test(parts[i + 2])) ? 2 : 1;
        } else {
            break;
        }
    }
    return parts.join(' ');
}

export function customEndpoint(url) {
    const u = String(url || '').trim().replace(/\/+$/, '');
    return /\/images\/generations$/.test(u) ? u : u + (/\/v\d+$/.test(u) ? '' : '/v1') + '/images/generations';
}

export const fileSafe = id => String(id || 'photo').toLowerCase().replace(/[^a-z0-9-_]+/g, '-').slice(0, 60) || 'photo';
