// Picture storage (v4.26): one folder per chat, an opt-in library, every file stored once.
//
// SillyTavern lets extensions make only ONE folder level in user/images, so the layout is:
//   user/images/PhoneSim_chat_<chat id>/   everything one chat owns (closed: other chats never read it)
//   user/images/PhoneSim_library/          only what you send there on purpose (read by every chat)
// File names: <owner>__<TYPE>__<what it shows>.<ext>   owner = the character id, _shared (nobody's), _ui (interface art)
// Each folder's index (user/files/phonesim-pictures-<chat id>.json, phonesim-pictures-library.json) records each file's
// fingerprint (SHA-256), size, who holds it and when it may show. The same bytes are never written twice.

const ctx = () => SillyTavern.getContext();
export const LIB_FOLDER = 'PhoneSim_library';
export const INBOX_FOLDER = 'PhoneSim_inbox';
export const CHAT_PREFIX = 'PhoneSim_chat_';
export const CHAT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
export const isSafeChatId = id => typeof id === 'string' && CHAT_ID_RE.test(id);
export const chatFolder = id => CHAT_PREFIX + id;
export const isNewFolder = f => f === LIB_FOLDER || f === INBOX_FOLDER || String(f).startsWith(CHAT_PREFIX);
export const isLegacyFolder = f => /^PhoneSim_/.test(f) && !isNewFolder(f);
export const ownerTag = o => { const x = String(o || '').toLowerCase(); if (!x || x === 'shared' || x === 'public' || x === '_shared') return '_shared'; if (x === '_ui' || x === 'ui') return '_ui'; return x.replace(/[^a-z0-9-]/g, '') || '_shared'; };
export const tagOwner = t => t === '_shared' || t === '_ui' ? 'shared' : t;
export const keyOf = (folder, file) => `/user/images/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`;
export const pathOf = (folder, file) => `user/images/${folder}/${file}`;
export const indexFile = chatId => {
    if (!chatId) return 'phonesim-pictures-library.json';
    if (!isSafeChatId(chatId)) throw new Error('Refused: invalid chat picture id.');
    return `phonesim-pictures-${chatId}.json`;
};
export const LIB_INDEX = 'phonesim-pictures-library.json';
export const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
export const UPLOAD_FMT_RE = /^(png|jpe?g|gif|webp|avif|bmp)$/i;
const BAD_SEG_RE = /[/\\]|[\x00-\x1f\x7f]|\.\.|%/;

/** folder + file from a key or path ("/user/images/a/b.png", "user/images/a/b.png", "a/b.png"). */
export function splitKey(k) {
    let s = String(k || '').split('?')[0].split('#')[0];
    try { s = decodeURIComponent(s); } catch (e) { return null; }
    if (/[\x00-\x1f\x7f]/.test(s)) return null;
    s = s.replace(/^\/+/, '').replace(/^user\/images\//, '');
    const i = s.indexOf('/'); if (i < 0) return null;
    return { folder: s.slice(0, i), file: s.slice(i + 1) };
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
    const src = new Uint8Array(buf); const len = src.length;
    const total = ((len + 9 + 63) >> 6) << 6;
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
export async function sha256(blob) {
    const buf = await blob.arrayBuffer();
    if (globalThis.crypto && globalThis.crypto.subtle && typeof globalThis.crypto.subtle.digest === 'function') {
        const d = await globalThis.crypto.subtle.digest('SHA-256', buf);
        return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return sha256Fallback(buf);
}
export const sha256Bytes = sha256Fallback;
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
export async function blobToB64(blob) { return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); }); }

/** Upload bytes as user/images/<folder>/<name>.<format>. Returns the key. */
export async function uploadBlob(blob, folder, name, format) {
    const fmt = String(format || '').toLowerCase();
    const nm = String(name || '');
    if (!/^PhoneSim_[^/\\]+$/.test(String(folder || '')) || BAD_SEG_RE.test(folder)) throw new Error('Pictures are only written to PhoneSim folders.');
    if (!nm || BAD_SEG_RE.test(nm) || !UPLOAD_FMT_RE.test(fmt)) throw new Error('Refused: unsupported picture file name or format.');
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
export async function readJson(name) {
    try { const r = await fetch(`/user/files/${encodeURIComponent(name)}?t=${Date.now()}`, { cache: 'no-store', headers: ctx().getRequestHeaders() }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; }
}
export async function writeJson(name, obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj)); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const r = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name, data: btoa(bin) }) });
    if (!r.ok) throw new Error('Could not save ' + name + ': ' + r.status);
    return true;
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
