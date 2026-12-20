/**
 * NPCs and scene privacy (v4.29). Pure helpers, no AI calls.
 * - The roster is the cast entries of kind "npc" (role, places, networks, tags, handle; a long bio is optional).
 * - scoreNpcs ranks them for one moment: shared networks, the current place, active events/news, recent mentions, variety.
 * - rateScene says whether the scene is private, semi-public or public; unknown counts as private.
 */
export const NPC_DEFAULTS = { enabled: true, narrator: true, narratorMax: 1, phoneMax: 3, privacy: 'auto', offscreen: 'auto', offscreenMax: 3, promoteAfter: 5 };

export function npcSettings(s) {
    if (!s.npcs) s.npcs = JSON.parse(JSON.stringify(NPC_DEFAULTS));
    for (const [k, v] of Object.entries(NPC_DEFAULTS)) if (s.npcs[k] === undefined) s.npcs[k] = v;
    return s.npcs;
}

const low = t => String(t || '').toLowerCase();
const STOP = new Set(['the', 'and', 'with', 'from', 'that', 'this', 'their', 'near', 'room', 'area', 'place', 'side', 'street']);
const words = t => low(t).split(/[^a-z0-9']+/).filter(w => w.length > 2 && !STOP.has(w));
const listOf = v => Array.isArray(v) ? v : String(v || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);

const PRIVATE_RE = /\b(bed(room)?|apartment|flat|home|house|bath(room)?|shower|in (?:his|her|their|my|your) (?:car|room)|car\b|dorm room|hotel room|alone|kiss(?:ed|ing)?|undress|whisper(?:ed|s)? in|under the covers|living room|couch|sofa|private room|safehouse)\b/i;
const SEMI_RE = /\b(office|workplace|meeting|briefing|party|classroom|break ?room|locker room|staff|headquarters|\bhq\b|agency|studio|backstage|kitchen|clinic|lab|dinner table|gathering)\b/i;
const PUBLIC_RE = /\b(street|road|caf[eé]|coffee shop|restaurant|bar|pub|park|station|platform|train|bus|mall|market|plaza|square|school hall|hallway|campus|festival|concert|stadium|arena|gym|club|lobby|beach|crowd|shop|store|airport|hospital waiting|library|museum|downtown|sidewalk|subway|event|fair)\b/i;

/** { rating: 'private'|'semi'|'public'|'unknown', why, place } from the switch, the DES location and the latest story text. */
export function rateScene({ override = 'auto', desLocation = '', text = '' } = {}) {
    if (override === 'private' || override === 'public' || override === 'semi') return { rating: override, why: 'set by you', place: desLocation };
    const loc = String(desLocation || ''); const recent = String(text || '').slice(-1500);
    for (const [src, t] of [['tracker location', loc], ['the story', recent]]) {
        if (!t) continue;
        if (PRIVATE_RE.test(t)) return { rating: 'private', why: `${src}: “${(t.match(PRIVATE_RE) || [''])[0]}”`, place: loc };
        if (PUBLIC_RE.test(t)) return { rating: 'public', why: `${src}: “${(t.match(PUBLIC_RE) || [''])[0]}”`, place: loc || (t.match(PUBLIC_RE) || [''])[0] };
        if (SEMI_RE.test(t)) return { rating: 'semi', why: `${src}: “${(t.match(SEMI_RE) || [''])[0]}”`, place: loc || (t.match(SEMI_RE) || [''])[0] };
    }
    return { rating: 'unknown', why: 'not clear yet (treated as private)', place: loc };
}

/**
 * Rank NPCs for this moment. Returns [{ id, score, why: [...] }] best first.
 * env: { cast, present: [ids], pov, place, recentText, eventText, used: { id: turn }, turn }
 */
export function scoreNpcs(env) {
    const cast = env.cast || {}; const present = new Set([...(env.present || []), env.pov].filter(Boolean));
    const nets = new Set(); present.forEach(id => Object.keys((cast[id] || {}).networks || {}).forEach(n => nets.add(n)));
    const placeW = new Set(words(env.place)); const recent = low(env.recentText); const events = low(env.eventText);
    const out = [];
    for (const [id, c] of Object.entries(cast)) {
        if (!c || c.kind !== 'npc' || present.has(id) || c.pending || c.blocked) continue;
        const names = [c.name, c.handle, ...(c.aliases || [])].filter(Boolean).map(low);
        let score = 0; const why = [];
        const shared = Object.keys(c.networks || {}).filter(n => nets.has(n)); if (shared.length) { score += 3; why.push('same network'); }
        const linked = [...present].some(p => ((cast[p] || {}).rel || {})[id] || (c.rel || {})[p]); if (linked) { score += 2; why.push('knows someone here'); }
        const places = listOf(c.places); const atPlace = placeW.size && places.some(pl => words(pl).some(w => placeW.has(w))); if (atPlace) { score += 3; why.push('frequents this place'); }
        if (names.some(n => n.length > 2 && events.includes(n))) { score += 2; why.push('in the news or an event'); }
        if (names.some(n => n.length > 2 && recent.includes(n))) { score += 2; why.push('mentioned recently'); }
        const last = (env.used || {})[id]; if (last != null && env.turn - last < 4) { score -= 2; why.push('used lately'); }
        if (score > 0) out.push({ id, score, why, atPlace: !!atPlace, linked: !!(linked || shared.length) });
    }
    return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** Who the narrator may mention as "around": none in private scenes, linked ones in semi-public, place regulars in public. */
export function narratorPicks(scored, rating, max = 1) {
    if (rating === 'public') return scored.filter(x => x.atPlace || x.score >= 5).slice(0, max);
    if (rating === 'semi') return scored.filter(x => x.linked).slice(0, max);
    return [];
}
