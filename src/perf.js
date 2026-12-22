// Zero-dependency performance helpers: bounded-concurrency async pool,
// memoized validRecords() cache, and deterministic inline iframe signatures.

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

/** Deterministic 32-bit FNV-1a hex hash (matches engine.js hash32 without importing engine.js). */
export function hash32(str) {
    const s = String(str || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
}

function normalizeConcurrency(val) {
    let n;
    if (typeof val === 'number') {
        n = val;
    } else if (typeof val === 'string') {
        const s = val.trim();
        if (!s) return 6;
        n = Number(s);
    } else {
        return 6;
    }
    if (Number.isNaN(n)) return 6;
    if (n === Infinity) return 32;
    if (n === -Infinity) return 1;
    return Math.max(1, Math.min(32, Math.floor(n)));
}

/**
 * Bounded-concurrency async mapper preserving output order.
 * Clamps `concurrency` to 1..32 and stops launching new items when `shouldAbort()` returns true.
 * By default rethrows the first error after active workers settle; pass `captureErrors: true`
 * (or `rethrow: false`) to store `{ error }` in the failing item's slot and keep going.
 */
export async function pool(list, concurrency = 6, fn, opts = {}) {
    if (typeof fn !== 'function') throw new TypeError('pool requires a mapper function');
    const items = Array.isArray(list) ? list : (list == null ? [] : Array.from(list));
    const total = items.length;
    if (!total) return [];
    const o = opts && typeof opts === 'object' ? opts : {};
    const shouldAbort = typeof o.shouldAbort === 'function' ? o.shouldAbort : null;
    const capture = o.rethrow !== undefined ? !o.rethrow : !!o.captureErrors;
    const limit = normalizeConcurrency(concurrency);
    const results = new Array(total).fill(undefined);
    let next = 0;
    let failed = false;
    let firstError;

    const aborted = () => {
        if (failed) return true;
        if (!shouldAbort) return false;
        try {
            return !!shouldAbort();
        } catch (error) {
            if (!failed) {
                failed = true;
                firstError = error;
            }
            return true;
        }
    };
    if (aborted()) {
        if (failed) throw firstError;
        return results;
    }

    const worker = async () => {
        while (next < total) {
            if (aborted()) return;
            const idx = next++;
            try {
                results[idx] = await fn(items[idx], idx);
            } catch (error) {
                if (capture) {
                    results[idx] = { error };
                } else if (!failed) {
                    failed = true;
                    firstError = error;
                    return;
                } else {
                    return;
                }
            }
        }
    };

    const count = Math.min(limit, total);
    const workers = new Array(count);
    for (let i = 0; i < count; i++) workers[i] = worker();
    await Promise.all(workers);
    if (failed) throw firstError;
    return results;
}

const NON_STORY_KINDS = new Set(['user', 'action', 'event', 'rule']);
const EMPTY_CHAT = Object.freeze([]);
const isNonStoryRecord = r => NON_STORY_KINDS.has(r.kind) || String(r.key || '').startsWith('u:');

function sameExtra(snapExtra, curExtra) {
    if (!Array.isArray(curExtra) || !snapExtra) return false;
    if (snapExtra.ref !== curExtra || snapExtra.items.length !== curExtra.length) return false;
    for (let i = 0; i < curExtra.length; i++) {
        if (!Object.is(snapExtra.items[i], curExtra[i])) return false;
    }
    return true;
}

function snapBlockEntry(k, r) {
    if (!r || typeof r !== 'object') return { k, ref: r, isObj: false };
    const isArr = Array.isArray(r.extra);
    return {
        k,
        ref: r,
        isObj: true,
        script: r.script,
        extraIsArr: isArr,
        extra: isArr ? { ref: r.extra, items: r.extra.slice() } : r.extra,
        cleared: r.cleared,
        order: r.order,
        srcHash: r.srcHash,
        at: r.at,
        kind: r.kind,
        key: r.key,
        day: r.day,
        date: r.date,
        pov: r.pov,
        ckey: r.ckey,
        summary: r.summary,
        fallback: r.fallback,
        turn: r.turn,
        sendDate: r.sendDate,
        idx: r.idx,
    };
}

function sameBlockEntry(s, k, r) {
    if (s.k !== k || s.ref !== r) return false;
    if (!s.isObj) return !r || typeof r !== 'object';
    if (!r || typeof r !== 'object') return false;
    if (
        !Object.is(s.script, r.script)
        || !Object.is(s.cleared, r.cleared)
        || !Object.is(s.order, r.order)
        || !Object.is(s.srcHash, r.srcHash)
        || !Object.is(s.at, r.at)
        || !Object.is(s.kind, r.kind)
        || !Object.is(s.key, r.key)
        || !Object.is(s.day, r.day)
        || !Object.is(s.date, r.date)
        || !Object.is(s.pov, r.pov)
        || !Object.is(s.ckey, r.ckey)
        || !Object.is(s.summary, r.summary)
        || !Object.is(s.fallback, r.fallback)
        || !Object.is(s.turn, r.turn)
        || !Object.is(s.sendDate, r.sendDate)
        || !Object.is(s.idx, r.idx)
    ) return false;
    if (s.extraIsArr) return sameExtra(s.extra, r.extra);
    return !Array.isArray(r.extra) && Object.is(s.extra, r.extra);
}

function readMsgSnap(msg) {
    if (!msg || typeof msg !== 'object') return { ref: msg, isObj: false };
    return {
        ref: msg,
        isObj: true,
        mes: msg.mes,
        isSystem: !!msg.is_system,
        swipeId: msg.swipe_id,
        sendDate: msg.send_date,
        name: msg.name,
    };
}

function checkChatSnap(snap, chatArr) {
    if (!snap || snap.ref !== chatArr || snap.items.length !== chatArr.length) {
        return { same: false, read: null, readCount: 0 };
    }
    const items = snap.items;
    const read = new Array(chatArr.length);
    for (let i = 0; i < chatArr.length; i++) {
        const msg = chatArr[i];
        const prev = items[i];
        if (prev.ref !== msg) return { same: false, read, readCount: i };
        const cur = readMsgSnap(msg);
        read[i] = cur;
        if (!cur.isObj) continue;
        if (
            !Object.is(prev.mes, cur.mes)
            || prev.isSystem !== cur.isSystem
            || !Object.is(prev.swipeId, cur.swipeId)
            || !Object.is(prev.sendDate, cur.sendDate)
            || !Object.is(prev.name, cur.name)
        ) return { same: false, read, readCount: i + 1 };
    }
    return { same: true, read, readCount: chatArr.length };
}

function cloneRows(entries) {
    const out = new Array(entries.length);
    for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const row = Object.assign({}, e.src, { _order: e.order });
        if (Array.isArray(e.src.extra)) row.extra = e.src.extra.slice();
        out[i] = row;
    }
    return out;
}

/**
 * Memoize `validRecords(m, chat)` while staying safe against in-place mutations to `m.blocks`
 * or `chat[i]`. Per-message `extractBlocks(msg.mes)` results are cached in a `WeakMap` keyed
 * by message object (plus `mes`, `is_system`, and optional `extractKey` such as `legacyTags`).
 */
export function createValidRecordsCache({ extractBlocks, mesKey, extractKey = null } = {}) {
    if (typeof extractBlocks !== 'function') throw new TypeError('createValidRecordsCache requires extractBlocks');
    if (typeof mesKey !== 'function') throw new TypeError('createValidRecordsCache requires mesKey');
    let msgCache = new WeakMap();
    let last = null;
    let hits = 0;
    let misses = 0;
    let extracts = 0;

    const blocksForMsg = (msg, mes, isSystem, ek) => {
        const cached = msgCache.get(msg);
        if (cached && Object.is(cached.mes, mes) && cached.isSystem === isSystem && cached.extractKey === ek) {
            return cached.blocks;
        }
        const parsed = extractBlocks(mes);
        extracts++;
        const blocks = Array.isArray(parsed)
            ? parsed.map(b => (b && typeof b === 'object' ? { idx: b.idx, srcHash: b.srcHash } : null)).filter(Boolean)
            : [];
        msgCache.set(msg, { mes, isSystem, extractKey: ek, blocks });
        return blocks;
    };

    function get(m, chat, opts = null) {
        if (!m || typeof m !== 'object' || !m.blocks || typeof m.blocks !== 'object') {
            last = null;
            return [];
        }
        const blocksObj = m.blocks;
        const keys = Object.keys(blocksObj);
        let ekReady = false;
        let ekVal = '';
        const getEk = () => {
            if (ekReady) return ekVal;
            if (opts && typeof opts === 'object' && opts.extractKey !== undefined) {
                ekVal = typeof opts.extractKey === 'function' ? String(opts.extractKey()) : String(opts.extractKey);
            } else if (typeof extractKey === 'function') {
                ekVal = String(extractKey());
            } else if (extractKey !== null && extractKey !== undefined) {
                ekVal = String(extractKey);
            } else {
                ekVal = '';
            }
            ekReady = true;
            return ekVal;
        };

        let prefetched = null;
        let prefetchedCount = 0;
        if (last && last.mem === m && last.blocksRef === blocksObj && last.blockSnaps.length === keys.length) {
            let blocksSame = true;
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                if (!sameBlockEntry(last.blockSnaps[i], k, blocksObj[k])) {
                    blocksSame = false;
                    break;
                }
            }
            if (blocksSame) {
                if (!last.hasStory) {
                    hits++;
                    return cloneRows(last.rows);
                }
                const chatArr = Array.isArray(chat) ? chat : EMPTY_CHAT;
                if (last.extractKey === getEk()) {
                    const chk = checkChatSnap(last.chatSnap, chatArr);
                    if (chk.same) {
                        hits++;
                        return cloneRows(last.rows);
                    }
                    prefetched = chk.read;
                    prefetchedCount = chk.readCount;
                }
            }
        }

        misses++;
        const blockSnaps = new Array(keys.length);
        const rows = [];
        const storyBlocks = [];
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            const r = blocksObj[k];
            blockSnaps[i] = snapBlockEntry(k, r);
            if (!r || typeof r !== 'object' || r.cleared) continue;
            if (isNonStoryRecord(r)) {
                rows.push({ src: r, order: r.order, at: r.at || 0 });
            } else {
                storyBlocks.push(r);
            }
        }

        let chatSnap = null;
        let ek = '';
        if (storyBlocks.length) {
            ek = getEk();
            const chatArr = Array.isArray(chat) ? chat : EMPTY_CHAT;
            const byKey = new Map();
            const snapItems = new Array(chatArr.length);
            for (let i = 0; i < chatArr.length; i++) {
                const snap = (prefetched && i < prefetchedCount) ? prefetched[i] : readMsgSnap(chatArr[i]);
                snapItems[i] = snap;
                if (!snap.isObj || snap.isSystem) continue;
                const bs = blocksForMsg(snap.ref, snap.mes, snap.isSystem, ek);
                for (let j = 0; j < bs.length; j++) {
                    const b = bs[j];
                    byKey.set(mesKey(snap.ref, b.idx), { i, b });
                }
            }
            chatSnap = { ref: chatArr, items: snapItems };
            for (let i = 0; i < storyBlocks.length; i++) {
                const r = storyBlocks[i];
                const hit = byKey.get(r.key);
                if (!hit || hit.b.srcHash !== r.srcHash) continue;
                rows.push({ src: r, order: hit.i + hit.b.idx / 100, at: r.at || 0 });
            }
        }

        rows.sort((a, b) => a.order - b.order || a.at - b.at);
        last = {
            mem: m,
            blocksRef: blocksObj,
            blockSnaps,
            hasStory: storyBlocks.length > 0,
            extractKey: ek,
            chatSnap,
            rows,
        };
        return cloneRows(rows);
    }

    function clear() {
        msgCache = new WeakMap();
        last = null;
    }

    function stats() {
        return { hits, misses, extracts };
    }

    return { get, clear, stats };
}

const MAX_SIG_NODES = 4096;
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Mirrors world-design.js isExternalFontsEnabled while keeping perf.js zero-import.
function isExternalFontsEnabled(v) {
    if (v === undefined || v === null) return true;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
    if (typeof v === 'string') {
        const s = v.trim().toLowerCase();
        if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
        return true;
    }
    return true;
}

function stableSigValue(v, depth = 0, state = null) {
    if (v === undefined) return '\0u';
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number') {
        if (!Number.isFinite(v)) return '\0n' + String(v);
        return Object.is(v, -0) ? '\0n-0' : v;
    }
    if (typeof v === 'string') return v.charCodeAt(0) === 0 ? '\0s' + v : v;
    if (typeof v === 'bigint') return '\0b' + v.toString();
    if (typeof v === 'symbol') return '\0y' + String(v);
    if (typeof v === 'function') return '\0f' + (v.name || '');
    const st = state || { seen: new WeakSet(), nodes: 0 };
    if (st.seen.has(v)) return '\0c';
    if (depth > 6 || ++st.nodes > MAX_SIG_NODES) return '\0d';
    if (v instanceof Date) {
        const t = v.getTime();
        return '\0t' + (Number.isNaN(t) ? 'NaN' : v.toISOString());
    }
    if (v instanceof RegExp) return '\0r' + v.toString();
    if (Array.isArray(v)) {
        st.seen.add(v);
        try {
            const out = new Array(v.length);
            for (let i = 0; i < v.length; i++) {
                out[i] = hasOwn(v, i) ? stableSigValue(v[i], depth + 1, st) : '\0h';
            }
            return out;
        } finally {
            st.seen.delete(v);
        }
    }
    if (v instanceof Set) {
        st.seen.add(v);
        try {
            const rows = [];
            for (const item of v) {
                const enc = stableSigValue(item, depth + 1, st);
                rows.push({ key: JSON.stringify(enc), enc });
            }
            rows.sort((a, b) => (a.key < b.key ? -1 : (a.key > b.key ? 1 : 0)));
            return ['\0S', ...rows.map(r => r.enc)];
        } finally {
            st.seen.delete(v);
        }
    }
    if (v instanceof Map) {
        st.seen.add(v);
        try {
            const rows = [];
            for (const [mk, mv] of v) {
                const pair = [stableSigValue(mk, depth + 1, st), stableSigValue(mv, depth + 1, st)];
                rows.push({ key: JSON.stringify(pair), pair });
            }
            rows.sort((a, b) => (a.key < b.key ? -1 : (a.key > b.key ? 1 : 0)));
            return ['\0M', ...rows.map(r => r.pair)];
        } finally {
            st.seen.delete(v);
        }
    }
    if (isPlain(v)) {
        st.seen.add(v);
        try {
            const out = Object.create(null);
            const keys = Object.keys(v).filter(k => !BAD_KEYS.has(k)).sort();
            for (const k of keys) out[k] = stableSigValue(v[k], depth + 1, st);
            return out;
        } finally {
            st.seen.delete(v);
        }
    }
    try {
        return '\0o' + String(v);
    } catch (_e) {
        try { return '\0o' + Object.prototype.toString.call(v); }
        catch (_e2) { return '\0o[object]'; }
    }
}

function lookTuple(phoneLook) {
    const lk = phoneLook && typeof phoneLook === 'object' ? phoneLook : {};
    return [
        stableSigValue(lk.textSize),
        stableSigValue(lk.frost),
        isExternalFontsEnabled(lk.externalFonts),
        !!lk.sounds,
    ];
}

/** Deterministic `hash32` signature for an inline `PHONE` slot. */
export function computeInlinePhoneSig(parts = {}) {
    const p = parts && typeof parts === 'object' ? parts : {};
    const tuple = [
        'P1',
        stableSigValue(p.script ?? ''),
        stableSigValue(p.ownerId ?? ''),
        !!p.busy,
        !!p.want,
        stableSigValue(p.n ?? 0),
        p.showChip === undefined ? null : !!p.showChip,
        stableSigValue(p.phoneLinesVisible),
        stableSigValue(p.historyLines),
        stableSigValue(p.fx),
        stableSigValue(p.dateStamps),
        stableSigValue(p.day ?? null),
        stableSigValue(p.date ?? null),
        !!p.fallback,
        !!p.gone,
        stableSigValue(p.themeRev ?? 0),
        stableSigValue(p.engineRev ?? 0),
        stableSigValue(p.mediaRev ?? 0),
        stableSigValue(p.castRev ?? 0),
        stableSigValue(p.skinsSig ?? ''),
        lookTuple(p.phoneLook),
        stableSigValue(p.hiddenChats ?? null),
        p.callbackBadge !== false,
        p.readReceipts === undefined ? null : !!p.readReceipts,
        stableSigValue(p.extra ?? null),
    ];
    return hash32(JSON.stringify(tuple));
}

/** Deterministic `hash32` signature for an inline `INTERNAL` slot. */
export function computeInlineInternalSig(parts = {}) {
    const p = parts && typeof parts === 'object' ? parts : {};
    const body = p.body !== undefined ? p.body : (p.script ?? '');
    const tuple = [
        'I1',
        stableSigValue(body ?? ''),
        stableSigValue(p.ownerId ?? ''),
        stableSigValue(p.fx),
        stableSigValue(p.themeRev ?? 0),
        stableSigValue(p.engineRev ?? 0),
        stableSigValue(p.mediaRev ?? 0),
        stableSigValue(p.castRev ?? 0),
        stableSigValue(p.skinsSig ?? ''),
        lookTuple(p.phoneLook),
        stableSigValue(p.extra ?? null),
    ];
    return hash32(JSON.stringify(tuple));
}
