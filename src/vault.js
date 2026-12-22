// Picture storage: one folder per chat, an opt-in library, every file stored once.
//
// SillyTavern lets extensions make only ONE folder level in user/images, so the layout is:
//   user/images/PhoneSim_chat_<chat id>/   everything one chat owns (closed: other chats never read it)
//   user/images/PhoneSim_library/          only what you send there on purpose (read by every chat)
//   user/images/PhoneSim_inbox/            drop-in folder awaiting review/import
// Canonical file names: <bucket>__<kind>__<slug>__<hash8>.<ext> (legacy <owner>__<TYPE>__... still read).
// Each folder's index (user/files/phonesim__<chat id>__media.json, phonesim__library__media.json;
// legacy phonesim-pictures-*.json read as fallback) records SHA-256, size, metadata, and aliases.

const ctx = () => SillyTavern.getContext();
export const LIB_FOLDER = 'PhoneSim_library';
export const INBOX_FOLDER = 'PhoneSim_inbox';
export const CHAT_PREFIX = 'PhoneSim_chat_';
export const CHAT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
export const isSafeChatId = id => typeof id === 'string' && CHAT_ID_RE.test(id) && id.toLowerCase() !== 'library';
export const chatFolder = id => CHAT_PREFIX + id;
export const isNewFolder = f => f === LIB_FOLDER || f === INBOX_FOLDER || String(f).startsWith(CHAT_PREFIX);
export const isLegacyFolder = f => /^PhoneSim_/.test(f) && !isNewFolder(f);
export const ownerTag = o => { const x = String(o || '').toLowerCase(); if (!x || x === 'shared' || x === 'public' || x === '_shared') return '_shared'; if (x === '_ui' || x === 'ui') return '_ui'; return x.replace(/[^a-z0-9-]/g, '') || '_shared'; };
export const tagOwner = t => t === '_shared' || t === '_ui' ? 'shared' : t;
export const keyOf = (folder, file) => `/user/images/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`;
export const pathOf = (folder, file) => `user/images/${folder}/${file}`;
export const ST_FILE_RE = /^[a-zA-Z0-9_\-.]+$/;
const UNSAFE_FILE_EXT_RE = /\.(?:html?|xhtml|svg|js|mjs|cjs|php|exe|sh|bat|cmd|ps1|dll|so|wasm)$/i;
export function isSafeAssetFileName(name) {
    if (typeof name !== 'string' || !name || name.length > 200) return false;
    if (name.startsWith('.') || name.includes('..') || !ST_FILE_RE.test(name)) return false;
    return !UNSAFE_FILE_EXT_RE.test(name);
}
export const LIB_INDEX = 'phonesim__library__media.json';
export const LEGACY_LIB_INDEX = 'phonesim-pictures-library.json';
export const indexFile = chatId => {
    if (!chatId) return LIB_INDEX;
    if (!isSafeChatId(chatId)) throw new Error('Refused: invalid chat picture id.');
    const out = `phonesim__${chatId}__media.json`;
    if (out.toLowerCase() === LIB_INDEX.toLowerCase()) throw new Error('Refused: reserved library picture id.');
    return out;
};
export const legacyIndexFile = chatId => {
    if (!chatId) return LEGACY_LIB_INDEX;
    if (!isSafeChatId(chatId)) throw new Error('Refused: invalid chat picture id.');
    const out = `phonesim-pictures-${chatId}.json`;
    if (out.toLowerCase() === LEGACY_LIB_INDEX.toLowerCase()) throw new Error('Refused: reserved library picture id.');
    return out;
};
export const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
export const UPLOAD_FMT_RE = /^(png|jpe?g|gif|webp|avif|bmp)$/i;
const BAD_SEG_RE = /[/\\]|[\x00-\x1f\x7f]|\.\.|%/;

export const DEFAULT_VERIFY_MAX_BYTES = 50 * 1024 * 1024;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const ENCODED_TRAV_RE = /%(?:2e|2f|5c|00)/i;

/** folder + file from a key or path ("/user/images/a/b.png", "user/images/a/b.png", "a/b.png"). */
export function splitKey(k) {
    const raw = String(k || '').split('?')[0].split('#')[0].trim();
    if (!raw || raw.startsWith('//') || raw.includes('\\') || SCHEME_RE.test(raw)) return null;
    if (/[\x00-\x1f\x7f]/.test(raw) || ENCODED_TRAV_RE.test(raw) || raw.includes('..')) return null;
    let s;
    try { s = decodeURIComponent(raw); } catch (e) { return null; }
    if (/[\x00-\x1f\x7f\\]/.test(s) || s.includes('//') || s.includes('..')) return null;
    if (/^\/?proxy(?:\/|$)/i.test(s)) return null;
    if (s.startsWith('/')) s = s.slice(1);
    if (s.startsWith('user/images/')) s = s.slice('user/images/'.length);
    const i = s.indexOf('/'); if (i <= 0 || i >= s.length - 1) return null;
    const folder = s.slice(0, i), file = s.slice(i + 1);
    if (folder === '.' || file === '.') return null;
    return { folder, file };
}
/** Only files directly inside a PhoneSim folder may be written or deleted by the phone. */
export function safePath(k) {
    const p = splitKey(k); if (!p) return '';
    if (!/^PhoneSim_[^/\\]+$/.test(p.folder) || BAD_SEG_RE.test(p.folder) || BAD_SEG_RE.test(p.file) || !IMG_EXT_RE.test(p.file)) return '';
    return pathOf(p.folder, p.file);
}
let _shaK = null, _shaH = null;
function sha256Fallback(buf) {
    if (!_shaK) {
        const primes = []; for (let n = 2; primes.length < 64; n++) { let ok = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { ok = false; break; } if (ok) primes.push(n); }
        _shaH = primes.slice(0, 8).map(p => (Math.sqrt(p) % 1 * 0x100000000) >>> 0);
        _shaK = primes.map(p => (Math.cbrt(p) % 1 * 0x100000000) >>> 0);
    }
    const src = buf instanceof Uint8Array
        ? buf
        : (ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf));
    const len = src.length;
    const total = Math.ceil((len + 9) / 64) * 64;
    const bytes = new Uint8Array(total); bytes.set(src); bytes[len] = 0x80;
    const dv = new DataView(bytes.buffer);
    const bitsHi = Math.floor(len / 0x20000000), bitsLo = (len << 3) >>> 0;
    dv.setUint32(total - 8, bitsHi, false); dv.setUint32(total - 4, bitsLo, false);
    const H = _shaH.slice(); const W = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < total; off += 64) {
        for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
        for (let i = 16; i < 64; i++) {
            const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
            const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
            W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
        }
        let [a, b, c, d, e, f, g, h] = H;
        for (let i = 0; i < 64; i++) {
            const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            const ch = (e & f) ^ (~e & g);
            const t1 = (h + S1 + ch + _shaK[i] + W[i]) >>> 0;
            const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const t2 = (S0 + maj) >>> 0;
            h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
        }
        H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
        H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(x => x.toString(16).padStart(8, '0')).join('');
}
export async function sha256(blobOrBuf) {
    const buf = blobOrBuf && typeof blobOrBuf.arrayBuffer === 'function'
        ? await blobOrBuf.arrayBuffer()
        : (ArrayBuffer.isView(blobOrBuf) ? blobOrBuf : new Uint8Array(blobOrBuf || 0));
    if (globalThis.crypto && globalThis.crypto.subtle && typeof globalThis.crypto.subtle.digest === 'function') {
        try {
            const d = await globalThis.crypto.subtle.digest('SHA-256', buf);
            return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
        } catch (e) { /* fall back to pure-JS SHA-256 (e.g. restricted/HTTP context) */ }
    }
    return sha256Fallback(buf);
}
export const sha256Bytes = sha256Fallback;
export function sha256Text(str) {
    return sha256Fallback(new TextEncoder().encode(String(str == null ? '' : str)));
}
export function sha256TextAsync(str) {
    return sha256(new TextEncoder().encode(String(str == null ? '' : str)));
}
export const newChatId = story => `${String(story || 'chat').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'chat'}-${Math.random().toString(36).slice(2, 8)}`;

/** The chat's picture id, kept in the chat's own metadata so renaming the chat changes nothing. Branches inherit it. */
export function chatIdNow(storyName) {
    const c = ctx(); const md = c.chatMetadata; if (!md || !c.getCurrentChatId || !c.getCurrentChatId()) return '';
    if (isSafeChatId(md.phonesim_pictures)) return md.phonesim_pictures;
    md.phonesim_pictures = newChatId(storyName);
    try { (c.saveMetadataDebounced || c.saveMetadata || (() => {}))(); } catch (e) { /* saved with the next message */ }
    return md.phonesim_pictures;
}

/** Shrink a big photo (long side over max px) to keep the disk small. GIF/SVG untouched; transparent images stay PNG. */
export async function shrinkBlob(blob, max = 2048) {
    const type = String(blob.type || ''); if (/gif|svg/.test(type) || !/^image\//.test(type)) return null;
    let bmp; try { bmp = await createImageBitmap(blob); } catch (e) { return null; }
    const w = bmp.width, h = bmp.height; if (Math.max(w, h) <= max) { bmp.close && bmp.close(); return null; }
    const k = max / Math.max(w, h); const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    const g = cv.getContext('2d'); g.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close && bmp.close();
    let alpha = false;
    if (/png|webp/.test(type)) { const d = g.getImageData(0, 0, cv.width, cv.height).data; for (let i = 3; i < d.length; i += 4 * 97) if (d[i] < 250) { alpha = true; break; } }
    const fmt = alpha ? 'png' : 'jpg';
    const out = await new Promise(res => cv.toBlob(res, alpha ? 'image/png' : 'image/jpeg', 0.9));
    return out && out.size < blob.size ? { blob: out, format: fmt, width: cv.width, height: cv.height } : null;
}
export function bytesToB64(bytes) {
    const u8 = bytes instanceof Uint8Array
        ? bytes
        : (ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes));
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(bin);
}
export async function blobToB64(blob) {
    if (typeof FileReader === 'function') {
        return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
    }
    return bytesToB64(await blob.arrayBuffer());
}

/** Upload bytes as user/images/<folder>/<name>.<format>. Returns the key. */
export async function uploadBlob(blob, folder, name, format) {
    const fmt = String(format || '').toLowerCase();
    const nm = String(name || '');
    if (!/^PhoneSim_[^/\\]+$/.test(String(folder || '')) || BAD_SEG_RE.test(folder)) throw new Error('Pictures are only written to PhoneSim folders.');
    if (!nm || nm.includes('.') || BAD_SEG_RE.test(nm) || !UPLOAD_FMT_RE.test(fmt)) throw new Error('Refused: unsupported picture file name or format.');
    const r = await fetch('/api/images/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ image: await blobToB64(blob), format: fmt, ch_name: folder, filename: nm }) });
    if (!r.ok) throw new Error('Could not save the picture: ' + r.status);
    return keyOf(folder, nm + '.' + fmt);
}
/** Put a file back into one of YOUR folders (only used to restore originals that older versions deleted).
 *  It never overwrites: callers check the file is missing first. */
export async function restoreBlob(blob, folder, name, format) {
    const fmt = String(format || '').toLowerCase();
    const nm = String(name || '');
    if (!folder || BAD_SEG_RE.test(folder) || !nm || BAD_SEG_RE.test(nm) || !UPLOAD_FMT_RE.test(fmt) || /^PhoneSim/i.test(folder)) throw new Error('Refused: bad restore target.');
    const r = await fetch('/api/images/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ image: await blobToB64(blob), format: fmt, ch_name: folder, filename: nm }) });
    if (!r.ok) throw new Error('Could not restore ' + folder + '/' + nm + ': ' + r.status);
    return keyOf(folder, nm + '.' + fmt);
}
/** Delete one file, only inside a PhoneSim folder. Files in any other folder (yours, DES, sprites…) are never deleted. */
export async function deleteFile(k) {
    const p = safePath(k); if (!p) throw new Error('Refused: not a file in a PhoneSim folder.');
    const r = await fetch('/api/images/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ path: p }) });
    if (!r.ok && r.status !== 404) throw new Error('Could not delete ' + p + ': ' + r.status);
    return true;
}
const _fileQueues = new Map();
/** Serialize async operations targeting the same user/files/ filename. */
export function enqueueFileOp(name, fn) {
    const key = String(name || '');
    const prev = _fileQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    const tracked = next.then(
        () => { if (_fileQueues.get(key) === tracked) _fileQueues.delete(key); },
        () => { if (_fileQueues.get(key) === tracked) _fileQueues.delete(key); },
    );
    _fileQueues.set(key, tracked);
    return next;
}
const isAbortError = (e, signal) => !!(signal && signal.aborted) || !!(e && (e.name === 'AbortError' || e.aborted === true));
const utf8ByteLength = s => new TextEncoder().encode(s).length;
async function cancelQuietly(target) {
    if (!target || typeof target.cancel !== 'function') return;
    try { await Promise.resolve(target.cancel()).catch(() => {}); } catch (_e) { /* ignore */ }
}
function parseMaxBytes(raw) {
    if (raw === undefined || raw === null) return { ok: true, value: null };
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) return { ok: true, value: raw };
    return { ok: false, value: null };
}
function isIdentityEncoding(raw) {
    if (raw === null || raw === undefined) return true;
    const parts = String(raw).split(',');
    for (const part of parts) {
        const enc = part.trim().toLowerCase();
        if (enc && enc !== 'identity') return false;
    }
    return true;
}
/** Read and parse a JSON Fetch Response with a strict UTF-8 byte ceiling and abort support. */
export async function readBoundedJsonResponse(r, opts = {}) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const parsedMax = parseMaxBytes(o.maxBytes);
    if (!parsedMax.ok || parsedMax.value === null) {
        return { ok: false, status: 0, data: null, corrupt: false, error: 'Invalid maxBytes.' };
    }
    const maxBytes = parsedMax.value;
    const signal = o.signal != null ? o.signal : undefined;
    const abortedRes = () => ({ ok: false, status: 0, data: null, corrupt: false, aborted: true, error: 'Aborted' });
    if (signal && signal.aborted) {
        if (r && r.body) await cancelQuietly(r.body);
        return abortedRes();
    }
    if (!r) return { ok: false, status: 0, data: null, corrupt: false, error: 'No response' };
    const status = r.status || 200;
    const tooLargeRes = () => ({ ok: false, status, data: null, corrupt: false, tooLarge: true, error: 'File exceeds size limit.' });
    try {
        if (r.headers && typeof r.headers.get === 'function') {
            const ceRaw = r.headers.get('content-encoding');
            if (isIdentityEncoding(ceRaw)) {
                const clRaw = r.headers.get('content-length');
                if (clRaw !== null && clRaw !== undefined) {
                    const clStr = String(clRaw).trim();
                    if (/^\d+$/.test(clStr) && BigInt(clStr) > BigInt(maxBytes)) {
                        await cancelQuietly(r.body);
                        return tooLargeRes();
                    }
                }
            }
        }
    } catch (e) {
        if (r.body) await cancelQuietly(r.body);
        if (isAbortError(e, signal)) return abortedRes();
        return { ok: false, status, data: null, corrupt: false, error: String((e && e.message) || e) };
    }
    if (r.body && typeof r.body.getReader === 'function') {
        const decoder = new TextDecoder('utf-8');
        const chunks = [];
        let total = 0;
        let reader = null;
        let cancelPromise = null;
        let onAbort = null;
        const cancelReader = () => {
            if (!cancelPromise && reader) cancelPromise = cancelQuietly(reader);
            return cancelPromise || Promise.resolve();
        };
        try {
            reader = r.body.getReader();
            let abortPromise = null;
            if (signal && typeof signal.addEventListener === 'function') {
                let rejectAbort = null;
                abortPromise = new Promise((_res, rej) => { rejectAbort = rej; });
                abortPromise.catch(() => {});
                onAbort = () => {
                    void cancelReader();
                    const err = new Error('Aborted');
                    err.name = 'AbortError';
                    if (rejectAbort) rejectAbort(err);
                };
                signal.addEventListener('abort', onAbort, { once: true });
            }
            while (true) {
                if (signal && signal.aborted) { await cancelReader(); return abortedRes(); }
                const readP = Promise.resolve(reader.read());
                if (abortPromise) readP.catch(() => {});
                const step = abortPromise ? await Promise.race([readP, abortPromise]) : await readP;
                if (signal && signal.aborted) { await cancelReader(); return abortedRes(); }
                if (!step || step.done) break;
                const val = step.value;
                if (val === undefined || val === null) continue;
                let chunk;
                if (typeof val === 'string') {
                    if (!val.length) continue;
                    if (total + val.length > maxBytes) { await cancelReader(); return tooLargeRes(); }
                    chunk = new TextEncoder().encode(val);
                } else if (ArrayBuffer.isView(val)) {
                    if (total + val.byteLength > maxBytes) { await cancelReader(); return tooLargeRes(); }
                    chunk = new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
                } else if (val instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && val instanceof SharedArrayBuffer)) {
                    if (total + val.byteLength > maxBytes) { await cancelReader(); return tooLargeRes(); }
                    chunk = new Uint8Array(val);
                } else if (Array.isArray(val)) {
                    if (total + val.length > maxBytes) { await cancelReader(); return tooLargeRes(); }
                    chunk = new Uint8Array(val);
                } else {
                    throw new TypeError('Invalid stream chunk type.');
                }
                total += chunk.byteLength;
                if (total > maxBytes) { await cancelReader(); return tooLargeRes(); }
                chunks.push(decoder.decode(chunk, { stream: true }));
            }
            chunks.push(decoder.decode());
        } catch (e) {
            await cancelReader();
            if (isAbortError(e, signal)) return abortedRes();
            return { ok: false, status, data: null, corrupt: false, error: String((e && e.message) || e) };
        } finally {
            if (onAbort && signal && typeof signal.removeEventListener === 'function') {
                try { signal.removeEventListener('abort', onAbort); } catch (_e) { /* ignore */ }
            }
            try { if (reader && typeof reader.releaseLock === 'function') reader.releaseLock(); } catch (_e) { /* ignore */ }
        }
        try {
            const data = JSON.parse(chunks.join(''));
            return { ok: true, status, data, corrupt: false, error: '', bytes: total };
        } catch (e) {
            return { ok: false, status, data: null, corrupt: true, error: String((e && e.message) || e) };
        }
    }
    if (typeof r.text === 'function') {
        try {
            const rawTxt = await r.text();
            if (signal && signal.aborted) return abortedRes();
            const txt = typeof rawTxt === 'string' ? rawTxt : String(rawTxt ?? '');
            if (txt.length > maxBytes) return tooLargeRes();
            const bytes = utf8ByteLength(txt);
            if (bytes > maxBytes) return tooLargeRes();
            const jsonTxt = txt.charCodeAt(0) === 0xFEFF ? txt.slice(1) : txt;
            const data = JSON.parse(jsonTxt);
            return { ok: true, status, data, corrupt: false, error: '', bytes };
        } catch (e) {
            if (isAbortError(e, signal)) return abortedRes();
            return { ok: false, status, data: null, corrupt: true, error: String((e && e.message) || e) };
        }
    }
    try {
        const data = await r.json();
        if (signal && signal.aborted) return abortedRes();
        const serialized = JSON.stringify(data);
        if (serialized !== undefined && serialized.length > maxBytes) return tooLargeRes();
        const bytes = serialized === undefined ? 0 : utf8ByteLength(serialized);
        if (bytes > maxBytes) return tooLargeRes();
        return { ok: true, status, data, corrupt: false, error: '', bytes };
    } catch (e) {
        if (isAbortError(e, signal)) return abortedRes();
        return { ok: false, status, data: null, corrupt: true, error: String((e && e.message) || e) };
    }
}
export async function readJsonDetailed(name, opts = {}) {
    if (!isSafeAssetFileName(name)) return { ok: false, status: 0, data: null, corrupt: false, error: 'Invalid file name.' };
    const o = opts && typeof opts === 'object' ? opts : {};
    const parsedMax = parseMaxBytes(o.maxBytes);
    if (!parsedMax.ok) return { ok: false, status: 0, data: null, corrupt: false, error: 'Invalid maxBytes.' };
    const maxBytes = parsedMax.value;
    const signal = o.signal != null ? o.signal : undefined;
    const abortedRes = () => ({ ok: false, status: 0, data: null, corrupt: false, aborted: true, error: 'Aborted' });
    if (signal && signal.aborted) return abortedRes();
    let r;
    try {
        const init = { cache: 'no-store', headers: ctx().getRequestHeaders() };
        if (signal !== undefined) init.signal = signal;
        r = await fetch(`/user/files/${encodeURIComponent(name)}?t=${Date.now()}`, init);
    } catch (e) {
        if (isAbortError(e, signal)) return abortedRes();
        return { ok: false, status: 0, data: null, corrupt: false, error: String((e && e.message) || e) };
    }
    if (signal && signal.aborted) {
        if (r && r.body) await cancelQuietly(r.body);
        return abortedRes();
    }
    if (!r) return { ok: false, status: 0, data: null, corrupt: false, error: 'No response' };
    if (r.status === 404) return { ok: false, status: 404, data: null, corrupt: false, error: '' };
    if (!r.ok) return { ok: false, status: r.status || 0, data: null, corrupt: false, error: `HTTP ${r.status}` };
    const status = r.status || 200;
    if (maxBytes === null) {
        try {
            const data = await r.json();
            if (signal && signal.aborted) return abortedRes();
            return { ok: true, status, data, corrupt: false, error: '' };
        } catch (e) {
            if (isAbortError(e, signal)) return abortedRes();
            return { ok: false, status, data: null, corrupt: true, error: String((e && e.message) || e) };
        }
    }
    return readBoundedJsonResponse(r, { maxBytes, signal });
}
export async function readJson(name) {
    const res = await readJsonDetailed(name);
    return res.ok ? res.data : null;
}
export class MediaIndexError extends Error {
    constructor(message, { status = 0, corrupt = false, file = '', cause = null } = {}) {
        super(message);
        this.name = 'MediaIndexError';
        this.status = status;
        this.corrupt = !!corrupt;
        this.file = String(file || '');
        this.cause = cause;
    }
}
function unwrapMediaIndex(res, file, legacy) {
    if (res.ok) {
        if (res.data && typeof res.data === 'object' && !Array.isArray(res.data)) {
            return { data: res.data, file, legacy };
        }
        throw new MediaIndexError(`Unexpected data in ${file}`, { status: res.status || 200, corrupt: true, file });
    }
    if (res.status === 404) return null;
    throw new MediaIndexError(`Could not read ${file}: ${res.error || ('HTTP ' + (res.status || 0))}`, {
        status: res.status || 0, corrupt: !!res.corrupt, file,
    });
}
/** Read a canonical media index with non-destructive fallback to the legacy filename strictly on 404. */
export async function readMediaIndex(chatId = '') {
    const primary = indexFile(chatId);
    const r1 = await readJsonDetailed(primary);
    const hit1 = unwrapMediaIndex(r1, primary, false);
    if (hit1) return hit1;
    const legacy = legacyIndexFile(chatId);
    const r2 = await readJsonDetailed(legacy);
    return unwrapMediaIndex(r2, legacy, true);
}
export function writeJsonText(name, jsonStr) {
    if (!isSafeAssetFileName(name) || !/\.json$/i.test(name)) return Promise.reject(new Error('Refused: invalid JSON file name ' + String(name || '')));
    const payload = String(jsonStr);
    return enqueueFileOp(name, async () => {
        const data = bytesToB64(new TextEncoder().encode(payload));
        const r = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name, data }) });
        if (!r || !r.ok) {
            const detail = r && typeof r.text === 'function' ? await r.text().catch(() => '') : '';
            throw new Error(`Could not save ${name}: ${r ? r.status : 0}${detail ? ' ' + detail : ''}`);
        }
        return true;
    });
}
export function writeJson(name, obj) {
    return writeJsonText(name, JSON.stringify(obj));
}
export const THEME_FILE_RE = /^phonesim__(card|group)_[A-Za-z0-9_-]+__theme\.json$/;
/** Delete a card or group theme JSON file from user/files/ (strictly scoped to THEME_FILE_RE). */
export function deleteThemeFile(name) {
    if (!isSafeAssetFileName(name) || !THEME_FILE_RE.test(name)) {
        return Promise.resolve({ ok: false, status: 0, unsupported: false, error: 'Refused: invalid theme file name.' });
    }
    return enqueueFileOp(name, async () => {
        let r;
        try {
            r = await fetch('/api/files/delete', {
                method: 'POST',
                headers: ctx().getRequestHeaders(),
                body: JSON.stringify({ path: `user/files/${name}` }),
            });
        } catch (e) {
            return { ok: false, status: 0, unsupported: false, error: String((e && e.message) || e) };
        }
        if (!r) return { ok: false, status: 0, unsupported: false, error: 'No response' };
        if (r.ok) return { ok: true, status: r.status || 200, deleted: true, error: '' };
        if (r.status === 404 || r.status === 405 || r.status === 501) {
            return { ok: false, status: r.status, unsupported: true, error: `HTTP ${r.status}` };
        }
        return { ok: false, status: r.status || 0, unsupported: false, error: `HTTP ${r.status}` };
    });
}

function safeVerifyUrl(key) {
    const raw = String(key || '').split('?')[0].split('#')[0].trim();
    if (!raw) return { ok: false, error: 'Missing image key.' };
    if (raw.length > 2048 || raw.startsWith('//') || raw.includes('\\') || /[\x00-\x1f\x7f]/.test(raw) || ENCODED_TRAV_RE.test(raw) || raw.includes('..')) {
        return { ok: false, error: 'Refused unsafe image URL.' };
    }
    const locOrigin = (globalThis.location && typeof globalThis.location.origin === 'string' && /^https?:/i.test(globalThis.location.origin))
        ? globalThis.location.origin : '';
    const hasScheme = SCHEME_RE.test(raw);
    if (hasScheme) {
        if (!/^https?:/i.test(raw) || !locOrigin) return { ok: false, error: 'Refused non-local image URL scheme.' };
    }
    const base = locOrigin || 'http://localhost';
    let u;
    try { u = new URL(raw, base.endsWith('/') ? base : base + '/'); } catch (e) {
        return { ok: false, error: 'Refused invalid image URL.' };
    }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.origin !== new URL(base).origin) {
        return { ok: false, error: 'Refused cross-origin image URL.' };
    }
    if (!u.pathname.startsWith('/') || u.pathname.includes('//') || /^\/proxy(?:\/|$)/i.test(u.pathname)) {
        return { ok: false, error: 'Refused unsafe image path.' };
    }
    let dec;
    try { dec = decodeURIComponent(u.pathname); } catch (e) {
        return { ok: false, error: 'Refused malformed image URL.' };
    }
    if (/[\x00-\x1f\x7f\\%]|\.\./.test(dec) || dec.includes('//') || /^\/proxy(?:\/|$)/i.test(dec)) {
        return { ok: false, error: 'Refused unsafe image path.' };
    }
    return { ok: true, url: (!hasScheme && raw.startsWith('/')) ? raw : u.pathname, origin: locOrigin };
}

/** Fetch a same-origin image back with cache and redirects disabled and verify size and optional SHA-256. */
export async function verifyImage(key, expectedHash = '', { maxBytes = DEFAULT_VERIFY_MAX_BYTES } = {}) {
    const fail = (error, status = 0, extra = null) => Object.assign({ ok: false, status, key, hash: '', size: 0, blob: null, error }, extra || {});
    const checked = safeVerifyUrl(key);
    if (!checked.ok) return fail(checked.error, 0);
    const limit = Number.isFinite(Number(maxBytes)) && Number(maxBytes) > 0 ? Math.floor(Number(maxBytes)) : DEFAULT_VERIFY_MAX_BYTES;
    let r;
    try {
        r = await fetch(checked.url, { cache: 'no-store', redirect: 'error' });
    } catch (e) {
        return fail(`Fetch failed: ${(e && e.message) || e}`, 0);
    }
    if (!r) return fail('No response', 0);
    if (r.redirected || r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) {
        return fail('Refused redirected image response.', r.status || 0);
    }
    if (checked.origin && typeof r.url === 'string' && r.url) {
        try {
            const ru = new URL(r.url, checked.origin);
            if (ru.origin !== checked.origin || /^\/proxy(?:\/|$)/i.test(ru.pathname)) return fail('Refused cross-origin image response.', r.status || 0);
        } catch (e) { return fail('Refused invalid response URL.', r.status || 0); }
    }
    if (!r.ok) return fail(`HTTP ${r.status || 0}`, r.status || 0);
    let hdrType = '';
    if (r.headers && typeof r.headers.get === 'function') {
        const clRaw = r.headers.get('content-length');
        const cl = clRaw != null && clRaw !== '' ? Number(clRaw) : NaN;
        if (Number.isFinite(cl) && cl > limit) return fail(`Image exceeds maxBytes limit (${limit}).`, r.status || 200, { size: cl });
        hdrType = String(r.headers.get('content-type') || '').trim();
    }
    let blob;
    try {
        if (r.body && typeof r.body.getReader === 'function') {
            const reader = r.body.getReader();
            const chunks = [];
            let total = 0;
            while (true) {
                const step = await reader.read();
                if (!step || step.done) break;
                const chunk = step.value instanceof Uint8Array ? step.value : new Uint8Array(step.value);
                total += chunk.byteLength;
                if (total > limit) {
                    try { await reader.cancel(); } catch (e) { /* ignore */ }
                    return fail(`Image exceeds maxBytes limit (${limit}).`, r.status || 200, { size: total });
                }
                chunks.push(chunk);
            }
            blob = new Blob(chunks, hdrType ? { type: hdrType } : undefined);
        } else {
            blob = await r.blob();
        }
    } catch (e) {
        return fail(`Unreadable body: ${(e && e.message) || e}`, r.status || 200);
    }
    const size = blob && Number.isFinite(blob.size) ? blob.size : 0;
    if (size <= 0) return fail('Empty image (0 bytes).', r.status || 200);
    if (size > limit) return fail(`Image exceeds maxBytes limit (${limit}).`, r.status || 200, { size });
    const hash = await sha256(blob);
    const want = String(expectedHash || '').trim().toLowerCase();
    if (want && hash !== want) {
        return fail(`SHA-256 mismatch (expected ${want.slice(0, 12)}, got ${hash.slice(0, 12)}).`, r.status || 200, { hash, size });
    }
    return { ok: true, status: r.status || 200, key, hash, size, blob, error: '' };
}

/** Upload an image and verify it reads back non-empty with a matching SHA-256. */
export async function writeVerifiedImage(blob, folder, name, format, { expectedHash = '' } = {}) {
    if (!blob || !(blob.size > 0)) throw new Error('Refused: cannot upload an empty picture.');
    const srcHash = await sha256(blob);
    const want = String(expectedHash || '').trim().toLowerCase();
    if (want && srcHash !== want) throw new Error('Source picture changed (SHA-256 mismatch).');
    const key = await uploadBlob(blob, folder, name, format);
    const check = await verifyImage(key, srcHash);
    if (!check.ok) throw new Error(`Verify failed for ${key}: ${check.error}`);
    return { key, hash: srcHash, size: check.size };
}

/**
 * Write-verify-before-delete move or dedup merge.
 * Order: verify source -> upload & verify target (or verify existingToKey) ->
 * await onCommit (updates and saves manifest + aliases) -> delete old file only if allowed.
 */
export async function moveVerifiedImage({
    fromKey, toFolder = '', toName = '', format = '', existingToKey = '',
    blob = null, expectedHash = '', deleteOld = true,
    allowDeleteLibrary = false, isSharedBranch = false,
    onCommit = null, isAlive = null,
} = {}) {
    const alive = typeof isAlive === 'function' ? isAlive : () => true;
    const fromPk = splitKey(fromKey);
    if (!fromPk || BAD_SEG_RE.test(fromPk.folder) || BAD_SEG_RE.test(fromPk.file)) throw new Error('Invalid source image key.');
    const fromCanon = keyOf(fromPk.folder, fromPk.file);
    const destPk = existingToKey ? splitKey(existingToKey) : { folder: String(toFolder || ''), file: `${String(toName || '')}.${String(format || '').toLowerCase()}` };
    if (!destPk || !destPk.folder || !destPk.file || BAD_SEG_RE.test(destPk.folder) || BAD_SEG_RE.test(destPk.file)) throw new Error('Invalid target image destination.');
    if (existingToKey && fromPk.folder === LIB_FOLDER && destPk.folder !== LIB_FOLDER) {
        throw new Error('Refused: never merge a library picture into a chat folder.');
    }
    let srcBlob = blob;
    let srcHash = '';
    let srcSize = 0;
    if (srcBlob) {
        if (!(srcBlob.size > 0)) throw new Error('Source picture is empty (0 bytes).');
        srcHash = await sha256(srcBlob);
        srcSize = srcBlob.size;
        const want = String(expectedHash || '').trim().toLowerCase();
        if (want && srcHash !== want) throw new Error('Source picture changed (SHA-256 mismatch).');
    } else {
        const src = await verifyImage(fromCanon, expectedHash);
        if (!src.ok) throw new Error(`Could not verify source ${fromCanon}: ${src.error}`);
        srcBlob = src.blob; srcHash = src.hash; srcSize = src.size;
    }
    if (!alive()) return { ok: false, aborted: true, fromKey: fromCanon, toKey: '', hash: srcHash, size: srcSize, deleted: false, deleteSkippedReason: 'aborted' };

    let toKey = '';
    let uploaded = false;
    if (existingToKey) {
        const destCanon = keyOf(destPk.folder, destPk.file);
        toKey = destCanon;
        if (destCanon !== fromCanon) {
            const chk = await verifyImage(destCanon, srcHash);
            if (!chk.ok) throw new Error(`Target verify failed for ${destCanon}: ${chk.error}`);
        }
    } else {
        const fmt = String(format || '').toLowerCase();
        const candidate = keyOf(toFolder, `${toName}.${fmt}`);
        if (candidate === fromCanon) {
            toKey = fromCanon;
        } else {
            const w = await writeVerifiedImage(srcBlob, toFolder, toName, fmt, { expectedHash: srcHash });
            toKey = w.key;
            srcSize = w.size;
            uploaded = true;
        }
    }
    const toPk = splitKey(toKey);
    const toCanon = toPk ? keyOf(toPk.folder, toPk.file) : toKey;
    if (!alive()) return { ok: false, aborted: true, fromKey: fromCanon, toKey: toCanon, hash: srcHash, size: srcSize, uploaded, deleted: false, deleteSkippedReason: 'aborted' };

    let deleteSkippedReason = '';
    if (!deleteOld) deleteSkippedReason = 'keep-requested';
    else if (toCanon === fromCanon) deleteSkippedReason = 'same-key';
    else if (toCanon.toLowerCase() === fromCanon.toLowerCase()) deleteSkippedReason = 'same-key-case';
    else if (!safePath(fromCanon)) deleteSkippedReason = 'outside-phonesim';
    else if (fromPk.folder === LIB_FOLDER && destPk.folder !== LIB_FOLDER) deleteSkippedReason = 'library-to-chat';
    else if (fromPk.folder === LIB_FOLDER && !allowDeleteLibrary) deleteSkippedReason = 'library-shared';
    else if (isSharedBranch && fromPk.folder.startsWith(CHAT_PREFIX)) deleteSkippedReason = 'shared-branch';
    const willDelete = !deleteSkippedReason;

    if (typeof onCommit === 'function') {
        await onCommit({ fromKey: fromCanon, rawFromKey: fromKey, toKey: toCanon, hash: srcHash, size: srcSize, uploaded, willDelete, deleteSkippedReason });
    }
    if (!alive()) return { ok: false, aborted: true, fromKey: fromCanon, toKey: toCanon, hash: srcHash, size: srcSize, uploaded, deleted: false, deleteSkippedReason: 'aborted' };

    let deleted = false;
    if (willDelete) {
        try {
            const dr = await deleteFile(fromCanon);
            deleted = dr !== false;
        } catch (e) {
            if (e && typeof e === 'object') { e.committed = true; e.fromKey = fromCanon; e.toKey = toCanon; }
            throw e;
        }
    }
    return { ok: true, aborted: false, fromKey: fromCanon, toKey: toCanon, hash: srcHash, size: srcSize, uploaded, deleted, deleteSkippedReason };
}

/**
 * Where a legacy (pre-4.26) PhoneSim folder's files go:
 *   PhoneSim_<old chat key>_<owner>[_events] -> this chat's folder
 *   PhoneSim_<owner>[_events], PhoneSim_shared -> the library (they were shared by every chat before)
 *   another chat's folder -> null (moved when that chat is opened)
 */
export function legacyTarget(folder, oldKey, castIds) {
    let rest = String(folder).replace(/^PhoneSim_/, ''); let role = '';
    if (/_events$/i.test(rest)) { rest = rest.replace(/_events$/i, ''); role = 'event'; }
    if (oldKey && rest.startsWith(oldKey + '_')) return { scope: 'chat', owner: rest.slice(oldKey.length + 1), role };
    if (castIds.has(rest) || rest === 'shared' || !rest.includes('_')) return { scope: 'library', owner: rest, role };
    return null;
}
/** New file name for a legacy file: the owner goes in front; ui__ files become _ui__. */
export function legacyName(owner, file) {
    const f = String(file);
    if (/^ui__/i.test(f)) return '_ui__' + f.slice(4);
    return `${ownerTag(owner)}__${f}`;
}
