// v4.34 one "When" builder for every automation (events, rules, app activity) and quest stages.
// The holder object keeps .triggers (list) and .trigMatch ('all' | 'any').
import { esc } from './engine.js';
import { TRIGGER_TYPES, SEASONS, PHONE_ACTS, REL_FIELDS, newTrigger, triggerText } from './events.js';
import { CONDS } from './weather.js';

const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const sel = (i, f, list, cur) => `<select class="text_pole" data-tgi="${i}" data-tgf="${f}">${list.map(([v, l]) => opt(v, cur, l)).join('')}</select>`;
const inp = (i, f, v, ph = '', type = 'text', w = '') => `<input class="text_pole" type="${type}" data-tgi="${i}" data-tgf="${f}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" ${w ? `style="width:${w}"` : ''}>`;
const chips = (i, f, list, cur) => `<span class="phx-chips">${list.map(([v, l]) => `<label><input type="checkbox" data-tgi="${i}" data-tgarr="${f}" value="${esc(v)}" ${(cur || []).includes(v) ? 'checked' : ''}>${esc(l)}</label>`).join('')}</span>`;
const DAYS = [['sun', 'Sun'], ['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat']];

/**
 * o = { people: [[id, name]], networks: [[id, name]], automations: [[id, name]], quests: [[id, name]], apps: [[id, name]], names: {id: name}, hint }
 */
export function triggersBlock(key, holder, o = {}) {
    const list = holder.triggers || []; const conds = Object.entries(CONDS).map(([k, v]) => [k, `${v.icon} ${v.label}`]);
    const people = o.people || []; const p0 = [['', '(pick)'], ...people];
    const names = Object.assign({}, o.names || {}); [...people, ...(o.networks || []), ...(o.automations || []), ...(o.quests || [])].forEach(([id, n]) => { names[id] = n; });
    const field = (t, i) => {
        switch (t.type) {
            case 'every': return `every ${inp(i, 'n', t.n, '', 'number', '70px')} messages`;
            case 'weekday': return chips(i, 'days', DAYS, t.days);
            case 'date': return inp(i, 'when', t.when, '02-14 · Feb 14 · Day 3');
            case 'storyDay': return `${sel(i, 'op', [['gte', 'from day'], ['eq', 'on day'], ['lte', 'up to day']], t.op)} ${inp(i, 'n', t.n, '', 'number', '70px')}`;
            case 'time': return `${inp(i, 'from', t.from, '', 'time')} to ${inp(i, 'to', t.to, '', 'time')}`;
            case 'weather': return chips(i, 'conds', conds, t.conds);
            case 'weatherChange': return `from ${sel(i, 'from', [['', 'anything'], ...conds], t.from)} to ${sel(i, 'to', [['', 'anything else'], ...conds], t.to)}`;
            case 'season': return sel(i, 'season', SEASONS, t.season);
            case 'temp': return `${sel(i, 'op', [['above', 'above'], ['below', 'below']], t.op)} ${inp(i, 'deg', t.deg ?? t.f, '', 'number', '70px')} ${sel(i, 'unit', [['C', '°C'], ['F', '°F']], t.deg != null ? t.unit || 'C' : 'F')}`;
            case 'location': return inp(i, 'words', t.words, 'the station, downtown');
            case 'present': return `${sel(i, 'mode', [['any', 'any of'], ['all', 'all of']], t.mode)} ${chips(i, 'ids', people, t.ids)}`;
            case 'absent': return chips(i, 'ids', people, t.ids);
            case 'keywords': return `${inp(i, 'words', t.words, 'storm, /power ?cut/')} ${sel(i, 'mode', [['any', 'any'], ['all', 'all']], t.mode)}`;
            case 'rel': {
                const isType = t.field === 'type';
                const ops = isType ? [['is', 'is'], ['changes', 'changes']] : [['above', 'goes above'], ['below', 'drops below'], ['crosses', 'crosses'], ['changes', 'changes at all']];
                return `${sel(i, 'a', p0, t.a)} feels about ${sel(i, 'b', p0, t.b)}: ${sel(i, 'field', REL_FIELDS, t.field)} ${sel(i, 'op', ops, t.op)} ${t.op === 'changes' ? '' : isType ? inp(i, 'value', t.value, 'rivals') : inp(i, 'value', t.value, '', 'number', '70px')}`;
            }
            case 'knows': return `${sel(i, 'a', p0, t.a)} learns something about ${sel(i, 'b', [['', 'anyone'], ...people], t.b)} ${inp(i, 'words', t.words, 'words (optional)')}`;
            case 'network': return `${sel(i, 'a', p0, t.a)} ${sel(i, 'change', [['joins', 'joins'], ['leaves', 'leaves'], ['member', 'is a member of']], t.change)} ${sel(i, 'net', [['', '(network)'], ...(o.networks || [])], t.net)}`;
            case 'fired': return sel(i, 'id', [['', '(pick an automation)'], ...(o.automations || [])], t.id);
            case 'flag': return `${inp(i, 'flag', t.flag, 'flag name')} <label class="checkbox_label"><input type="checkbox" data-tgi="${i}" data-tgf="not" ${t.not ? 'checked' : ''}> is NOT set</label>`;
            case 'quest': return `${sel(i, 'quest', [['', '(quest)'], ...(o.quests || [])], t.quest)} reaches stage ${inp(i, 'stage', t.stage, '', 'number', '60px')}`;
            case 'phone': return `${sel(i, 'who', [['', 'anyone'], ...people], t.who)} ${sel(i, 'what', PHONE_ACTS, t.what)} ${t.what === 'text' || t.what === 'call' ? 'to ' + sel(i, 'to', [['', 'anyone'], ...people], t.to) : ''} ${t.what === 'app' || t.what === 'post' ? 'in ' + sel(i, 'app', [['', 'any app'], ...(o.apps || [])], t.app) : ''}`;
        }
        return '';
    };
    return `<div class="phx-trig" data-tgk="${esc(key)}">
      ${list.length > 1 ? `<div class="phx-row"><small>Fire when</small>${`<select class="text_pole" data-tgmode>${opt('all', holder.trigMatch || 'all', 'ALL of these hold')}${opt('any', holder.trigMatch, 'ANY of these holds')}</select>`}</div>` : ''}
      ${list.map((t, i) => `<div class="phx-trow"><span class="phx-tlab">${esc((TRIGGER_TYPES.find(x => x[0] === t.type) || ['', t.type])[1])}</span><span class="phx-tf">${field(t, i)}</span><button class="menu_button phx-mini" data-tgdel="${i}" title="Remove">✕</button><small class="phx-dim phx-tsum">${esc(triggerText(t, id => names[id] || id))}</small></div>`).join('')}
      <select class="text_pole" data-tgadd><option value="">＋ Add a trigger…</option>${TRIGGER_TYPES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select>
      ${o.hint ? `<small class="phx-dim">${o.hint}</small>` : ''}
    </div>`;
}

/** Hook the builder on a host once. resolve(key) -> { holder, save(), redraw() }. */
export function bindTriggers(host, resolve) {
    host._tgResolve = resolve; if (host._tgBound) return; host._tgBound = true;
    const find = el => { const k = el.closest('[data-tgk]'); if (!k) return null; const r = host._tgResolve(k.dataset.tgk); return r && r.holder ? r : null; };
    host.addEventListener('change', e => {
        const t = e.target; if (!t.closest || !t.closest('[data-tgk]')) return;
        e.stopPropagation(); const r = find(t); if (!r) return; const h = r.holder; h.triggers = h.triggers || [];
        if (t.dataset.tgadd !== undefined) { if (t.value) h.triggers.push(newTrigger(t.value)); r.save(); r.redraw(); return; }
        if (t.dataset.tgmode !== undefined) { h.trigMatch = t.value; r.save(); return; }
        const tr = h.triggers[+t.dataset.tgi]; if (!tr) return;
        if (t.dataset.tgarr) { const s = new Set(tr[t.dataset.tgarr] || []); t.checked ? s.add(t.value) : s.delete(t.value); tr[t.dataset.tgarr] = [...s]; }
        else if (t.dataset.tgf) tr[t.dataset.tgf] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
        r.save();
        if (t.tagName === 'SELECT') r.redraw();
    }, true);
    host.addEventListener('input', e => { if (e.target.closest && e.target.closest('[data-tgk]')) e.stopPropagation(); }, true);
    host.addEventListener('click', e => {
        const b = e.target.closest && e.target.closest('[data-tgdel]'); if (!b) return;
        e.stopPropagation(); e.preventDefault(); const r = find(b); if (!r) return;
        r.holder.triggers.splice(+b.dataset.tgdel, 1); r.save(); r.redraw();
    }, true);
}

/** Option lists for the builder, from the manager api. */
export function triggerOptions(api) {
    const m = api.state.memory.mem || {}; const e = api.E();
    const people = Object.values(m.cast || {}).filter(c => !e.SYSTEM_IDS.has(c.id)).map(c => [c.id, c.name || c.id]).sort((a, b) => a[1].localeCompare(b[1]));
    const automations = [...(m.events || []).map(x => [x.id, '📣 ' + x.name]), ...(m.rules || []).map(r => ['rule:' + r.id, '⚡ ' + r.name]), ...((m.appCadence || []).map(c => ['cad:' + c.id, '🔁 App activity ' + c.space]))];
    let apps = []; try { apps = (api.buildStory().apps || []).map(a => [a.id, a.label]); } catch (x) { /* */ }
    return { people, networks: (m.networks || []).map(n => [n.id, n.name]), automations, quests: (m.quests || []).map(q => [q.id, q.name]), apps };
}
