// The separate "phone" AI call. Source is chosen in settings:
//   main    – whatever API SillyTavern is connected to right now (generateRaw)
//   profile – a Connection Manager profile (any API ST supports, own model/preset)
//   custom  – any OpenAI-compatible URL + key + model (sent through ST's server, so no CORS problems)

const ctx = () => SillyTavern.getContext();
let warnedStoryApi = false;

function toText(res) {
    if (res == null) return '';
    if (typeof res === 'string') return res;
    if (typeof res.content === 'string') return res.content;
    if (Array.isArray(res.content)) return res.content.filter(x => x && x.type === 'text').map(x => x.text).join('');
    if (res.choices && res.choices[0]) { const m = res.choices[0].message; const c = m ? m.content : res.choices[0].text; return Array.isArray(c) ? c.map(x => (x && x.text) || '').join('') : (c ?? ''); }
    if (res.candidates && res.candidates[0]) return ((res.candidates[0].content || {}).parts || []).filter(x => x && !x.thought).map(x => x.text || '').join('');
    if (typeof res.output === 'string') return res.output;
    if (typeof res === 'object') return '';
    return String(res);
}
/** Why the API ended the last reply ('stop', 'length', 'max_tokens', …) when the source tells us; '' otherwise. */
let lastFinish = '';
export const lastFinishReason = () => lastFinish;
function finishOf(res) {
    if (!res || typeof res !== 'object') return '';
    return String((res.choices && res.choices[0] && res.choices[0].finish_reason) || res.stop_reason || (res.candidates && res.candidates[0] && res.candidates[0].finishReason) || res.finish_reason || '');
}

/**
 * @param {{system:string,user:string}} p
 * @param {object} s extension settings
 * @param {{maxTokens?:number, signal?:AbortSignal}} o
 */
export async function callPhoneAI(p, s, o = {}) {
    const c = ctx();
    const maxTokens = o.maxTokens || Number(s.ai.maxTokens) || 1600;
    const messages = [{ role: 'system', content: p.system }, { role: 'user', content: p.user }];
    const source = s.ai.source || 'main';
    let raw; lastFinish = '';
    if (source === 'profile') {
        if (!s.ai.profileId) throw new Error('Pick a connection profile in Phone Sim settings.');
        raw = await c.ConnectionManagerRequestService.sendRequest(s.ai.profileId, messages, maxTokens, { stream: false, signal: o.signal || null, extractData: !o.rawFinish, includePreset: !!s.ai.usePreset, includeInstruct: true });
    } else if (source === 'custom') {
        if (!s.ai.customUrl || !s.ai.customModel) throw new Error('Set the custom endpoint URL and model in Phone Sim settings.');
        const payload = {
            stream: false, messages, model: s.ai.customModel, chat_completion_source: 'custom', custom_url: s.ai.customUrl.replace(/\/+$/, ''),
            max_tokens: maxTokens, temperature: Number(s.ai.temperature ?? 0.9),
        };
        if (s.ai.customKey) payload.custom_include_headers = `Authorization: "Bearer ${String(s.ai.customKey).replace(/["\\\r\n]/g, '')}"`;
        raw = await c.ChatCompletionService.processRequest(payload, {}, !o.rawFinish, o.signal || null);
    } else {
        const api = c.mainApi || '';
        const storyApi = api === 'novel' || api === 'kobold' || api === 'koboldhorde';
        const hint = 'Your main connection is a story-writing text model (NovelAI-style), which caps replies at a few hundred tokens and does not follow JSON or code instructions well. In Phone Sim settings, set “Phone AI source” to a Connection profile or custom endpoint that uses a chat/instruct model.';
        if (storyApi && !warnedStoryApi) { warnedStoryApi = true; try { toastr.warning(hint, 'Phone Sim', { timeOut: 15000 }); } catch (e) { /* no toastr */ } }
        try { raw = await c.generateRaw({ prompt: p.user, systemPrompt: p.system, responseLength: maxTokens, trimNames: false, ...(o.signal ? { signal: o.signal } : {}) }); }
        catch (err) { if (storyApi && !(err && (err.name === 'AbortError' || err.chatChanged))) throw new Error(`${err.message || err}. ${hint}`); throw err; }
    }
    lastFinish = finishOf(raw);
    if (o.rawFinish) console.log(`[Phone Sim] ${source} reply: finish_reason=${lastFinish || '?'}, max_tokens sent=${maxTokens}`);
    const text = toText(raw).trim();
    if (!text) throw new Error('The phone AI returned an empty reply.');
    return text;
}

/** Pull the first JSON object out of a model reply (handles code fences, prose, trailing commas, smart quotes). */
export function parseJsonLoose(text) {
    let t = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fence) t = fence[1];
    const start = t.indexOf('{'); if (start < 0) throw new Error('No JSON in reply');
    let depth = 0, inStr = false, escNext = false, end = -1;
    for (let i = start; i < t.length; i++) {
        const ch = t[i];
        if (inStr) { if (escNext) escNext = false; else if (ch === '\\') escNext = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    let body = end > 0 ? t.slice(start, end + 1) : t.slice(start);
    const attempts = [
        b => b,
        b => b.replace(/,\s*([}\]])/g, '$1'),
        b => b.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1'),
        b => { // truncated reply: close open strings/brackets
            let s2 = b.replace(/,\s*$/, ''); const stack = []; let q = false, e2 = false;
            for (const ch of s2) { if (q) { if (e2) e2 = false; else if (ch === '\\') e2 = true; else if (ch === '"') q = false; continue; } if (ch === '"') q = true; else if (ch === '{' || ch === '[') stack.push(ch); else if (ch === '}' || ch === ']') stack.pop(); }
            if (q) s2 += '"'; while (stack.length) s2 += stack.pop() === '{' ? '}' : ']'; return s2.replace(/,\s*([}\]])/g, '$1');
        },
    ];
    // raw line breaks / tabs inside strings, unquoted or single-quoted keys, quotes inside strings
    const fixStrings = b => { let out = '', q = false, e2 = false; for (let i = 0; i < b.length; i++) { const ch = b[i];
        if (q) { if (e2) { e2 = false; out += ch; continue; } if (ch === '\\') { e2 = true; out += ch; continue; }
            if (ch === '"') { const rest = b.slice(i + 1).match(/^\s*(.)/); if (rest && !/[,:}\]]/.test(rest[1])) { out += '\\"'; continue; } q = false; out += ch; continue; }
            if (ch === '\n') { out += '\\n'; continue; } if (ch === '\r') continue; if (ch === '\t') { out += ' '; continue; } out += ch; continue; }
        if (ch === '"') q = true; out += ch; } return out; };
    const keys = b => b.replace(/([{,]\s*)'([^'\n]+?)'\s*:/g, '$1"$2":').replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:/g, '$1"$2":').replace(/:\s*'([^'\n]*)'(\s*[,}\]])/g, ': "$1"$2').replace(/([\[,]\s*)'([^'\n]*)'(?=\s*[,\]])/g, '$1"$2"');
    attempts.push(b => fixStrings(b.replace(/[“”]/g, '"')).replace(/,\s*([}\]])/g, '$1'), b => attempts[3](fixStrings(keys(b.replace(/[“”]/g, '"')))));
    for (const f of attempts) { try { return JSON.parse(f(body)); } catch (e) { /* next */ } }
    // last resort: flat "key": "value" / [..] pairs
    const flat = {}; let mm; const re = /"([A-Za-z_][\w-]*)"\s*:\s*("((?:[^"\\]|\\.)*)"|\[[^\]]*\]|-?\d+(?:\.\d+)?|true|false|null)/g;
    while ((mm = re.exec(body))) { try { flat[mm[1]] = JSON.parse(mm[2].replace(/\n/g, '\\n')); } catch (e) { flat[mm[1]] = mm[3] != null ? mm[3] : mm[2]; } }
    if (Object.keys(flat).length >= 2) return flat;
    throw new Error('Could not read the phone AI reply as JSON');
}

/* ---------- vision (v4.19): describe a picture so it can be named from what it shows ---------- */
export const VISION_MODEL_RE = /(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4-vision|gpt-5|o3|o4|claude|gemini|gemma-3|llava|bakllava|vision|-vl|vl-|pixtral|llama-3\.2-(11|90)b|llama-4|qwen2\.5-vl|qwen-vl|minicpm-v|grok-(2-vision|4)|moondream|internvl|molmo)/i;
/** Ask an image-capable model about one picture. b64 = JPEG base64 without the data: prefix. */
export async function callVisionAI(prompt, b64, s) {
    const c = ctx(); const v = s.vision || {};
    const parts = [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64 } }];
    let raw;
    if (v.source === 'st') { // SillyTavern's Image Captioning extension (its Multimodal API settings)
        const sh = await import('/scripts/extensions/shared.js');
        if (!sh.getMultimodalCaption) throw new Error('This SillyTavern has no multimodal captioning.');
        raw = await sh.getMultimodalCaption(b64, prompt);
    } else if (v.source === 'profile') {
        if (!v.profileId) throw new Error('Pick a connection profile for picture reading in Phone Sim settings.');
        raw = await c.ConnectionManagerRequestService.sendRequest(v.profileId, [{ role: 'user', content: parts }], 500, { stream: false, extractData: true, includePreset: false, includeInstruct: false });
    } else {
        const url = v.customUrl || (s.ai.source === 'custom' ? s.ai.customUrl : ''); const model = v.customModel || (s.ai.source === 'custom' ? s.ai.customModel : ''); const key = v.customKey || (s.ai.source === 'custom' ? s.ai.customKey : '');
        if (!url || !model) throw new Error('Set the picture-reading endpoint URL and model in Phone Sim settings.');
        const payload = { stream: false, messages: [{ role: 'user', content: parts }], model, chat_completion_source: 'custom', custom_url: url.replace(/\/+$/, ''), max_tokens: 500, temperature: 0.2 };
        if (key) payload.custom_include_headers = `Authorization: "Bearer ${String(key).replace(/["\\\r\n]/g, '')}"`;
        raw = await c.ChatCompletionService.processRequest(payload, {}, true, null);
    }
    const text = toText(raw).trim(); if (!text) throw new Error('The picture reader returned nothing.');
    return text;
}
const profileModel = v => { try { const p = ((ctx().extensionSettings.connectionManager || {}).profiles || []).find(x => x.id === v.profileId); return (p && p.model) || ''; } catch (e) { return ''; } };
/** What the settings page shows next to "Read pictures": is the chosen API able to take images? */
export function visionStatus(s) {
    const v = s.vision || {}; const c = ctx();
    if (v.source === 'st') {
        const cap = (c.extensionSettings || {}).caption || {};
        if (cap.source !== 'multimodal') return { ok: false, text: 'SillyTavern Image Captioning is not set to "Multimodal" (Extensions → Image Captioning).' };
        return { ok: true, text: `Image Captioning: ${cap.multimodal_api || '?'} / ${cap.multimodal_model || 'default model'}` };
    }
    const model = v.source === 'profile' ? profileModel(v) : (v.customModel || (s.ai.source === 'custom' ? s.ai.customModel : ''));
    if (v.check && v.check.model === (v.source + ':' + model)) return { ok: v.check.ok, text: v.check.ok ? `✓ ${model || 'this connection'} read a test picture` : `✕ ${model || 'this connection'} could not read a test picture${v.check.why ? ': ' + v.check.why : ''}` };
    if (!model && v.source !== 'profile') return { ok: false, text: 'No model set yet.' };
    return { ok: null, text: model && VISION_MODEL_RE.test(model) ? `${model} usually accepts images. Press Test to be sure.` : `Not sure ${model || 'this connection'} accepts images. Press Test.` };
}
/** Send a tiny test picture (a red square) and see if the model can say its colour. */
export async function testVision(s) {
    const v = s.vision || (s.vision = {});
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d'); g.fillStyle = '#e11d48'; g.fillRect(0, 0, 32, 32);
    const b64 = cv.toDataURL('image/jpeg', 0.9).split(',')[1];
    const model = v.source === 'profile' ? profileModel(v) : (v.customModel || (s.ai.source === 'custom' ? s.ai.customModel : ''));
    try {
        const t = await callVisionAI('What single colour fills this image? Answer with one word.', b64, s);
        const ok = /red|crimson|pink|rose|magenta|scarlet/i.test(t);
        v.check = { ok, model: v.source + ':' + model, why: ok ? '' : `it answered “${t.slice(0, 60)}”`, at: Date.now() };
    } catch (e) { v.check = { ok: false, model: v.source + ':' + model, why: String(e.message || e).slice(0, 120), at: Date.now() }; }
    return v.check;
}
