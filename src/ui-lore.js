// Manager tab for Lorebook automation (settings per source/character + the Lore inbox).
// Plot Arcs (formerly Quests) lives in ui-arcs.js and is re-exported here for compatibility.
import { esc } from './engine.js';
import { LORE_SOURCES, STRATEGIES, POSITIONS, LOGICS, RECURSION, defaultLoreSettings } from './lore.js';
import { advGroup, captureUiState, restoreUiState } from './ui-helpers.js';
export { renderQuestsTab } from './ui-arcs.js';

const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const CHAR_LORE_BASE = { on: undefined, book: '', autoApprove: undefined, strategy: 'inherit', position: 'inherit', depth: '', order: '', recursion: 'inherit', sticky: '', cooldown: '', delay: '', probability: '', scanDepth: '', wholeWords: 'inherit', caseSensitive: 'inherit', secondary: 'inherit', logic: 'inherit' };
const LORE_ADV_KEYS = ['depth', 'order', 'recursion', 'sticky', 'cooldown', 'delay', 'probability', 'scanDepth', 'wholeWords', 'caseSensitive', 'secondary', 'logic'];

/* ------------------------------------------------------------------ Lorebooks */
export function renderLoreTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem; const s = api.S(); const e = api.E();
    const epoch = api.state.chatEpoch;
    const alive = () => M.mem === m && api.state.chatEpoch === epoch;
    const syncBadges = () => {
        if (typeof api.updateBadge === 'function') { try { api.updateBadge(); } catch (err) { /* */ } }
        if (ui && typeof ui.refreshBadges === 'function') { try { ui.refreshBadges(); } catch (err) { /* */ } }
    };
    let src = ui.loreSrc || 'world';
    const cfgAndDef = () => {
        const isChar = src.startsWith('char:'); const cid = isChar ? src.slice(5) : null;
        const cfg = isChar ? Object.assign({}, CHAR_LORE_BASE, (m.cast[cid] && m.cast[cid].lore) || {}) : s.lore.sources[src];
        const defSources = (api.DEFAULTS && api.DEFAULTS.lore && api.DEFAULTS.lore.sources) || defaultLoreSettings().sources;
        const def = isChar ? CHAR_LORE_BASE : (defSources[src] || defaultLoreSettings().sources.world);
        return { isChar, cid, cfg, def };
    };
    const countLoreAdv = (cfg, def) => LORE_ADV_KEYS.filter(k => String(cfg[k] ?? '') !== String(def[k] ?? '')).length;
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        const { isChar, cid, cfg, def } = cfgAndDef();
        const triBoolVal = v => v === true || v === 'yes' ? 'yes' : v === false || v === 'no' ? 'no' : 'inherit';
        const triBoolSel = (k, baseOn) => `<select class="text_pole" data-lc="${k}">${opt('inherit', triBoolVal(cfg[k]), `Inherit (👤 Characters: ${baseOn ? 'on' : 'off'})`)}${opt('yes', triBoolVal(cfg[k]), 'Yes')}${opt('no', triBoolVal(cfg[k]), 'No')}</select>`;
        const baseChars = (s.lore && s.lore.sources && s.lore.sources.characters) || {};
        const inh = isChar ? [['inherit', 'Same as 👤 Characters']] : [];
        const sel = (k, list) => `<select class="text_pole" data-lc="${k}">${[...inh, ...list].map(([v, l]) => opt(v, cfg[k], l)).join('')}</select>`;
        const tri = k => sel(k, [['auto', 'Auto'], ['yes', 'Yes'], ['no', 'No']]);
        const numIn = (k, ph) => `<input class="text_pole" type="number" data-lc="${k}" value="${esc(cfg[k])}" placeholder="${esc(ph || 'auto')}">`;
        const inbox = m.loreInbox || [];
        host.innerHTML = `<small>Confirmed phone facts can be written into SillyTavern lorebooks so the narrator keeps them even outside the phone. Each source writes to its own book, and a <b>knowledge gate</b> hides an entry unless someone who knows it is the POV or in the scene. Settings left on <b>Auto</b> are chosen by the AI for that kind of lore.</small>
      <label class="checkbox_label"><input type="checkbox" data-lg="gate" ${s.lore.gate ? 'checked' : ''}> Knowledge gate (recommended)</label>
      <div class="phx-row"><label>Source <select class="text_pole" data-lsrc>${LORE_SOURCES.map(([v, l]) => opt(v, src, l)).join('')}<optgroup label="Per character">${Object.keys(m.cast).filter(id => !e.SYSTEM_IDS.has(id)).map(id => opt('char:' + id, src, '👤 ' + e.charById(id).name)).join('')}</optgroup></select></label></div>
      <div class="phx-wsec">
        <div class="phx-grid2">
          ${isChar
              ? `<label>Write lore for ${esc(e.charById(cid).name)} ${triBoolSel('on', !!baseChars.on)}</label>
                 <label>Auto-approve (skip the inbox) ${triBoolSel('autoApprove', !!baseChars.autoApprove)}</label>`
              : `<label class="checkbox_label"><input type="checkbox" data-lc="on" ${cfg.on === true ? 'checked' : ''}> Write lore for this source</label>
                 <label class="checkbox_label"><input type="checkbox" data-lc="autoApprove" ${cfg.autoApprove === true ? 'checked' : ''}> Auto-approve (skip the inbox)</label>`}
          <label>Book <input class="text_pole" data-lc="book" value="${esc(cfg.book)}" placeholder="${esc(api.loreBookFor(isChar ? 'characters' : src, cid))}"></label>
          <label>Strategy ${sel('strategy', STRATEGIES)}</label>
          <label>Position ${sel('position', POSITIONS)}</label>
        </div>
        ${advGroup('lore-adv', 'Advanced World Info entry levers', `<div class="phx-grid2">
          <label>Depth ${numIn('depth')}</label>
          <label>Order ${numIn('order')}</label>
          <label>Recursion ${sel('recursion', RECURSION)}</label>
          <label>Sticky ${numIn('sticky')}</label><label>Cooldown ${numIn('cooldown')}</label><label>Delay ${numIn('delay')}</label>
          <label>Probability % ${numIn('probability')}</label><label>Scan depth ${numIn('scanDepth')}</label>
          <label>Whole words ${tri('wholeWords')}</label><label>Case-sensitive ${tri('caseSensitive')}</label>
          <label>Secondary keywords ${isChar ? sel('secondary', [['true', 'On'], ['false', 'Off']]) : `<select class="text_pole" data-lc="secondary">${opt('false', String(cfg.secondary), 'Off')}${opt('true', String(cfg.secondary), 'On')}</select>`}</label>
          <label>Secondary logic ${sel('logic', LOGICS)}</label>
        </div>`, { changed: countLoreAdv(cfg, def), openMap: ui && ui.openMap, simple: !!(ui && ui.simple) })}
        <div class="phx-row">${src === 'world' ? '<button class="menu_button" data-lo="world">📚 Draft entries from the World sheet</button>' : ''}${isChar ? `<button class="menu_button" data-lo="char">📚 Draft entries for ${esc(e.charById(cid).name)}</button>` : ''}</div>
        ${src === 'events' ? '<small>Fired public events are drafted automatically when this is on. Private events go to the character book of the first person who knows.</small>' : ''}${src === 'quests' ? '<small>Off unless you send stage briefs from a quest. Only the vague briefs are written, never the premise.</small>' : ''}
      </div>
      <h4>Lore inbox ${inbox.length ? `(${inbox.length})` : ''}</h4>
      ${inbox.map(it => `<div class="phx-wsec" data-li="${esc(it.id)}">
        <div class="phx-row"><b>${esc(it.entry.comment.replace('[PhoneSim] ', ''))}</b><small>→ ${esc(it.book)} · ${it.knowers.includes('public') ? 'public' : 'known to ' + esc(it.knowers.map(k => k === 'narrator' ? 'narrator only' : e.charById(k).name).join(', '))}</small></div>
        <textarea class="text_pole" rows="3" data-le="content">${esc(it.entry.content)}</textarea>
        <div class="phx-grid2"><label>Keywords <input class="text_pole" data-le="key" value="${esc(it.entry.key.join(', '))}"></label>
        <label>Secondary <input class="text_pole" data-le="keysecondary" value="${esc(it.entry.keysecondary.join(', '))}" placeholder="(none)"></label></div>
        <small>${esc([it.entry.constant ? 'constant' : it.entry.vectorized ? 'vector' : 'keyword', 'pos ' + it.entry.position + (it.entry.position === 4 ? ' @' + it.entry.depth : ''), 'order ' + it.entry.order, it.entry.selective ? ['AND ANY', 'NOT ALL', 'NOT ANY', 'AND ALL'][it.entry.selectiveLogic] : '', it.entry.preventRecursion ? 'no recursion' : '', it.entry.sticky ? 'sticky ' + it.entry.sticky : '', it.entry.probability !== 100 ? it.entry.probability + '%' : ''].filter(Boolean).join(' · '))}</small>
        <div class="phx-row"><button class="menu_button" data-lo="approve">✔ Approve & write</button><button class="menu_button" data-lo="reject">✕ Reject</button></div></div>`).join('') || '<small>Nothing waiting.</small>'}
      ${Object.keys(m.loreMap || {}).length ? `<details data-dkey="lore-written"><summary>Written by Phone Sim (${Object.keys(m.loreMap).length})</summary><pre class="phx-pre">${esc(Object.entries(m.loreMap).map(([k, v]) => `${k}  [${(v.knowers || []).join(', ')}]`).join('\n'))}</pre></details>` : ''}`;
        restoreUiState(host, snap);
    };
    host.onchange = e2 => {
        const t = e2.target;
        if (t.dataset.lsrc !== undefined) { src = ui.loreSrc = t.value; draw(); return; }
        if (t.dataset.lg) { s.lore.gate = t.checked; api.saveSettings(); return; }
        if (t.dataset.lc) {
            const isChar = src.startsWith('char:'); const k = t.dataset.lc;
            let v = t.type === 'checkbox' ? t.checked : t.value;
            if (k === 'secondary' && (v === 'true' || v === 'false')) v = v === 'true';
            if (isChar) {
                const c = m.cast[src.slice(5)]; if (!c) return;
                c.lore = c.lore || {};
                if (k === 'on' || k === 'autoApprove') {
                    if (v === 'yes' || v === true) c.lore[k] = true;
                    else if (v === 'no' || v === false) c.lore[k] = false;
                    else delete c.lore[k];
                } else {
                    c.lore[k] = v;
                }
                M.save();
            }
            else { s.lore.sources[src][k] = v; api.saveSettings(); }
            if (LORE_ADV_KEYS.includes(k)) {
                const det = host.querySelector('details[data-dkey="lore-adv"]');
                if (det && det.classList) {
                    const { cfg, def } = cfgAndDef();
                    const n = countLoreAdv(cfg, def);
                    det.classList.toggle('has-changed', n > 0);
                    const sm = Array.from(det.children || []).find(ch => String(ch.tagName || '').toUpperCase() === 'SUMMARY');
                    if (sm) {
                        let badge = Array.from(sm.children || []).find(ch => ch.classList && ch.classList.contains('phx-adv-badge'));
                        if (n > 0) {
                            const doc = host.ownerDocument || (typeof document !== 'undefined' ? document : null);
                            if (!badge && doc && typeof doc.createElement === 'function') {
                                badge = doc.createElement('span');
                                badge.className = 'phx-adv-badge';
                                sm.appendChild(badge);
                            }
                            if (badge) { badge.dataset.advChanged = String(n); badge.textContent = `· ${n} changed`; }
                        } else if (badge && typeof badge.remove === 'function') {
                            badge.remove();
                        }
                    }
                }
            }
            return;
        }
        const li = t.closest('[data-li]');
        if (li && t.dataset.le) { const it = m.loreInbox.find(x => x.id === li.dataset.li); if (!it) return; const k = t.dataset.le; it.entry[k] = k === 'content' ? t.value : t.value.split(',').map(x => x.trim()).filter(Boolean); if (k === 'keysecondary') it.entry.selective = it.entry.keysecondary.length > 0; M.save(); }
    };
    host.onclick = async e2 => {
        if (!alive()) return;
        const b = e2.target.closest('[data-lo]'); if (!b || b.disabled) return; const a = b.dataset.lo;
        if (a === 'world') { b.disabled = true; try { await api.draftLore('world', api.worldLoreFacts(), { knowers: ['public'], ref: 'world', force: true, manual: true }); } finally { b.disabled = false; } if (!alive()) return; syncBadges(); draw(); return; }
        if (a === 'char') { const id = src.slice(5); b.disabled = true; try { await api.draftLore('characters', api.charLoreFacts(id), { charId: id, knowers: [id], ref: 'char:' + id, force: true, manual: true }); } finally { b.disabled = false; } if (!alive()) return; syncBadges(); draw(); return; }
        const li = b.closest('[data-li]'); const it = li && m.loreInbox.find(x => x.id === li.dataset.li);
        if (a === 'approve' && it) { b.disabled = true; try { await api.writeLore(it); if (alive()) toastr.success(`Written to ${it.book}.`, 'Phone Sim', { escapeHtml: true }); } catch (err) { if (alive()) toastr.error(String(err.message || err), 'Phone Sim', { escapeHtml: true }); } finally { b.disabled = false; } if (!alive()) return; syncBadges(); draw(); }
        if (a === 'reject' && it) { m.loreInbox = m.loreInbox.filter(x => x.id !== it.id); M.save(); syncBadges(); draw(); }
    };
    draw();
}
