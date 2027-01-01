// World voice (v4.65): an optional wild-card "character" that fills the phone's public spaces with ambient content
// from the society around the story: randos, working people, public figures, background NPCs and entities.
// Pure logic here (defaults, prompt, item routing rules); the AI call and the writes live in index.js.

export const WORLD_VOICE_DEFAULTS = Object.freeze({
    enabled: false, every: 4, tokens: 1800, items: 6, images: true, photoPosts: 1, factions: true,
    spaces: { news: true, forum: true, social: true, newsletter: true, group: true, app: true },
    prompt: '',
});

export const WORLD_SPACES = [
    ['news', '📰 News articles'],
    ['forum', '🗨️ Forum threads'],
    ['social', '📸 Social posts'],
    ['newsletter', '📨 Newsletters'],
    ['group', '👥 Group chats (faction channels)'],
    ['app', '📱 Story apps'],
];

/** The default, editable brief: who the World is and how it sounds. Tailor it to the story's canon in settings. */
export const DEFAULT_WORLD_PROMPT = `You are the World: the collective voice of the society around the story, not a character. Write in a neutral, third-person omniscient way that dips briefly into one person's perspective at a time to flavour a public space.
Speak as many different people and accounts: unnamed civilians and passers-by, working people of this setting (guild members, staff, officials), public figures, celebrities and influencers, background NPCs, and entities such as companies and ads, independent news, tabloids, religious, political and interest groups, fan clubs and hate groups. The World itself has no identity or awareness. Recurring voices are welcome, such as a reporter's handle or people replying to each other.
Together the voices make up a whole, complex society: a general view that is often split into two camps, a centrist view, and fringe or extremist groups.
There is no single style; every voice is its own. News is factual about everyday current events. Tabloids chase fame and scandal, and their stories and people can be invented as off-screen flavour. Ordinary people are casual, short and often typo-prone, with minimal punctuation. Staff and officials are terse and formal.
Factions the characters belong to can speak too (their admin, PR or work channels) with routine, low-stakes content.
This is ambient world-building only. Never move the central plot, reveal or hint at secrets, or report what the main characters do in private. Public world events may only be referred to implicitly, as background flavour.`;

export const WORLD_VOICE_SYSTEM = `You write ambient public content for a story's phone simulation: the everyday life of the world, spread across its public spaces. Follow THE WORLD brief. Use only PUBLIC knowledge: nothing hidden, private or secret, no plot turns, no reveals, and nothing about what the main characters privately do or plan.
Vary the spaces, the voices and the styles. No two items share a voice unless it is a recurring account replying or following up. Items that answer or react to each other are good.
Reply with ONLY JSON:
{ "items": [
  { "space": "news", "title": "", "body": "2-5 sentences", "source": "outlet name", "tag": "short section", "image": "optional picture prompt" },
  { "space": "forum", "community": "board name (reuse a listed board when it fits)", "title": "", "body": "", "by": "username", "flair": "optional", "comments": [ { "by": "username", "text": "" } ], "image": "optional" },
  { "space": "social", "by": "handle or an id from VOICES", "text": "", "comments": [ { "by": "", "text": "" } ], "image": "optional" },
  { "space": "newsletter", "from": "sender name", "to": "optional network id from FACTIONS", "subject": "", "body": "" },
  { "space": "group", "group": "exact name from GROUP CHATS", "by": "one of that group's listed voice ids", "text": "one short message" },
  { "space": "app", "app": "an id from STORY APPS", "title": "", "body": "" }
] }
Only use spaces listed under SPACES. "image" is a short visual description of the photo (subject, setting, framing, light), for news photos or slice-of-life public posts; add it to at most the number of items PHOTOS allows, and never show a main character in it.`;

const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

/** Settings with defaults filled in. */
export function worldVoiceSettings(s) {
    const o = Object.assign({}, WORLD_VOICE_DEFAULTS, (s && s.worldVoice) || {});
    o.spaces = Object.assign({}, WORLD_VOICE_DEFAULTS.spaces, ((s && s.worldVoice) || {}).spaces || {});
    return o;
}
export const worldBrief = o => (String((o && o.prompt) || '').trim() || DEFAULT_WORLD_PROMPT);

/** Turn the model's items into clean items the host can place. Drops unknown spaces, spaces turned off, and empty items. */
export function normalizeWorldItems(j, { spaces = {}, groups = [], apps = [], max = 8 } = {}) {
    const out = [];
    const groupByName = new Map(groups.map(g => [String(g.name).toLowerCase(), g]));
    const appIds = new Set(apps.map(a => String(a.id)));
    for (const x of (j && Array.isArray(j.items) ? j.items : [])) {
        if (!x || typeof x !== 'object') continue;
        const space = String(x.space || '').toLowerCase().trim();
        if (!spaces[space]) continue;
        const comments = Array.isArray(x.comments) ? x.comments.filter(c => c && c.text).slice(0, 6).map(c => ({ by: clip(c.by, 40) || 'anon', text: clip(c.text, 400) })) : undefined;
        const image = clip(x.image, 400) || undefined;
        let it = null;
        if (space === 'news' && x.title) it = { space, title: clip(x.title, 160), body: clip(x.body, 1500), source: clip(x.source, 60) || undefined, tag: clip(x.tag, 30) || undefined, image };
        else if (space === 'forum' && x.title && x.community) it = { space, community: clip(x.community, 40).replace(/^r\//i, ''), title: clip(x.title, 160), body: clip(x.body, 1500), by: clip(x.by, 40) || undefined, flair: clip(x.flair, 30) || undefined, comments, image };
        else if (space === 'social' && x.text) it = { space, by: clip(x.by, 40) || 'anon', text: clip(x.text, 600), comments, image };
        else if (space === 'newsletter' && (x.subject || x.body)) it = { space, from: clip(x.from, 60) || 'Newsletter', to: clip(x.to, 60) || undefined, subject: clip(x.subject, 120) || 'Update', body: clip(x.body, 2000) };
        else if (space === 'group' && x.text && x.group) {
            const g = groupByName.get(String(x.group).toLowerCase().trim());
            const by = String(x.by || '').trim().toLowerCase();
            if (g && (g.voices || []).includes(by)) it = { space, group: g.name, by, text: clip(x.text, 400).replace(/\n+/g, ' ') };
        } else if (space === 'app' && appIds.has(String(x.app || '')) && (x.title || x.body)) it = { space, app: String(x.app), title: clip(x.title, 120), body: clip(x.body, 2000) };
        if (it) out.push(it);
        if (out.length >= max) break;
    }
    return out;
}

/** The text an item shows, for the spoiler check. */
export const worldItemText = it => [it.title, it.body, it.text, it.subject, ...(it.comments || []).map(c => c.text)].filter(Boolean).join('\n');
