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
export const CHAT_PREFIX = 'PhoneSim_chat_';
export const chatFolder = id => CHAT_PREFIX + id;
export const isNewFolder = f => f === LIB_FOLDER || String(f).startsWith(CHAT_PREFIX);
export const isLegacyFolder = f => /^PhoneSim_/.test(f) && !isNewFolder(f);
export const ownerTag = o => { const x = String(o || '').toLowerCase(); if (!x || x === 'shared' || x === 'public' || x === '_shared') return '_shared'; if (x === '_ui' || x === 'ui') return '_ui'; return x.replace(/[^a-z0-9-]/g, '') || '_shared'; };
export const tagOwner = t => t === '_shared' || t === '_ui' ? 'shared' : t;
export const keyOf = (folder, file) => `/user/images/${encodeURIComponent(folder)}/${encodeURIComponent(file)}`;
export const pathOf = (folder, file) => `user/images/${folder}/${file}`;
export const indexFile = chatId => chatId ? `phonesim-pictures-${chatId}.json` : 'phonesim-pictures-library.json';
export const LIB_INDEX = 'phonesim-pictures-library.json';
export const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

/** folder + file from a key or path ("/user/images/a/b.png", "user/images/a/b.png", "a/b.png"). */
export function splitKey(k) {
    let s = String(k || '').split('?')[0]; try { s = decodeURIComponent(s); } catch (e) { /* keep */ }
    s = s.replace(/^\/+/, '').replace(/^user\/images\//, '');
    const i = s.indexOf('/'); if (i < 0) return null;
    return { folder: s.slice(0, i), file: s.slice(i + 1) };
}
/** Only files directly inside a PhoneSim folder may be written or deleted by the phone. */
export function safePath(k) {
    const p = splitKey(k); if (!p) return '';
    if (!/^PhoneSim_[^/\\]+$/.test(p.folder) || /[/\\]/.test(p.file) || p.file.includes('..') || p.folder.includes('..') || !IMG_EXT_RE.test(p.file)) return '';
    return pathOf(p.folder, p.file);
}
export async function sha256(blob) {
    const buf = await blob.arrayBuffer();
    const d = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const newChatId = story => `${String(story || 'chat').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'chat'}-${Math.random().toString(36).slice(2, 8)}`;

/** The chat's picture id, kept in the chat's own metadata so renaming the chat changes nothing. Branches inherit it. */
export function chatIdNow(storyName) {
    const c = ctx(); const md = c.chatMetadata; if (!md || !c.getCurrentChatId || !c.getCurrentChatId()) return '';
    if (typeof md.phonesim_pictures === 'string' && md.phonesim_pictures) return md.phonesim_pictures;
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
    if (!/^PhoneSim_[^/\\]+$/.test(folder)) throw new Error('Pictures are only written to PhoneSim folders.');
    const r = await fetch('/api/images/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ image: await blobToB64(blob), format, ch_name: folder, filename: name }) });
    if (!r.ok) throw new Error('Could not save the picture: ' + r.status);
    return keyOf(folder, name + '.' + format);
}
/** Put a file back into one of YOUR folders (only used to restore originals that older versions deleted).
 *  It never overwrites: callers check the file is missing first. */
export async function restoreBlob(blob, folder, name, format) {
    if (!folder || /[/\\]|\.\./.test(folder) || /[/\\]|\.\./.test(name) || /^PhoneSim/i.test(folder)) throw new Error('Refused: bad restore target.');
    const r = await fetch('/api/images/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ image: await blobToB64(blob), format, ch_name: folder, filename: name }) });
    if (!r.ok) throw new Error('Could not restore ' + folder + '/' + name + ': ' + r.status);
    return keyOf(folder, name + '.' + format);
}
/** Delete one file, only inside a PhoneSim folder. Files in any other folder (yours, DES, sprites…) are never deleted. */
export async function deleteFile(k) {
    const p = safePath(k); if (!p) throw new Error('Refused: not a file in a PhoneSim folder.');
    const r = await fetch('/api/images/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ path: p }) });
    if (!r.ok && r.status !== 404) throw new Error('Could not delete ' + p + ': ' + r.status);
    return true;
}
export async function readJson(name) {
    try { const r = await fetch(`/user/files/${name}?t=${Date.now()}`, { cache: 'no-store', headers: ctx().getRequestHeaders() }); if (!r.ok) return null; return await r.json(); } catch (e) { return null; }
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
