// Phones manager, v4.11: the 📲 Apps tab (app profiles, install sync, AI create/edit, kits).
import { esc, safeColor } from './engine.js';
import { sanitizeJsonObject } from './memory.js';
import { KITS, KIT_LEVERS } from './appkits.js';
import { estBadge } from './ui-budget.js';
import { captureUiState, restoreUiState } from './ui-helpers.js';
import { confirmDialog } from './ui-studio.js';

const ctx = () => SillyTavern.getContext();
const LEVER_LABELS = { postsPerFill: 'Posts per fill', activeIds: 'Active posters (ids, comma)', tone: 'Tone', title: 'Game title', seconds: 'Round length (seconds)', npcScores: 'Characters post scores', difficulty: 'Difficulty (easy, normal, hard)', currency: 'Currency', priceLevel: 'Price level', delivery: 'Delivery time', itemsPerFill: 'Items per fill' };
const ll = k => LEVER_LABELS[k] || k;
const kindOfP = c => (c && c.kind) || 'character';
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const badNum = t => String(t.value ?? '').trim() === '' || !Number.isFinite(Number(t.value));
function validateKitData(kit, data) {
    if (!isPlain(data)) throw new Error('Expected a JSON object.');
    sanitizeJsonObject(data);
    if (kit === 'forum' && data.boards !== undefined) {
        if (!Array.isArray(data.boards) || !data.boards.every(isPlain)) throw new Error('Expected "boards" to be an array of objects.');
        for (const bd of data.boards) {
            if (bd.threads !== undefined) {
                if (!Array.isArray(bd.threads) || !bd.threads.every(isPlain)) throw new Error('Each board\'s "threads" must be an array of objects.');
                for (const th of bd.threads) {
                    if (th.posts !== undefined && !Array.isArray(th.posts)) throw new Error('Each thread\'s "posts" must be an array.');
                }
            }
        }
    } else if (kit === 'shop') {
        if (data.catalog !== undefined && !Array.isArray(data.catalog)) throw new Error('Expected "catalog" to be an array.');
        if (data.orders !== undefined && !Array.isArray(data.orders)) throw new Error('Expected "orders" to be an array.');
    } else if (kit === 'game') {
        if (data.scores !== undefined && !Array.isArray(data.scores)) throw new Error('Expected "scores" to be an array.');
    }
    return data;
}

export function phoneOwners(m) { return Object.values(m.cast).filter(c => c.hasPhone !== false && kindOfP(c) !== 'entity').sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id)); }
const installedFor = (p, m) => (p.installedOn ? p.installedOn : phoneOwners(m).map(c => c.id));

/** Chips for a character profile: which story apps are on their phone (same data as the Apps tab). */
export function installedChips(api, charId) {
    const m = api.state.memory.mem; const list = api.appProfiles();
    return `<label>Apps on this phone <small>(same as the Apps tab)</small><span class="phx-chips">${list.map(p => `<label title="${esc(p.about || '')}"><input type="checkbox" data-inst="${esc(p.id)}" ${installedFor(p, m).includes(charId) ? 'checked' : ''} ${p.disabled ? 'disabled' : ''}>${esc(p.icon)} ${esc(p.label)}${p.disabled ? ' (off)' : ''}</label>`).join('')}</span></label>`;
}

export function renderAppsTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem;
    const epoch = api.state.chatEpoch;
    const alive = () => M.mem === m && api.state.chatEpoch === epoch;
    const setDirty = (k, on) => { if (ui && typeof ui.setDirty === 'function') ui.setDirty(k, on); };
    let codeDirty = false, dataDirty = false;
    const markCode = on => { codeDirty = !!on; setDirty('app-code', codeDirty); };
    const markData = on => { dataDirty = !!on; setDirty('app-data', dataDirty); };
    const canLeave = async () => (ui && typeof ui.confirmLeave === 'function') ? ui.confirmLeave() : true;
    const installedOwners = (p, owners = phoneOwners(m)) => {
        const ownerIds = new Set(owners.map(c => c.id));
        return installedFor(p, m).filter(id => ownerIds.has(id));
    };
    const dataSummary = p => {
        const d = isPlain(p && p.data) ? p.data : {};
        if (p.kit === 'forum') {
            const boards = Array.isArray(d.boards) ? d.boards : [];
            const threads = boards.reduce((n, b) => n + (b && Array.isArray(b.threads) ? b.threads.length : 0), 0);
            return `${boards.length} boards, ${threads} threads`;
        }
        if (p.kit === 'shop') return `${Array.isArray(d.catalog) ? d.catalog.length : 0} items, ${Array.isArray(d.orders) ? d.orders.length : 0} orders`;
        if (p.kit === 'game') return `${Array.isArray(d.scores) ? d.scores.length : 0} scores`;
        return '';
    };
    const draw = ({ keepCode = false, keepData = false } = {}) => {
        if (!alive()) return;
        const savedCode = keepCode && codeDirty ? {
            html: host.querySelector('[data-acode="html"]')?.value,
            css: host.querySelector('[data-acode="css"]')?.value,
            js: host.querySelector('[data-acode="js"]')?.value,
        } : null;
        const savedDataEl = keepData && dataDirty ? host.querySelector('[data-adata]') : null;
        const savedData = savedDataEl ? savedDataEl.value : null;
        const snap = captureUiState(host);
        const list = api.appProfiles(); const sel = list.find(p => p.id === ui.appSel) || null; const owners = phoneOwners(m);
        const left = `<div class="phx-cast-list">
          <div class="phx-cast-item ${ui.appSel === '__home' ? 'is-on' : ''}" data-asel="__home"><span class="phx-app-ic" style="background:#334155">🏠</span><span>Home screen: names & icons</span></div>
          ${list.map(p => `<div class="phx-cast-item ${sel && sel.id === p.id ? 'is-on' : ''}" data-asel="${esc(p.id)}"><span class="phx-app-ic" style="background:${esc(safeColor(p.color, '#64748b'))}">${esc(p.icon)}</span><span>${esc(p.label)}<small>${p.disabled ? '⏸ disabled' : `${installedFor(p, m).length}/${owners.length} phones`} · ${esc(p.kit ? 'kit: ' + p.kit : p.source === 'custom' ? 'custom' : p.kind || '')}</small></span></div>`).join('')}
          <button class="menu_button" data-aa="newform">＋ Create app</button></div>`;
        let right = '';
        if (ui.appSel === '__home') {
            const ha = api.homeApps();
            right = `<h3>🏠 Home screen: names & icons</h3>
            <small>Rename the built-in apps and change their icons and colours so they fit this story's world. Saved for this chat. Blank = the default.</small>
            <div class="phx-row" style="margin:8px 0"><input class="text_pole" data-hnote placeholder="Optional: a direction for the AI (e.g. 'gritty cyberpunk brands', 'Victorian')" style="flex:1"><button class="menu_button" data-aa="hometheme">✨ Theme with AI</button>${estBadge(api, 'suggest')}<button class="menu_button" data-aa="homereset">↺ Reset all</button></div>
            <div class="phx-homeapps">${ha.map(a => `<div class="phx-row phx-homeapp" data-hid="${esc(a.id)}"><span class="phx-app-ic" style="background:${esc(safeColor(a.color, '#64748b'))}">${esc(a.icon)}</span>
              <input class="text_pole" data-hf="label" value="${esc(a.label)}" placeholder="${esc(a.base.label)}" style="flex:2">
              <input class="text_pole" data-hf="icon" value="${esc(a.icon)}" placeholder="${esc(a.base.icon)}" style="width:3.2em;text-align:center">
              <input type="color" data-hf="color" value="${esc(/^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : '#64748b')}">
              <small style="flex:1;opacity:.7">${esc(a.base.label)}</small></div>`).join('')}</div>`;
        } else if (ui.appSel === '__new') {
            right = `<h3>＋ Create an app</h3>
            <label>What is it? <textarea class="text_pole" rows="3" data-an="request" placeholder="e.g. The club's member forum with event threads; a planner whose bookings become story events; a ramen delivery app; a rhythm game the class is obsessed with"></textarea></label>
            <label>Built as <select class="text_pole" data-an="kit"><option value="">✨ Custom app (the AI writes the HTML)</option>${KITS.map(([k, l, d]) => `<option value="${k}">${l}: ${esc(d)}</option>`).join('')}</select></label>
            <label>Name (optional) <input class="text_pole" data-an="label"></label>
            <label>Install on <span class="phx-chips">${owners.map(c => `<label><input type="checkbox" data-anon="${esc(c.id)}">${esc(c.name || c.id)}</label>`).join('') || '<small>No phones yet.</small>'}</span></label>
            <div class="phx-row"><button class="menu_button" data-aa="create">⚡ Create with AI</button>${estBadge(api, 'apps', { showMulti: true, multiCallNote: 'up to 4 calls: 1 + up to 3 continuations' })}</div>
            <small>The AI also writes the app's profile (description, context, triggers). Kit apps get their first content straight away.</small>`;
        } else if (sel) {
            const lv = sel.kit ? Object.assign({}, KIT_LEVERS[sel.kit] || {}, sel.levers || {}) : null;
            const inst = installedOwners(sel, owners);
            const canOpen = !sel.disabled && inst.length > 0;
            const openTitle = sel.disabled ? 'Enable this app first to open it on a phone' : !inst.length ? 'Install this app on at least one phone first' : 'Open this app on the pop-out phone';
            right = `<div class="phx-row"><span class="phx-app-ic" style="background:${esc(safeColor(sel.color, '#64748b'))};font-size:22px;width:40px;height:40px">${esc(sel.icon)}</span><h3 style="margin:0;flex:1">${esc(sel.label)}</h3>
              <button type="button" class="menu_button phx-mini" data-aa="openphone" ${canOpen ? '' : 'disabled'} title="${esc(openTitle)}">📱 Open</button>
              <label class="checkbox_label"><input type="checkbox" data-ap="disabled" ${sel.disabled ? 'checked' : ''}> Disabled</label></div>
            ${sel.disabled ? '<small>Disabled: the profile is kept, but the app is hidden on every phone, sends no context and gets no updates.</small>' : ''}
            <div class="phx-grid2">
              <label>Name <input class="text_pole" data-ap="label" value="${esc(sel.label)}"></label>
              <label>Icon <input class="text_pole" data-ap="icon" value="${esc(sel.icon)}"></label>
              <label>Colour <input type="color" data-ap="color" value="${esc(/^#[0-9a-f]{6}$/i.test(sel.color) ? sel.color : '#64748b')}"></label>
              <label>Feeds the story <select class="text_pole" data-ap="feedsStory">${[['off', 'No (private to the phone)'], ['minor', 'As minor actions'], ['story', 'As story actions']].map(([k, l]) => `<option value="${k}" ${sel.feedsStory === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
              <label class="phx-span2">What it is <input class="text_pole" data-ap="about" value="${esc(sel.about || '')}"></label>
              <label class="phx-span2">Context for the phone AI <small>(what this app means in the story)</small><textarea class="text_pole" rows="2" data-ap="context">${esc(sel.context || '')}</textarea></label>
              <label>Shows up when (triggers) <input class="text_pole" data-ap="triggers" value="${esc(sel.triggers || '')}" placeholder="keywords or a phrase"></label>
              <label>Conditions <input class="text_pole" data-ap="conditions" value="${esc(sel.conditions || '')}" placeholder="e.g. only after the guild exam"></label>
            </div>
            <label>Installed on <small>(characters and NPCs with phones; entities can't install apps)</small><span class="phx-chips">${owners.map(c => `<label><input type="checkbox" data-ainst="${esc(c.id)}" ${installedFor(sel, m).includes(c.id) ? 'checked' : ''}>${esc(c.name || c.id)}</label>`).join('') || '<small>No phones yet.</small>'}</span></label>
            ${lv ? `<details class="phx-sec" data-dkey="app-levers:${esc(sel.id)}" open><summary><b>🎚 Levers</b> <small>${esc(sel.kit)}</small></summary><div class="phx-grid2">${Object.entries(lv).map(([k, v]) => typeof v === 'boolean' ? `<label class="checkbox_label"><input type="checkbox" data-alv="${esc(k)}" ${v ? 'checked' : ''}> ${esc(ll(k))}</label>` : `<label>${esc(ll(k))} <input class="text_pole" ${typeof v === 'number' ? 'type="number"' : ''} data-alv="${esc(k)}" value="${esc(v)}"></label>`).join('')}</div></details>` : ''}
            <div class="phx-row"><input class="text_pole" data-afill placeholder="${sel.kit === 'forum' ? 'e.g. a heated thread about the finale' : sel.kit === 'shop' ? 'e.g. late-night snacks' : 'Direction (optional)'}"><button class="menu_button" data-aa="fill">🔄 Fill content</button>${estBadge(api, 'appfill')}</div>
            ${sel.html || sel.js || sel.kit ? `<div class="phx-row"><textarea class="text_pole" rows="3" data-aedit placeholder="Describe new features or changes, e.g. add a calendar tab where they book sessions with people (bookings become story events), keep the existing data"></textarea><button class="menu_button" data-aa="aiedit">✨ Edit with AI</button></div><div>${estBadge(api, 'apps', { showMulti: true, multiCallNote: 'up to 4 calls: 1 + up to 3 continuations' })}</div>
              <details class="phx-sec" data-dkey="app-code:${esc(sel.id)}"><summary><b>Code</b> <small>edit by hand</small> <small data-acode-dirty class="phx-warn" hidden>● unsaved</small></summary><label>HTML<textarea class="text_pole phx-mono" rows="8" data-acode="html">${esc(sel.html || '')}</textarea></label><label>CSS<textarea class="text_pole phx-mono" rows="5" data-acode="css">${esc(sel.css || '')}</textarea></label><label>JS<textarea class="text_pole phx-mono" rows="6" data-acode="js">${esc(sel.js || '')}</textarea></label><button class="menu_button" data-aa="savecode">Save code</button></details>` : ''}
            ${sel.kit ? `<details class="phx-sec" data-dkey="app-data:${esc(sel.id)}"><summary><b>Data</b> <small>${esc(dataSummary(sel))}</small> <small data-adata-dirty class="phx-warn" hidden>● unsaved</small></summary><textarea class="text_pole phx-mono" rows="10" data-adata>${esc(JSON.stringify(sel.data || {}, null, 1))}</textarea><button class="menu_button" data-aa="savedata">Save data</button></details>` : ''}
            ${sel.source === 'custom' ? `<div class="phx-row"><button class="menu_button phx-red" data-aa="delete">Delete app</button></div>` : ''}`;
        } else right = '<small>Pick an app, or create one. Built-in controls (Messages, Contacts, Settings, Plot) are not story apps, so they are not listed.</small>';
        host.innerHTML = `<div class="phx-cast">${left}<div class="phx-cast-edit">${right}</div></div>`;
        if (savedCode) {
            for (const k of ['html', 'css', 'js']) {
                const el = host.querySelector(`[data-acode="${k}"]`);
                if (el && savedCode[k] !== undefined) el.value = savedCode[k];
            }
            const d = host.querySelector('[data-acode-dirty]'); if (d) d.hidden = false;
        }
        if (savedData !== null) {
            const el = host.querySelector('[data-adata]');
            if (el) el.value = savedData;
            const d = host.querySelector('[data-adata-dirty]'); if (d) d.hidden = false;
        }
        restoreUiState(host, snap);
    };
    const cur = () => api.appProfiles().find(p => p.id === ui.appSel);
    const restoreLever = t => {
        const p = cur(); if (!p) return;
        const lv = Object.assign({}, KIT_LEVERS[p.kit] || {}, p.levers || {});
        t.value = lv[t.dataset.alv] ?? '';
    };
    host.addEventListener('input', e => {
        const t = e.target; if (!t || !t.dataset || !alive()) return;
        if (t.dataset.acode !== undefined) { markCode(true); const d = host.querySelector('[data-acode-dirty]'); if (d) d.hidden = false; }
        if (t.dataset.adata !== undefined) { markData(true); const d = host.querySelector('[data-adata-dirty]'); if (d) d.hidden = false; }
    });
    host.addEventListener('focusout', e => {
        const t = e && e.target;
        if (!t || !t.dataset || !t.dataset.alv || t.type !== 'number' || !alive()) return;
        if (badNum(t)) restoreLever(t);
    });
    host.addEventListener('change', e => {
        e.stopPropagation(); if (!alive()) return; const t = e.target;
        if (t.dataset.hf) { const row = t.closest('[data-hid]'); const id = row.dataset.hid; const a = api.homeApps().find(x => x.id === id); const v = t.value.trim();
            api.setAppSkin(id, { [t.dataset.hf]: v && v !== (a && a.base[t.dataset.hf]) ? v : '' }); draw(); return; }
        const p = cur(); if (!p) return;
        if (t.dataset.ap) { api.saveAppProfile(p.id, { [t.dataset.ap]: t.type === 'checkbox' ? t.checked : t.value }); if (['disabled', 'label', 'icon', 'color'].includes(t.dataset.ap)) draw({ keepCode: true, keepData: true }); return; }
        if (t.dataset.ainst) { api.setAppInstalled(p.id, t.dataset.ainst, t.checked); draw({ keepCode: true, keepData: true }); return; }
        if (t.dataset.alv) {
            if (t.type === 'number' && badNum(t)) { restoreLever(t); return; }
            const lv = Object.assign({}, p.levers || {}, { [t.dataset.alv]: t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value });
            api.saveAppProfile(p.id, { levers: lv });
        }
    });
    host.addEventListener('click', async e => {
        if (!alive()) return;
        const s1 = e.target.closest('[data-asel]');
        if (s1) {
            e.stopPropagation();
            if (s1.dataset.asel === ui.appSel) return;
            if (!(await canLeave()) || !alive()) return;
            markCode(false); markData(false); ui.appSel = s1.dataset.asel; draw(); return;
        }
        const b = e.target.closest('[data-aa]'); if (!b) return; e.stopPropagation(); const a = b.dataset.aa; const p = cur();
        if (a === 'newform') { if (ui.appSel === '__new') return; if (!(await canLeave()) || !alive()) return; markCode(false); markData(false); ui.appSel = '__new'; draw(); return; }
        if (a === 'hometheme') { b.disabled = true; try { await api.themeAppsAI((host.querySelector('[data-hnote]') || {}).value || ''); } finally { b.disabled = false; } if (!alive()) return; draw(); return; }
        if (a === 'homereset') { if (!(await confirmDialog('Reset all built-in app names, icons, and colours to defaults? Custom apps (x-*) are kept.')) || !alive()) return; api.resetAppSkins(); draw(); return; }
        if (a === 'create') {
            const v = k => host.querySelector(`[data-an="${k}"]`).value.trim();
            b.disabled = true;
            let key = null;
            try { key = await api.createApp({ request: v('request'), kit: v('kit'), label: v('label'), installOn: [...host.querySelectorAll('[data-anon]:checked')].map(x => x.dataset.anon) }); }
            finally { b.disabled = false; }
            if (!alive()) return;
            if (key) { ui.appSel = key; draw(); } return;
        }
        if (!p) return;
        if (a === 'openphone') {
            if (p.disabled) { toastr.info('This app is disabled. Enable it first to open it.', 'Phone Sim'); return; }
            const installed = installedOwners(p);
            if (!installed.length) { toastr.info('Install this app on a phone first.', 'Phone Sim'); return; }
            const curPov = api.state && api.state.pop ? api.state.pop.pov : '';
            const opts = { screen: p.id };
            if (!curPov || !installed.includes(curPov)) opts.pov = installed[0];
            api.openPopout(opts);
            return;
        }
        if (a === 'fill') {
            if (dataDirty && !(await confirmDialog('You have unsaved app data changes. Discard them and fill content?', { okButton: 'Discard & fill', cancelButton: 'Cancel' }))) return;
            if (!alive()) return;
            b.disabled = true;
            try { await api.fillApp(p.id, host.querySelector('[data-afill]').value.trim()); }
            finally { b.disabled = false; }
            if (!alive()) return;
            markData(false); draw({ keepCode: true }); return;
        }
        if (a === 'aiedit') {
            const v = host.querySelector('[data-aedit]').value.trim(); if (!v) return;
            if (codeDirty && !(await confirmDialog('You have unsaved app code changes. Discard them and edit with AI?', { okButton: 'Discard & edit', cancelButton: 'Cancel' }))) return;
            if (!alive()) return;
            b.disabled = true;
            try { await api.editAppAI(p.id, v); }
            finally { b.disabled = false; }
            if (!alive()) return;
            markCode(false); draw({ keepData: true }); return;
        }
        if (a === 'savecode') { const g = k => host.querySelector(`[data-acode="${k}"]`).value; api.saveAppProfile(p.id, { html: g('html'), css: g('css'), js: g('js') }); markCode(false); const d = host.querySelector('[data-acode-dirty]'); if (d) d.hidden = true; toastr.success('Saved on every phone that has it.', 'Phone Sim'); return; }
        if (a === 'savedata') {
            try {
                const parsed = validateKitData(p.kit, JSON.parse(host.querySelector('[data-adata]').value));
                api.saveAppProfile(p.id, { data: parsed });
                markData(false); toastr.success('Data saved.', 'Phone Sim'); draw({ keepCode: true });
            } catch (err) { toastr.error('That JSON has an error: ' + err.message, 'Phone Sim', { escapeHtml: true }); }
            return;
        }
        if (a === 'delete' && await ctx().callGenericPopup(`Delete ${esc(p.label)} from every phone in this chat?`, ctx().POPUP_TYPE.CONFIRM)) {
            if (!alive()) return;
            installedFor(p, m).forEach(id => api.setAppInstalled(p.id, id, false));
            if (m.appProfiles) delete m.appProfiles[p.id];
            markCode(false); markData(false);
            M.save(); api.rebuildEngine(); ui.appSel = null; draw();
        }
    });
    draw();
}
