// Integrations (v4.13): BunnyMo / CarrotKernel tags, TunnelVision lorebook retrieval, Doom's Enhancement Suite tracker.
// Read-only helpers; index.js decides what to do with what they return.

const ctx = () => SillyTavern.getContext();
const asObj = v => { if (!v) return null; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch (e) { return null; } };
const val = v => (v && typeof v === 'object' && 'value' in v ? v.value : v);

export function defaultIntegrationSettings() {
    return {
        bunnymo: { enabled: true, autoAttach: true, useInPrompts: true, writeForNew: true },
        tunnel: { mode: 'auto', titles: true }, // mode: auto (when TunnelVision is installed) | on | off – skip keyword writing
        des: { enabled: true, clock: true, scene: true, weather: true, location: true },
    };
}

/* ---------- BunnyMo: <BunnymoTags>Name: <TAG:VALUE>, …</BunnymoTags> */
export function parseBunnyBlocks(text, out = {}) {
    String(text || '').replace(/<BunnymoTags>([\s\S]*?)<\/BunnymoTags>/gi, (_, body) => {
        let cur = null;
        body.split(/\n+/).forEach(line => {
            const mm = /^\s*([^:<\n]{1,60}?)\s*:\s*(<[\s\S]*)$/.exec(line);
            if (mm) { cur = mm[1].trim(); out[cur] = mergeTags(out[cur], mm[2]); }
            else if (cur && /<[^>]+>/.test(line)) out[cur] = mergeTags(out[cur], line);
        });
        return '';
    });
    return out;
}
function mergeTags(a, b) { const set = new Set([...(String(a || '').match(/<[^<>]+>/g) || []), ...(String(b || '').match(/<[^<>]+>/g) || [])]); return [...set].join(', '); }
/** Find the tag line for a profile by name / handle / aliases. */
export function tagsFor(c, all) {
    const names = [c.name, c.handle, ...(c.aliases || []), c.id].filter(Boolean).map(x => String(x).toLowerCase());
    const first = String(c.name || '').toLowerCase().split(' ')[0];
    const k = Object.keys(all).find(n => names.includes(n.toLowerCase())) || Object.keys(all).find(n => first.length > 2 && n.toLowerCase().split(' ')[0] === first);
    return k ? all[k] : '';
}

/* ---------- TunnelVision */
export function tunnelVisionInstalled() {
    const es = ctx().extensionSettings || {};
    if (Object.keys(es).some(k => /tunnel.?vision/i.test(k))) return true;
    try { return !!document.querySelector('[id*="tunnelvision" i], [class*="tunnelvision" i]'); } catch (e) { return false; }
}
export function skipKeywords(settings) { const m = settings.integrations.tunnel.mode; return m === 'on' || (m === 'auto' && tunnelVisionInstalled()); }

/* ---------- Doom's Enhancement Suite */
export function desInstalled() { const md = ctx().chatMetadata || {}; return !!(md.dooms_tracker || Object.values(ctx().extensionSettings || {}).some(v => v && typeof v === 'object' && v.npcAvatars && v.quests)); }
/** { time:'HH:MM', date, weather, temperature, location, present:[names] } from DES's scene tracker for this chat, or null. */
export function desTracker() {
    const md = ctx().chatMetadata || {}; const t = md.dooms_tracker; if (!t) return null;
    const src = [t.committedTrackerData, t.lastGeneratedData, t].find(x => x && (x.infoBox || x.characterThoughts)) || {};
    const ib = asObj(src.infoBox) || {}; const th = asObj(src.characterThoughts) || {};
    const time = ib.time ? (val(ib.time.end) || val(ib.time.start) || val(ib.time)) : null;
    const hm = /(\d{1,2}):(\d{2})(?:\s*(a\.?m\.?|p\.?m\.?))?/i.exec(String(time || ''));
    let time24 = null;
    if (hm) {
        let hh = +hm[1]; const mm = +hm[2]; const ap = (hm[3] || '').replace(/\./g, '').toLowerCase();
        if (ap === 'pm' && hh < 12) hh += 12;
        else if (ap === 'am' && hh === 12) hh = 0;
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
    const w = ib.weather ? [val(ib.weather.emoji), val(ib.weather.forecast) || val(ib.weather)].filter(x => typeof x === 'string').join(' ') : '';
    const present = (Array.isArray(th.characters) ? th.characters : []).map(c => (typeof c === 'string' ? c : c && (c.name || c.character))).filter(Boolean);
    return {
        time: time24, date: val(ib.date) || null, weather: w.trim(), temperature: ib.temperature ? `${val(ib.temperature)}${ib.temperature.unit ? '°' + ib.temperature.unit : ''}` : '',
        location: val(ib.location) || '', present,
    };
}
export const DES_EVENT = 'dooms_tracker_update_complete';
