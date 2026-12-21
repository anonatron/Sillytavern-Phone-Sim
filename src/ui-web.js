/** 🔗 Relationship web (v4.25): a map of the cast, each link's two directions, and the psychology section of a profile. */
import { esc } from './engine.js';
import { FEELS, FEEL_BASE, feelOf, openThreads, webEdges, typeFamily } from './web.js';
import { pin } from './watcher.js';
import { threadParties, normalizeThread } from './arcs.js';
import { captureUiState, restoreUiState } from './ui-helpers.js';
import { hiddenMysteryIds, hostAliveGuard } from './ui-studio.js';
import { openAiPropose, makeAlive, safeText, safeToast } from './ui-propose.js';

const ctx = () => SillyTavern.getContext();
const FAMILY_COLOR = { love: '#e0679b', family: '#e0a030', conflict: '#d9534f', work: '#4a90d9', friend: '#4caf7a', other: '#9a8fd0', none: '#888' };
const FAMILY_LABEL = { love: 'romance', family: 'family', conflict: 'conflict', work: 'work', friend: 'friends', other: 'other', none: 'no type yet' };
const kindOf = c => (c && c.kind) || 'character';
const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const safeImgHref = u => { const s = String(u || '').trim(); if (!s || s.startsWith('//')) return ''; return /^(https?:|data:image\/|blob:|\/)/i.test(s) || !/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : ''; };

/* ---------------------------------------------------------------- psychology section on a profile */
export function psychSection(c, m, api, on) {
    const p = c.persona || {}; const bel = c.beliefs || [];
    const nm = id => { try { return api.E().charById(id).name || id; } catch (e) { return id; } };
    return `<details class="phx-sec phx-psy" data-dkey="prof-psych:${esc(c.id || '')}"><summary><b>🧠 Psychology</b> <small>${on ? 'used by the narrator with your current style' : 'used with Epic plots, Unreliable narrators or Immersive worlds'}${bel.length ? ` · ${bel.length} belief${bel.length === 1 ? '' : 's'}` : ''}</small></summary>
      <label>Outer persona <small>(how they come across: what others see)</small><textarea class="text_pole" rows="2" data-psy="outer">${esc(p.outer || '')}</textarea></label>
      <label>Inner world <small>(beliefs, fears, motives they hide)</small><textarea class="text_pole" rows="3" data-psy="inner">${esc(p.inner || '')}</textarea></label>
      <label>🔒 Secrets <small>(kept out of prompts by default unless “Send raw secrets” is on; compile a safe brief below so the AI plays subtle restraint without knowing the spoiler.)</small><textarea class="text_pole" rows="3" data-psy="secrets">${esc(p.secrets || '')}</textarea></label>
      <label>🛡 Safe secret brief <small>(non-spoiler behavioural cue sent to the AI instead of the raw secret: habits, avoidance, posture only)</small><textarea class="text_pole" rows="2" data-psy="secretBrief" placeholder="e.g. Changes the subject when old harbour contracts come up; tense around uniformed officers.">${esc(p.secretBrief || '')}</textarea></label>
      <div class="phx-row"><button class="menu_button phx-mini" data-psybrief>✨ Compile safe brief</button><button class="menu_button phx-mini" data-psyfill="outer,inner,secrets,beliefs">✨ AI fill psychology</button><button class="menu_button phx-mini" data-psyfill="outer">✨ Outer</button><button class="menu_button phx-mini" data-psyfill="inner">✨ Inner</button><button class="menu_button phx-mini" data-psyfill="secrets">✨ Secrets</button><button class="menu_button phx-mini" data-psyfill="beliefs">✨ Beliefs</button><small class="phx-dim">You pick the sources and review before anything changes.</small></div>
      <label>Beliefs <small>(what they hold true; tick “mistaken” for a misunderstanding the story keeps alive. Core beliefs change slowly, and only when the story earns it.)</small></label>
      <div class="phx-bels">${bel.map((b, i) => `<div class="phx-bel ${b.wrong ? 'is-wrong' : ''}"><span>${esc(b.text)}${b.about ? ` <small>(about ${esc(nm(b.about))})</small>` : ''}${b.day ? ` <small>· Day ${esc(b.day)}</small>` : ''}</span>
        <label class="checkbox_label"><input type="checkbox" data-belwrong="${i}" ${b.wrong ? 'checked' : ''}> mistaken</label><button class="menu_button phx-mini" data-beldel="${i}" title="Remove">✕</button></div>`).join('') || '<small>None yet. The story watcher adds them as the story shows them (it always asks first).</small>'}</div>
      <div class="phx-row"><input class="text_pole" data-beladd placeholder="Add a belief, e.g. “Nobody would hire me after what happened”"><button class="menu_button phx-mini" data-belact="add">＋</button></div>
    </details>`;
}
/** Change on the profile's psychology fields. Returns 'redraw', true, or false. */
export function psychChange(t, c) {
    if (t.dataset.psy) { c.persona = Object.assign({}, c.persona, { [t.dataset.psy]: t.value.trim() }); return true; }
    if (t.dataset.belwrong !== undefined) { const b = (c.beliefs || [])[Number(t.dataset.belwrong)]; if (b) { b.wrong = t.checked; pin(c, 'beliefs'); } return 'redraw'; }
    return false;
}
export function psychClick(t, c, root) {
    const d = t.closest('[data-beldel]'); if (d) { (c.beliefs || []).splice(Number(d.dataset.beldel), 1); pin(c, 'beliefs'); return 'redraw'; }
    if (t.closest('[data-belact="add"]')) {
        const inp = root.querySelector('[data-beladd]'); const v = inp && inp.value.trim(); if (!v) return false;
        (c.beliefs = c.beliefs || []).push({ text: v.slice(0, 200), about: '', wrong: false }); pin(c, 'beliefs'); return 'redraw';
    }
    return false;
}

/* ---------------------------------------------------------------- the web view tab */
export function renderWebTab(host, api, ui) {
    const M = api.state.memory; const st = ui.web || (ui.web = { show: 'all', pick: null });
    const alive = makeAlive(api, hostAliveGuard(host, ui));
    const nm = id => { try { return api.E().charById(id).name || id; } catch (e) { return id; } };
    const ava = id => { try { return api.E().avatarUrl(api.E().charById(id)); } catch (e) { return ''; } };
    const save = () => { M.save(); api.rebuildEngine(); api.updateInjection(); };
    const draw = () => {
        if (!alive()) return;
        const snap = captureUiState(host);
        const m = M.mem; const cast = m.cast || {};
        let edges = webEdges(m);
        const isMain = id => kindOf(cast[id]) === 'character';
        if (st.show === 'main') edges = edges.filter(e => isMain(e.a) && isMain(e.b));
        if (st.show === 'scene') { const sc = new Set((api.scene().top || [])); edges = edges.filter(e => sc.has(e.a) && sc.has(e.b)); }
        const inEdge = new Set(edges.flatMap(e => [e.a, e.b]));
        const ids = Object.keys(cast).filter(id => inEdge.has(id));
        const main = ids.filter(isMain); const outer = ids.filter(id => !isMain(id));
        // NPCs and entities sit on the outer ring, grouped by their first network
        const netOf = id => Object.keys(cast[id].networks || {}).find(k => cast[id].networks[k]) || '~';
        outer.sort((a, b) => netOf(a).localeCompare(netOf(b)) || nm(a).localeCompare(nm(b)));
        const W = 640, H = 560, cx = W / 2, cy = H / 2; const pos = {};
        const rIn = main.length <= 1 ? 0 : Math.min(150, 50 + main.length * 14);
        main.forEach((id, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / Math.max(1, main.length); pos[id] = [cx + rIn * Math.cos(a), cy + rIn * Math.sin(a)]; });
        const rOut = outer.length ? Math.max(rIn + 90, 230) : 0;
        outer.forEach((id, i) => { const a = -Math.PI / 2 + (i + .5) * 2 * Math.PI / outer.length; pos[id] = [cx + rOut * Math.cos(a), cy + rOut * 0.86 * Math.sin(a)]; });
        const netArcs = (() => { // label each network cluster once
            const out = []; let cur = null, from = 0;
            outer.forEach((id, i) => { const n = netOf(id); if (n !== cur) { if (cur && cur !== '~') out.push([cur, from, i - 1]); cur = n; from = i; } });
            if (cur && cur !== '~') out.push([cur, from, outer.length - 1]);
            return out.map(([n, a, b]) => { const net = (m.networks || []).find(x => x.id === n); const mid = (pos[outer[a]][0] + pos[outer[b]][0]) / 2, my = (pos[outer[a]][1] + pos[outer[b]][1]) / 2; const dx = mid - cx, dy = my - cy, L = Math.hypot(dx, dy) || 1; return `<text class="phx-web-net" x="${(cx + dx / L * (L + 46)).toFixed(1)}" y="${(cy + dy / L * (L + 46)).toFixed(1)}" text-anchor="middle">🕸 ${esc(net ? net.name : n)}</text>`; }).join('');
        })();
        const pick = st.pick; const sel = pick && pick.edge ? pick.edge : null;
        const lines = edges.map(e => {
            const [x1, y1] = pos[e.a], [x2, y2] = pos[e.b]; const fam = typeFamily(e.typeAB || e.typeBA);
            const w = (1.5 + e.tension / 18).toFixed(1); const on = sel && sel === [e.a, e.b].sort().join('|');
            return `<g class="phx-web-edge ${on ? 'is-on' : ''}" data-edge="${esc(e.a)}|${esc(e.b)}"><line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="hit"/><line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${FAMILY_COLOR[fam]}" stroke-width="${w}" ${e.open ? 'stroke-dasharray="6 4"' : ''}/>${e.open ? `<circle cx="${((x1 + x2) / 2).toFixed(1)}" cy="${((y1 + y2) / 2).toFixed(1)}" r="7" class="phx-web-thr"/><text x="${((x1 + x2) / 2).toFixed(1)}" y="${((y1 + y2) / 2 + 3.5).toFixed(1)}" text-anchor="middle" class="phx-web-thrn">${e.open}</text>` : ''}</g>`;
        }).join('');
        const nodes = ids.map(id => {
            const [x, y] = pos[id]; const r = isMain(id) ? 22 : 15; const on = pick && pick.node === id; const u = safeImgHref(ava(id));
            return `<g class="phx-web-node ${on ? 'is-on' : ''} ${isMain(id) ? 'is-main' : ''}" data-node="${esc(id)}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><clipPath id="phxwc-${esc(id)}"><circle r="${r}"/></clipPath><circle r="${r + 2}" class="ring"/><circle r="${r}" class="bg"/><text class="ini" text-anchor="middle" y="${r > 18 ? 6 : 4}">${esc((nm(id) || '?').slice(0, 1).toUpperCase())}</text>${u ? `<image href="${esc(u)}" x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" clip-path="url(#phxwc-${esc(id)})" preserveAspectRatio="xMidYMid slice" data-rm-err="1"/>` : ''}<text class="lbl" text-anchor="middle" y="${r + 14}">${esc(nm(id))}</text></g>`;
        }).join('');
        const P = Object.values(pos); const pad = outer.length ? 80 : 60;
        const vb = P.length ? (() => { const xs = P.map(q => q[0]), ys = P.map(q => q[1]); const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad + 10, w = Math.max(460, Math.max(...xs) - Math.min(...xs) + 2 * pad), h = Math.max(320, Math.max(...ys) - Math.min(...ys) + 2 * pad); return `${x0.toFixed(0)} ${y0.toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}`; })() : `0 0 ${W} ${H}`;
        const legend = Object.keys(FAMILY_COLOR).map(k => `<span><i style="background:${FAMILY_COLOR[k]}"></i>${FAMILY_LABEL[k]}</span>`).join('') + '<span><i class="dash"></i>open thread</span><span>thicker = more tension</span>';
        host.innerHTML = `<div class="phx-web">
          <div class="phx-row"><small>Show</small>${[['all', 'Everyone'], ['main', 'Main characters'], ['scene', 'Present in the scene']].map(([k, l]) => `<button class="menu_button phx-mini ${st.show === k ? 'is-on' : ''}" data-wshow="${k}">${l}</button>`).join('')}
            <label class="checkbox_label" title="Send the present characters' links to the narrator each turn"><input type="checkbox" data-wsetting="hint" ${(api.S().web || {}).hint !== false ? 'checked' : ''}> Scene dynamics hint</label>
            <label><small>max tokens</small> <input class="text_pole" type="number" min="40" max="1000" step="10" style="width:5.5em" data-wsetting="hintTokens" value="${esc((api.S().web || {}).hintTokens || 150)}"></label>
            <button type="button" class="menu_button phx-mini" data-wseed="" title="Propose initial feelings, knowledge, and open threads">✨ Seed web</button></div>
          ${ids.length ? `<svg class="phx-web-svg" viewBox="${vb}" preserveAspectRatio="xMidYMid meet">${netArcs}${lines}${nodes}</svg><div class="phx-web-legend">${legend}</div>` : '<p><small>No links yet. Relationships, feelings and open threads appear here as you set them on profiles or the story watcher finds them.</small></p>'}
          <div class="phx-web-panel">${pick && pick.edge ? edgePanel(m, pick.edge.split('|'), nm) : pick && pick.node && cast[pick.node] ? nodePanel(m, pick.node, nm, edges) : '<small>Click a line to see both sides of a relationship, or a person to see their links.</small>'}</div>
        </div>`;
        restoreUiState(host, snap);
    };
    if (host._phxWebErrCleanup) { try { host._phxWebErrCleanup(); } catch (_e) { /* */ } }
    const onImgErr = e => {
        const t = e && e.target;
        if (!t) return;
        const flagged = (typeof t.getAttribute === 'function' && t.getAttribute('data-rm-err') === '1') || (t.dataset && t.dataset.rmErr === '1');
        if (flagged && typeof t.remove === 'function') t.remove();
    };
    host.addEventListener('error', onImgErr, true);
    const cleanupErr = () => {
        if (typeof host.removeEventListener === 'function') host.removeEventListener('error', onImgErr, true);
        if (host._phxWebErrCleanup === cleanupErr) host._phxWebErrCleanup = null;
    };
    host._phxWebErrCleanup = cleanupErr;
    if (ui && typeof ui.setCleanup === 'function') ui.setCleanup(cleanupErr);
    host.addEventListener('click', async e => {
        if (!alive()) return;
        const t = e.target; const m = M.mem;
        const ws = t.closest('[data-wseed]');
        if (ws) {
            if (ws.disabled) return;
            const raw = String(ws.dataset.wseed || '').trim();
            const [wa, wb] = raw ? raw.split('|') : ['', ''];
            const pairIds = [wa, wb].filter(Boolean);
            const about = hiddenMysteryIds(m, pairIds);
            const sn = id => safeText(m, nm(id), { aboutIds: about, includeSecretNames: true });
            ws.disabled = true;
            try {
                const res = await openAiPropose(api, 'webSeed', {
                    title: wa && wb ? `✨ Seed web: ${sn(wa)} ⇄ ${sn(wb)}` : (wa ? `✨ Seed web: ${sn(wa)}` : '✨ Seed relationship web'),
                    a: wa || '',
                    b: wb || '',
                    aboutIds: pairIds,
                });
                if (alive() && res && (res.applied || res.undone)) {
                    if (typeof ui.refreshBadges === 'function') ui.refreshBadges();
                    draw();
                }
            } catch (err) {
                if (alive()) safeToast('error', (err && err.message) || err, api, { aboutIds: about });
            } finally { ws.disabled = false; }
            return;
        }
        const sh = t.closest('[data-wshow]'); if (sh) { st.show = sh.dataset.wshow; draw(); return; }
        const ed = t.closest('[data-edge]'); if (ed) { st.pick = { edge: ed.dataset.edge.split('|').sort().join('|') }; draw(); return; }
        const nd = t.closest('[data-node]'); if (nd) { st.pick = { node: nd.dataset.node }; draw(); return; }
        const op = t.closest('[data-wopen]'); if (op && ui.openProfile) { ui.openProfile(op.dataset.wopen); return; }
        const pe = t.closest('[data-wpair]'); if (pe) { st.pick = { edge: pe.dataset.wpair.split('|').sort().join('|') }; draw(); return; }
        const tc = t.closest('[data-wthr]'); if (tc) { const th = (m.threads || []).find(x => x.id === tc.dataset.wthr); if (th) { th.open = !th.open; if (!th.open) th.closed = (m.clock || {}).day || null; save(); draw(); } return; }
        const tl = t.closest('[data-wthrlock]'); if (tl) { const th = (m.threads || []).find(x => x.id === tl.dataset.wthrlock); if (th) { th.locked = !th.locked; save(); draw(); } return; }
        const ta = t.closest('[data-wthradd]');
        if (ta) {
            const [a, b] = ta.dataset.wthradd.split('|'); const inp = host.querySelector('[data-wthrtext]'); const v = inp && inp.value.trim(); if (!v) return;
            (m.threads = m.threads || []).push(normalizeThread({ id: newId(), a, b, text: v.slice(0, 160), open: true, since: (m.clock || {}).day || null, by: 'you', userSet: true })); save(); draw(); return;
        }
        const fc = t.closest('[data-wfeelclear]'); if (fc) { e.preventDefault(); const [a, b] = fc.dataset.wfeelclear.split('|'); const c = m.cast[a]; if (c && c.feel) { delete c.feel[b]; save(); draw(); } return; }
        const kd = t.closest('[data-wknowdel]'); if (kd) { e.preventDefault(); const [a, b, i] = kd.dataset.wknowdel.split('|'); const l = ((m.cast[a] || {}).knows || {})[b]; if (l) { l.splice(Number(i), 1); pin(m.cast[a], 'know:' + b); save(); draw(); } return; }
        const ka = t.closest('[data-wknowadd]');
        if (ka) {
            const [a, b] = ka.dataset.wknowadd.split('|'); const c = m.cast[a]; const box = ka.closest('.phx-web-dir');
            const inp = box && box.querySelector('[data-wknowtext]'); const text = inp && inp.value.trim();
            if (!c || !text) return;
            const winp = box && box.querySelector('[data-wknowwith]');
            const shared = [...new Set(String((winp && winp.value) || '').split(',').map(x => M.resolveId(x.trim())).filter(id => id && id !== a && m.cast[id]))];
            c.knows = c.knows || {};
            const list = c.knows[b] = Array.isArray(c.knows[b]) ? c.knows[b] : [];
            const row = { text: text.slice(0, 200), day: (m.clock || {}).day || null };
            if (shared.length) row.with = shared;
            list.push(row); pin(c, 'know:' + b); save(); draw(); return;
        }
    });
    const badNum = t => String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
    const restoreWset = t => { t.value = (api.S().web || {})[t.dataset.wsetting] ?? 150; };
    host.addEventListener('focusout', e => {
        const t = e && e.target;
        if (t && t.dataset && t.dataset.wsetting && t.type === 'number' && badNum(t)) restoreWset(t);
    });
    host.addEventListener('change', e => {
        if (!alive()) return;
        const t = e.target; const m = M.mem;
        if (t.dataset.wsetting) {
            if (t.type !== 'checkbox' && badNum(t)) { restoreWset(t); return; }
            const s = api.S(); s.web = Object.assign({}, s.web, { [t.dataset.wsetting]: t.type === 'checkbox' ? t.checked : Math.max(40, Math.min(1000, Number(t.value) || 150)) }); api.saveSettings(); api.updateInjection(); return;
        }
        if (t.dataset.wfeel) {
            const [a, b, k] = t.dataset.wfeel.split('|'); const c = m.cast[a]; if (!c) return;
            c.feel = c.feel || {}; c.feel[b] = Object.assign({}, FEEL_BASE, c.feel[b], { [k]: Math.max(0, Math.min(100, Number(t.value) || 0)) });
            pin(c, 'feel:' + b); save(); draw(); return;
        }
    });
    draw();
}

function dirBlock(m, a, b, nm) {
    const A = m.cast[a] || {}; const f = feelOf(A, b); const kn = ((A.knows || {})[b] || []); const ls = (A.lastSeen || {})[b]; const hist = ((A.relHistory || {})[b] || []).slice(-5);
    const pinned = (A.userSet || {})['feel:' + b];
    return `<div class="phx-web-dir"><h4>${esc(nm(a))} → ${esc(nm(b))}</h4>
      <div><b>${esc((A.rel || {})[b] || 'no type yet')}</b>${(A.nick || {})[b] ? ` · saved as “${esc(A.nick[b])}”` : ''} · ${(A.num || {})[b] === false ? 'no number' : (A.num || {})[b] ? 'has the number' : 'number unknown'}</div>
      ${FEELS.map(k => { const v = f ? f[k] : FEEL_BASE[k]; return `<label class="phx-web-feel"><span>${k}</span><input type="range" min="0" max="100" value="${v}" data-wfeel="${esc(a)}|${esc(b)}|${k}"><b>${f ? v : '–'}</b></label>`; }).join('')}
      <small>${f ? (pinned ? '📌 You set these by hand: the watcher asks before moving them.' : 'Moved by the story in steps of at most 15.') + ` <a href="#" data-wfeelclear="${esc(a)}|${esc(b)}">clear</a>` : 'Not set yet: drag a slider or let the story watcher set them.'}</small>
      <div><b>Knows about ${esc(nm(b))}:</b>${kn.length ? `<ul>${kn.map((k, i) => `<li>${esc(typeof k === 'string' ? k : (k && k.text) || '')}${(k && k.with || []).length ? ` <small>(also known to ${esc(k.with.map(nm).join(', '))})</small>` : ' <small>(only them)</small>'}${k && k.day ? ` <small>· Day ${esc(k.day)}</small>` : ''} <a href="#" data-wknowdel="${esc(a)}|${esc(b)}|${i}" title="Remove">✕</a></li>`).join('')}</ul>` : ' <small class="phx-dim">Nothing recorded yet.</small>'}
        <div class="phx-row"><input class="text_pole" data-wknowtext placeholder="Add something ${esc(nm(a))} knows about ${esc(nm(b))}"><input class="text_pole" data-wknowwith placeholder="Also known by (optional, comma)" style="max-width:14em"><button class="menu_button phx-mini" data-wknowadd="${esc(a)}|${esc(b)}">＋</button></div></div>
      ${ls ? `<div><small>Last together: ${ls.day ? 'Day ' + esc(ls.day) : ''}${ls.place ? ' at ' + esc(ls.place) : ''}</small></div>` : ''}
      ${hist.length ? `<div><small>History: ${hist.map(h => `${h.prev ? esc(h.prev) + ' → ' : ''}${esc(h.type)}${h.day ? ' (Day ' + esc(h.day) + ')' : ''}`).join(' · ')}</small></div>` : ''}
    </div>`;
}
function edgePanel(m, [a, b], nm) {
    const all = (m.threads || []).filter(t => { if (!t) return false; const ps = threadParties(t); return ps.includes(a) && ps.includes(b); });
    const fmtKn = t => {
        const kn = Array.isArray(t.knowers) && t.knowers.length ? t.knowers : null;
        if (!kn) return '';
        const txt = kn.includes('__none__') ? 'known to nobody' : kn.includes('public') ? 'public' : 'known to ' + kn.map(nm).join(', ');
        return ` <span class="phx-badge phx-badge-est">${esc(txt)}</span>`;
    };
    return `<div class="phx-row"><b>${esc(nm(a))} ⇄ ${esc(nm(b))}</b><button class="menu_button phx-mini" data-wopen="${esc(a)}">Open ${esc(nm(a))}</button><button class="menu_button phx-mini" data-wopen="${esc(b)}">Open ${esc(nm(b))}</button><button type="button" class="menu_button phx-mini" data-wseed="${esc(a)}|${esc(b)}">✨ Seed pair</button></div>
      <div class="phx-grid2">${dirBlock(m, a, b, nm)}${dirBlock(m, b, a, nm)}</div>
      <h4>Open threads <small>(unresolved things between them; manage 3+ parties &amp; knowers in 🧩 Plot Arcs → Threads &amp; Locks)</small></h4>
      ${all.map(t => { const others = threadParties(t).filter(id => id !== a && id !== b).map(nm); return `<div class="phx-web-thread ${t.open ? '' : 'is-closed'}"><span>${t.locked ? '🔒 ' : ''}${esc(t.text)}${others.length ? ` <small>(also with ${esc(others.join(', '))})</small>` : ''}${fmtKn(t)} <small>${t.since ? 'since Day ' + esc(t.since) : ''}${!t.open && t.closed ? ', settled Day ' + esc(t.closed) : ''}</small></span><div class="phx-row"><button class="menu_button phx-mini" data-wthrlock="${esc(t.id)}" title="${t.locked ? 'Locked: click to unlock' : 'Lock to keep open (watcher asks before closing)'}">${t.locked ? '🔒' : '🔓'}</button><button class="menu_button phx-mini" data-wthr="${esc(t.id)}">${t.open ? '✓ Settled' : '↺ Reopen'}</button></div></div>`; }).join('') || '<small>None.</small>'}
      <div class="phx-row"><input class="text_pole" data-wthrtext placeholder="Add an open thread, e.g. “never talked about the night of the fire”"><button class="menu_button phx-mini" data-wthradd="${esc(a)}|${esc(b)}">＋</button></div>`;
}
function nodePanel(m, id, nm, edges) {
    const c = m.cast[id]; const mine = edges.filter(e => e.a === id || e.b === id);
    return `<div class="phx-row"><b>${esc(nm(id))}</b><small>${esc(kindOf(c))}</small><button class="menu_button phx-mini" data-wopen="${esc(id)}">Open profile</button><button type="button" class="menu_button phx-mini" data-wseed="${esc(id)}">✨ Seed web</button></div>
      ${c.persona && (c.persona.outer || c.persona.inner) ? `<div><small>Outer: ${esc(c.persona.outer || '–')}<br>Inner: ${esc(c.persona.inner || '–')}</small></div>` : ''}
      <div class="phx-web-links">${mine.map(e => { const o = e.a === id ? e.b : e.a; const f = feelOf(c, o); return `<button class="menu_button phx-mini" data-wpair="${esc(id)}|${esc(o)}">${esc(nm(o))} <small>${esc((c.rel || {})[o] || '')}${f ? ` · ${f.trust}/${f.warmth}/${f.tension}` : ''}${openThreads(m, id, o).length ? ' · 🧵' : ''}</small></button>`; }).join('') || '<small>No links shown.</small>'}</div>`;
}
