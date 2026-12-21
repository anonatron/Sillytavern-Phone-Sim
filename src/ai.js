// The separate "phone" AI call. Source is chosen in settings:
//   main    – whatever API SillyTavern is connected to right now (generateRaw)
//   profile – a Connection Manager profile (any API ST supports, own model/preset)
//   custom  – any OpenAI-compatible URL + key + model (sent through ST's server, so no CORS problems)

import { extractUsage } from './budget.js';

const ctx = () => SillyTavern.getContext();
let warnedStoryApi = false;

function toText(res, depth = 0) {
    if (res == null) return '';
    if (typeof res === 'string') return res;
    if (typeof res.content === 'string') return res.content;
    if (Array.isArray(res.content)) return res.content.filter(x => x && x.type === 'text').map(x => x.text || '').join('');
    if (res.choices && res.choices[0]) { const m = res.choices[0].message; const c = m ? m.content : res.choices[0].text; return Array.isArray(c) ? c.filter(x => !x || (x.type !== 'thinking' && !x.thought)).map(x => (x && x.text) || '').join('') : (c ?? ''); }
    if (res.candidates && res.candidates[0]) return ((res.candidates[0].content || {}).parts || []).filter(x => x && !x.thought).map(x => x.text || '').join('');
    if (res.message && typeof res.message.content === 'string') return res.message.content;
    if (res.message && Array.isArray(res.message.content)) return res.message.content.filter(x => x && (x.type === 'text' || (!x.type && typeof x.text === 'string'))).map(x => x.text || '').join('');
    if (typeof res.output_text === 'string') return res.output_text;
    if (Array.isArray(res.output)) {
        const parts = [];
        for (const it of res.output) {
            if (!it || it.type === 'reasoning') continue;
            if (Array.isArray(it.content)) it.content.forEach(x => { if (x && (x.type === 'output_text' || x.type === 'text') && typeof x.text === 'string') parts.push(x.text); });
            else if (typeof it.text === 'string') parts.push(it.text);
        }
        if (parts.length) return parts.join('');
    }
    if (Array.isArray(res.results) && res.results[0] && typeof res.results[0].text === 'string') return res.results[0].text;
    if (typeof res.output === 'string') return res.output;
    if (typeof res.text === 'string') return res.text;
    if (typeof res.response === 'string') return res.response;
    if (depth < 2 && res.data && typeof res.data === 'object') return toText(res.data, depth + 1);
    if (typeof res === 'object') return '';
    return String(res);
}
function finishOf(res, depth = 0) {
    if (!res || typeof res !== 'object') return '';
    const f = (res.choices && res.choices[0] && res.choices[0].finish_reason) || res.stop_reason || (res.candidates && res.candidates[0] && res.candidates[0].finishReason) || res.finish_reason || res.done_reason || '';
    if (f) return String(f);
    if (depth < 2 && res.data && typeof res.data === 'object') return finishOf(res.data, depth + 1);
    return '';
}
const modelOf = (raw, fallback) => (raw && typeof raw === 'object' && ((typeof raw.model === 'string' && raw.model) || (raw.data && typeof raw.data === 'object' && typeof raw.data.model === 'string' && raw.data.model))) || fallback;
const cleanKey = k => String(k).replace(/["\\\r\n]/g, '');

/**
 * @param {{system:string,user:string}} p
 * @param {object} s extension settings
 * @param {{maxTokens?:number, signal?:AbortSignal, temperature?:number, route?:object, rawFinish?:boolean}} o
 * @returns {Promise<{text:string, finishReason:string, usage:object|null, source:string, model:string}>}
 */
export async function callPhoneAI(p, s, o = {}) {
    const c = ctx();
    const baseAi = (s && s.ai) || {};
    const cfg = o.route || baseAi;
    const maxTokens = Number(o.maxTokens) || Number(baseAi.maxTokens) || 1600;
    const messages = [{ role: 'system', content: p.system }, { role: 'user', content: p.user }];
    const source = cfg.source || 'main';
    const hasCallTemp = o.temperature != null && o.temperature !== '' && Number.isFinite(Number(o.temperature));
    const hasRouteTemp = cfg.hasExplicitTemp && cfg.temperature != null && cfg.temperature !== '' && Number.isFinite(Number(cfg.temperature));
    const explicitTemp = hasCallTemp ? Number(o.temperature) : (hasRouteTemp ? Number(cfg.temperature) : null);
    const rawTemp = explicitTemp != null ? explicitTemp : Number(cfg.temperature ?? baseAi.temperature ?? 0.9);
    const temperature = Number.isFinite(rawTemp) ? rawTemp : 0.9;
    let raw; let model = '';
    if (source === 'profile') {
        if (!cfg.profileId) throw new Error('Pick a connection profile in Phone Sim settings.');
        model = profileModel(cfg);
        const reqOpts = { stream: false, signal: o.signal || null, extractData: false, includePreset: !!cfg.usePreset, includeInstruct: true };
        raw = explicitTemp != null
            ? await c.ConnectionManagerRequestService.sendRequest(cfg.profileId, messages, maxTokens, reqOpts, { temperature: explicitTemp })
            : await c.ConnectionManagerRequestService.sendRequest(cfg.profileId, messages, maxTokens, reqOpts);
    } else if (source === 'custom') {
        if (!cfg.customUrl || !cfg.customModel) throw new Error('Set the custom endpoint URL and model in Phone Sim settings.');
        model = cfg.customModel;
        const payload = {
            stream: false, messages, model: cfg.customModel, chat_completion_source: 'custom', custom_url: String(cfg.customUrl).replace(/\/+$/, ''),
            max_tokens: maxTokens, temperature,
        };
        if (cfg.customKey) payload.custom_include_headers = `Authorization: "Bearer ${cleanKey(cfg.customKey)}"`;
        raw = await c.ChatCompletionService.processRequest(payload, {}, false, o.signal || null);
    } else {
        const api = c.mainApi || '';
        model = api || 'main';
        const storyApi = api === 'novel' || api === 'kobold' || api === 'koboldhorde';
        const hint = 'Your main connection is a story-writing text model (NovelAI-style), which caps replies at a few hundred tokens and does not follow JSON or code instructions well. In Phone Sim settings, set “Phone AI source” to a Connection profile or custom endpoint that uses a chat/instruct model.';
        if (storyApi && !warnedStoryApi) { warnedStoryApi = true; try { toastr.warning(hint, 'Phone Sim', { timeOut: 15000 }); } catch (e) { /* no toastr */ } }
        try { raw = await c.generateRaw({ prompt: p.user, systemPrompt: p.system, responseLength: maxTokens, trimNames: false, ...(o.signal ? { signal: o.signal } : {}) }); }
        catch (err) { if (storyApi && !(err && (err.name === 'AbortError' || err.chatChanged))) throw new Error(`${err.message || err}. ${hint}`); throw err; }
    }
    const finishReason = finishOf(raw);
    const usage = extractUsage(raw);
    const usedModel = modelOf(raw, model);
    if (o.rawFinish) console.log(`[Phone Sim] ${source} reply: finish_reason=${finishReason || '?'}, max_tokens sent=${maxTokens}`);
    const text = toText(raw).trim();
    if (!text) {
        const err = new Error('The phone AI returned an empty reply.');
        err.usage = usage; err.finishReason = finishReason; err.source = source; err.model = usedModel;
        throw err;
    }
    return { text, finishReason, usage, source, model: usedModel };
}

/** Pull the first JSON object out of a model reply (handles code fences, prose, trailing commas, smart quotes). */
export function parseJsonLoose(text, { allowFlat = false, allowRepair = true } = {}) {
    let t = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fence) t = fence[1];
    const start = t.indexOf('{'); if (start < 0) throw new Error('No JSON in reply');
    let depth = 0, inStr = false, escNext = false, end = -1;
    for (let i = start; i < t.length; i++) {
        const ch = t[i];
        if (inStr) { if (escNext) escNext = false; else if (ch === '\\') escNext = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const body = end > 0 ? t.slice(start, end + 1) : t.slice(start);
    const closeTrunc = b => { // truncated reply: close open strings/brackets
        let s2 = b.replace(/,\s*$/, ''); const stack = []; let q = false, e2 = false;
        for (const ch of s2) { if (q) { if (e2) e2 = false; else if (ch === '\\') e2 = true; else if (ch === '"') q = false; continue; } if (ch === '"') q = true; else if (ch === '{' || ch === '[') stack.push(ch); else if (ch === '}' || ch === ']') stack.pop(); }
        if (q) s2 += '"'; while (stack.length) s2 += stack.pop() === '{' ? '}' : ']'; return s2.replace(/,\s*([}\]])/g, '$1');
    };
    // raw line breaks / tabs inside strings, unquoted or single-quoted keys, quotes inside strings
    const fixStrings = b => { let out = '', q = false, e2 = false; for (let i = 0; i < b.length; i++) { const ch = b[i];
        if (q) { if (e2) { e2 = false; out += ch; continue; } if (ch === '\\') { e2 = true; out += ch; continue; }
            if (ch === '"') { const rest = b.slice(i + 1).match(/^\s*(.)/); if (rest && !/[,:}\]]/.test(rest[1])) { out += '\\"'; continue; } q = false; out += ch; continue; }
            if (ch === '\n') { out += '\\n'; continue; } if (ch === '\r') continue; if (ch === '\t') { out += ' '; continue; } out += ch; continue; }
        if (ch === '"') q = true; out += ch; } return out; };
    const keys = b => b.replace(/([{,]\s*)'([^'\n]+?)'\s*:/g, '$1"$2":').replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:/g, '$1"$2":').replace(/:\s*'([^'\n]*)'(\s*[,}\]])/g, ': "$1"$2').replace(/([\[,]\s*)'([^'\n]*)'(?=\s*[,\]])/g, '$1"$2"');
    const attempts = [
        b => b,
        b => b.replace(/,\s*([}\]])/g, '$1'),
        b => b.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1'),
        b => fixStrings(b.replace(/[“”]/g, '"')).replace(/,\s*([}\]])/g, '$1'),
        b => fixStrings(keys(b.replace(/[“”]/g, '"'))).replace(/,\s*([}\]])/g, '$1'),
    ];
    if (allowRepair) attempts.push(closeTrunc, b => closeTrunc(fixStrings(keys(b.replace(/[“”]/g, '"')))));
    for (const f of attempts) { try { return JSON.parse(f(body)); } catch (e) { /* next */ } }
    if (allowFlat) {
        // opt-in last resort: flat "key": "value" / [..] pairs (disabled by default so truncated nested JSON is not masked)
        const flat = {}; let mm; const re = /"([A-Za-z_][\w-]*)"\s*:\s*("((?:[^"\\]|\\.)*)"|\[[^\]]*\]|-?\d+(?:\.\d+)?|true|false|null)/g;
        while ((mm = re.exec(body))) { try { flat[mm[1]] = JSON.parse(mm[2].replace(/\n/g, '\\n')); } catch (e) { flat[mm[1]] = mm[3] != null ? mm[3] : mm[2]; } }
        if (Object.keys(flat).length >= 2) return flat;
    }
    throw new Error('Could not read the phone AI reply as JSON');
}

/* ---------- vision (v4.19): describe a picture so it can be named from what it shows ---------- */
export const VISION_MODEL_RE = /(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4-vision|gpt-5|o3|o4|claude|gemini|gemma-3|llava|bakllava|vision|-vl|vl-|pixtral|llama-3\.2-(11|90)b|llama-4|qwen2\.5-vl|qwen-vl|minicpm-v|grok-(2-vision|4)|moondream|internvl|molmo)/i;
/** Ask an image-capable model about one picture. b64 = JPEG base64 without the data: prefix. */
export async function callVisionAI(prompt, b64, s, o = {}) {
    const c = ctx(); const v = (s && s.vision) || {}; const baseAi = (s && s.ai) || {};
    const maxTokens = Number(o.maxTokens) || 500;
    const signal = o.signal || null;
    const parts = [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64 } }];
    const source = v.source || 'custom';
    let raw; let model = '';
    if (source === 'st') { // SillyTavern's Image Captioning extension (its Multimodal API settings)
        const sh = await import('/scripts/extensions/shared.js');
        if (!sh.getMultimodalCaption) throw new Error('This SillyTavern has no multimodal captioning.');
        const cap = (c.extensionSettings || {}).caption || {};
        model = cap.multimodal_model || cap.multimodal_api || 'st-caption';
        raw = await sh.getMultimodalCaption(b64, prompt);
    } else if (source === 'profile') {
        if (!v.profileId) throw new Error('Pick a connection profile for picture reading in Phone Sim settings.');
        model = profileModel(v);
        raw = await c.ConnectionManagerRequestService.sendRequest(v.profileId, [{ role: 'user', content: parts }], maxTokens, { stream: false, signal, extractData: false, includePreset: false, includeInstruct: false });
    } else {
        const url = v.customUrl || (baseAi.source === 'custom' ? baseAi.customUrl : ''); model = v.customModel || (baseAi.source === 'custom' ? baseAi.customModel : ''); const key = v.customKey || (baseAi.source === 'custom' ? baseAi.customKey : '');
        if (!url || !model) throw new Error('Set the picture-reading endpoint URL and model in Phone Sim settings.');
        const temp = o.temperature != null && Number.isFinite(Number(o.temperature)) ? Number(o.temperature) : 0.2;
        const payload = { stream: false, messages: [{ role: 'user', content: parts }], model, chat_completion_source: 'custom', custom_url: String(url).replace(/\/+$/, ''), max_tokens: maxTokens, temperature: temp };
        if (key) payload.custom_include_headers = `Authorization: "Bearer ${cleanKey(key)}"`;
        raw = await c.ChatCompletionService.processRequest(payload, {}, false, signal);
    }
    const finishReason = finishOf(raw);
    const usage = extractUsage(raw);
    const usedModel = modelOf(raw, model);
    const text = toText(raw).trim();
    if (!text) {
        const err = new Error('The picture reader returned nothing.');
        err.usage = usage; err.finishReason = finishReason; err.source = source; err.model = usedModel;
        throw err;
    }
    return { text, finishReason, usage, source, model: usedModel };
}
const profileModel = v => { try { const p = ((ctx().extensionSettings.connectionManager || {}).profiles || []).find(x => x.id === v.profileId); return (p && p.model) || ''; } catch (e) { return ''; } };
/** Redact configured API keys, custom endpoint URLs/hosts, and common credential tokens from a message. */
export function redactSecrets(text, s = null) {
    let out = String(text == null ? '' : text);
    if (!out) return '';
    const secrets = new Set();
    const addKey = v => { const t = typeof v === 'string' ? v.trim() : ''; if (t) secrets.add(t); };
    const addUrl = v => {
        const t = typeof v === 'string' ? v.trim() : '';
        if (!t) return;
        secrets.add(t);
        secrets.add(t.replace(/\/+$/, ''));
        try {
            const u = new URL(t);
            if (u.origin && u.origin !== 'null') secrets.add(u.origin);
            if (u.host) secrets.add(u.host);
        } catch (e) { /* non-URL string */ }
    };
    const scanCfg = cfg => {
        if (!cfg || typeof cfg !== 'object') return;
        addKey(cfg.customKey);
        addKey(cfg.apiKey);
        addUrl(cfg.customUrl);
    };
    if (s && typeof s === 'object') {
        scanCfg(s.vision);
        scanCfg(s.ai);
        const tiers = s.ai && s.ai.tiers;
        if (tiers && typeof tiers === 'object') for (const t of Object.values(tiers)) scanCfg(t);
    }
    const ordered = [...secrets].filter(Boolean).sort((a, b) => b.length - a.length);
    for (const sec of ordered) {
        if (out.includes(sec)) out = out.split(sec).join('[redacted]');
    }
    out = out
        .replace(/(\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1[redacted]@')
        .replace(/\b(Bearer)\s+[^\s"',;)]+/gi, '$1 [redacted]')
        .replace(/([?&](?:key|api_key|apikey|token|access_token)=)[^&\s"'<>]+/gi, '$1[redacted]')
        .replace(/\b(?:sk|pk|rk|ghp|AIza)[A-Za-z0-9_-]{12,}\b/g, '[redacted]');
    return out;
}
/** What the settings page shows next to "Read pictures": is the chosen API able to take images? */
export function visionStatus(s) {
    const v = (s && s.vision) || {}; const ai = (s && s.ai) || {}; const c = ctx();
    if (v.source === 'st') {
        const cap = (c.extensionSettings || {}).caption || {};
        if (cap.source !== 'multimodal') return { ok: false, text: 'SillyTavern Image Captioning is not set to "Multimodal" (Extensions → Image Captioning).' };
        return { ok: true, text: `Image Captioning: ${cap.multimodal_api || '?'} / ${cap.multimodal_model || 'default model'}` };
    }
    const model = v.source === 'profile' ? profileModel(v) : (v.customModel || (ai.source === 'custom' ? ai.customModel : ''));
    if (v.check && v.check.model === (v.source + ':' + model)) return { ok: v.check.ok, text: v.check.ok ? `✓ ${model || 'this connection'} read a test picture` : `✕ ${model || 'this connection'} could not read a test picture${v.check.why ? ': ' + v.check.why : ''}` };
    if (!model && v.source !== 'profile') return { ok: false, text: 'No model set yet.' };
    return { ok: null, text: model && VISION_MODEL_RE.test(model) ? `${model} usually accepts images. Press Test to be sure.` : `Not sure ${model || 'this connection'} accepts images. Press Test.` };
}
/** Send a tiny test picture (a red square) and return `{ ok, model, why, at, aborted? }` without mutating `s`. */
export async function testVision(s, o = {}) {
    const srcV = (s && s.vision && typeof s.vision === 'object') ? s.vision : {};
    const srcAi = (s && s.ai && typeof s.ai === 'object') ? s.ai : {};
    const vSource = srcV.source;
    const snapTiers = Object.create(null);
    if (srcAi.tiers && typeof srcAi.tiers === 'object') {
        for (const [tk, tv] of Object.entries(srcAi.tiers)) {
            if (tv && typeof tv === 'object') snapTiers[tk] = { customUrl: tv.customUrl || '', customKey: tv.customKey || '', apiKey: tv.apiKey || '' };
        }
    }
    const snap = {
        vision: {
            enabled: !!srcV.enabled,
            source: vSource || 'custom',
            customUrl: srcV.customUrl || '',
            customModel: srcV.customModel || '',
            customKey: srcV.customKey || '',
            apiKey: srcV.apiKey || '',
            profileId: srcV.profileId || '',
        },
        ai: {
            source: srcAi.source || 'main',
            customUrl: srcAi.customUrl || '',
            customModel: srcAi.customModel || '',
            customKey: srcAi.customKey || '',
            apiKey: srcAi.apiKey || '',
            profileId: srcAi.profileId || '',
            tiers: snapTiers,
        },
    };
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d'); g.fillStyle = '#e11d48'; g.fillRect(0, 0, 32, 32);
    const b64 = cv.toDataURL('image/jpeg', 0.9).split(',')[1];
    const model = vSource === 'profile' ? profileModel(snap.vision) : (snap.vision.customModel || (snap.ai.source === 'custom' ? snap.ai.customModel : ''));
    const prompt = 'What single colour fills this image? Answer with one word.';
    try {
        const res = typeof o.caller === 'function' ? await o.caller(prompt, b64, snap) : await callVisionAI(prompt, b64, snap, o);
        const t = typeof res === 'string' ? res : (res && res.text) || '';
        const ok = /red|crimson|pink|rose|magenta|scarlet/i.test(t);
        return { ok, model: vSource + ':' + model, why: ok ? '' : `it answered “${redactSecrets(t, snap).slice(0, 60)}”`, at: Date.now() };
    } catch (e) {
        const check = { ok: false, model: vSource + ':' + model, why: redactSecrets(String((e && e.message) || e), snap).slice(0, 120), at: Date.now() };
        if (e && (e.chatChanged || e.aborted || e.name === 'AbortError')) check.aborted = true;
        return check;
    }
}
