// Pure HTML renderers and small helpers for Custom App Studio:
// coding-tier header bar, one-off "Run with..." override, World Design Brief,
// Blueprint card, Import confirmation summary, diff preview, revision history,
// permissions, per-app AI/rate limits, subscriptions, and App Activity Log.
import { esc, safeColor } from './engine.js';
import { AI_TIERS, TIER_META, defaultTierConfig, resolveAiRoute, formatTokens } from './budget.js';
import {
    DEFAULT_WORLD_DESIGN, SURFACE_MODES, FONT_STACKS, TEXTURES, ELEVATIONS,
    normalizeWorldDesign, safeDesignColor,
} from './world-design.js';
import { APP_SECTIONS, detectAppCapabilities } from './app-patch.js';
import { APP_LIMIT_BOUNDS, DEFAULT_APP_LIMITS, listCapabilities } from './app-bridge.js';
import { estBadge } from './ui-budget.js';
import { tip, advGroup, parseColor, contrastInk, getByPath, valuesEqual } from './ui-helpers.js';
import { redactForAuthor, containsHiddenSpoiler, hiddenMysteryIds } from './ui-studio.js';
import { safeOwnerRef } from './ui-app-preview.js';

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

export const appFld = (id, caption, control, extras = '', { cls = '', after = '' } = {}) => {
    const ctrl = String(control).replace(/^(\s*<(?:input|select|textarea)\b)/i, `$1 id="${esc(id)}"`);
    return `<div class="phx-fld${cls ? ' ' + cls : ''}"><div class="phx-fld-head"><label for="${esc(id)}">${caption}</label>${extras ? ' ' + extras : ''}</div>${ctrl}${after}</div>`;
};

export const appChk = (input, caption, extras = '', { cls = '' } = {}) =>
    `<div class="phx-chk${cls ? ' ' + cls : ''}"><label class="checkbox_label">${input} ${caption}</label>${extras ? ' ' + extras : ''}</div>`;

export const toHex6 = (val, fallback = '#64748b') => {
    const s = String(val || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    const p = parseColor(s);
    if (!p) return fallback;
    const h = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${h(p.r)}${h(p.g)}${h(p.b)}`;
};

const fmtStamp = at => {
    const n = Number(at) || 0;
    if (!n) return '';
    const d = new Date(n);
    if (!Number.isFinite(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const profileOpts = (profiles, curId, emptyLabel = '(pick a profile)') => {
    const cur = String(curId || '');
    const list = Array.isArray(profiles) ? profiles.filter(p => p && p.id) : [];
    const hasSaved = !cur || list.some(p => p.id === cur);
    return [
        `<option value="">${esc(emptyLabel)}</option>`,
        ...(!hasSaved ? [`<option value="${esc(cur)}" selected>${esc(cur)}</option>`] : []),
        ...list.map(p => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(p.name || p.id)}</option>`),
    ].join('');
};

/** Parse a one-off `Run with…` value (`tier:<t>` or `profile:<id>`) into call override options. */
export function parseRunWith(raw) {
    const s = String(raw || '').trim();
    if (s.startsWith('tier:')) {
        const t = s.slice(5).trim();
        if (AI_TIERS.includes(t)) return { tierOverride: t, profileIdOverride: '' };
    } else if (s.startsWith('profile:')) {
        const pid = s.slice(8).trim();
        if (pid) return { tierOverride: '', profileIdOverride: pid };
    }
    return { tierOverride: '', profileIdOverride: '' };
}

/** Render a one-off `Run with…` `<select>` (tier or Connection Manager profile; never mutates saved settings). */
export function runWithSelectHtml(attr, curVal, profiles, { defaultLabel = 'Run with: default route', ariaLabel = 'Run with override' } = {}) {
    const cur = String(curVal || '');
    const list = Array.isArray(profiles) ? profiles.filter(p => p && p.id) : [];
    const tierOpts = AI_TIERS.map(t => `<option value="tier:${esc(t)}" ${cur === 'tier:' + t ? 'selected' : ''}>Tier: ${esc((TIER_META[t] && TIER_META[t].label) || t)} (${esc(t)})</option>`).join('');
    const profOpts = list.length
        ? `<optgroup label="Connection profile">${list.map(p => `<option value="profile:${esc(p.id)}" ${cur === 'profile:' + p.id ? 'selected' : ''}>Profile: ${esc(p.name || p.id)}</option>`).join('')}</optgroup>`
        : '';
    return `<select class="text_pole phx-runwith" ${attr} aria-label="${esc(ariaLabel)}"><option value="">${esc(defaultLabel)}</option><optgroup label="Tier">${tierOpts}</optgroup>${profOpts}</select>`;
}

/** Compact in-context `coding` tier API selector bar for the top of the Apps tab. */
export function codingBarHtml(api, profiles, { idSuffix = '' } = {}) {
    const s = api && typeof api.S === 'function' ? api.S() : {};
    const tiers = (s.ai && s.ai.tiers) || {};
    const cfg = Object.assign(defaultTierConfig(), hasOwn(tiers, 'coding') && tiers.coding ? tiers.coding : {});
    const rt = resolveAiRoute(s, 'apps', { tierOverride: 'coding' });
    const list = Array.isArray(profiles) ? profiles.filter(p => p && p.id) : [];
    const targetName = rt.source === 'profile'
        ? (rt.profileId ? ((list.find(p => p.id === rt.profileId) || {}).name || rt.profileId) : 'no profile picked')
        : rt.source === 'custom'
            ? (rt.customModel || 'custom endpoint')
            : 'same as chat';
    const routeNote = cfg.source === 'inherit'
        ? `→ ${rt.inheritedFrom === 'strong' ? 'strong' : 'default Phone AI'} (${targetName})`
        : cfg.source === 'custom'
            ? `(${targetName})`
            : '';
    const freeBadge = rt.pricing && rt.pricing.isFree ? ' <span class="phx-badge phx-badge-act">$0 free</span>' : '';
    const srcId = `phx-coding-src${idSuffix}`;
    const profId = `phx_coding_profile${idSuffix}`;
    return `<div class="phx-app-coding-bar" data-coding-bar>
      <div class="phx-row" style="gap:6px;flex:1;min-width:0">
        <span class="phx-fld-head"><label for="${esc(srcId)}"><b>💻 Coding API</b></label>${tip('Dedicated model tier for building (apps) and editing (app-edit) custom apps without changing mystery, world, or quest routing.')}</span>
        <select class="text_pole" id="${esc(srcId)}" data-coding-src style="width:auto;flex:0 1 auto">
          ${[['inherit', 'Inherit (Strong / default)'], ['main', 'Same as chat'], ['profile', 'Connection profile'], ['custom', 'Custom endpoint']].map(([v, l]) => `<option value="${v}" ${cfg.source === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
        ${cfg.source === 'profile' ? `<select class="text_pole" id="${esc(profId)}" data-coding-prof data-profile-sel="ai.tiers.coding.profileId" data-keep-select="1" aria-label="Coding tier connection profile" style="width:auto;flex:0 1 200px">${profileOpts(list, cfg.profileId)}</select>` : ''}
        ${routeNote ? `<small class="phx-dim">${esc(routeNote)}</small>` : ''}${freeBadge}
      </div>
      <div class="phx-row" style="gap:4px">
        <button type="button" class="menu_button phx-mini" data-jump="settings:costs:routing">🔀 Cost Center</button>
      </div>
    </div>`;
}

/* ---------- World Design Brief ---------- */

const WD_ADV_PATHS = [
    'palette.surface2', 'palette.accentInk', 'palette.danger', 'palette.ok',
    'fonts.heading', 'fonts.body', 'fonts.mono',
    'shape.radius', 'shape.borderWidth', 'shape.elevation', 'shape.texture',
    'idioms.currency', 'idioms.units', 'idioms.dateFormat', 'idioms.tld',
    'idioms.brandRegister', 'idioms.microcopyTone',
];

/** Count changed advanced World Design fields, comparing `accentInk` against auto-computed contrast ink. */
export function worldDesignAdvChanged(wd) {
    const p = (wd && wd.palette) || {};
    const bg = safeDesignColor(p.bg, DEFAULT_WORLD_DESIGN.palette.bg);
    const accent = safeDesignColor(p.accent, DEFAULT_WORLD_DESIGN.palette.accent);
    const autoInk = contrastInk(accent === 'transparent' ? bg : accent, { backdrop: bg });
    return WD_ADV_PATHS.reduce((n, path) => {
        const expected = path === 'palette.accentInk' ? autoInk : getByPath(DEFAULT_WORLD_DESIGN, path);
        return n + (valuesEqual(getByPath(wd, path), expected) ? 0 : 1);
    }, 0);
}

/** Live mini swatch & token preview card for `m.worldDesign`. */
export function worldDesignPreviewHtml(rawWd, m = null) {
    const wd = normalizeWorldDesign(rawWd);
    const p = wd.palette;
    const red = v => (m ? redactForAuthor(m, v, { includeSecretNames: true }) : String(v == null ? '' : v));
    const col = (k, fb) => safeDesignColor(p[k], fb);
    const bg = col('bg', '#10131a');
    const surface = col('surface', '#181d27');
    const surface2 = col('surface2', '#222938');
    const ink = col('ink', '#eef2f7');
    const muted = col('muted', '#94a3b8');
    const accent = col('accent', '#3b82f6');
    const accentInk = col('accentInk', '#fafdff');
    const border = col('border', 'rgba(148, 163, 184, 0.22)');
    const danger = col('danger', '#ef4444');
    const ok = col('ok', '#22c55e');
    const fh = FONT_STACKS[wd.fonts.heading] || FONT_STACKS.humanist;
    const fb = FONT_STACKS[wd.fonts.body] || FONT_STACKS.humanist;
    const fm = FONT_STACKS[wd.fonts.mono] || FONT_STACKS.mono;
    const tex = TEXTURES[wd.shape.texture] || TEXTURES.none;
    const shadow = ELEVATIONS[wd.shape.elevation] || ELEVATIONS.low;
    const r = Math.max(0, Math.min(28, Number(wd.shape.radius) || 0));
    const rSm = Math.max(0, Math.round(r * 0.6));
    const bw = Math.max(0, Math.min(4, Number(wd.shape.borderWidth) || 0));
    const boxStyle = `--phx-border:${border};--phx-accent:${accent};background-color:${bg};background-image:${tex.image};background-size:${tex.size};color:${ink};font-family:${fb};border:${Math.max(1, bw)}px solid ${border};border-radius:${r}px`;
    const cardStyle = `background:${surface};border:${bw}px solid ${border};border-radius:${r}px;box-shadow:${shadow};padding:10px 12px`;
    const btnStyle = `background:${accent};color:${accentInk};border:${bw}px solid ${accent};border-radius:${rSm}px;padding:4px 10px;font-weight:600;font-size:.86em`;
    const ghostStyle = `background:${surface2};color:${ink};border:${bw}px solid ${border};border-radius:${rSm}px;padding:4px 10px;font-size:.86em`;
    const swatches = [['bg', bg], ['surface', surface], ['surface2', surface2], ['ink', ink], ['muted', muted], ['accent', accent], ['border', border], ['ok', ok], ['danger', danger]];
    return `<div class="phx-wd-preview" data-wd-preview style="${esc(boxStyle)}">
      <div style="${esc(cardStyle)}">
        <div class="phx-row" style="justify-content:space-between;margin-bottom:4px">
          <b style="${esc(`font-family:${fh};font-size:1.05em`)}">${esc(red(wd.motif || 'World motif'))}</b>
          <span style="${esc(`font-family:${fm};font-size:.78em;color:${muted}`)}">portal${esc(red(wd.idioms.tld || '.com'))}</span>
        </div>
        <div style="${esc(`color:${muted};font-size:.86em;margin-bottom:8px`)}">${esc(red(wd.era))} · ${esc(red(wd.techLevel))} · ${esc(red(wd.idioms.microcopyTone))}</div>
        <div class="phx-row" style="gap:6px;margin-bottom:8px">
          <span style="${esc(btnStyle)}">Pay ${esc(red(wd.idioms.currency))}12</span>
          <span style="${esc(ghostStyle)}">${esc(red(wd.idioms.dateFormat))}</span>
          <span style="${esc(`color:${ok};border:1px solid ${ok};border-radius:99px;padding:1px 6px;font-size:.75em`)}">ok</span>
          <span style="${esc(`color:${danger};border:1px solid ${danger};border-radius:99px;padding:1px 6px;font-size:.75em`)}">alert</span>
        </div>
        <div class="phx-wd-swatches">${swatches.map(([k, v]) => `<span class="phx-wd-swatch" title="${esc(`${k}: ${v}`)}"><i style="${esc(`background:${v}`)}"></i><small style="${esc(`color:${muted}`)}">${esc(k)}</small></span>`).join('')}</div>
      </div>
      <small style="${esc(`display:block;margin-top:5px;color:${muted};font-family:${fm};font-size:.75em`)}">${esc(wd.surfaceMode)} · ${esc(wd.fonts.heading)}/${esc(wd.fonts.body)}/${esc(wd.fonts.mono)} · r${esc(r)}px · ${esc(bw)}px · ${esc(wd.shape.elevation)} · ${esc(tex.label)}</small>
    </div>`;
}

export function worldDesignHtml(api, m, { simple = false, openMap = null, profiles = [], runWith = '', note = '', lastAppId = '', idSuffix = '' } = {}) {
    const wd = (api && typeof api.getWorldDesign === 'function') ? api.getWorldDesign() : normalizeWorldDesign(m && m.worldDesign);
    const pfx = `phx-wd${idSuffix}`;
    const hasCustom = !!(m && isPlain(m.worldDesign));
    const ov = parseRunWith(runWith);
    const safeText = val => {
        const raw = String(val == null ? '' : val);
        const hidden = !!(m && containsHiddenSpoiler(m, raw, { includeSecretNames: true }));
        return { text: hidden ? '[Hidden — spoiler-safe mystery]' : raw, hidden };
    };
    const txtInp = (path, label, val, { placeholder = '', cls = '', extra = '' } = {}) => {
        const st = safeText(val);
        return appFld(
            `${pfx}-${path.replace(/\./g, '_')}`,
            label,
            `<input class="text_pole" data-wd="${esc(path)}"${st.hidden ? ' data-wd-redacted="1"' : ''} value="${esc(st.text)}" placeholder="${esc(placeholder)}">`,
            extra,
            { cls, after: st.hidden ? '<small class="phx-warn">Redacted for spoiler safety; edit to replace.</small>' : '' },
        );
    };
    const colorFld = (key, label) => {
        const val = safeDesignColor(wd.palette[key], DEFAULT_WORLD_DESIGN.palette[key]);
        const hex = toHex6(val, toHex6(DEFAULT_WORLD_DESIGN.palette[key], '#64748b'));
        const id = `${pfx}-pal-${key}`;
        return `<div class="phx-fld"><div class="phx-fld-head"><label for="${esc(id)}">${esc(label)}</label></div><div class="phx-wd-color"><input type="color" data-wd-hex="${esc(key)}" value="${esc(hex)}" aria-label="${esc(label)} color picker"><input class="text_pole phx-mono" id="${esc(id)}" data-wd="palette.${esc(key)}" value="${esc(val)}"></div></div>`;
    };
    const fontSel = (key, label) => appFld(
        `${pfx}-font-${key}`,
        label,
        `<select class="text_pole" data-wd="fonts.${esc(key)}">${Object.keys(FONT_STACKS).map(k => `<option value="${esc(k)}" ${wd.fonts[key] === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>`,
    );
    const advChanged = worldDesignAdvChanged(wd);
    const avoidStr = (Array.isArray(wd.avoid) ? wd.avoid : []).join(', ');
    const stamp = fmtStamp(wd.updatedAt);

    return `<div class="phx-wd-pane" data-wd-pane>
      <div class="phx-row">
        <h3 style="margin:0;flex:1">🎨 World Design Brief</h3>
        <span class="phx-badge phx-badge-est" data-wd-source-badge>${esc(hasCustom ? (wd.source || 'user') : 'default')}</span>
        ${stamp ? `<small class="phx-dim">${esc(stamp)}</small>` : ''}
        ${lastAppId ? `<button type="button" class="menu_button phx-mini" data-asel="${esc(lastAppId)}">← Back to app</button>` : ''}
      </div>
      <small>Shared per-chat visual token brief (~150–250 tokens) injected as <code>--phx-*</code> / <code>--qx-*</code> CSS variables and system font stacks into custom apps. Uses public setting facts only — zero external font requests.</small>
      <div class="phx-row" style="margin:8px 0">
        <input class="text_pole" data-wd-note value="${esc(note)}" placeholder="Optional direction (e.g. 'sun-bleached retro transit terminal', 'brass &amp; vellum')" style="flex:1;min-width:180px">
        ${runWithSelectHtml('data-wd-runwith', runWith, profiles, { defaultLabel: 'Run with: default (world)', ariaLabel: 'Run World Design generation with' })}
      </div>
      <div class="phx-row" style="margin-bottom:8px">
        <button type="button" class="menu_button" data-aa="wd-gen">✨ ${hasCustom ? 'Refresh with AI' : 'Generate with AI'}</button>
        <span data-wd-est>${estBadge(api, 'world-design', Object.assign({ fallbackCap: 900, preferFallback: true }, ov))}</span>
        <button type="button" class="menu_button phx-mini" data-aa="wd-reset" ${hasCustom ? '' : 'disabled'}>↺ Reset to default</button>
      </div>
      <div data-wd-preview-slot>${worldDesignPreviewHtml(wd, m)}</div>
      <div class="phx-grid2" style="margin-top:8px">
        ${txtInp('era', 'Era', wd.era, { placeholder: 'e.g. late 1990s, 2140s' })}
        ${txtInp('techLevel', 'Tech level', wd.techLevel, { placeholder: 'e.g. battered pocket terminals' })}
        ${txtInp('motif', 'Aesthetic motif', wd.motif, { placeholder: 'e.g. warm newsprint & brass', cls: 'phx-span2' })}
        ${appFld(`${pfx}-surfaceMode`, 'Surface mode', `<select class="text_pole" data-wd="surfaceMode">${SURFACE_MODES.map(k => `<option value="${esc(k)}" ${wd.surfaceMode === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>`)}
        ${txtInp('avoid', 'Avoid cues <small>(comma-separated)</small>', avoidStr, { placeholder: 'e.g. neon-purple SaaS cards, real trademarks', extra: tip('Visual clichés or out-of-world cues the AI should skip when building apps.') })}
      </div>
      <h4 style="margin:8px 0 4px">Palette</h4>
      <div class="phx-grid2">
        ${colorFld('bg', 'Background (bg)')}
        ${colorFld('surface', 'Surface')}
        ${colorFld('ink', 'Ink (text)')}
        ${colorFld('muted', 'Muted text')}
        ${colorFld('accent', 'Accent')}
        ${colorFld('border', 'Border')}
      </div>
      ${advGroup('wd-adv', 'Advanced palette, fonts, shape & idioms', `
        <b>Extra palette tokens</b>
        <div class="phx-grid2">
          ${colorFld('surface2', 'Surface 2')}
          ${colorFld('accentInk', 'Accent ink (auto on accent change)')}
          ${colorFld('ok', 'OK / success')}
          ${colorFld('danger', 'Danger / alert')}
        </div>
        <b>Local system font stacks</b>
        <div class="phx-grid2">
          ${fontSel('heading', 'Heading font')}
          ${fontSel('body', 'Body font')}
          ${fontSel('mono', 'Monospace font')}
        </div>
        <b>Shape &amp; texture</b>
        <div class="phx-grid2">
          ${appFld(`${pfx}-radius`, 'Corner radius (0–28 px)', `<input class="text_pole" type="number" min="0" max="28" step="1" data-wd="shape.radius" value="${esc(wd.shape.radius)}">`)}
          ${appFld(`${pfx}-bw`, 'Border width (0–4 px)', `<input class="text_pole" type="number" min="0" max="4" step="0.5" data-wd="shape.borderWidth" value="${esc(wd.shape.borderWidth)}">`)}
          ${appFld(`${pfx}-elev`, 'Elevation', `<select class="text_pole" data-wd="shape.elevation">${Object.keys(ELEVATIONS).map(k => `<option value="${esc(k)}" ${wd.shape.elevation === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>`)}
          ${appFld(`${pfx}-tex`, 'CSS texture', `<select class="text_pole" data-wd="shape.texture">${Object.entries(TEXTURES).map(([k, v]) => `<option value="${esc(k)}" ${wd.shape.texture === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`)}
        </div>
        <b>In-world UI idioms</b>
        <div class="phx-grid2">
          ${txtInp('idioms.currency', 'Currency', wd.idioms.currency, { placeholder: '$, ¥, cr' })}
          ${txtInp('idioms.units', 'Units', wd.idioms.units, { placeholder: 'metric, imperial' })}
          ${txtInp('idioms.dateFormat', 'Date format', wd.idioms.dateFormat, { placeholder: 'YYYY-MM-DD' })}
          ${txtInp('idioms.tld', 'Domain TLD', wd.idioms.tld, { placeholder: '.com, .net, .arc' })}
          ${txtInp('idioms.brandRegister', 'Brand register', wd.idioms.brandRegister)}
          ${txtInp('idioms.microcopyTone', 'Microcopy tone', wd.idioms.microcopyTone)}
        </div>
      `, { changed: advChanged, openMap, simple })}
    </div>`;
}

/* ---------- Blueprint card ---------- */

export function blueprintCardHtml(bp, api, { runWith = '', m = null, idSuffix = '', busy = false } = {}) {
    if (!bp || typeof bp !== 'object') return '';
    const pfx = `phx-bp${idSuffix}`;
    const caps = (api && api.APP_BRIDGE && typeof api.APP_BRIDGE.listCapabilities === 'function')
        ? api.APP_BRIDGE.listCapabilities()
        : listCapabilities();
    const chosen = new Set(Array.isArray(bp.capabilities) ? bp.capabilities : []);
    const red = v => (m ? redactForAuthor(m, v, { includeSecretNames: true }) : String(v == null ? '' : v));
    const rawStateStr = typeof bp.stateShape === 'string'
        ? bp.stateShape
        : JSON.stringify(bp.stateShape || {}, null, 2);
    const stateStr = red(rawStateStr);
    const dis = busy ? ' disabled' : '';
    const ov = parseRunWith(runWith);
    return `<div class="phx-sec phx-bp-card" data-abp-card>
      <div class="phx-row"><b style="flex:1">📐 Editable app blueprint</b><small class="phx-dim">Tweak before spending coding-tier tokens</small></div>
      <div class="phx-grid2">
        ${appFld(`${pfx}-label`, 'Name', `<input class="text_pole" data-abp="label" value="${esc(red(bp.label || ''))}">`)}
        ${appFld(`${pfx}-icon`, 'Icon', `<input class="text_pole" data-abp="icon" value="${esc(bp.icon || '✨')}">`)}
        ${appFld(`${pfx}-color`, 'Accent colour', `<input type="color" data-abp="color" value="${esc(toHex6(bp.color, '#3b82f6'))}">`)}
        ${appFld(`${pfx}-vibe`, 'Vibe / motif', `<input class="text_pole" data-abp="vibe" value="${esc(red(bp.vibe || ''))}">`)}
        ${appFld(`${pfx}-summary`, 'Summary', `<textarea class="text_pole" rows="2" data-abp="summary">${esc(red(bp.summary || ''))}</textarea>`, '', { cls: 'phx-span2' })}
        ${appFld(`${pfx}-screens`, 'Screens <small>(one per line)</small>', `<textarea class="text_pole" rows="3" data-abp="screens">${esc((bp.screens || []).map(red).join('\n'))}</textarea>`)}
        ${appFld(`${pfx}-features`, 'Features <small>(one per line)</small>', `<textarea class="text_pole" rows="3" data-abp="features">${esc((bp.features || []).map(red).join('\n'))}</textarea>`)}
        ${appFld(`${pfx}-state`, 'PHX.state shape <small>(JSON or short note)</small>', `<textarea class="text_pole phx-mono" rows="3" data-abp-state>${esc(stateStr)}</textarea>`, '', { cls: 'phx-span2' })}
        ${appFld(`${pfx}-notes`, 'Design notes', `<textarea class="text_pole" rows="2" data-abp="designNotes">${esc(red(bp.designNotes || ''))}</textarea>`, '', { cls: 'phx-span2' })}
      </div>
      <div><small><b>Requested capabilities</b> (all start at <b>Ask</b> / <b>Off</b> when built):</small>
        <div class="phx-chips">${caps.filter(c => !c.placeholder).map(c => appChk(
            `<input type="checkbox" data-abp-cap="${esc(c.key)}" ${chosen.has(c.key) ? 'checked' : ''}>`,
            `${esc(c.label)}${c.ai ? ' <small>(AI)</small>' : ''}`,
            tip(c.desc),
        )).join('')}</div>
      </div>
      <div class="phx-row" style="margin-top:6px">
        <button type="button" class="menu_button" data-aa="bp-build"${dis}>⚡ Build from blueprint</button>
        <span data-abp-build-est>${estBadge(api, 'apps', Object.assign({ showMulti: true, multiCallNote: 'up to 4 calls' }, ov))}</span>
        <button type="button" class="menu_button phx-mini" data-aa="bp-discard"${dis}>✕ Discard blueprint</button>
      </div>
    </div>`;
}

/* ---------- Validation, warnings & import summary ---------- */

export function validationErrorsHtml(validation) {
    if (!validation || typeof validation !== 'object') return '';
    const errs = Array.isArray(validation.errors) ? validation.errors : [];
    const skipNote = validation.jsCheckSkipped
        ? '<small class="phx-dim" style="display:block">Note: browser CSP blocked parse-only <code>new Function</code>; used bracket/quote balance check instead.</small>'
        : '';
    if (!errs.length) return skipNote;
    return `<div class="phx-note phx-app-errs" data-app-validation>
      <b>Validation errors (${esc(errs.length)})</b>
      <ul class="phx-app-list">${errs.map(e => `<li><span class="phx-badge ${e.kind === 'breakout' ? 'phx-badge-err' : 'phx-badge-warn'}">${esc(String(e.section || 'code').toUpperCase())}${e.line ? `:${esc(e.line)}` : ''}${e.kind === 'breakout' ? ' · breakout' : ''}</span> ${esc(e.message || '')}</li>`).join('')}</ul>
      ${skipNote}
    </div>`;
}

export function warningsListHtml(warnings) {
    const list = Array.isArray(warnings) ? warnings : [];
    if (!list.length) return '';
    const high = list.filter(w => w && w.severity === 'high').length;
    return `<div class="phx-note phx-app-warns" data-app-warnings>
      <b>⚠ Static security/sandbox warnings (${esc(list.length)}${high ? `, ${esc(high)} high` : ''})</b>
      <ul class="phx-app-list">${list.map(w => `<li><span class="phx-badge ${w.severity === 'high' ? 'phx-badge-err' : 'phx-badge-warn'}">${esc(w.severity || 'warn')}</span> <code>${esc(String(w.section || '').toUpperCase())}${w.line ? `:${esc(w.line)}` : ''}</code> ${esc(w.message || '')}${w.count > 1 ? ` <small>(×${esc(w.count)})</small>` : ''}</li>`).join('')}</ul>
    </div>`;
}

export function importSummaryHtml(inspected, { owners = [], preselected = [] } = {}) {
    const ins = (inspected && typeof inspected === 'object') ? inspected : {};
    const sm = (ins.summary && typeof ins.summary === 'object') ? ins.summary : {};
    const sz = sm.sizes || {};
    const ln = sz.lines || {};
    const caps = Array.isArray(sm.capabilities) ? sm.capabilities : (Array.isArray(ins.capabilities) ? ins.capabilities : []);
    const down = Array.isArray(sm.downgradedPermissions) ? sm.downgradedPermissions : [];
    const val = ins.validation || { ok: true, errors: [], breakouts: [] };
    const warns = Array.isArray(ins.warnings) ? ins.warnings : [];
    const hasBreakout = Array.isArray(val.breakouts) && val.breakouts.length > 0;
    const pre = new Set(Array.isArray(preselected) ? preselected : []);
    return `<div class="phx-fill phx-app-import-sum">
      <div class="phx-row"><span class="phx-app-ic" style="background:${esc(safeColor(sm.color, '#3b82f6'))}">${esc(sm.icon || '✨')}</span><h3 style="margin:0;flex:1">Import “${esc(sm.label || sm.id || 'App')}”</h3><span class="phx-badge phx-badge-est">${esc(sm.kit ? 'kit: ' + sm.kit : 'custom')}</span></div>
      ${sm.about ? `<p><small>${esc(sm.about)}</small></p>` : ''}
      <p><small>ID: <code>${esc(sm.key || ('x-' + (sm.id || '')))}</code> · HTML: <b>${esc(ln.html || 0)}</b> lines (${esc(sz.html || 0)} chars) · CSS: <b>${esc(ln.css || 0)}</b> lines (${esc(sz.css || 0)} chars) · JS: <b>${esc(ln.js || 0)}</b> lines (${esc(sz.js || 0)} chars) · Total: <b>${esc(sz.total || 0)}</b> chars${sm.hasData ? ' · includes template data' : ''}</small></p>
      <p><small><b>Detected / declared capabilities:</b> ${caps.length ? caps.map(c => `<span class="phx-badge phx-badge-app">${esc(c)}</span>`).join(' ') : 'none'}</small></p>
      <div class="phx-note"><small>🔐 <b>All permissions are reset to Ask / Off</b> on import. No capability is auto-allowed (including local images).${down.length ? ` Downgraded from allow: ${esc(down.join(', '))}.` : ''}</small></div>
      ${ins.exists ? `<div class="phx-note"><small>⚠ An app with ID <code>${esc(sm.key)}</code> already exists. Leave unchecked to import as a <b>new copy</b>, or tick below to overwrite it.</small><label class="checkbox_label"><input type="checkbox" data-imp-overwrite> Overwrite existing <code>${esc(sm.key)}</code></label></div>` : ''}
      ${validationErrorsHtml(val)}
      ${!val.ok && !hasBreakout ? '<label class="checkbox_label"><input type="checkbox" data-imp-invalid> Import anyway despite validation errors</label>' : ''}
      ${warningsListHtml(warns)}
      ${owners.length ? `<div><small><b>Install on:</b></small><div class="phx-chips">${owners.map(o => `<label><input type="checkbox" data-imp-on="${esc(o.id)}" ${pre.has(o.id) ? 'checked' : ''}>${esc(o.label)}</label>`).join('')}</div></div>` : ''}
    </div>`;
}

/* ---------- Surgical edit diff preview ---------- */

const RETRY_SKIP_NOTES = Object.assign(Object.create(null), {
    budget: 'Auto-retry was skipped to stay within your turn token budget.',
    'full-section': 'Auto-retry was skipped because the model returned a full-section rewrite in patch mode. Try Full rewrite or narrow the request.',
    'too-many-failures': 'Auto-retry was skipped because too many patch hunks failed at once. Try a smaller edit or Full rewrite.',
});

export function diffPreviewHtml(res, { previewSource = 'draft', editBusy = false } = {}) {
    if (!res || typeof res !== 'object') return '';
    const dis = editBusy ? ' disabled' : '';
    const retryBadges = [
        res.retried ? `<span class="phx-badge phx-badge-warn">retried${res.retryReason ? ': ' + esc(res.retryReason) : ''}</span>` : '',
        res.retrySkipped ? `<span class="phx-badge phx-badge-warn">retry skipped: ${esc(res.retrySkipped)}</span>` : '',
    ].filter(Boolean).join(' ');
    const skipKey = res.retrySkipped ? String(res.retrySkipped) : '';
    const retrySkipNote = skipKey
        ? `<small class="phx-dim phx-break" style="display:block" data-retry-skip-note>${esc(RETRY_SKIP_NOTES[skipKey] || `Auto-retry was skipped (${skipKey}).`)}</small>`
        : '';
    const retryErrNote = res.retryError
        ? `<small class="phx-warn phx-break" style="display:block" data-retry-error>Retry error: ${esc(String(res.retryError))}</small>`
        : '';

    if (!res.ok || !res.draft) {
        const failed = Array.isArray(res.failed) ? res.failed : [];
        const rej = Array.isArray(res.rejectedFullSections) ? res.rejectedFullSections : [];
        const malf = Array.isArray(res.malformed) ? res.malformed : [];
        return `<div class="phx-sec phx-diff-fail" data-app-edit-fail>
          <div class="phx-row"><b class="phx-warn" style="flex:1">✕ Edit could not be applied</b>${retryBadges}</div>
          <small class="phx-break">${esc(res.error || 'The AI edit failed.')} <b>Saved app code was not modified.</b></small>
          ${retrySkipNote}
          ${retryErrNote}
          ${rej.length ? `<small class="phx-warn">Rejected full-section rewrite in patch mode: ${esc(rej.map(s => String(s).toUpperCase()).join(', '))}</small>` : ''}
          ${malf.length ? `<ul class="phx-app-list">${malf.map(x => `<li><code>${esc(String(x.section || '').toUpperCase())}:${esc(x.line || 1)}</code> ${esc(x.message || x.reason || '')}</li>`).join('')}</ul>` : ''}
          ${failed.length ? `<ul class="phx-app-list">${failed.map(f => `<li><span class="phx-badge phx-badge-err">${esc(String(f.section || '').toUpperCase())} · ${esc(f.reason || 'failed')}</span> ${esc(f.message || '')}${f.lineHint ? ` <small class="phx-dim">(near L${esc(f.lineHint)})</small>` : ''}${f.search ? `<pre class="phx-inspect-pre">${esc(String(f.search).slice(0, 400))}</pre>` : ''}</li>`).join('')}</ul>` : ''}
          ${validationErrorsHtml(res.validation)}
          ${warningsListHtml(res.warnings)}
          <div class="phx-row" style="margin-top:6px">
            <button type="button" class="menu_button" data-aa="edit-retry"${dis}>↻ Retry</button>
            ${res.canRewrite !== false ? `<button type="button" class="menu_button" data-aa="edit-rewrite"${dis}>⚡ Full rewrite</button>` : ''}
            <button type="button" class="menu_button phx-mini" data-aa="draft-discard">✕ Dismiss</button>
          </div>
        </div>`;
    }

    const diff = res.diff || (res.draft && res.draft.diff) || { added: 0, removed: 0, summary: '+0 / -0', sections: {} };
    const summary = diff.summary || `+${Number(diff.added) || 0} / -${Number(diff.removed) || 0}`;
    const secs = diff.sections || {};
    const secHtml = APP_SECTIONS.map(k => {
        const d = hasOwn(secs, k) ? secs[k] : null;
        if (!d || !d.changed) return '';
        const hunks = (Array.isArray(d.hunks) ? d.hunks : []).map(h => {
            const lines = (Array.isArray(h.lines) ? h.lines : []).map(l => {
                const t = l.type === '+' ? '+' : l.type === '-' ? '-' : ' ';
                const cls = t === '+' ? 'phx-diff-add' : t === '-' ? 'phx-diff-del' : 'phx-diff-ctx';
                return `<span class="phx-diff-line ${cls}">${esc(t + String(l.text ?? ''))}</span>`;
            }).join('');
            return `<span class="phx-diff-line phx-diff-hunk">${esc(h.header || '')}</span>${lines}`;
        }).join('');
        return `<div class="phx-diff-sec" data-diff-sec="${esc(k)}">
          <div class="phx-row"><b>${esc(k.toUpperCase())}</b><small class="phx-ok">+${esc(d.added || 0)}</small><small class="phx-warn">-${esc(d.removed || 0)}</small>${d.truncated ? '<small class="phx-dim">(truncated)</small>' : ''}</div>
          <pre class="phx-diff-pre">${hunks}</pre>
        </div>`;
    }).filter(Boolean).join('');
    const pvSrc = previewSource === 'draft' ? 'draft' : (previewSource === 'unsaved' ? 'unsaved' : 'saved');
    const pvLabel = pvSrc === 'draft' ? 'Draft' : (pvSrc === 'unsaved' ? 'Unsaved' : 'Saved');
    const edDiff = res.draft && res.draft.editDiff && typeof res.draft.editDiff === 'object' ? res.draft.editDiff : null;
    const basedNote = edDiff
        ? `<small class="phx-dim" style="display:block" data-diff-based>Built on unapplied preview code (this step: ${esc(edDiff.summary || `+${Number(edDiff.added) || 0} / -${Number(edDiff.removed) || 0}`)}; diff below is vs saved).</small>`
        : '';
    const truncNote = diff.truncated
        ? '<small class="phx-dim" style="display:block" data-diff-truncated>Diff preview truncated for display; applying uses the full draft.</small>'
        : '';
    return `<div class="phx-sec phx-diff" data-app-diff>
      <div class="phx-row">
        <b style="flex:1">📝 Unapplied AI draft</b>
        <span class="phx-badge phx-badge-act" data-diff-summary>${esc(summary)}</span>
        <span class="phx-badge phx-badge-est">${esc(res.draft.mode || 'patch')}</span>
        ${retryBadges}
      </div>
      ${retrySkipNote}
      ${retryErrNote}
      ${basedNote}
      ${truncNote}
      ${validationErrorsHtml(res.validation)}
      ${warningsListHtml(res.warnings)}
      ${secHtml || '<small class="phx-dim">Metadata-only change (no HTML/CSS/JS lines changed).</small>'}
      <div class="phx-row" style="margin-top:6px">
        <button type="button" class="menu_button" data-aa="draft-apply"${dis}>✓ Apply</button>
        <button type="button" class="menu_button phx-mini" data-aa="draft-discard">✕ Discard</button>
        <button type="button" class="menu_button phx-mini" data-aa="draft-toggle-preview" data-preview-src="${esc(pvSrc)}">Preview: ${pvLabel}</button>
      </div>
    </div>`;
}

/* ---------- History, Permissions, Limits, Subscriptions, Activity ---------- */

export function historyHtml(appId, revisions, { openMap = null } = {}) {
    const list = (Array.isArray(revisions) ? revisions : []).slice(0, 10);
    const body = list.length
        ? list.map(r => {
            const st = r.stats || {};
            return `<div class="phx-app-rev-row" data-rev-row="${esc(r.id)}">
              <div style="flex:1;min-width:0">
                <b class="phx-break">${esc(r.label || 'Revision')}</b>
                <span class="phx-badge phx-badge-est">${esc(r.mode || 'edit')}</span>
                <small class="phx-mono">+${esc(st.added || 0)} / -${esc(st.removed || 0)}</small>
                ${r.at ? `<br><small class="phx-dim">${esc(fmtStamp(r.at))}</small>` : ''}
              </div>
              <button type="button" class="menu_button phx-mini" data-aa="revert" data-rev="${esc(r.id)}">↶ Revert</button>
            </div>`;
        }).join('')
        : '<small class="phx-dim">No saved revisions yet. Revisions are recorded automatically when you build, edit, import, or save code.</small>';
    return advGroup(`app-hist:${appId}`, `🕘 Revision history (${list.length})`, body, { openMap, simple: false, hint: 'last 10' });
}

export function permissionsHtml(app, baseCode, api, { openMap = null, idSuffix = '' } = {}) {
    const caps = (api && api.APP_BRIDGE && typeof api.APP_BRIDGE.listCapabilities === 'function')
        ? api.APP_BRIDGE.listCapabilities()
        : listCapabilities();
    const perms = (api && typeof api.getAppPermissions === 'function') ? (api.getAppPermissions(app.id) || {}) : {};
    const detectFn = (api && api.APP_PATCH && typeof api.APP_PATCH.detectAppCapabilities === 'function')
        ? api.APP_PATCH.detectAppCapabilities
        : detectAppCapabilities;
    const detected = new Set(detectFn(baseCode || {}));
    const isImported = !!(app.importedAt || app.imported === true);
    let changed = 0;
    const safeId = String(app.id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const rows = caps.map(c => {
        const dflt = isImported ? c.importedDefault : c.defaultMode;
        const cur = hasOwn(perms, c.key) ? perms[c.key] : dflt;
        if (cur !== dflt) changed++;
        const isDet = detected.has(c.key);
        const selId = `phx-aperm${idSuffix}-${safeId}-${c.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        return `<div class="phx-perm-row${isDet ? ' is-detected' : ''}" data-perm-row="${esc(c.key)}">
          <div class="phx-fld-head" style="flex:1;min-width:0">
            <label for="${esc(selId)}"><b>${esc(c.label)}</b></label>
            ${isDet ? '<span class="phx-badge phx-badge-app">detected</span>' : ''}
            ${c.ai ? '<span class="phx-badge phx-badge-warn">AI</span>' : ''}
            ${c.recurring ? '<span class="phx-badge phx-badge-est">recurring</span>' : ''}
            ${c.placeholder ? '<span class="phx-badge phx-badge-est">reserved</span>' : ''}
            ${tip(c.desc || c.key)}
          </div>
          <select class="text_pole" id="${esc(selId)}" data-aperm="${esc(c.key)}" style="width:auto" ${c.placeholder ? 'disabled title="Reserved for a future capability"' : ''}>
            ${[['off', 'Off'], ['ask', 'Ask'], ['allow', 'Allow']].map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>`;
    }).join('');
    const body = `<small class="phx-dim"><b>Hard sandbox boundary:</b> custom apps run in an opaque-origin <code>sandbox="allow-scripts"</code> iframe with <b>no</b> file/disk, code-editing, chat-message, API-key, global-settings, or network access.</small>
      ${isImported ? '<small class="phx-warn">Imported app: all permissions defaulted to Ask or Off until you allow them.</small>' : ''}
      ${rows}`;
    return advGroup(`app-perms:${app.id}`, '🔐 Permissions', body, { changed, openMap, simple: false, hint: detected.size ? `${detected.size} detected` : '' });
}

export function limitsHtml(app, api, { openMap = null, simple = false, idSuffix = '' } = {}) {
    const lim = (api && typeof api.getAppLimits === 'function') ? Object.assign({}, DEFAULT_APP_LIMITS, api.getAppLimits(app.id) || {}) : Object.assign({}, DEFAULT_APP_LIMITS);
    const raw = isPlain(app.limits) ? app.limits : {};
    const changed = Object.keys(raw).filter(k => {
        const v = raw[k];
        if (v === null || v === undefined || v === '') return false;
        if (hasOwn(APP_LIMIT_BOUNDS, k)) return true;
        if (k === 'requireUserGesture') return typeof v === 'boolean';
        if (k === 'allowedFlags') return Array.isArray(v) && v.length > 0;
        return false;
    }).length;
    const s = api && typeof api.S === 'function' ? api.S() : {};
    const gFlags = (s.apps && Array.isArray(s.apps.allowedFlags)) ? s.apps.allowedFlags : [];
    const ownFlags = Array.isArray(raw.allowedFlags)
        ? raw.allowedFlags
        : (Array.isArray(lim.allowedFlags) ? lim.allowedFlags.filter(f => !gFlags.includes(f)) : []);
    const B = APP_LIMIT_BOUNDS;
    const safeId = String(app.id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    const idOf = k => `phx-alim${idSuffix}-${safeId}-${k}`;
    const numFld = (k, label, step, hint) => appFld(
        idOf(k), label,
        `<input class="text_pole" type="number" min="${B[k][0]}" max="${B[k][1]}" step="${step}" data-alim="${esc(k)}" value="${esc(lim[k])}">`,
        tip(hint),
    );
    const body = `<small class="phx-dim">Overrides the global default custom-app limits for this app only. Runtime AI calls route through Cost Center (<code>app-ai</code>).</small>
      <div class="phx-grid2">
        ${numFld('maxTokensPerCall', 'Max tokens / AI call', 50, `Output cap for PHX.ai.ask and PHX.reply (${B.maxTokensPerCall[0]}–${B.maxTokensPerCall[1]}).`)}
        ${numFld('maxPromptChars', 'Max prompt chars', 100, `Maximum prompt characters per in-app AI call (${B.maxPromptChars[0]}–${B.maxPromptChars[1]}).`)}
        ${numFld('maxCallsPerTurn', 'Max AI calls / turn', 1, 'Maximum runtime AI calls this app can make per turn (0 blocks).')}
        ${numFld('cooldownSec', 'Cooldown (seconds)', 1, 'Minimum seconds between runtime AI calls from this app.')}
        ${numFld('maxAutomations', 'Max automations', 1, 'Maximum events and IF/THEN rules owned by this app.')}
        ${numFld('maxSubscriptions', 'Max subscriptions', 1, 'Maximum recurring newsletters owned by this app.')}
        ${B.maxBookings ? numFld('maxBookings', 'Max bookings', 1, 'Maximum active scheduled bookings owned by this app (0 blocks).') : ''}
        ${numFld('maxNotifyPerMin', 'Max notifications / min', 1, 'Rate limit on PHX.notify calls.')}
        ${numFld('maxLoreEntries', 'Max lore entries', 1, 'Maximum Lore Inbox drafts owned by this app.')}
      </div>
      ${appChk(`<input type="checkbox" data-alim="requireUserGesture" ${lim.requireUserGesture !== false ? 'checked' : ''}>`, 'Require user gesture for AI calls', tip('Blocks silent onload or timer-driven AI loops.'))}
      ${appFld(idOf('allowedFlags'), 'Extra allowed story flags <small>(comma-separated)</small>', `<input class="text_pole" data-alim="allowedFlags" value="${esc(ownFlags.join(', '))}" placeholder="e.g. club_vip">`, tip('Adds story flags this app may access alongside its private app:<appId>:* flags.'), { after: gFlags.length ? `<small class="phx-dim">Inherited global flags: ${esc(gFlags.join(', '))}</small>` : '' })}
      ${changed > 0 ? '<div class="phx-row"><button type="button" class="menu_button phx-mini" data-aa="limits-reset">↺ Reset to global defaults</button></div>' : ''}`;
    return advGroup(`app-limits:${app.id}`, '🎚 AI & rate limits', body, { changed, openMap, simple });
}

export function subscriptionsHtml(app, api, m, { openMap = null } = {}) {
    const subs = (api && typeof api.listAppSubscriptions === 'function') ? (api.listAppSubscriptions({ appId: app.id }) || []) : [];
    const body = subs.length
        ? subs.map(c => {
            const about = hiddenMysteryIds(m, [c.target, c.owner, c.who]);
            const name = redactForAuthor(m, c.name || c.label || c.id, { aboutId: about, includeSecretNames: true });
            const prompt = c.prompt ? redactForAuthor(m, c.prompt, { aboutId: about, includeSecretNames: true }) : '';
            const who = safeOwnerRef(m, c.target || c.owner || c.who);
            const isDay = c.unit === 'days' || c.unit === 'day' || c.unit === 'storyDays';
            const on = !!c.enabled && !c.paused;
            const cap = Number(c.maxTokens) || Number(c.tokens) || 0;
            return `<div class="phx-app-act-row" data-sub-row="${esc(c.id)}">
              <div style="flex:1;min-width:0">
                <b>${esc(name)}</b> <span class="phx-badge ${on ? 'phx-badge-act' : 'phx-badge-warn'}">${on ? 'active' : 'paused'}</span>
                ${cap ? `<span class="phx-badge phx-badge-est">≤${esc(formatTokens(cap))} tok</span>` : ''}
                <br><small class="phx-dim">${who ? `for ${esc(who)} · ` : ''}every ${esc(c.every || 1)} ${isDay ? (Number(c.every) === 1 ? 'story day' : 'story days') : 'messages'}${c.channel ? ` · ${esc(c.channel)}` : ''}</small>
                ${prompt ? `<br><small class="phx-break">${esc(prompt)}</small>` : ''}
              </div>
              <div class="phx-row" style="gap:4px">
                <button type="button" class="menu_button phx-mini" data-aa="sub-toggle" data-subid="${esc(c.id)}" data-on="${on ? '0' : '1'}">${on ? '⏸ Pause' : '▶ Resume'}</button>
                <button type="button" class="menu_button phx-mini phx-red" data-aa="sub-unsub" data-subid="${esc(c.id)}">Unsubscribe</button>
              </div>
            </div>`;
        }).join('') + '<div class="phx-row"><button type="button" class="menu_button phx-mini" data-jump="plot:events:__cadence">⚡ Edit in Automations</button></div>'
        : '<small class="phx-dim">No active newsletter subscriptions from this app.</small>';
    return advGroup(`app-subs:${app.id}`, `📬 Newsletters & subscriptions (${subs.length})`, body, { openMap, simple: false });
}

export function activityHtml(app, api, m, { openMap = null } = {}) {
    const rows = (api && typeof api.getAppActivity === 'function') ? (api.getAppActivity({ appId: app.id, limit: 30 }) || []) : [];
    const body = rows.length
        ? rows.map(r => {
            const ownerLabel = safeOwnerRef(m, r.owner);
            const summary = redactForAuthor(m, r.summary || r.method || '', { aboutId: r.owner || '', includeSecretNames: true });
            const isWalletPay = String(r.method || '') === 'wallet.pay';
            const undoTitle = isWalletPay
                ? 'Refunds the wallet, marks a matching consumed shop order as refunded (not deleted), and leaves inventory untouched.'
                : 'Undo this app action';
            return `<div class="phx-app-act-row${r.undone ? ' is-off' : ''}" data-act-row="${esc(r.id)}">
              <div style="flex:1;min-width:0">
                <b class="phx-mono">${esc(r.method || '')}</b>
                ${ownerLabel ? `<small class="phx-dim"> · ${esc(ownerLabel)}</small>` : ''}
                ${r.tokens != null ? ` <span class="phx-badge phx-badge-est">${esc(formatTokens(r.tokens))} tok</span>` : ''}
                ${r.undone ? ' <span class="phx-badge phx-badge-est">undone</span>' : ''}
                ${r.at ? ` <small class="phx-dim">· ${esc(fmtStamp(r.at))}</small>` : ''}
                <br><small class="phx-break">${esc(summary)}</small>
                ${isWalletPay && r.undoable && !r.undone ? '<br><small class="phx-dim" data-wallet-undo-note>Note: undoing refunds the wallet, marks a matching consumed shop order as refunded (not deleted), and leaves inventory untouched.</small>' : ''}
              </div>
              ${r.undoable && !r.undone ? `<button type="button" class="menu_button phx-mini" data-aa="act-undo" data-actid="${esc(r.id)}" title="${esc(undoTitle)}">↶ Undo</button>` : ''}
            </div>`;
        }).join('')
        : '<small class="phx-dim">No recorded PHX.* actions for this app yet.</small>';
    return advGroup(`app-act:${app.id}`, `📜 App Activity Log (${rows.length})`, body, { openMap, simple: false });
}
