// Virtual folder-tree browser, nested ZIP export, drop-in filename guide,
// photo-trigger test/run summary, and Storage Health / Safe Migrate / Backup panel.
import { esc } from './engine.js';
import { resolveCharRef } from './asset-manifest.js';
import { tip } from './ui-helpers.js';
import { confirmDialog } from './ui-studio.js';
import {
    REDACTED, HIDDEN_MYSTERY_LABEL, BAD_KEYS, fmtBytes, fmtTime,
    tokenizeValue, resolveToken,
    isHiddenCharRef, isAssetOwnerHidden, hasHiddenSubject,
    hasPhotoSpoiler, hasStorageSpoiler, redactStorageText, storageAboutFor,
    findMediaItem, safeCharLabel,
} from './ui-images-meta.js';

const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
const shortHash = h => { const s = String(h || ''); return s.length > 12 ? s.slice(0, 12) + '…' : s; };
const shortVal = v => { const s = String(v ?? ''); return /^[0-9a-f]{32,64}$/i.test(s) ? shortHash(s) : s; };
const SH_BOOL_OPTS = new Set(['renameLegacy', 'dedup', 'migrateFiles', 'importInbox', 'deleteOld', 'recoverSave']);
const VF_TOK_PREFIX = '__vf_';
const SH_TOK_PREFIX = '__sh_';
const _shTokenMaps = new WeakMap();

/** Clear per-draw action-ID tokens retained for the Storage Health panel. */
export function clearStorageTokens(ui) {
    if (ui && typeof ui === 'object') {
        const m = _shTokenMaps.get(ui);
        if (m) m.clear();
    }
}

function getStorageTokens(ui, { reset = false } = {}) {
    if (!ui || typeof ui !== 'object') return new Map();
    let map = _shTokenMaps.get(ui);
    if (!map) { map = new Map(); _shTokenMaps.set(ui, map); }
    else if (reset) map.clear();
    return map;
}

/** Warning banner shown when the media index failed to load (corrupt or unreadable). */
export function mediaStoreErrorBannerHtml(api, m, { extraError = null, attr = 'data-media-load-error' } = {}) {
    const lib = api && api.state && api.state.media;
    const err = extraError || (lib && lib.loadError) || null;
    if (!err) return '';
    const isCorrupt = !!(err && err.corrupt);
    const bits = [];
    if (err.file) bits.push(redactStorageText(m, String(err.file)));
    if (Number(err.status) > 0) bits.push(`HTTP ${Number(err.status)}`);
    const msg = typeof err === 'string' ? err : (err.message || '');
    if (msg) bits.push(redactStorageText(m, String(msg)));
    return `<div class="phx-note phx-recovery-banner phx-warn" role="alert" ${attr}>`
        + `⚠ <b>Media index is ${isCorrupt ? 'corrupt' : 'unreadable'} — writes are paused.</b> `
        + `<small>Media-index writes are paused to prevent overwriting the existing index file.${bits.length ? ` (${esc(bits.join(' · '))})` : ''}</small>`
        + `</div>`;
}

/** Ensure `ui.sh` holds fresh, chat-scoped Storage Health state. */
export function ensureStorageState(ui, m, epoch) {
    if (!ui.sh || ui.sh.mem !== m || ui.sh.epoch !== epoch) {
        ui.sh = {
            mem: m,
            epoch,
            audit: null,
            plan: null,
            selected: new Set(),
            lastResult: null,
            lastPlanAbout: [],
            rebuildResult: null,
            backup: null,
            busy: '',
            busyTok: null,
            opts: {
                renameLegacy: true,
                dedup: true,
                migrateFiles: true,
                importInbox: false,
                deleteOld: true,
                rebuildScope: 'chat',
                recoverSave: false,
            },
        };
    }
    return ui.sh;
}

/** Render the virtual folder tree and populate `tokenMap` (rendered token -> fullPath). */
export function virtualTreeHtml(tree, m, { activeFolder = '', scope = 'all', openSet = null, tokenMap = null, showScope = true } = {}) {
    if (!tree || !Array.isArray(tree.roots)) return '';
    const map = tokenMap instanceof Map ? tokenMap : new Map();
    map.clear();
    const isMap = openSet instanceof Map;
    const isSet = openSet instanceof Set;
    const defaultOpen = new Set(['chat', 'library']);
    const isAncestor = full => !!(activeFolder && full && activeFolder.startsWith(full + '/'));
    const nodeOpen = full => {
        if (isMap) return openSet.has(full) ? !!openSet.get(full) : isAncestor(full);
        if (isSet) return openSet.has(full) || isAncestor(full);
        return defaultOpen.has(full) || isAncestor(full);
    };

    const tokenFor = (fullPath, isSensitive, about) => {
        const sensitive = isSensitive || hasStorageSpoiler(m, fullPath, about);
        const tok = tokenizeValue(map, VF_TOK_PREFIX, fullPath, sensitive);
        if (tok && !map.has(tok)) map.set(tok, fullPath);
        return tok;
    };

    const renderNode = (node, depth = 0, parentPath = '', parentHidden = false, parentAbout = [], parentFullSpoil = false) => {
        if (!node) return '';
        const full = String(node.fullPath || node.id || '');
        const isCharSeg = parentPath === 'characters';
        const hidChar = isCharSeg && isHiddenCharRef(m, node.key);
        const about = hidChar ? [...new Set([...parentAbout, resolveCharRef(m, node.key) || String(node.key)])] : parentAbout;
        const rawLabel = String(node.label || node.key || '');
        const fullSpoil = hasPhotoSpoiler(m, full, about);
        const labelSpoil = hasStorageSpoiler(m, rawLabel, about) || (fullSpoil && !parentFullSpoil && !hidChar);
        const sensitive = parentHidden || hidChar || fullSpoil || hasStorageSpoiler(m, full, about) || hasStorageSpoiler(m, rawLabel, about);
        const label = hidChar ? HIDDEN_MYSTERY_LABEL : (labelSpoil ? REDACTED : rawLabel);
        const tok = tokenFor(full, sensitive, about);
        const kids = Array.isArray(node.children) ? node.children : [];
        const hasKids = kids.length > 0;
        const isOpen = hasKids && nodeOpen(full);
        const isActive = activeFolder === full;
        const icon = depth === 0 ? (node.scope === 'library' ? '📚' : '💬') : (isOpen ? '📂' : '📁');
        return `<div class="phx-vt-node" role="treeitem" aria-expanded="${hasKids ? (isOpen ? 'true' : 'false') : 'false'}">
          <div class="phx-vt-row">
            ${hasKids
                ? `<button type="button" class="phx-vt-tog" data-vftoggle="${esc(tok)}" aria-expanded="${isOpen ? 'true' : 'false'}" aria-label="${isOpen ? 'Collapse' : 'Expand'} ${esc(label)}">${isOpen ? '▾' : '▸'}</button>`
                : '<span class="phx-vt-sp" aria-hidden="true"></span>'}
            <button type="button" class="phx-vt-btn ${isActive ? 'is-on' : ''}" data-vfolder="${esc(tok)}"${isActive ? ' aria-current="true"' : ''}>
              <span class="phx-vt-lbl">${icon} ${esc(label)}</span>
              <span class="phx-vt-cnt">${esc(node.count || 0)}</span>
            </button>
          </div>
          ${hasKids && isOpen ? `<div class="phx-vt-kids" role="group">${kids.map(ch => renderNode(ch, depth + 1, node.path || '', sensitive, about, fullSpoil)).join('')}</div>` : ''}
        </div>`;
    };

    return `<aside class="phx-vtree" aria-label="Virtual folder tree" data-scroll-key="pic-vtree">
      <div class="phx-row phx-vt-head">
        <b style="flex:1">🗂 Folders</b>
        ${showScope ? `<select class="text_pole" data-pf="scope" aria-label="Folder tree scope" style="max-width:110px">${opt('all', scope, 'All')}${opt('chat', scope, 'Chat')}${opt('library', scope, 'Library')}</select>` : ''}
      </div>
      <button type="button" class="phx-vt-btn phx-vt-all ${!activeFolder ? 'is-on' : ''}" data-vfolder=""${!activeFolder ? ' aria-current="true"' : ''}>
        <span class="phx-vt-lbl">All folders</span>
        <span class="phx-vt-cnt">${esc(tree.total || 0)}</span>
      </button>
      <div role="tree">${tree.roots.map(r => renderNode(r, 0, '', false)).join('')}</div>
    </aside>`;
}

/** Format an active virtual folder path safely for breadcrumb display. */
export function safeFolderLabel(m, fullPath) {
    if (!fullPath) return 'All folders';
    const raw = String(fullPath);
    const segs = raw.split('/').filter(Boolean);
    const about = [];
    const mapped = segs.map((seg, i) => {
        if (i >= 1 && segs[i - 1] === 'characters' && isHiddenCharRef(m, seg)) {
            const rid = resolveCharRef(m, seg) || seg;
            if (rid && !about.includes(rid)) about.push(rid);
            return HIDDEN_MYSTERY_LABEL;
        }
        return redactStorageText(m, seg, about);
    });
    const joined = mapped.join(' / ');
    // Catch spoilers split across '/' (including when one segment was already masked).
    if (hasPhotoSpoiler(m, raw, []) || hasPhotoSpoiler(m, joined, about) || hasStorageSpoiler(m, joined, about)) return REDACTED;
    return joined;
}

/** Compact toolbar for nested ZIP export and photo-trigger dry-run/execute. */
export function mediaToolsBarHtml(ui = {}, { disabled = false } = {}) {
    const z = ui.zip || { scope: 'chat', includeManifest: true };
    const dis = disabled ? 'disabled' : '';
    return `<div class="phx-pic-tools">
      <div class="phx-row">
        <select class="text_pole" data-zip="scope" aria-label="ZIP export scope" style="max-width:145px">
          ${opt('chat', z.scope || 'chat', 'ZIP: This chat')}
          ${opt('library', z.scope, 'ZIP: Library')}
          ${opt('all', z.scope, 'ZIP: Chat + Library')}
        </select>
        <div class="phx-chk">
          <label class="checkbox_label"><input type="checkbox" data-zip="manifest" ${z.includeManifest !== false ? 'checked' : ''}> Include manifest.json</label>
          ${tip('Exports a layered, nested-folder ZIP matching the virtual tree. Store-only format with zero external dependencies.')}
        </div>
        <button type="button" class="menu_button phx-mini" data-mi="exportzip" ${dis}>📦 Export as nested ZIP</button>
      </div>
      <div class="phx-row">
        <button type="button" class="menu_button phx-mini" data-mi="trig-dry" ${dis} title="Check which photo triggers match right now without changing anything">🧪 Test triggers (dry run)</button>
        <button type="button" class="menu_button phx-mini" data-mi="trig-run" ${dis} title="Evaluate and run matching photo triggers now">▶ Run triggers now</button>
      </div>
    </div>`;
}

function sanitizeZipFilename(raw, scope) {
    const fallback = `phonesim-media-${scope}.zip`;
    let dl = String(raw || fallback).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^[._-]+/, '');
    if (!dl || /^\.+$/.test(dl) || dl.toLowerCase() === 'zip') return fallback;
    if (!/\.zip$/i.test(dl)) dl = dl.replace(/\.+$/, '') + '.zip';
    return (!dl || dl === '.zip') ? fallback : dl;
}

/** Trigger a safe Blob download for `api.exportMediaZip` and toast the outcome. */
export async function runZipExport(api, ui, btn, { alive, draw }) {
    if (!alive() || typeof api.exportMediaZip !== 'function') return;
    const m = api.state && api.state.memory && api.state.memory.mem;
    const z = ui.zip || { scope: 'chat', includeManifest: true };
    const scope = ['chat', 'library', 'all'].includes(z.scope) ? z.scope : 'chat';
    const includeManifest = z.includeManifest !== false;
    const hadSkipped = !!(ui.zipLast && Array.isArray(ui.zipLast.skipped) && ui.zipLast.skipped.length);
    if (btn) btn.disabled = true;
    try {
        const res = await api.exportMediaZip({ scope, includeManifest });
        if (!alive()) return;
        if (!res || !res.ok || !res.blob) {
            const msg = redactStorageText(m, (res && res.error) || 'ZIP export failed.');
            if (typeof toastr !== 'undefined') toastr.error(msg, 'Phone Sim', { escapeHtml: true });
            return;
        }
        const doc = typeof document !== 'undefined' ? document : null;
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && doc && typeof doc.createElement === 'function') {
            const url = URL.createObjectURL(res.blob);
            try {
                const a = doc.createElement('a');
                a.href = url;
                a.download = sanitizeZipFilename(res.filename, scope);
                if (typeof a.click === 'function') a.click();
            } finally {
                if (typeof URL.revokeObjectURL === 'function') {
                    const tm = setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_e) { /* ignore */ } }, 2000);
                    if (tm && typeof tm.unref === 'function') tm.unref();
                }
            }
        }
        const count = Number(res.count) || 0;
        const skipped = Array.isArray(res.skipped) ? res.skipped : [];
        ui.zipLast = { scope, count, bytes: Number(res.bytes) || 0, skipped, filename: res.filename || '' };
        if (typeof toastr !== 'undefined') {
            toastr.success(
                `Exported ${count} picture${count === 1 ? '' : 's'} (${fmtBytes(res.bytes)})${skipped.length ? ` · ${skipped.length} skipped` : ''}.`,
                'Phone Sim',
                { escapeHtml: true },
            );
        }
        if ((skipped.length || hadSkipped) && typeof draw === 'function') draw();
    } catch (e) {
        if (alive() && typeof toastr !== 'undefined') {
            toastr.error(redactStorageText(m, (e && e.message) || e), 'Phone Sim', { escapeHtml: true });
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

/** Compact collapsible guide for drop-in and canonical filenames. */
export function dropInGuideHtml() {
    return `<details class="phx-guide" data-dkey="pic-dropin-guide">
      <summary>📥 Drop-in &amp; canonical filename guide</summary>
      <p>Drop files into <code>PhoneSim_inbox/</code> or a chat folder using <code>__</code>-separated tokens, for example: <code>char-alice+bob__evt-gala__when-day5__photo__torn-ticket.png</code></p>
      <small><b>Supported tokens:</b> <code>char-a+b</code> (subjects; first becomes owner unless <code>owner-</code> is set), <code>owner-id</code> (or <code>shared</code>), <code>evt-id</code> / <code>event-id</code> (join with <code>+</code>), <code>arc-id@stage</code> (0-based stage), <code>app-id</code>, <code>when-dayN</code> / <code>when-MM-DD</code> / <code>when-YYYY-MM-DD</code> / <code>when-flag-name</code> / <code>when-loc-place</code>, <code>share-private|friends|public</code>, <code>state-locked|held|released</code>, <code>bucket-char|evt|app|world|ui|shared</code>, <code>kind-type</code> (or bare kind such as <code>photo</code>, <code>selfie</code>, <code>news</code>, <code>scene</code>, <code>meme</code>, <code>gif</code>), <code>tag-a+b</code>. Remaining words become the description; legacy v4.19/v4.26 names still parse.</small>
      <small><b>Canonical stored name:</b> <code>&lt;bucket&gt;__&lt;kind&gt;__&lt;slug&gt;__&lt;hash8&gt;.&lt;ext&gt;</code> — mutable character keys and secret names stay out of the filename, so renaming a character or revealing a secret updates only the manifest.</small>
    </details>`;
}

/** Render the latest `evaluatePhotoTriggers` dry-run or live-run summary box. */
export function triggerResultHtml(res, api, m) {
    if (!res) return '';
    const matched = Array.isArray(res.matched) ? res.matched : [];
    const fired = Array.isArray(res.fired) ? res.fired : [];
    const skipped = Array.isArray(res.skipped) ? res.skipped : [];
    const errors = Array.isArray(res.errors) ? res.errors : [];
    const rows = res.dryRun ? matched : fired;
    const labelOf = row => {
        let it = null;
        try {
            for (const cand of [row && row.key, row && row.assetId, row && row.id]) {
                if (cand) { it = findMediaItem(api, cand); if (it) break; }
            }
        } catch (_e) { it = null; }
        const rowTargets = Array.isArray(row && row.triggerTargets) ? row.triggerTargets : [];
        const about = storageAboutFor(api, m, {
            refs: rowTargets,
            keys: [row && row.key, row && row.assetId, row && row.id],
            meta: it,
        });
        const hid = !!(it && (isAssetOwnerHidden(m, it) || hasHiddenSubject(m, it)));
        const raw = (it && (it.desc || it.id)) || (row && (row.assetId || row.id || row.key)) || 'Photo';
        return { text: hid ? REDACTED : redactStorageText(m, raw, about), about, hid };
    };
    return `<div class="phx-why-box ${errors.length ? 'is-wait' : 'is-ok'}" data-trig-result>
      <div class="phx-row">
        <span class="phx-badge ${res.dryRun ? 'phx-badge-dry' : 'phx-badge-act'}">${res.dryRun ? 'dry run' : 'executed'}</span>
        <b style="flex:1">${res.dryRun
            ? `${esc(matched.length)} photo trigger${matched.length === 1 ? '' : 's'} would fire`
            : `${esc(fired.length)} fired · ${esc(matched.length)} matched`}${skipped.length ? ` · ${esc(skipped.length)} skipped` : ''}${errors.length ? ` · ${esc(errors.length)} error${errors.length === 1 ? '' : 's'}` : ''}</b>
        <button type="button" class="menu_button phx-mini" data-mi="trig-clear">✕</button>
      </div>
      ${rows.length ? `<ul class="phx-why-list">${rows.map(r => {
          const { text, about } = labelOf(r);
          const tgts = Array.isArray(r.triggerTargets) && r.triggerTargets.length
              ? ' → ' + r.triggerTargets.map(id => safeCharLabel(api, m, id, { about })).join(', ')
              : '';
          const evTxt = r.triggerEventId && r.action === 'fire-event' ? ` → ${redactStorageText(m, r.triggerEventId, about)}` : '';
          return `<li>• <b>${esc(text)}</b> — <code>${esc(r.action || 'unlock')}</code>${r.status ? ` (${esc(r.status)})` : ''}${esc(r.action === 'deliver-to-roll' ? tgts : evTxt)}</li>`;
      }).join('')}</ul>` : `<small class="phx-dim">${res.dryRun ? 'No armed photo triggers currently match.' : 'No photo triggers fired.'}</small>`}
      ${skipped.length ? `<details data-dkey="pic-trig-skipped"><summary><small>Skipped (${esc(skipped.length)})</small></summary><ul class="phx-sh-list">${skipped.map(r => {
          const { text, about } = labelOf(r);
          const whyTxt = r && r.why === 'delayed' && r.delayedUntil != null ? `delayed until turn ${r.delayedUntil}` : ((r && r.why) || 'skipped');
          return `<li>${esc(text)} — <small class="phx-dim">${esc(redactStorageText(m, whyTxt, about))}</small></li>`;
      }).join('')}</ul></details>` : ''}
      ${errors.length ? `<ul class="phx-sh-list phx-warn">${errors.map(e => {
          const ab = storageAboutFor(api, m, { texts: [e] });
          return `<li>${esc(redactStorageText(m, e, ab))}</li>`;
      }).join('')}</ul>` : ''}
    </div>`;
}

/** Render a compact summary line for a `backupStatus` object. */
export function backupStatusHtml(bk, m) {
    if (!bk) return '<small class="phx-dim">Not checked yet.</small>';
    const badge = !bk.exists
        ? '<span class="phx-badge phx-badge-est">none yet</span>'
        : bk.valid
            ? '<span class="phx-badge phx-badge-act">✓ valid</span>'
            : '<span class="phx-badge phx-badge-err">⚠ invalid</span>';
    const parts = [];
    if (bk.at) { const ft = fmtTime(bk.at); if (ft) parts.push(ft); }
    if (bk.checksum) parts.push(`sha256 ${shortHash(bk.checksum)}`);
    if (bk.file) parts.push(redactStorageText(m, bk.file));
    if (bk.error) parts.push(`error: ${redactStorageText(m, bk.error)}`);
    return `<div class="phx-row" data-sh-backup-status>${badge}<small class="phx-dim phx-break">${esc(parts.join(' · ') || 'No backup file on disk.')}</small></div>`;
}

function detailList(dkey, title, count, rowsHtml) {
    if (!count) return '';
    return `<details class="phx-sec" data-dkey="${esc(dkey)}">
      <summary><b>${esc(title)}</b> <span class="phx-badge phx-badge-warn">${esc(count)}</span></summary>
      <ul class="phx-sh-list">${rowsHtml}</ul>
    </details>`;
}

/** Render the Storage Health, Safe Migrate, Rebuild Index, and Rolling Backup panel. */
export function storageHealthHtml(api, ui, { diskHtml = '' } = {}) {
    const M = api && api.state && api.state.memory;
    const m = M && M.mem;
    if (!m) return '<div class="phx-note">Open a chat to inspect storage health.</div>';
    const sh = ensureStorageState(ui, m, api.state.chatEpoch);
    const shTok = getStorageTokens(ui, { reset: true });
    const o = sh.opts;
    const au = sh.audit;
    const isBusy = !!sh.busy;
    const bDis = isBusy ? 'disabled' : '';
    const diskBusy = !!(ui.storage && (ui.storage.loading || ui.storage.busy));
    const aboutFor = opts => storageAboutFor(api, m, opts);
    const red = (txt, about = []) => redactStorageText(m, txt, about);
    const storeId = (api.state.store && api.state.store.chatId) || (api.state.media && api.state.media.chatId) || '';
    let cf = null;
    try { if (typeof api.chatFiles === 'function' && m.chatId) cf = api.chatFiles(m.chatId, { storeId }); } catch (_e) { cf = null; }

    const c = (au && au.counts) || {};
    const dupCount = au ? (c.duplicates ?? (au.duplicates || []).reduce((s, d) => s + ((d && d.remove ? d.remove.length : 0)), 0)) : 0;
    const orpCount = au ? (c.orphans ?? (au.orphans || []).length) : 0;
    const brkCount = au ? (c.brokenRefs ?? (au.brokenRefs || []).length) : 0;
    const lfCount = au ? (c.legacyFolders ?? (au.legacyFolders || []).length) : 0;
    const lfileCount = au ? (c.legacyFiles ?? (au.legacyFiles || []).length) : 0;
    const lnCount = au ? (c.legacyNames ?? (au.legacyNames || []).length) : 0;
    const drCount = au ? (c.drift ?? (au.drift || []).length) : 0;
    const auFailed = au && Array.isArray(au.failedFolders) ? au.failedFolders : [];
    const auErrors = au && Array.isArray(au.errors) ? au.errors : [];

    const auditHtml = au ? `
      <div class="phx-row" style="margin:6px 0">
        <span class="phx-badge ${au.ok ? 'phx-badge-act' : 'phx-badge-warn'}">${au.ok ? '✓ Healthy' : '⚠ Issues found'}</span>
        <span class="phx-badge ${au.sharedBranch ? 'phx-badge-warn' : 'phx-badge-est'}" data-sh-shared="${au.sharedBranch ? '1' : '0'}">${au.sharedBranch ? '⚠ Shared branch folder (deletes protected)' : 'Dedicated chat folder'}</span>
        ${au.diskOk === false ? '<span class="phx-badge phx-badge-err">⚠ Disk scan incomplete</span>' : ''}
        ${au.storeLoaded === false && !au.storeError ? '<span class="phx-badge phx-badge-warn">⚠ Index not loaded</span>' : ''}
        ${au.checkedAt ? `<small class="phx-dim">Checked ${esc(fmtTime(au.checkedAt))}</small>` : ''}
      </div>
      ${au.storeError ? mediaStoreErrorBannerHtml(api, m, { extraError: au.storeError, attr: 'data-sh-store-error' }) : ''}
      ${(au.diskOk === false || auFailed.length) ? `<div class="phx-note phx-warn" data-sh-disk-warn><small>⚠ Disk scan could not read all folders${auFailed.length ? `: ${auFailed.map(f => `<code>${esc(red(f, aboutFor({ keys: [f] })))}</code>`).join(', ')}` : ''}. Results may be incomplete.</small></div>` : ''}
      ${auErrors.length ? `<ul class="phx-sh-list phx-warn" data-sh-audit-errors>${auErrors.map(e => `<li class="phx-break">${esc(red(e, aboutFor({ texts: [e] })))}</li>`).join('')}</ul>` : ''}
      ${au.hashesSkipped ? '<div class="phx-note" data-sh-hashes-skipped><small>ℹ Content hashing was skipped (&gt;200 files). Duplicate checks and canonical filename hashes are computed when you preview a migration plan.</small></div>' : ''}
      <div class="phx-sh-grid">
        <div><b>${esc(c.chatFiles ?? 0)}</b><small>Chat files</small></div>
        <div><b>${esc(c.libraryFiles ?? 0)}</b><small>Library files</small></div>
        <div><b>${esc(c.inboxFiles ?? 0)}</b><small>Inbox files</small></div>
        <div class="${dupCount ? 'is-warn' : ''}"><b>${esc(dupCount)}</b><small>Duplicates</small></div>
        <div class="${orpCount ? 'is-warn' : ''}"><b>${esc(orpCount)}</b><small>Orphans</small></div>
        <div class="${brkCount ? 'is-warn' : ''}"><b>${esc(brkCount)}</b><small>Broken refs</small></div>
        <div class="${lfCount ? 'is-warn' : ''}"><b>${esc(lfCount)}</b><small>Legacy folders</small></div>
        <div class="${lfileCount ? 'is-warn' : ''}"><b>${esc(lfileCount)}</b><small>Legacy files</small></div>
        <div class="${lnCount ? 'is-warn' : ''}"><b>${esc(lnCount)}</b><small>Legacy names</small></div>
        <div class="${drCount ? 'is-warn' : ''}"><b>${esc(drCount)}</b><small>Drift</small></div>
      </div>
      ${detailList('sh-dups', 'Duplicates', dupCount, (au.duplicates || []).filter(Boolean).map(d => {
          const ab = aboutFor({ keys: [d.keep, ...(d.remove || [])] });
          return `<li class="phx-break"><span class="phx-badge phx-badge-est">${esc(d.scope || '')}</span> <code>${esc(shortHash(d.hash))}</code> keep <code>${esc(red(d.keep, ab))}</code>; extra: ${(d.remove || []).map(r => `<code>${esc(red(r, ab))}</code>`).join(', ')}${d.bytes ? ` (${esc(fmtBytes(d.bytes))})` : ''}</li>`;
      }).join(''))}
      ${detailList('sh-orphans', 'Orphan files (unindexed)', orpCount, (au.orphans || []).filter(Boolean).map(x => {
          const ab = aboutFor({ refs: [x.owner], keys: [x.key, x.file], texts: [x.reason] });
          return `<li class="phx-break"><span class="phx-badge phx-badge-est">${esc(x.scope || '')}</span> <code>${esc(red(x.key || x.file, ab))}</code> — <small class="phx-dim">${esc(red(x.reason || '', ab))}</small></li>`;
      }).join(''))}
      ${detailList('sh-broken', 'Broken references', brkCount, (au.brokenRefs || []).filter(Boolean).map(x => {
          const ab = aboutFor({ refs: [x.owner], keys: [x.ref], where: x.where, texts: [x.reason] });
          return `<li class="phx-break"><code>${esc(red(x.ref, ab))}</code> in <small>${esc(red(x.where || '', ab))}</small> — <small class="phx-dim">${esc(red(x.reason || '', ab))}</small></li>`;
      }).join(''))}
      ${detailList('sh-lfolders', 'Legacy folders', lfCount, (au.legacyFolders || []).filter(Boolean).map(x => {
          const ab = aboutFor({ refs: [x.owner], keys: [x.folder] });
          return `<li class="phx-break"><code>${esc(red(x.folder, ab))}</code> · ${esc(x.files || 0)} files · target: ${esc(x.targetScope || 'other')}${x.owner ? ` · ${esc(safeCharLabel(api, m, x.owner))}` : ''}</li>`;
      }).join(''))}
      ${detailList('sh-lfiles', 'Legacy user/files/', lfileCount, (au.legacyFiles || []).filter(Boolean).map(x => {
          const ab = aboutFor({ texts: [x.name, x.replacement] });
          return `<li class="phx-break"><code>${esc(red(x.name, ab))}</code> (${esc(x.kind || '')}) → <code>${esc(red(x.replacement || '', ab))}</code> ${x.hasReplacement ? '<span class="phx-badge phx-badge-act">replacement exists</span>' : '<span class="phx-badge phx-badge-warn">not migrated</span>'}</li>`;
      }).join(''))}
      ${detailList('sh-lnames', 'Legacy filenames', lnCount, (au.legacyNames || []).filter(Boolean).map(x => {
          const ab = aboutFor({ refs: [x.owner], keys: [x.key, x.folder, x.file], texts: [x.suggested] });
          const sugHtml = x.suggested
              ? `<code>${esc(red(x.suggested, ab))}</code>`
              : (x.needsHash ? '<small class="phx-dim">hash computed on plan</small>' : '<code>(unsupported)</code>');
          return `<li class="phx-break"><span class="phx-badge phx-badge-est">${esc(x.scope || '')}</span> <code>${esc(red(x.key || x.file, ab))}</code> → ${sugHtml}</li>`;
      }).join(''))}
      ${detailList('sh-drift', 'Manifest / disk drift', drCount, (au.drift || []).filter(Boolean).map(x => {
          const ab = aboutFor({ keys: [x.key], texts: [x.expected, x.actual] });
          return `<li class="phx-break"><code>${esc(red(x.key, ab))}</code> · <b>${esc(x.kind || '')}</b> <small class="phx-dim">(expected ${esc(red(shortVal(x.expected), ab))}, actual ${esc(red(shortVal(x.actual), ab))})</small></li>`;
      }).join(''))}
      <div style="margin-top:6px"><small class="phx-dim">Audit backup status:</small>${backupStatusHtml(au.backupStatus, m)}</div>
    ` : '<small class="phx-dim">Run a read-only health check to scan for duplicates, orphans, broken references, legacy folders/files, and manifest drift.</small>';

    // Safe Migrate plan
    const pl = sh.plan;
    const actions = pl && Array.isArray(pl.actions) ? pl.actions.filter(a => a && typeof a === 'object') : [];
    const plSkipped = pl && Array.isArray(pl.skipped) ? pl.skipped.filter(Boolean) : [];
    const plErrors = pl && Array.isArray(pl.errors) ? pl.errors : [];
    const selCount = actions.filter(a => { const aid = String(a.id ?? ''); return aid !== '' && sh.selected.has(aid); }).length;
    const planHtml = pl ? `
      <div class="phx-sec" data-sh-plan>
        <div class="phx-row">
          <span class="phx-badge phx-badge-dry">dry run</span>
          ${pl.diskOk === false ? '<span class="phx-badge phx-badge-err">⚠ Disk scan incomplete</span>' : ''}
          <b style="flex:1">${esc(actions.length)} action${actions.length === 1 ? '' : 's'}${pl.summary && pl.summary.estimatedBytesSaved ? ` · ~${esc(fmtBytes(pl.summary.estimatedBytesSaved))} recoverable` : ''}${plSkipped.length ? ` · ${esc(plSkipped.length)} skipped` : ''}</b>
          ${actions.length ? `<button type="button" class="menu_button phx-mini" data-sh="sel-all" ${bDis}>Select all</button><button type="button" class="menu_button phx-mini" data-sh="sel-safe" ${bDis}>Safe only</button><button type="button" class="menu_button phx-mini" data-sh="sel-none" ${bDis}>Clear</button>` : ''}
        </div>
        ${plErrors.length ? `<ul class="phx-sh-list phx-warn" data-sh-plan-errors>${plErrors.map(e => `<li class="phx-break">${esc(red(e, aboutFor({ texts: [e] })))}</li>`).join('')}</ul>` : ''}
        ${actions.length ? `<div class="phx-mig-list">${actions.map(a => {
            const aid = String(a.id ?? '');
            const ab = aboutFor({ refs: [a.owner, a.meta && a.meta.owner, a.meta && a.meta.ownerUid], meta: a.meta, keys: [a.from, a.to], texts: [a.reason, a.warning] });
            const aidTok = tokenizeValue(shTok, SH_TOK_PREFIX, aid, hasStorageSpoiler(m, aid, ab));
            const checked = aid !== '' && sh.selected.has(aid);
            return `<div class="phx-mig-row ${a.safe ? '' : 'is-warn'}">
              <label class="checkbox_label"><input type="checkbox" data-sh-act="${esc(aidTok)}" ${checked ? 'checked' : ''} ${bDis || !aid ? 'disabled' : ''} aria-label="Select ${esc(a.kind || 'action')} ${esc(red(aid, ab))}"></label>
              <div class="phx-mig-main">
                <div class="phx-row">
                  <span class="phx-badge phx-badge-app">${esc(a.kind || '')}</span>
                  <span class="phx-badge phx-badge-est">${esc(a.scope || '')}</span>
                  ${a.safe ? '<span class="phx-badge phx-badge-act">safe</span>' : '<span class="phx-badge phx-badge-warn">⚠ warning</span>'}
                </div>
                <div class="phx-mig-paths phx-break"><code>${esc(red(a.from || '', ab))}</code> → <code>${esc(red(a.to || '', ab))}</code></div>
                ${a.reason ? `<small class="phx-dim">${esc(red(a.reason, ab))}</small>` : ''}
                ${a.warning ? `<small class="phx-warn">⚠ ${esc(red(a.warning, ab))}</small>` : ''}
              </div>
            </div>`;
        }).join('')}</div>` : '<small class="phx-dim">Nothing to migrate for the selected options.</small>'}
        ${plSkipped.length ? detailList('sh-plan-skip', 'Skipped in preview', plSkipped.length, plSkipped.map(x => {
            const ab = aboutFor({ refs: [x.owner, x.meta && x.meta.owner], meta: x.meta, keys: [x.from, x.to], texts: [x.reason] });
            return `<li class="phx-break"><code>${esc(red(x.from || '', ab))}</code> — <small class="phx-dim">${esc(red(x.reason || '', ab))}</small></li>`;
        }).join('')) : ''}
        <div class="phx-chk" style="margin-top:6px">
          <label class="checkbox_label"><input type="checkbox" data-sh-opt="deleteOld" ${o.deleteOld !== false ? 'checked' : ''} ${bDis}> Delete old chat copies after verification</label>
          ${tip('Every destination is write-verified by SHA-256 before deleting the old file. Never merges library into chat, and never deletes library or shared-branch files.')}
        </div>
        <small class="phx-dim" style="display:block">Write-verified by SHA-256 before delete; never merges <code>library → chat</code>; never deletes library or shared-branch files.</small>
        <div class="phx-row" style="margin-top:6px">
          <button type="button" class="menu_button" data-sh="apply" ${selCount && !isBusy ? '' : 'disabled'}>✓ Apply selected (${esc(selCount)})</button>
        </div>
      </div>` : '';

    const lr = sh.lastResult;
    const lrApplied = lr && Array.isArray(lr.applied) ? lr.applied.filter(Boolean) : [];
    const lrSkipped = lr && Array.isArray(lr.skipped) ? lr.skipped.filter(Boolean) : [];
    const lrErrors = lr && Array.isArray(lr.errors) ? lr.errors : [];
    const lrDelFailed = lrApplied.filter(x => x.deleteSkippedReason === 'delete-failed' || (x.deleted === false && x.deleteError));
    const lrBaseAbout = Array.isArray(sh.lastPlanAbout) ? sh.lastPlanAbout : [];
    const resultHtml = lr ? `
      <div class="phx-why-box ${lr.ok ? 'is-ok' : 'is-wait'}" data-sh-result>
        <b>${lr.aborted
            ? (lrApplied.length ? '⚠ Migration aborted (partial changes applied)' : 'Migration aborted')
            : lr.ok
                ? '✓ Migration complete'
                : (lrApplied.length ? '⚠ Migration partially complete (applied with errors)' : '⚠ Migration finished with errors')}</b>
        <small> · ${esc(lrApplied.length)} applied${lrDelFailed.length ? ` · ${esc(lrDelFailed.length)} old file${lrDelFailed.length === 1 ? '' : 's'} not deleted` : ''} · ${esc(lrSkipped.length)} skipped · ${esc(lr.aliasesAdded || 0)} alias${(lr.aliasesAdded || 0) === 1 ? '' : 'es'} added</small>
        ${lrDelFailed.length ? `<div class="phx-note phx-warn" data-sh-delete-failed><small>⚠ ${esc(lrDelFailed.length)} action${lrDelFailed.length === 1 ? ' was' : 's were'} saved and indexed, but deleting the old file failed:</small><ul class="phx-sh-list">${lrDelFailed.map(x => {
            const ab = aboutFor({ refs: lrBaseAbout, keys: [x.from, x.to], texts: [x.deleteError] });
            return `<li class="phx-break"><code>${esc(red(x.from || x.id || '', ab))}</code>${x.to ? ` → <code>${esc(red(x.to, ab))}</code>` : ''} — delete-failed${x.deleteError ? `: ${esc(red(x.deleteError, ab))}` : ''}</li>`;
        }).join('')}</ul></div>` : ''}
        ${lrApplied.length ? detailList('sh-res-applied', 'Applied actions', lrApplied.length, lrApplied.map(x => {
            const ab = aboutFor({ refs: lrBaseAbout, keys: [x.from, x.to], texts: [x.deleteError] });
            const status = x.deleted === true ? 'old deleted' : (x.deleteSkippedReason ? `old kept (${red(x.deleteSkippedReason, ab)})` : '');
            return `<li class="phx-break"><code>${esc(red(x.from || x.id || x.kind || 'action', ab))}</code>${x.to ? ` → <code>${esc(red(x.to, ab))}</code>` : ''}${status ? ` <small class="phx-dim">· ${esc(status)}</small>` : ''}</li>`;
        }).join('')) : ''}
        ${lrSkipped.length ? detailList('sh-res-skipped', 'Skipped actions', lrSkipped.length, lrSkipped.map(x => {
            const ab = aboutFor({ refs: lrBaseAbout, keys: [x.from, x.to], texts: [x.reason] });
            return `<li class="phx-break"><code>${esc(red(x.from || x.id || '', ab))}</code> — <small class="phx-dim">${esc(red(x.reason || 'skipped', ab))}</small></li>`;
        }).join('')) : ''}
        ${lrErrors.length ? `<ul class="phx-sh-list phx-warn">${lrErrors.map(e => `<li class="phx-break">${esc(red(e, aboutFor({ refs: lrBaseAbout, texts: [e] })))}</li>`).join('')}</ul>` : ''}
      </div>` : '';

    const rb = sh.rebuildResult;
    const rbErrors = rb && Array.isArray(rb.errors) ? rb.errors : [];
    const rbHtml = rb ? `
      <div class="phx-why-box ${rb.ok ? 'is-ok' : 'is-wait'}" data-sh-rebuild-result>
        <span class="phx-badge ${!rb.ok ? 'phx-badge-warn' : (rb.dryRun ? 'phx-badge-dry' : 'phx-badge-act')}">${!rb.ok ? (rb.aborted ? 'aborted' : '⚠ errors') : (rb.dryRun ? 'dry run' : 'rebuilt')}</span>
        <small> scope: <b>${esc(rb.scope || o.rebuildScope)}</b> · ${esc(rb.added || 0)} added · ${esc(rb.updated || 0)} updated · ${esc(rb.preserved || 0)} preserved · ${esc(rb.total || 0)} total${rb.aborted ? ' · aborted' : ''}${rbErrors.length ? ` · ${esc(rbErrors.length)} error${rbErrors.length === 1 ? '' : 's'}` : ''}</small>
        ${rbErrors.length ? `<ul class="phx-sh-list phx-warn" data-sh-rebuild-errors>${rbErrors.map(e => `<li class="phx-break">${esc(red(e, aboutFor({ texts: [e] })))}</li>`).join('')}</ul>` : ''}
      </div>` : '';

    const bk = sh.backup || (au && au.backupStatus) || null;
    const recNotice = (ui.shRecoverNotice && ui.shRecoverNotice.mem === m && ui.shRecoverNotice.epoch === api.state.chatEpoch)
        ? ui.shRecoverNotice
        : null;
    return `<div class="phx-sh-panel" data-sh-panel>
      ${mediaStoreErrorBannerHtml(api, m)}
      <div class="phx-note" data-sh-busy ${sh.busy ? '' : 'hidden'}><small>${sh.busy ? `⏳ ${esc(sh.busy)}` : ''}</small></div>
      ${cf ? `<small class="phx-dim phx-break" style="display:block;margin-bottom:6px">Canonical files (<code>user/files/</code>): <code>${esc(red(cf.memory))}</code> · <code>${esc(red(cf.apps))}</code> · <code>${esc(red(cf.media))}</code> · <code>${esc(red(cf.backup))}</code></small>` : ''}

      <section class="phx-sec">
        <div class="phx-row"><b style="flex:1">🩺 Storage Health</b><button type="button" class="menu_button" data-sh="audit" ${bDis}>Run health check</button></div>
        ${auditHtml}
      </section>

      <section class="phx-sec">
        <b>🛡 Safe Migrate</b>
        <small class="phx-dim" style="display:block">Preview every change before applying. A rolling backup is written automatically before any migration runs.</small>
        <div class="phx-row" style="margin:6px 0">
          <label class="checkbox_label"><input type="checkbox" data-sh-opt="renameLegacy" ${o.renameLegacy ? 'checked' : ''} ${bDis}> Rename legacy files &amp; folders</label>
          <label class="checkbox_label"><input type="checkbox" data-sh-opt="dedup" ${o.dedup ? 'checked' : ''} ${bDis}> Deduplicate (same scope)</label>
          <label class="checkbox_label"><input type="checkbox" data-sh-opt="migrateFiles" ${o.migrateFiles ? 'checked' : ''} ${bDis}> Migrate <code>user/files/</code> layout</label>
          <label class="checkbox_label"><input type="checkbox" data-sh-opt="importInbox" ${o.importInbox ? 'checked' : ''} ${bDis}> Import <code>PhoneSim_inbox</code></label>
        </div>
        <div class="phx-row"><button type="button" class="menu_button" data-sh="plan" ${bDis}>🔍 Preview migration (dry run)</button></div>
        ${planHtml}
        ${resultHtml}
      </section>

      <section class="phx-sec">
        <b>🔧 Rebuild index from disk</b>
        <small class="phx-dim" style="display:block">Backfills missing manifest entries, SHA-256 hashes, and asset IDs from disk while preserving existing metadata and aliases.</small>
        <div class="phx-row" style="margin-top:6px">
          <select class="text_pole" data-sh-opt="rebuildScope" aria-label="Rebuild scope" style="max-width:150px" ${bDis}>
            ${opt('chat', o.rebuildScope, 'This chat')}
            ${opt('library', o.rebuildScope, 'Library')}
            ${opt('all', o.rebuildScope, 'Chat + Library')}
          </select>
          <button type="button" class="menu_button phx-mini" data-sh="rebuild-dry" ${bDis}>🔍 Preview rebuild (dry run)</button>
          <button type="button" class="menu_button phx-mini" data-sh="rebuild" ${bDis}>🔧 Rebuild index</button>
        </div>
        ${rbHtml}
      </section>

      <section class="phx-sec">
        <b>💾 Rolling backup</b>
        <small class="phx-dim" style="display:block">Checksum-verified snapshot of this chat’s memory and split custom apps.</small>
        ${backupStatusHtml(bk, m)}
        ${recNotice ? `<small class="${recNotice.level === 'success' ? 'phx-dim' : 'phx-warn'} phx-break" data-sh-recover-status style="display:block;margin-top:4px">${esc(red(recNotice.text))}</small>` : ''}
        <div class="phx-chk" style="margin-top:4px">
          <label class="checkbox_label"><input type="checkbox" data-sh-opt="recoverSave" ${o.recoverSave ? 'checked' : ''} ${bDis}> Save recovered memory to disk immediately</label>
          ${tip('Leave off to load the backup into memory first so you can inspect it before the next save overwrites memory.json.')}
        </div>
        <div class="phx-row" style="margin-top:6px">
          <button type="button" class="menu_button phx-mini" data-sh="bk-write" ${bDis}>💾 Write backup now</button>
          <button type="button" class="menu_button phx-mini" data-sh="bk-check" ${bDis}>🔍 Check backup</button>
          <button type="button" class="menu_button phx-mini phx-red" data-sh="bk-recover" ${bDis}>♻ Recover from backup</button>
        </div>
      </section>

      <details class="phx-sec" data-dkey="sh-disk" ${ui.storage ? 'open' : ''}>
        <summary><b>📊 Disk usage, photo shrink &amp; branch folders</b></summary>
        <div class="phx-row" style="margin:6px 0"><button type="button" class="menu_button phx-mini" data-mi="measure-storage" ${isBusy || diskBusy ? 'disabled' : ''}>📊 Measure disk usage</button></div>
        ${diskHtml || '<small class="phx-dim">Measure folder sizes, adjust automatic photo shrinking, manage other chats’ folders, or split a shared branch folder.</small>'}
      </details>
    </div>`;
}

/** Handle `change` events inside `[data-sh-panel]`. Returns true when consumed. */
export function handleStorageChange(ev, api, ui, { alive, draw }) {
    const t = ev && ev.target;
    if (!t || !t.dataset || !alive()) return false;
    if (!t.dataset.shOpt && t.dataset.shAct === undefined) return false;
    const M = api.state.memory;
    const sh = ensureStorageState(ui, M.mem, api.state.chatEpoch);
    if (sh.busy) {
        if (t.dataset.shAct !== undefined) draw();
        return true;
    }
    if (t.dataset.shOpt) {
        const k = t.dataset.shOpt;
        if (BAD_KEYS.has(k)) return true;
        if (SH_BOOL_OPTS.has(k)) { sh.opts[k] = !!t.checked; return true; }
        if (k === 'rebuildScope' && ['chat', 'library', 'all'].includes(t.value)) { sh.opts.rebuildScope = t.value; return true; }
        return true;
    }
    if (t.dataset.shAct !== undefined) {
        const id = resolveToken(getStorageTokens(ui), SH_TOK_PREFIX, t.dataset.shAct);
        if (!id) return true;
        if (t.checked) sh.selected.add(id); else sh.selected.delete(id);
        draw();
        return true;
    }
    return false;
}

/** Handle `click` events for `button[data-sh]`. Returns true when consumed. */
export async function handleStorageClick(ev, api, ui, { alive, draw, after, onRecovered, isHostClosed = null }) {
    const t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return false;
    const btn = t.closest('button[data-sh]');
    if (!btn) return false;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    if (btn.disabled || !alive()) return true;
    const M = api.state.memory;
    const m0 = M.mem;
    const epoch = api.state.chatEpoch;
    const sh = ensureStorageState(ui, m0, epoch);
    if (sh.busy) return true;
    const act = btn.dataset.sh;
    const toast = (kind, msg) => { if (typeof toastr !== 'undefined' && typeof toastr[kind] === 'function') toastr[kind](String(msg), 'Phone Sim', { escapeHtml: true }); };
    const redBoth = txt => {
        const s1 = redactStorageText(m0, txt, storageAboutFor(api, m0, { texts: [txt] }));
        return (M.mem && M.mem !== m0) ? redactStorageText(M.mem, s1, storageAboutFor(api, M.mem, { texts: [s1] })) : s1;
    };

    if (act === 'sel-all' || act === 'sel-safe' || act === 'sel-none') {
        const actions = (sh.plan && Array.isArray(sh.plan.actions)) ? sh.plan.actions.filter(a => a && typeof a === 'object') : [];
        sh.selected = new Set(
            act === 'sel-none' ? []
                : actions.filter(a => act === 'sel-all' || a.safe).map(a => String(a.id ?? '')).filter(Boolean),
        );
        draw();
        return true;
    }

    const panel = btn.closest('[data-sh-panel]');
    const busyTok = Symbol('sh-busy');
    let didDraw = false;
    const setBusy = msg => {
        sh.busy = msg || '';
        sh.busyTok = sh.busy ? busyTok : null;
        if (panel && typeof panel.querySelector === 'function') {
            const el = panel.querySelector('[data-sh-busy]');
            if (el) { el.hidden = !sh.busy; el.textContent = sh.busy ? `⏳ ${sh.busy}` : ''; }
        }
        if (sh.busy && panel && typeof panel.querySelectorAll === 'function') {
            for (const ctrl of panel.querySelectorAll('button[data-sh], [data-sh-act], [data-sh-opt], button[data-mi="measure-storage"]')) {
                ctrl.disabled = true;
            }
        }
    };
    const clearBusy = () => {
        if (sh.busyTok === busyTok) { sh.busy = ''; sh.busyTok = null; }
    };
    btn.disabled = true;
    try {
        if (act === 'audit') {
            setBusy('Running storage health check…');
            const rep = await api.auditStorageHealth();
            if (!alive()) return true;
            clearBusy();
            if (rep) {
                sh.audit = rep;
                if (rep.backupStatus) sh.backup = rep.backupStatus;
                toast(rep.ok ? 'success' : (rep.storeError || rep.diskOk === false ? 'warning' : 'info'),
                    rep.ok ? 'Storage health check passed.' : 'Storage health check finished — review flagged items.');
            }
            didDraw = true;
            draw();
            return true;
        }
        if (act === 'plan') {
            setBusy('Building dry-run migration plan…');
            const plan = await api.planSafeMigration({
                renameLegacy: !!sh.opts.renameLegacy,
                dedup: !!sh.opts.dedup,
                migrateFiles: !!sh.opts.migrateFiles,
                importInbox: !!sh.opts.importInbox,
            });
            if (!alive()) return true;
            clearBusy();
            if (plan) {
                sh.plan = plan;
                sh.selected = new Set((plan.actions || []).filter(a => a && typeof a === 'object' && a.safe).map(a => String(a.id ?? '')).filter(Boolean));
                if (plan.diskOk === false || (Array.isArray(plan.errors) && plan.errors.length)) {
                    toast('warning', 'Migration preview completed with disk scan warnings — review before applying.');
                }
            }
            didDraw = true;
            draw();
            return true;
        }
        if (act === 'apply') {
            const plan = sh.plan;
            if (!plan || !Array.isArray(plan.actions)) return true;
            const chosen = plan.actions.filter(a => a && typeof a === 'object' && String(a.id ?? '') !== '' && sh.selected.has(String(a.id ?? '')));
            const actionIds = chosen.map(a => String(a.id ?? ''));
            if (!actionIds.length) return true;
            const planAbout = [...new Set(chosen.flatMap(a => storageAboutFor(api, m0, {
                refs: [a.owner, a.meta && a.meta.owner, a.meta && a.meta.ownerUid],
                meta: a.meta,
                keys: [a.from, a.to],
            })))];
            const deleteOld = sh.opts.deleteOld !== false;
            setBusy('Waiting for confirmation…');
            const ok = await confirmDialog(
                `Apply <b>${actionIds.length}</b> selected migration action${actionIds.length === 1 ? '' : 's'}? A rolling backup is written first. ${deleteOld ? 'Old chat copies are deleted only after SHA-256 verification (library and shared-branch files are never deleted).' : 'Old files will be kept in place.'}`,
                { okButton: 'Apply migration', cancelButton: 'Cancel' },
            );
            if (!ok || !alive() || sh.plan !== plan || sh.busyTok !== busyTok) return true;
            setBusy('Applying safe migration…');
            const res = await api.applySafeMigration(plan, { actionIds, deleteOld });
            if (!alive()) return true;
            sh.lastResult = res || { ok: false, applied: [], skipped: [], errors: ['No result returned.'], aliasesAdded: 0 };
            sh.lastPlanAbout = planAbout;
            if (res && Array.isArray(res.applied) && res.applied.length) {
                sh.plan = null;
                sh.selected = new Set();
            }
            if (typeof api.auditStorageHealth === 'function') {
                setBusy('Refreshing storage health…');
                try {
                    const rep = await api.auditStorageHealth();
                    if (!alive()) return true;
                    if (rep) { sh.audit = rep; if (rep.backupStatus) sh.backup = rep.backupStatus; }
                } catch (_e) { /* keep migration result visible */ }
            }
            clearBusy();
            const appliedList = Array.isArray(sh.lastResult.applied) ? sh.lastResult.applied.filter(Boolean) : [];
            const nApp = appliedList.length;
            const nDelFail = appliedList.filter(x => x.deleteSkippedReason === 'delete-failed' || (x.deleted === false && x.deleteError)).length;
            const nErr = (sh.lastResult.errors || []).length;
            toast(
                sh.lastResult.ok ? 'success' : 'warning',
                `Migration: ${nApp} applied${nDelFail ? `, ${nDelFail} old file delete${nDelFail === 1 ? '' : 's'} failed (new copy saved)` : ''}${nErr ? `, ${nErr} error${nErr === 1 ? '' : 's'}` : ''}.`,
            );
            didDraw = true;
            after();
            return true;
        }
        if (act === 'rebuild-dry' || act === 'rebuild') {
            const dryRun = act === 'rebuild-dry';
            const scope = ['chat', 'library', 'all'].includes(sh.opts.rebuildScope) ? sh.opts.rebuildScope : 'chat';
            if (!dryRun) {
                setBusy('Waiting for confirmation…');
                const ok = await confirmDialog(
                    `Rebuild the media index from disk for <b>${esc(scope)}</b>? Existing metadata and aliases are preserved; missing entries, hashes, and asset IDs are written.`,
                    { okButton: 'Rebuild index', cancelButton: 'Cancel' },
                );
                if (!ok || !alive() || sh.busyTok !== busyTok) return true;
            }
            setBusy(dryRun ? 'Previewing index rebuild…' : 'Rebuilding index from disk…');
            const res = await api.rebuildMediaIndexFromDisk({ scope, dryRun });
            if (!alive()) return true;
            clearBusy();
            sh.rebuildResult = res || { ok: false, dryRun, scope, added: 0, updated: 0, preserved: 0, total: 0, errors: ['No result returned.'] };
            const errs = Array.isArray(sh.rebuildResult.errors) ? sh.rebuildResult.errors : [];
            if (sh.rebuildResult.ok) {
                toast('success', `${dryRun ? 'Preview' : 'Rebuilt'} (${scope}): ${sh.rebuildResult.added || 0} added, ${sh.rebuildResult.updated || 0} updated, ${sh.rebuildResult.preserved || 0} preserved.`);
            } else {
                const firstErr = errs.length ? `: ${redBoth(errs[0])}` : '';
                toast(res ? 'warning' : 'error', `${dryRun ? 'Rebuild preview' : 'Index rebuild'} (${scope}) ${sh.rebuildResult.aborted ? 'aborted' : `finished with ${errs.length || 1} error${errs.length === 1 || !errs.length ? '' : 's'}`}${firstErr}`);
            }
            didDraw = true;
            if (dryRun) draw(); else after();
            return true;
        }
        if (act === 'bk-write') {
            setBusy('Writing rolling backup…');
            const res = await api.writeBackup();
            if (!alive()) return true;
            clearBusy();
            ui.shRecoverNotice = null;
            if (res && res.ok) {
                sh.backup = { exists: true, valid: true, at: res.at || Date.now(), checksum: res.checksum || '', file: res.file || '', error: '' };
                toast('success', `Backup written (${shortHash(res.checksum) || 'ok'}).`);
            } else {
                const rawWhy = (res && (res.skipped || res.error)) || 'skipped';
                toast('info', rawWhy === 'empty' ? 'Backup skipped: chat memory has no data to back up yet.' : `Backup not written (${redBoth(rawWhy)}).`);
            }
            didDraw = true;
            draw();
            return true;
        }
        if (act === 'bk-check') {
            setBusy('Checking rolling backup…');
            const bk = await api.inspectBackup();
            if (!alive()) return true;
            clearBusy();
            ui.shRecoverNotice = null;
            sh.backup = bk;
            if (bk && bk.exists && bk.valid) toast('success', `Backup is valid (${shortHash(bk.checksum)}).`);
            else if (bk && bk.exists) toast('warning', `Backup is invalid: ${redBoth(bk.error || 'checksum mismatch')}.`);
            else toast('info', 'No rolling backup file found for this chat.');
            didDraw = true;
            draw();
            return true;
        }
        if (act === 'bk-recover') {
            const saveNow = !!sh.opts.recoverSave;
            setBusy('Waiting for confirmation…');
            const ok = await confirmDialog(
                `Recover this chat’s phone memory from its rolling backup? Current in-memory changes since the backup will be replaced. ${saveNow ? '<b>The recovered snapshot will also be saved to disk immediately.</b>' : 'It loads into memory only (not saved to disk until your next save).'}`,
                { okButton: 'Recover from backup', cancelButton: 'Cancel' },
            );
            if (!ok || !alive() || sh.busyTok !== busyTok) return true;
            setBusy('Recovering from rolling backup…');
            const res = await api.recoverFromBackup({ save: saveNow });
            const restored = !!(res && (res.ok || res.restoredInMemory));
            if (restored) {
                const expectedEpoch = Number.isInteger(res.chatEpoch) ? res.chatEpoch : epoch;
                if (api.state.chatEpoch !== expectedEpoch) return true;
                if (res.mem && M.mem !== res.mem) return true;
                clearBusy();
                didDraw = true;
                const studioClosed = typeof ui.isClosed === 'boolean'
                    ? ui.isClosed
                    : (typeof isHostClosed === 'function' ? !!isHostClosed() : false);
                if (studioClosed) return true;
                if (typeof api.rebuildEngine === 'function') api.rebuildEngine();
                if (typeof api.refreshPopout === 'function') api.refreshPopout();
                if (typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (_e) { /* ignore */ } }
                if (typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (_e) { /* ignore */ } }
                if (res.ok) {
                    const saved = res.saved !== undefined ? !!res.saved : saveNow;
                    const msg = `Recovered from backup${saved ? ' and saved to disk' : ' (in memory)'}.`;
                    ui.shRecoverNotice = { mem: M.mem, epoch: api.state.chatEpoch, level: 'success', text: msg };
                    toast('success', msg);
                } else {
                    const msg = `Backup restored in memory, but saving to disk failed: ${redBoth(res.error || 'save failed')}`;
                    ui.shRecoverNotice = { mem: M.mem, epoch: api.state.chatEpoch, level: 'warning', text: msg };
                    toast('warning', msg);
                }
                if (typeof ui.redrawStudio === 'function') ui.redrawStudio();
                else if (typeof ui.openTab === 'function') ui.openTab('images', 'storage');
                else if (typeof onRecovered === 'function') onRecovered();
            } else {
                if (!alive()) return true;
                clearBusy();
                const msg = redBoth((res && res.error) || 'Backup recovery failed.');
                ui.shRecoverNotice = { mem: m0, epoch, level: 'error', text: msg };
                toast('error', msg);
                didDraw = true;
                draw();
            }
            return true;
        }
    } catch (e) {
        clearBusy();
        if (alive()) { toast('error', redBoth((e && e.message) || e)); didDraw = true; draw(); }
    } finally {
        if (sh.busyTok === busyTok) {
            sh.busy = '';
            sh.busyTok = null;
            if (alive() && !didDraw) draw();
        } else if (!didDraw) {
            btn.disabled = false;
        }
    }
    return true;
}
