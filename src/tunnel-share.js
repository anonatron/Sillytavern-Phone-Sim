// v4.61 TunnelVision hand-off. TunnelVision's post-turn processor already reads every reply and records what changed
// (new facts, tracker updates, scene archives, arcs) in chat_metadata.tunnelvision_postturn. When it is running, Phone
// Sim reuses that work: character memories and the Continuity Watcher only make their AI call when TunnelVision found
// a lasting change since their last run, and the facts it already stored are shown to them so they are not re-extracted.
// Pure helpers; index.js supplies SillyTavern's context.

export const TV_META_KEY = 'tunnelvision_postturn';
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** TunnelVision's own settings object, or null when it is not installed. */
export function tvSettings(extensionSettings) {
    const es = extensionSettings && typeof extensionSettings === 'object' ? extensionSettings : {};
    const t = es.tunnelvision;
    return t && typeof t === 'object' ? t : null;
}
/** Is TunnelVision's post-turn processor on (and extracting facts or updating trackers)? */
export function tvPostTurnOn(extensionSettings) {
    const t = tvSettings(extensionSettings);
    return !!(t && t.globalEnabled !== false && t.postTurnEnabled === true && (t.postTurnExtractFacts !== false || t.postTurnUpdateTrackers !== false));
}
/** Phone Sim setting integrations.tunnel.share: 'auto' (default: when the post-turn processor is on) | 'on' | 'off'. */
export function tvSharing(phoneSettings, extensionSettings) {
    const mode = (phoneSettings && phoneSettings.integrations && phoneSettings.integrations.tunnel && phoneSettings.integrations.tunnel.share) || 'auto';
    if (mode === 'off') return false;
    return tvPostTurnOn(extensionSettings);
}
export function tvState(chatMetadata) { const s = chatMetadata && chatMetadata[TV_META_KEY]; return s && typeof s === 'object' ? s : null; }
export const tvProcessedIdx = chatMetadata => { const s = tvState(chatMetadata); return s && Number.isFinite(Number(s.lastProcessedMsgIdx)) ? Number(s.lastProcessedMsgIdx) : -1; };

const emptyPend = () => ({ facts: 0, trackers: 0, scenes: 0, arcs: 0, refs: [] });
/**
 * Fold TunnelVision's latest run into the pending tallies (one per Phone Sim consumer, e.g. "memories", "watcher").
 * Each run is counted once, keyed by its lastProcessedAt. Returns true when a new run was folded in.
 */
export function harvest(store, chatMetadata, consumers = ['memories', 'watcher']) {
    const s = tvState(chatMetadata); if (!store || !s || !s.lastProcessedAt) return false;
    if (store.seenAt === s.lastProcessedAt) return false;
    store.seenAt = s.lastProcessedAt;
    const r = s.lastResult || {};
    const book = s.rollback && s.rollback.book ? String(s.rollback.book) : '';
    const uids = Array.isArray(r.createdUids) ? r.createdUids : (s.rollback && Array.isArray(s.rollback.createdUids) ? s.rollback.createdUids : []);
    store.pend = store.pend && typeof store.pend === 'object' ? store.pend : {};
    for (const c of consumers) {
        const p = store.pend[c] && typeof store.pend[c] === 'object' ? store.pend[c] : emptyPend();
        p.facts += num(r.factsCreated); p.trackers += num(r.trackersUpdated); p.scenes += r.sceneArchived ? 1 : 0;
        p.arcs += num(r.arcsCreated) + num(r.arcsUpdated) + num(r.arcsResolved);
        if (book) for (const u of uids) { const ref = `${book}::${u}`; if (!p.refs.includes(ref)) p.refs.push(ref); }
        p.refs = p.refs.slice(-40);
        store.pend[c] = p;
    }
    return true;
}
/** Did TunnelVision record anything lasting for this consumer since it last ran? */
export function hasChanges(store, consumer) {
    const p = store && store.pend && store.pend[consumer];
    return !!(p && (p.facts > 0 || p.trackers > 0 || p.scenes > 0 || p.arcs > 0));
}
export function pending(store, consumer) { return (store && store.pend && store.pend[consumer]) || emptyPend(); }
export function clearPending(store, consumer) { if (store && store.pend) store.pend[consumer] = emptyPend(); }
/** Text block of the facts TunnelVision already stored (entries given as { world, uid, comment, content }). */
export function factsBlock(entries, { max = 20, chars = 400 } = {}) {
    const rows = (entries || []).filter(e => e && e.content).slice(-max).map(e => `- ${String(e.comment || '').slice(0, 80)}: ${String(e.content).slice(0, chars)}`);
    return rows.join('\n');
}
