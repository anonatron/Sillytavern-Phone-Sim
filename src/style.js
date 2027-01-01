// Narrative style: four dials (perspective, plot, narrator, world) that shape the narrator guidance and the
// engine's defaults. Guidance is built from short pieces, one per dial, so it stays small and editable.

export const STYLE_DIALS = {
    perspective: {
        label: 'Perspective',
        options: [
            ['first', '1st person', 'One POV character tells it.'],
            ['deep1st', 'Deep 1st (rotating)', 'First person; the POV moves at natural beats to the core character with the most at stake.'],
            ['second', '2nd person', '“You” is your character.'],
            ['thirdLimited', '3rd limited', 'Close third person anchored to one POV character.'],
            ['deep3rd', '3rd limited (rotating)', 'Close third person; the POV moves at natural beats to the core character with the most at stake.'],
            ['third', '3rd person', 'Third person without head-hopping within a beat.'],
            ['group', 'Group (turn-based)', 'Each reply is one character’s turn.'],
        ],
    },
    plot: {
        label: 'Plot',
        options: [
            ['epic', 'Epic', 'Very long story: open plot lines stay open until you allow a resolution; dated time; lasting consequences.'],
            ['novel', 'Novel', 'Long story with evolving dynamics that can build to a resolution.'],
            ['roleplay', 'Roleplay', 'In the moment; one character responds.'],
            ['nonprose', 'Non-prose', 'Planning or world-building chat; no story narration.'],
        ],
    },
    narrator: {
        label: 'Narrator',
        options: [
            ['omniscient', 'Omniscient', 'The reader may know more than the characters.'],
            ['limited', 'Limited', 'Only what the POV character knows and perceives.'],
            ['unreliable', 'Unreliable', 'The POV’s biased account, which can be wrong; the narrator keeps hidden notes.'],
        ],
    },
    world: {
        label: 'World',
        options: [
            ['immersive', 'Immersive', 'The world lives off-screen; strangers stay strangers until they meet.'],
            ['concentrated', 'Concentrated', 'Deep lore centred on the core characters.'],
            ['whimsical', 'Whimsical', 'Go with the flow; continuity can bend.'],
        ],
    },
};
export const STYLE_DEFAULTS = { perspective: 'second', plot: 'novel', narrator: 'limited', world: 'concentrated', strictPov: false };

export const POV_MARK_RE = /<pov>\s*([^<\n]{1,60}?)\s*<\/pov>|<pov\s*=\s*["']([^"'<>\n]{1,60})["'][^<>]*>/gi; // <pov>Name</pov> or a POV line <pov="Name" day="…">
// v4.62: a notes tag may carry attributes (<filter="notes" pov="Sam" time="11:35">)
export const NOTES_RE = /<filter\s*=?\s*["']?notes["']?(?:\s[^<>]*?)?\s*>([\s\S]*?)<\/filter>|<filter\s*=?\s*["']?notes["']?(?:\s[^<>]*?)?\s*\/>/gi;
const NOTES_OPEN_RE = /<filter\s*=?\s*["']?notes["']?(?:\s[^<>]*?)?\s*>[\s\S]*$/i; // still streaming
const MONTHS3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad2 = n => String(n).padStart(2, '0');
/** "2026-11-19", "Nov 19, 2026", "November 19 2026", "19 November 2026" -> ISO; anything else -> null. */
export function noteDateIso(t) {
    const s = String(t || '').trim(); let m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(s))) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
    const mon = w => MONTHS3.indexOf(String(w).slice(0, 3).toLowerCase()) + 1;
    if ((m = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(s)) && mon(m[1]) > 0) return `${m[3]}-${pad2(mon(m[1]))}-${pad2(m[2])}`;
    if ((m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/.exec(s)) && mon(m[2]) > 0) return `${m[3]}-${pad2(mon(m[2]))}-${pad2(m[1])}`;
    return null;
}
/** "11:35", "11:35 PM", "9pm" -> 24h "HH:MM"; else null. */
export function noteTime(t) {
    const m = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b|\b(\d{1,2}):(\d{2})\b/i.exec(String(t || ''));
    if (!m) return null;
    let h; let mm;
    if (m[3]) { h = Number(m[1]) % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0); mm = m[2] || '00'; } else { h = Number(m[4]); mm = m[5]; }
    return h < 24 && Number(mm) < 60 ? `${pad2(h)}:${mm}` : null;
}
// tags whose attributes are markup, not story notes
const NOT_NOTE_TAGS = new Set(['phone', 'pov', 'a', 'img', 'span', 'div', 'p', 'font', 'b', 'i', 'u', 's', 'em', 'strong', 'small', 'br', 'hr', 'table', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'details', 'summary', 'audio', 'video', 'source', 'iframe', 'style', 'script', 'link', 'meta', 'input', 'button', 'label', 'svg', 'path', 'q', 'blockquote', 'code', 'pre', 'center', 'mark', 'sub', 'sup', 'section', 'article', 'header', 'footer', 'figure', 'figcaption', 'picture', 'canvas', 'select', 'option', 'textarea', 'form']);
const ATTR_TAG_RE = /<([A-Za-z][\w-]*)((?:\s*=\s*(?:"[^"]*"|'[^']*')|\s+[\w-]+\s*=\s*(?:"[^"]*"|'[^']*'))+)\s*(\/?)>/g;
const ATTR_RE = /(?:^|\s+)([\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** Parse one piece of note text ("POV: Sam | Day 2, 11:35 | Nov 19, 2026") into got. */
function notePiece(text, got) {
    for (const part of String(text || '').split(/\r?\n|\||;/)) {
        const seg = part.trim().replace(/^[-•*]+\s*/, ''); if (!seg) continue;
        let x;
        if ((x = /^(?:\*\*)?(?:pov|point of view|perspective)(?:\*\*)?\s*[:=-]\s*(.{1,60})$/i.exec(seg))) got.pov = x[1].replace(/[*_]+/g, '').trim();
        else if ((x = /^(?:\*\*)?day(?:\*\*)?\s*[:=#-]?\s*(\d{1,4})\b(.*)$/i.exec(seg))) { got.day = Number(x[1]); const rest = x[2] || ''; const t2 = noteTime(rest); if (t2) got.time = t2; const d2 = noteDateIso(rest); if (d2) got.date = d2; }
        else if ((x = /^(?:\*\*)?(?:time|clock)(?:\*\*)?\s*[:=-]\s*(.+)$/i.exec(seg))) { const t2 = noteTime(x[1]); if (t2) got.time = t2; }
        else if ((x = /^(?:\*\*)?date(?:\*\*)?\s*[:=-]\s*(.+)$/i.exec(seg))) { const d2 = noteDateIso(x[1]); if (d2) got.date = d2; else got.dateText = x[1].trim().slice(0, 60); }
        else if (seg.length <= 40) {
            if (/^\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?$/i.test(seg)) { const t2 = noteTime(seg); if (t2) got.time = t2; }
            else { const d2 = noteDateIso(seg); if (d2) { got.date = d2; const t2 = noteTime(seg.replace(/\d{4}/, '')); if (t2) got.time = t2; } }
        }
    }
}
/**
 * POV, story day, time and date written in hidden note tags. The tag and attribute names do not matter
 * (<filter="notes" pov="Sam">, <tracker="Day 2, 11:35, Nov 19, 2026" who="POV: Sam"/>, …): the quoted values are read.
 * An attribute named pov / time / date / day is read as that; any other value is read as text
 * ("POV: Sam | Day 2 | 11:35 | Nov 19, 2026"). The body of a <…="notes">…</…> block is read the same way.
 * The last value found wins. Returns { pov, day, time, date (ISO), dateText } with only the parts found.
 */
export function readNoteMarks(text) {
    const src = String(text || ''); const out = {};
    ATTR_TAG_RE.lastIndex = 0; let m;
    while ((m = ATTR_TAG_RE.exec(src)) !== null) {
        const tag = m[1].toLowerCase(); if (tag !== 'pov' && NOT_NOTE_TAGS.has(tag)) continue;
        const got = {}; let isNotes = false;
        ATTR_RE.lastIndex = 0; let a;
        while ((a = ATTR_RE.exec(m[2])) !== null) {
            const key = (a[1] || tag).toLowerCase(); const val = (a[2] ?? a[3] ?? '').trim(); if (!val) continue; // <pov="Sam" …>: the tag names a bare value
            if (/^notes?$/i.test(val)) { isNotes = true; continue; }
            if (key === 'pov' || key === 'perspective') got.pov = val.replace(/^pov\s*[:=-]\s*/i, '');
            else if (key === 'day' && /^\d+$/.test(val)) got.day = Number(val);
            else if (key === 'time' || key === 'clock') { const t2 = noteTime(val); if (t2) got.time = t2; }
            else if (key === 'date') { const iso = noteDateIso(val); if (iso) got.date = iso; else got.dateText = val.slice(0, 60); }
            else notePiece(val, got);
        }
        if (isNotes && !m[3]) {
            const close = src.indexOf(`</${m[1]}>`, ATTR_TAG_RE.lastIndex);
            if (close > 0) {
                const body = src.slice(ATTR_TAG_RE.lastIndex, close);
                const pm = /<pov>\s*([^<\n]{1,60}?)\s*<\/pov>/i.exec(body); if (pm && !got.pov) got.pov = pm[1].trim();
                notePiece(body.replace(/<pov>[\s\S]*?<\/pov>/gi, ' | ').replace(/<[^>]*>/g, ' | '), got);
            }
        }
        Object.assign(out, got);
    }
    return out;
}


const GUIDE = {
    perspective: {
        first: 'Write in first person as the POV character: only what they perceive, know and believe.',
        deep1st: 'Write in deep first person. Switch POV only at a natural beat (a scene break or a shift in tension), to the core character with the most at stake right now, and never mid-moment. The new POV knows only what that character knows.',
        second: 'Write in second person: “you” is {{user}}’s character. Never write {{user}}’s dialogue, thoughts or decisions.',
        thirdLimited: 'Write in close third person limited, anchored strictly to the active POV character: only what they perceive, know and believe. Show everyone else solely from the outside through action, tone and expression.',
        deep3rd: 'Write in close third person limited (rotating). Switch POV only at a natural beat (a scene break or a clear shift in tension), to the core character with the most at stake, and never mid-paragraph or mid-moment. The new POV knows only what that character knows.',
        third: 'Write in third person. Stay in one viewpoint per scene beat; never head-hop between characters’ private thoughts inside the same moment, and keep each character acting only on what they know.',
        group: 'Turn-based: this reply is one character’s turn. Write only that character’s words and actions; never speak or act for anyone else.',
    },
    plot: {
        epic: 'This is an epic, long-running story. Keep every open plot line open: no resolutions, confessions, reveals or solved mysteries unless the user allows it. Seed intrigue only through small, deniable details, never as reveals. Track in-story time; consequences last.',
        novel: 'Long-form story with evolving dynamics. Threads may build toward a resolution over time, never abruptly.',
        roleplay: 'Stay in the immediate moment and answer the user’s last action.',
        nonprose: 'This chat is for planning and world-building. Do not narrate a story unless asked.',
    },
    narrator: {
        omniscient: 'The narration may let the reader know more than the characters, but characters act only on what they themselves know.',
        limited: 'Narrate only what the POV character knows and perceives. Others’ thoughts show only through their behaviour.',
        unreliable: 'The narration is the POV’s biased account: their beliefs, misreadings and blind spots, which can be wrong. Never correct them in the narration. A new POV does not inherit the last POV’s beliefs. Keep your private narrative strategy (true facts, plans, misdirection) in hidden notes; they are never shown and no character knows them.',
    },
    world: {
        immersive: 'The world lives off-screen: absent characters keep living their own lives and can come back changed by what happened meanwhile. People with no shared history are strangers who know each other only through introductions, rumours or reputation. Places have their own regulars.',
        concentrated: 'Keep the world centred on the core characters and what matters to them.',
        whimsical: 'A loose, playful world: go with the flow; continuity may bend for fun.',
    },
};
/** v4.63: the hidden-line formats Phone Sim reads best, given to the narrator only when the story's own prompt sets none. */
export const POV_LINE_RULE = 'Open every reply with a hidden POV line, and add another on its own line wherever the narrator changes: <pov="{full name}" day="{N}" date="{Month DD, YYYY}" time="{HH:MM, 24h}">. The prose runs straight on after it.';
export const NOTE_LINE_RULE = 'Hidden notes go on their own line after the moment they concern: <narrative note="{topic or name}" context="{terse fact, and who knows it}">. No quotation marks or angle brackets inside the values.';
/** Does this chat already use hidden POV lines / notes in some format (so the story's own prompt defines them)? */
export function chatHasHiddenLines(texts) {
    return (texts || []).some(t => { const r = readStyleMarks(String(t || '')); return r.povs.length > 0 || r.notes.length > 0; });
}
const PSYCHOLOGY = 'Every character has an inner world and an outer persona. No one can read another’s thoughts, motives or knowledge; they only see behaviour and draw their own, possibly wrong, conclusions. Core beliefs change slowly, after repeated experience.';

export const styleOf = s => Object.assign({}, STYLE_DEFAULTS, (s && s.style) || {});
export const psychologyOn = (st, s = null) => {
    const ov = s && s.web ? s.web.psychology : undefined;
    if (ov === 'on' || ov === true) return true;
    if (ov === 'off' || ov === false) return false;
    return st.plot === 'epic' || st.narrator === 'unreliable' || st.narrator === 'limited' || st.world === 'immersive';
};

/** The narrator guidance for these dials (one short block). */
export function styleGuidance(st, s = null) {
    const lines = ['perspective', 'plot', 'narrator', 'world'].map(k => (GUIDE[k] || {})[st[k]]).filter(Boolean);
    if (st.strictPov) lines.push('Strict POV: never switch viewpoint, never state another character’s unvoiced thoughts, motives or hidden knowledge, and never depict events the active POV cannot perceive or recall.');
    if (psychologyOn(st, s)) lines.push(PSYCHOLOGY);
    return lines;
}

/** Light / balanced / max: how much context and how many calls this style is worth. */
export function styleTier(st) {
    const score = (({ deep1st: 2, deep3rd: 2, first: 1, thirdLimited: 1, second: 0, third: 0, group: 0 })[st.perspective] || 0)
        + (({ epic: 2, novel: 1, roleplay: 0, nonprose: -2 })[st.plot] || 0)
        + (({ unreliable: 1, omniscient: 0, limited: 0 })[st.narrator] || 0)
        + (({ immersive: 2, concentrated: 1, whimsical: 0 })[st.world] || 0);
    return score <= 1 ? 'light' : score >= 5 ? 'max' : 'balanced';
}
export const TIER_LABEL = {
    light: 'Light (0-1 extra AI calls per reply)',
    balanced: 'Balanced (about 1 extra call per reply)',
    max: 'Rich / Max (2-4 extra calls per reply, bigger context)',
};

/** Single source of truth for context/cadence tier values shared by style recommendations and Cost Center presets. */
export const TIER_SET = {
    light: { 'narrator.recapLines': 6, 'narrator.groupBeatEvery': 15, 'story.queueBudget': 3, 'ai.contextMessages': 4, 'ai.maxTokens': 1000, 'ai.expansion': 'faithful', 'events.perTurn': 1, 'outreach.perTurn': 1, 'rules.perTurn': 1 },
    balanced: { 'narrator.recapLines': 12, 'narrator.groupBeatEvery': 10, 'story.queueBudget': 6, 'ai.contextMessages': 8, 'ai.maxTokens': 1600, 'ai.expansion': 'light', 'events.perTurn': 1, 'outreach.perTurn': 1, 'rules.perTurn': 1 },
    max: { 'narrator.recapLines': 20, 'narrator.groupBeatEvery': 6, 'story.queueBudget': 10, 'ai.contextMessages': 14, 'ai.maxTokens': 2400, 'ai.expansion': 'rich', 'events.perTurn': 2, 'outreach.perTurn': 2, 'rules.perTurn': 2 },
};

/** Cost Center context presets derived directly from TIER_SET (`rich` maps to the `max` style tier). */
export const CONTEXT_PRESETS = {
    light: { label: 'Light', tier: 'light', about: 'Small prompts, few background calls', set: Object.assign({}, TIER_SET.light, { 'copilot.ai': false, 'images.enabled': false }) },
    balanced: { label: 'Balanced', tier: 'balanced', about: 'The defaults', set: Object.assign({}, TIER_SET.balanced) },
    rich: { label: 'Rich', tier: 'max', about: 'More memory and more life on the phones (matches Max style tier)', set: Object.assign({}, TIER_SET.max) },
};
/** Settings this style recommends (path → value). You see them before they are applied. */
export function styleRecommended(st) {
    const set = Object.assign({}, TIER_SET[styleTier(st)]);
    set['watcher.every'] = st.plot === 'epic' ? 1 : 5;
    set['narrator.groupBeat'] = st.plot !== 'nonprose';
    set['narrator.inject'] = st.plot !== 'nonprose';
    set['narrator.recap'] = st.plot !== 'nonprose';
    if (st.world === 'whimsical') set['watcher.every'] = 10;
    return set;
}
export const SETTING_LABEL = {
    'narrator.recapLines': 'Recap lines', 'narrator.groupBeatEvery': 'Group chat beat every N replies', 'narrator.groupBeat': 'Group chat beats', 'narrator.inject': 'Teach the narrator the phone tag', 'narrator.recap': 'Recent texts recap',
    'story.queueBudget': 'Story Queue items per turn', 'ai.contextMessages': 'Story messages sent to the phone AI', 'ai.maxTokens': 'Phone AI max tokens', 'ai.expansion': 'Expansion',
    'events.perTurn': 'Events per turn', 'outreach.perTurn': 'Outreach per turn', 'rules.perTurn': 'Rules per turn', 'watcher.every': 'Continuity watcher every N replies',
};

/** Hide markers and hidden notes from what the reader sees. */
export function stripStyleMarks(t) {
    return String(t)
        .replace(NOTES_RE, '')
        .replace(NOTES_OPEN_RE, '')
        .replace(POV_MARK_RE, (all, name) => (name ? `\n\n<div class="phx-povmark">${String(name).replace(/[<>&"]/g, '')}</div>\n\n` : all)); // a <pov="…"> line stays as written (the story hides it)
}
/** POV markers and hidden notes written in one reply. */
export function readStyleMarks(t) {
    const povs = [...String(t).matchAll(POV_MARK_RE)].map(x => (x[1] || x[2] || '').trim()).filter(Boolean);
    const notes = [...String(t).matchAll(NOTES_RE)].map(x => (x[1] || '').trim()).filter(Boolean);
    // v4.63: one-line hidden notes in any tag format (<narrative note="topic" context="fact">): their quoted values
    const src = String(t); ATTR_TAG_RE.lastIndex = 0; let m;
    while ((m = ATTR_TAG_RE.exec(src)) !== null) {
        const tag = m[1].toLowerCase(); if (tag === 'pov' || NOT_NOTE_TAGS.has(tag)) continue;
        const vals = []; ATTR_RE.lastIndex = 0; let a;
        let isNotesTag = false;
        while ((a = ATTR_RE.exec(m[2])) !== null) { const v = (a[2] ?? a[3] ?? '').trim(); if (/^notes?$/i.test(v)) isNotesTag = true; else if (v) vals.push(v); }
        if (vals.length && !isNotesTag) notes.push(vals.join(': '));
    }
    return { povs, notes };
}
