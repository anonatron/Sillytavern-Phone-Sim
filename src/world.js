// World sheet: structured setting details for this chat, used to make every phone generation fit the story world.

export const WORLD_USES = [['texts', 'Texts & replies'], ['news', 'News & alerts'], ['search', 'Web search'], ['social', 'Social posts'], ['apps', 'Apps'], ['events', 'Events'], ['quests', 'Quests'], ['images', 'Images']];
export const WORLD_SECTIONS = [
    ['setting', 'Setting & era', ['texts', 'news', 'search', 'social', 'apps', 'events', 'quests', 'images']],
    ['places', 'Places (districts, venues, schools, agencies)', ['news', 'search', 'social', 'events', 'quests', 'images']],
    ['factions', 'Factions & organisations', ['news', 'search', 'apps', 'events', 'quests']],
    ['tech', 'Tech & apps people use', ['texts', 'apps', 'social']],
    ['media', 'Media (outlets, influencers, forums)', ['news', 'search', 'social', 'events']],
    ['slang', 'Slang & tone', ['texts', 'social']],
    ['rules', 'Rules & power systems', ['news', 'search', 'apps', 'events', 'quests']],
    ['economy', 'Economy (currency, prices)', ['apps', 'search', 'social']],
    ['calendar', 'Calendar (holidays, terms, Day 1)', ['events', 'news', 'texts']],
    ['current', 'Current state (date, weather, ongoing crises)', ['texts', 'news', 'search', 'social', 'events', 'quests']],
    ['offlimits', 'Off-limits (phones never mention)', ['texts', 'news', 'search', 'social', 'apps', 'events', 'quests', 'images']],
];

export function emptySheet() {
    const sections = {};
    WORLD_SECTIONS.forEach(([k, , uses]) => { sections[k] = { text: '', hidden: k === 'offlimits', locked: false, uses: [...uses] }; });
    return { sections, sources: { description: true, personality: true, scenario: true, persona: true, notes: false, lore: [], messages: 30, authorsNote: true, phoneMemory: true }, updated: null };
}
export function normalizeSheet(w) {
    const base = emptySheet();
    if (!w || typeof w !== 'object') return base;
    const out = Object.assign(base, w, { sections: base.sections, sources: Object.assign(base.sources, w.sources || {}) });
    for (const [k, v] of Object.entries((w && w.sections) || {})) out.sections[k] = Object.assign({ text: '', hidden: k === 'offlimits', locked: false, uses: [] }, out.sections[k] || {}, v);
    if (out.sections.offlimits) out.sections.offlimits.hidden = true;
    return out;
}

/** Text for one kind of generation: public facts + hidden facts (engine-only), each limited to sections that opted in. */
export function worldFor(sheet, use, { rawHidden = true } = {}) {
    if (!sheet || !sheet.sections) return { pub: '', hidden: '' };
    const pub = [], hid = [];
    for (const [k, label] of WORLD_SECTIONS) {
        const sec = sheet.sections[k]; if (!sec) continue;
        if (use && !(sec.uses || []).includes(use)) continue;
        const isHid = k === 'offlimits' || !!sec.hidden;
        const txt = isHid && !rawHidden ? String(sec.brief || '').trim() : String(sec.text || '').trim();
        if (!txt) continue;
        (isHid ? hid : pub).push(`${label}: ${txt}`);
    }
    return { pub: pub.join('\n'), hidden: hid.join('\n') };
}
export function worldBlock(sheet, use, { includeHidden = true, rawHidden = true } = {}) {
    const w = worldFor(sheet, use, { rawHidden }); const parts = [];
    if (w.pub) parts.push('WORLD (common knowledge in the story world):\n' + w.pub);
    if (includeHidden && w.hidden) parts.push('WORLD, ENGINE-ONLY (true, but characters do not know it; never put it on screen):\n' + w.hidden);
    return parts.join('\n\n') || '(no world sheet yet)';
}
/** Merge an AI pull into the sheet. Locked sections are never touched; refresh mode only appends new facts. */
export function mergePulled(sheet, pulled, { refresh = false, only = null } = {}) {
    for (const [k] of WORLD_SECTIONS) {
        const v = pulled && pulled[k]; if (!v || (only && !only.includes(k))) continue;
        const sec = sheet.sections[k]; if (sec.locked) continue;
        const text = Array.isArray(v) ? v.join('; ') : String(v);
        if (refresh && sec.text) {
            const have = sec.text.toLowerCase();
            const add = text.split(/;\s*|\n+/).map(x => x.trim()).filter(x => x && !have.includes(x.toLowerCase().slice(0, 30)));
            if (add.length) sec.text = sec.text.replace(/[\s;]*$/, '') + '; ' + add.join('; ');
        } else sec.text = text;
    }
    if (pulled && Array.isArray(pulled.hidden)) pulled.hidden.forEach(k => { if (sheet.sections[k] && !sheet.sections[k].locked) sheet.sections[k].hidden = true; });
    sheet.updated = Date.now();
    return sheet;
}
