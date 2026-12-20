/**
 * Continuity watcher (v4.23): reads new story replies and keeps relationships and profiles in step.
 * Changes the story states or shows are applied at once (with undo); implied ones and anything the user
 * set by hand wait in the "Story updates" list for an OK.
 */
import { mirrorRel } from './profiles.js';
import { FEELS, applyFeel, openThreads } from './web.js';
import { isSecretName, containsSecretName } from './names.js';
import { threadParties, normalizeThread } from './arcs.js';

export const DETAIL_FIELDS = ['bio', 'texting', 'look', 'aliases', 'kind', 'emoji'];
const KINDS = ['rel', 'num', 'nick', 'detail', 'network', 'person', 'feel', 'know', 'thread', 'met', 'belief', 'flag'];
const CERT = ['stated', 'shown', 'implied'];
const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
let seq = 0;
const newId = () => 'w' + Date.now().toString(36) + (seq++).toString(36);

export function watchState(m) {
    const w = m.watcher || (m.watcher = {});
    if (!Array.isArray(w.pending)) w.pending = [];
    if (!Array.isArray(w.log)) w.log = [];
    if (typeof w.lastMes !== 'number') w.lastMes = -1;
    if (typeof w.since !== 'number') w.since = 0;
    if (!Array.isArray(w.rejected)) w.rejected = [];
    else if (w.rejected.some(k => typeof k === 'string' && k.endsWith('|[object object]'))) w.rejected = w.rejected.filter(k => !(typeof k === 'string' && k.endsWith('|[object object]')));
    if (!Array.isArray(w.flags)) w.flags = []; // possible continuity slips: shown to you, never fixed for you // changes you undid or dismissed are not suggested again
    return w;
}

/** The pin a change would touch: user edits pin these, and the watcher then asks instead of changing them. */
export function pinKey(ch) {
    if (ch.kind === 'rel' || ch.kind === 'num' || ch.kind === 'nick') return `${ch.kind}:${ch.b}`;
    if (ch.kind === 'detail') return ch.field;
    if (ch.kind === 'network') return `net:${ch.net}`;
    if (ch.kind === 'feel') return `feel:${ch.b}`;
    if (ch.kind === 'know') return `know:${ch.b}`;
    if (ch.kind === 'thread') return `thread:${threadParties(ch).sort().join('+')}`;
    if (ch.kind === 'belief') return 'beliefs';
    return '';
}
export const isPinned = (c, key) => !!(c && key && (c.userSet || {})[key]);
export function pin(c, key) { if (c && key) (c.userSet = c.userSet || {})[key] = 1; }

/** Records which fields/rows a manual edit touched (compare a before/after copy of the profile). */
export function pinDiff(c, before) {
    for (const f of ['rel', 'num', 'nick', 'feel']) {
        const a = (before && before[f]) || {}, b = c[f] || {};
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) pin(c, `${f}:${k}`);
    }
    for (const f of DETAIL_FIELDS) if (JSON.stringify((before || {})[f]) !== JSON.stringify(c[f])) pin(c, f);
    const na = (before && before.networks) || {}, nb = c.networks || {};
    for (const k of new Set([...Object.keys(na), ...Object.keys(nb)])) if (!!na[k] !== !!nb[k]) pin(c, `net:${k}`);
}

/** Cleans the AI's list: known people only (except new people), known kinds and fields. */
export function normalizeChanges(list, M, mesRange) {
    const out = [];
    const [lo, hi] = mesRange || [0, Infinity];
    for (const r of Array.isArray(list) ? list : []) {
        if (!r || !KINDS.includes(r.kind)) continue;
        const ch = { kind: r.kind, certainty: CERT.includes(r.certainty) ? r.certainty : 'implied', quote: clip(r.quote, 220), why: clip(r.why, 120) };
        const mes = Number(r.mes); ch.mesId = Number.isFinite(mes) && mes >= lo && mes <= hi ? mes : hi;
        if (r.kind === 'person') {
            const name = clip(r.value || r.name || r.a, 60); if (!name || M.resolveId(name)) continue;
            Object.assign(ch, { value: name, bio: clip(r.bio, 300), npc: r.npc !== false });
            out.push(ch); continue;
        }
        if (r.kind === 'flag') { const a0 = M.resolveId(String(r.a || '')); Object.assign(ch, { a: a0 || '', value: clip(r.value || r.text || r.why, 240) }); if (ch.value) out.push(ch); continue; }
        if (r.kind === 'thread') {
            const rawP = [r.a, r.b, ...(Array.isArray(r.parties) ? r.parties : []), ...(Array.isArray(r.with) ? r.with : [])];
            const parties = [...new Set(rawP.map(x => M.resolveId(String(x || ''))).filter(id => id && M.mem.cast[id]))];
            if (parties.length < 2) continue;
            ch.a = parties[0]; ch.b = parties[1]; ch.parties = parties;
            ch.value = clip(r.value || r.text, 160); if (!ch.value) continue;
            ch.action = /close|resolv|settl|done|over/i.test(String(r.action || '')) ? 'close' : 'open';
            if (Array.isArray(r.knowers)) {
                const kn = [...new Set(r.knowers.map(x => {
                    const s = String(x || '').trim();
                    return (s === 'public' || s === '__none__') ? s : M.resolveId(s);
                }).filter(id => id === 'public' || id === '__none__' || (id && M.mem.cast[id])))];
                if (kn.length) ch.knowers = kn;
            }
            if (isSame(M, ch)) continue; out.push(ch); continue;
        }
        const a = M.resolveId(String(r.a || '')); if (!a || !M.mem.cast[a]) continue; ch.a = a;
        if (['feel', 'know', 'met'].includes(r.kind)) {
            const b = M.resolveId(String(r.b || '')); if (!b || b === a || !M.mem.cast[b]) continue; ch.b = b;
            if (r.kind === 'feel') { const src = (r.value && typeof r.value === 'object') ? r.value : r; const d = {}; for (const k of FEELS) { const v = Number(src[k]); if (Number.isFinite(v) && v) d[k] = Math.max(-15, Math.min(15, Math.round(v))); } if (!Object.keys(d).length) continue; ch.value = d; }
            if (r.kind === 'know') { ch.value = clip(r.value || r.text, 200); if (!ch.value) continue; ch.with = (Array.isArray(r.with) ? r.with : []).map(x => M.resolveId(String(x))).filter(Boolean); }
            if (r.kind === 'met') { ch.value = clip(r.place || r.value || '', 60); }
            if (isSame(M, ch)) continue; out.push(ch); continue;
        }
        if (r.kind === 'belief') { ch.value = clip(r.value || r.text, 200); if (!ch.value) continue; ch.b = M.resolveId(String(r.b || r.about || '')) || ''; ch.wrong = r.wrong === true || /^(true|yes)$/i.test(String(r.wrong)); if (isSame(M, ch)) continue; out.push(ch); continue; }
        if (['rel', 'num', 'nick'].includes(r.kind)) {
            const b = M.resolveId(String(r.b || '')); if (!b || b === a || !M.mem.cast[b]) continue; ch.b = b;
            if (r.kind === 'rel') { ch.value = clip(r.type || r.value, 30).toLowerCase(); if (!ch.value) continue; if (r.typeBA) ch.typeBA = clip(r.typeBA, 30).toLowerCase(); const x = ch.a; ch.a = ch.b; ch.b = x; } // v4.36: stored on the side whose life it is: ch.a.rel[ch.b] = what ch.b is to ch.a
            if (r.kind === 'num') ch.value = !/^(no|false|0|off|lost|deleted)$/i.test(String(r.value ?? r.number ?? 'yes'));
            if (r.kind === 'nick') { ch.value = clip(r.value || r.nick, 40); if (!ch.value || isSecretName(M.mem.cast[b], ch.value) || containsSecretName(M.mem.cast[b], ch.value)) continue; }
        } else if (r.kind === 'detail') {
            if (!DETAIL_FIELDS.includes(r.field)) continue; ch.field = r.field;
            ch.value = r.field === 'kind' ? String(r.value || '').toLowerCase() : clip(r.value, r.field === 'emoji' ? 8 : 600);
            if (!ch.value || (r.field === 'kind' && !['character', 'npc', 'entity', 'mystery'].includes(ch.value))) continue;
        } else if (r.kind === 'network') {
            const key = String(r.net || r.value || '').toLowerCase();
            const n = (M.mem.networks || []).find(x => x.id === key || String(x.name || '').toLowerCase() === key); if (!n) continue;
            ch.net = n.id; ch.value = /leave|left|out|quit/i.test(String(r.action || r.value || '')) ? 'leave' : 'join';
        }
        if (isSame(M, ch)) continue;
        out.push(ch);
    }
    return out;
}

function current(M, ch) {
    const c = M.mem.cast[ch.a] || {};
    if (ch.kind === 'rel') return (c.rel || {})[ch.b];
    if (ch.kind === 'num') return (c.num || {})[ch.b];
    if (ch.kind === 'nick') return (c.nick || {})[ch.b];
    if (ch.kind === 'detail') return c[ch.field];
    if (ch.kind === 'network') return (c.networks || {})[ch.net] ? 'join' : 'leave';
}
const low = v => String(v || '').toLowerCase().trim();
function isSame(M, ch) {
    const c = M.mem.cast[ch.a] || {};
    if (ch.kind === 'feel') return !Object.values(ch.value || {}).some(v => v);
    if (ch.kind === 'know') return ((c.knows || {})[ch.b] || []).some(k => low(k.text) === low(ch.value));
    if (ch.kind === 'thread') { const open = openThreads(M.mem, ch.a, ch.b); return ch.action === 'open' ? open.some(t => low(t.text) === low(ch.value)) : !open.length; }
    if (ch.kind === 'met') { const ls = (c.lastSeen || {})[ch.b]; const day = (M.mem.clock || {}).day || null; return !!(ls && ls.day === day && low(ls.place) === low(ch.value)); }
    if (ch.kind === 'belief') return (c.beliefs || []).some(b => low(b.text) === low(ch.value));
    const cur = current(M, ch);
    if (ch.kind === 'detail' && ch.field === 'aliases') { const ca = ((M && M.mem && M.mem.cast) || {})[ch.a]; if (isSecretName(ca, ch.value) || containsSecretName(ca, ch.value)) return true; } // a secret real name is never added as a visible name
    if (ch.kind === 'detail' && ch.field === 'aliases') return (cur || []).some(x => String(x).toLowerCase() === String(ch.value).toLowerCase());
    if (ch.kind === 'num') return cur != null && !!cur === ch.value;
    return cur != null && String(cur).toLowerCase() === String(ch.value).toLowerCase();
}

/** Auto, ask or skip, by the user's mode and the change's certainty and pins. */
export function decide(M, ch, mode) {
    if (mode === 'off') return 'skip';
    if (ch.kind === 'person') return 'ask';
    if (ch.kind === 'flag') return 'flag';
    if (ch.kind === 'belief') return 'ask'; // beliefs change slowly: always your call
    const ca = M.mem.cast[ch.a];
    if (ch.kind === 'detail' && ch.field === 'kind' && ((ca && ca.kind === 'mystery') || ch.value === 'mystery')) return 'ask';
    if (ch.kind === 'thread' && ch.action === 'close') {
        const hit = findOpenThread(M.mem, ch.a, ch.b, ch.value);
        if (!hit) return 'skip';
        if (hit.locked || hit.userSet || hit.by === 'you') return 'ask';
        const hitPs = threadParties(hit);
        const hitKey = `thread:${hitPs.slice().sort().join('+')}`;
        if (hitPs.some(id => isPinned(M.mem.cast[id], hitKey))) return 'ask';
    }
    if (mode !== 'auto' || ch.certainty === 'implied') return 'ask';
    if (isPinned(ca, pinKey(ch))) return 'ask';
    if (ch.kind === 'thread' && threadParties(ch).some(id => isPinned(M.mem.cast[id], pinKey(ch)))) return 'ask';
    if (ch.kind === 'rel' && !ch.typeBA && isPinned(M.mem.cast[ch.b], `rel:${ch.a}`)) return 'auto'; // the mirror is skipped, not the change
    return 'auto';
}

/** One-line description for the review list. */
export function describe(M, ch, nameOf) {
    const nm = id => { const c = M.mem.cast[id]; return (nameOf && nameOf(id)) || (c && (c.name || c.handle)) || id; };
    if (ch.kind === 'person') return `New person: ${ch.value}${ch.bio ? ` (${ch.bio})` : ''}`;
    if (ch.kind === 'rel') return `${nm(ch.b)} is now ${nm(ch.a)}'s ${ch.value}${ch.before && ch.before[0] && ch.before[0].had ? ` (was ${ch.before[0].val})` : ''}`;
    if (ch.kind === 'num') return ch.value ? `${nm(ch.a)} has ${nm(ch.b)}'s number` : `${nm(ch.a)} no longer has ${nm(ch.b)}'s number`;
    if (ch.kind === 'nick') return `${nm(ch.a)} saved ${nm(ch.b)} as “${ch.value}”`;
    if (ch.kind === 'detail') return `${nm(ch.a)}: ${{ bio: 'who they are', texting: 'how they text', look: 'look', aliases: 'new name', kind: 'kind', emoji: 'icon' }[ch.field]} → ${String(ch.value).slice(0, 120)}`;
    if (ch.kind === 'network') { const n = (M.mem.networks || []).find(x => x.id === ch.net); return `${nm(ch.a)} ${ch.value === 'join' ? 'joined' : 'left'} ${(n && n.name) || ch.net}`; }
    if (ch.kind === 'feel') return `${nm(ch.a)} → ${nm(ch.b)}: ${Object.entries(ch.value || {}).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}`;
    if (ch.kind === 'know') return `${nm(ch.a)} now knows about ${nm(ch.b)}: ${ch.value}`;
    if (ch.kind === 'thread') {
        const ps = threadParties(ch).map(nm);
        const who = ps.length > 2 ? `${ps.slice(0, -1).join(', ')} & ${ps[ps.length - 1]}` : ps.join(' & ');
        return ch.action === 'open' ? `Open thread, ${who}: ${ch.value}` : `Resolved between ${who}: ${ch.value}`;
    }
    if (ch.kind === 'met') return `${nm(ch.a)} & ${nm(ch.b)} together${ch.value ? ' at ' + ch.value : ''}`;
    if (ch.kind === 'belief') return `${nm(ch.a)} believes: ${ch.value}${ch.wrong ? ' (mistaken)' : ''}`;
    if (ch.kind === 'flag') return `Possible slip${ch.a ? ` (${nm(ch.a)})` : ''}: ${ch.value}`;
    return ch.kind;
}

function setKey(M, before, id, field, key, val) {
    const c = M.mem.cast[id]; if (!c) return;
    const obj = key == null ? c : (c[field] = c[field] || {});
    const k = key == null ? field : key;
    before.push({ id, field, key, had: Object.prototype.hasOwnProperty.call(obj, k), val: obj[k] === undefined ? undefined : JSON.parse(JSON.stringify(obj[k])) });
    obj[k] = val;
}

function findOpenThread(m, a, b, text) {
    const open = openThreads(m, a, b);
    const q = low(text); if (!q || !open.length) return null;
    const exact = open.find(x => low(x.text) === q); if (exact) return exact;
    const qWords = q.split(/\W+/).filter(w => w.length > 3);
    if (!qWords.length) return null;
    let best = null, bestN = 0;
    for (const x of open) {
        const xt = low(x.text);
        const n = qWords.filter(w => xt.includes(w)).length;
        if (n > bestN) { best = x; bestN = n; }
    }
    return bestN >= Math.min(2, qWords.length) ? best : null;
}

/** Applies a change and returns the log entry (with before-values for undo). */
export function applyChange(M, ch, meta = {}) {
    const before = []; const c = M.mem.cast[ch.a];
    if (ch.kind === 'person') {
        const had = new Set(Object.keys(M.mem.cast || {}));
        const p = M.upsertChar({ name: ch.value, kind: ch.npc ? 'npc' : 'character', bio: ch.bio || '' }, meta.user ? 'user' : 'ai');
        if (!p) return null; ch.a = p.id;
        return logEntry(M, ch, [{ field: 'person', key: p.id, created: !had.has(p.id) }], meta);
    }
    if (!c) return null;
    if (ch.kind === 'rel') {
        const cb = M.mem.cast[ch.b]; if (!cb) return null;
        setKey(M, before, ch.a, 'rel', ch.b, ch.value);
        const mirror = ch.typeBA || mirrorRel(ch.value);
        if (mirror && !isPinned(cb, `rel:${ch.a}`) && (cb.rel || {})[ch.a] !== mirror) setKey(M, before, ch.b, 'rel', ch.a, mirror);
        const day = (M.mem.clock || {}).day || null;
        const add = (x, y, type, prev) => { const p = M.mem.cast[x]; const h = (p.relHistory = p.relHistory || {}); (h[y] = h[y] || []).push({ type, prev: prev || '', day, mesId: ch.mesId, quote: ch.quote || '', wid: meta.wid }); if (h[y].length > 30) h[y].splice(0, h[y].length - 30); };
        add(ch.a, ch.b, ch.value, before[0].val); if (before[1]) add(ch.b, ch.a, mirror, before[1].val);
    } else if (ch.kind === 'feel') { setKey(M, before, ch.a, 'feel', ch.b, applyFeel((c.feel || {})[ch.b], ch.value)); }
    else if (ch.kind === 'know') { const day = (M.mem.clock || {}).day || null; setKey(M, before, ch.a, 'knows', ch.b, [...((c.knows || {})[ch.b] || []), { text: ch.value, with: ch.with || [], mesId: ch.mesId, day }].slice(-20)); }
    else if (ch.kind === 'met') { const v = { day: (M.mem.clock || {}).day || null, place: ch.value || '', mesId: ch.mesId }; setKey(M, before, ch.a, 'lastSeen', ch.b, v); setKey(M, before, ch.b, 'lastSeen', ch.a, Object.assign({}, v)); }
    else if (ch.kind === 'belief') { setKey(M, before, ch.a, 'beliefs', null, [...(c.beliefs || []), { text: ch.value, about: ch.b || '', wrong: !!ch.wrong, mesId: ch.mesId, day: (M.mem.clock || {}).day || null }].slice(-30)); }
    else if (ch.kind === 'thread') {
        const m = M.mem; m.threads = m.threads || [];
        if (ch.action === 'open') { const t = normalizeThread({ id: 't' + Date.now().toString(36) + (seq++).toString(36), a: ch.a, b: ch.b, parties: ch.parties, knowers: ch.knowers, text: ch.value, open: true, since: (m.clock || {}).day || null, mesId: ch.mesId }); m.threads.push(t); before.push({ field: 'thread', key: t.id }); }
        else { const t = findOpenThread(m, ch.a, ch.b, ch.value); if (!t || (t.locked && !meta.user)) return null; before.push({ field: 'threadstate', key: t.id }); t.open = false; t.closed = (m.clock || {}).day || null; }
    }
    else if (ch.kind === 'num') setKey(M, before, ch.a, 'num', ch.b, !!ch.value);
    else if (ch.kind === 'nick') setKey(M, before, ch.a, 'nick', ch.b, ch.value);
    else if (ch.kind === 'detail') setKey(M, before, ch.a, ch.field, null, ch.field === 'aliases' ? [...new Set([...(c.aliases || []), ch.value])] : ch.value);
    else if (ch.kind === 'network') {
        const had = !!(c.networks || {})[ch.net];
        before.push({ id: ch.a, field: 'network', key: ch.net, had, val: had ? JSON.parse(JSON.stringify(c.networks[ch.net])) : undefined });
        if (ch.value === 'join') M.join(ch.a, ch.net); else M.leave(ch.a, ch.net);
    }
    if (meta.user) pin(c, pinKey(ch));
    return logEntry(M, ch, before, meta);
}
function logEntry(M, ch, before, meta) {
    const w = watchState(M.mem);
    const e = Object.assign({}, ch, { id: meta.wid || newId(), before, at: Date.now(), how: meta.user ? 'you' : 'auto' });
    w.log.push(e); if (w.log.length > 80) w.log.splice(0, w.log.length - 80);
    return e;
}

const valKey = v => (v && typeof v === 'object') ? JSON.stringify(Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]))) : String(v ?? '').toLowerCase();
export const changeKey = ch => {
    const ps = ch.kind === 'thread' ? threadParties(ch).sort() : [];
    const multi = ps.length > 2;
    const a = multi ? ps[0] : (ch.a || '');
    const b = multi ? ps[1] : (ch.b || '');
    const extra = multi ? ps.join('+') : (ch.field || ch.net || '');
    return `${ch.kind}|${a}|${b}|${extra}|${valKey(ch.value)}${ch.kind === 'feel' && ch.mesId != null ? '|m' + ch.mesId : ''}`;
};
function reject(w, ch) { const k = changeKey(ch); if (!w.rejected.includes(k)) w.rejected.push(k); if (w.rejected.length > 200) w.rejected.splice(0, w.rejected.length - 200); }
export function undoEntry(M, id, byUser = true) {
    const w = watchState(M.mem); const i = w.log.findIndex(x => x.id === id); if (i < 0) return false;
    const e = w.log[i];
    for (const b of [...(e.before || [])].reverse()) {
        if (b.field === 'person') { if (b.created && b.key && M.mem.cast[b.key] && (byUser || !M.mem.cast[b.key].locked)) { if (typeof M.deleteChar === 'function') M.deleteChar(b.key, false); else delete M.mem.cast[b.key]; } continue; }
        if (b.field === 'thread') { M.mem.threads = (M.mem.threads || []).filter(t => t.id !== b.key || (!byUser && (t.locked || t.userSet))); continue; }
        if (b.field === 'threadstate') { const t = (M.mem.threads || []).find(x => x.id === b.key); if (t) { t.open = true; delete t.closed; } continue; }
        const c = M.mem.cast[b.id]; if (!c) continue;
        if (b.field === 'network') { if (b.had) { c.networks = c.networks || {}; M.join(b.id, b.key); c.networks[b.key] = b.val; } else M.leave(b.id, b.key); continue; }
        const obj = b.key == null ? c : (c[b.field] = c[b.field] || {}); const k = b.key == null ? b.field : b.key;
        if (b.had) obj[k] = b.val; else delete obj[k];
    }
    if (e.kind === 'person' && e.a && M.mem.cast[e.a] && M.mem.cast[e.a].pending) delete M.mem.cast[e.a];
    for (const c of Object.values(M.mem.cast)) for (const [k, list] of Object.entries(c.relHistory || {})) { c.relHistory[k] = list.filter(h => h.wid !== e.id); if (!c.relHistory[k].length) delete c.relHistory[k]; }
    w.log.splice(i, 1);
    if (byUser) reject(w, e);
    return true;
}

/** A message was swiped, edited or deleted: undo what it caused and forget its pending items. Returns how many were undone. */
export function rollbackFrom(M, mesId) {
    const w = watchState(M.mem); let n = 0;
    for (const e of [...w.log].reverse()) if (e.how === 'auto' && e.mesId >= mesId && undoEntry(M, e.id, false)) n++;
    w.pending = w.pending.filter(p => p.mesId < mesId); w.flags = w.flags.filter(f => !(f && f.mesId != null && f.mesId >= mesId));
    if (w.lastMes >= mesId) w.lastMes = mesId - 1;
    return n;
}

/** Puts parsed changes through the mode: applies the auto ones, queues the rest. Returns {applied, asked}. */
export function intake(M, changes, mode) {
    const w = watchState(M.mem); const res = { applied: [], asked: [] };
    for (const ch of changes) {
        if (w.rejected.includes(changeKey(ch))) continue;
        const d = decide(M, ch, mode);
        if (d === 'skip') continue;
        if (d === 'flag') { if (!w.flags.some(f => low(f.value) === low(ch.value))) { w.flags.push(Object.assign({}, ch, { id: newId(), at: Date.now() })); res.flagged = (res.flagged || 0) + 1; } if (w.flags.length > 30) w.flags.splice(0, w.flags.length - 30); continue; }
        if (d === 'auto') { const wid = newId(); const e = applyChange(M, ch, { wid }); if (e) res.applied.push(e); continue; }
        const key = changeKey(ch);
        if (w.pending.some(p => p.key === key)) continue;
        const p = Object.assign({}, ch, { id: newId(), key, at: Date.now() }); w.pending.push(p); res.asked.push(p);
    }
    if (w.pending.length > 60) w.pending.splice(0, w.pending.length - 60);
    return res;
}

export function acceptPending(M, id, edit) {
    const w = watchState(M.mem); const i = w.pending.findIndex(x => x.id === id); if (i < 0) return null;
    const p = w.pending[i]; w.pending.splice(i, 1);
    const ch = Object.assign({}, p, edit || {}); if (ch.kind !== 'person' && isSame(M, ch)) return null;
    const wid = newId(); return applyChange(M, ch, { wid, user: true });
}
export function dismissPending(M, id) { const w = watchState(M.mem); const p = w.pending.find(x => x.id === id); if (!p) return false; reject(w, p); w.pending = w.pending.filter(x => x.id !== id); return true; }
export function dismissFlag(M, id) { const w = watchState(M.mem); const n = w.flags.length; w.flags = w.flags.filter(x => x.id !== id); return w.flags.length < n; }
