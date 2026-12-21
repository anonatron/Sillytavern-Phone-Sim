// Manager tab "Pictures": every picture SillyTavern already has, matched to characters; the Inbox of unmatched ones;
// photo ids the phones used that still need a picture; event pictures; and generated pictures.
import { esc } from './engine.js';
import { MEDIA_KINDS, SHARE_LEVELS, KIND_TYPE, schemaName } from './media.js';
import { fileSafe } from './images.js';
import { newRule, ruleSummary } from './rules.js';

const ctx = () => SillyTavern.getContext();
const imgSrc = u => !u ? '' : /^(https?:|data:|blob:|\/)/i.test(u) ? u : '/' + u;
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;
const KIND_LABEL = Object.fromEntries(MEDIA_KINDS);

export function renderImagesTab(host, api, ui) {
    const M = api.state.memory; const m = M.mem; const s = api.S(); const lib = api.state.media;
    const nameOf = id => id === 'shared' ? 'Anyone (shared)' : (api.E().charById(id) || {}).name || id;
    ui.picView = ui.picView || 'people';
    ui.b = ui.b || { kind: 'photo', eventId: '', situation: '', owner: 'shared', desc: '' };
    ui.cf = ui.cf || { request: '', owner: '', kind: '', eventId: '', scope: '' };
    ui.pf = ui.pf || { q: '', kind: '', ev: '', show: 'all' };
    if (ui.focusPhoto) {
        const hit = (lib.items || []).find(x => x && (x.key === ui.focusPhoto || x.id === ui.focusPhoto));
        if (hit) {
            if (hit.status === 'inbox') ui.picView = 'inbox';
            else {
                ui.picView = 'people';
                ui.picWho = hit.owner || 'shared';
                ui.picTab = ['profile', 'wallpaper', 'overlay', 'expression'].includes(hit.kind) ? 'profile' : hit.role === 'event' ? 'events' : 'saved';
            }
            ui.pf.q = hit.id || hit.file || '';
            ui.pf.kind = '';
            ui.pf.ev = '';
            ui.pf.show = 'all';
        }
        ui.focusPhoto = null;
    }
    let busy = '';
    const castIds = () => Object.keys(m.cast || {}).filter(id => !api.E().SYSTEM_IDS.has(id));
    const usesText = (uses, id) => { const l = uses.get(id) || []; if (!l.length) return 'not used yet'; return `used ${l.length}× · ` + [...new Set(l.map(u => (u.title || u.members.map(nameOf).join(' & ')) + (u.stamp ? ` (${u.stamp.split(' · ')[0]})` : '')))].slice(0, 3).join(', '); };

    const card = (it, uses, { ownerFirst = false } = {}) => {
        const owners = ['', 'shared', ...castIds()];
        const evs = (m.events || []);
        const ownerSel = `<select class="text_pole" data-mf="owner" title="Whose picture">${owners.map(o => opt(o, it.owner, o ? nameOf(o) : '— whose? —')).join('')}</select>`;
        return `<div class="phx-imgcard phx-mcard ${it.status === 'inbox' ? 'is-inbox' : ''}" data-key="${esc(it.key)}">
          <img src="${esc(imgSrc(it.url))}" alt="" loading="lazy" onerror="this.style.opacity=.2">
          <div class="phx-mcard-body">
            ${ownerFirst ? ownerSel : ''}
            <input class="text_pole" data-mf="desc" value="${esc(it.needsDesc ? '' : it.desc)}" placeholder="${it.needsDesc ? 'What does it show? (2-4 words)' : ''}" title="What it shows (the phone AI reads this)">
            <select class="text_pole" data-mf="role" title="Camera roll: in their Photos app and offered to the AI. Event photo: held (never shown or offered) until its event fires or its photo rule shares it.">${opt('saved', it.role === 'event' ? '' : 'saved', '📁 Camera roll (saved)')}${opt('event', it.role === 'event' ? 'event' : '', '⏳ Event photo (waits for its event)')}</select>
            <div class="phx-row">${ownerFirst ? '' : ownerSel}<select class="text_pole" data-mf="kind" title="Kind">${MEDIA_KINDS.map(([k, l]) => opt(k, it.kind, l)).join('')}</select></div>
            <div class="phx-row"><select class="text_pole" data-mf="share" title="Who may see it">${SHARE_LEVELS.map(([k, l]) => opt(k, it.share, l.split(' (')[0])).join('')}</select>
              <select class="text_pole" data-mf="eventId" title="Belongs to an event (hidden until it fires)">${opt('', it.eventId, 'no event')}${evs.map(e => opt(e.id, it.eventId, '📣 ' + e.name)).join('')}</select></div>
            <input class="text_pole" data-mf="situation" value="${esc((it.situation || []).join(', '))}" placeholder="when / where: night, school, rain" title="Situation: place, time, condition (helps the AI pick it for the right moment)">
            ${it.src === 'phonesim' && it.circuit !== 'legacy' ? `<select class="text_pole" data-mwhere title="Where the file lives: this chat's own folder, or the library every chat reads. Moving never makes a second copy.">${it.circuit === 'inbox' ? '<option value="inbox" selected disabled>📥 Inbox (unsorted)</option>' : ''}${opt('chat', it.circuit, '📁 This chat only')}${opt('library', it.circuit, '📚 Library (every chat)')}</select>` : ''}
            <label class="phx-inline" title="Never shown or offered before this story day">Not before day <input class="text_pole" type="number" min="1" style="width:5em" data-mf="notBefore" value="${esc(it.notBefore || '')}"></label>
            ${(() => { const a = api.pictureAccess(it.key); if (!a) return ''; return `<small class="${a.ok ? '' : 'phx-warn'}" title="The same check the phones use">👁 ${a.ok ? (a.roll.length ? 'In the Photos app of ' + esc(a.roll.join(', ')) : 'In nobody\'s Photos app yet') + (a.ai ? ' · the phone AI may use it' : '') : 'Shown nowhere right now: ' + esc(a.why)}</small>`; })()}
            <div class="phx-schema">${it.needsDesc ? '<small class="phx-warn">Needs a description before it can be named</small>' : `<code title="File name by the naming schema">${esc(it.schemaName)}</code>`}${it.named ? ' ✓' : it.needsDesc ? `<button class="menu_button phx-mini" data-mi="ainame" title="Describe it (reads the picture if Images in AI calls is on)">✨</button>` : `<button class="menu_button phx-mini" data-mi="rename" title="Save a copy under this name in the phone folders">Rename</button><button class="menu_button phx-mini" data-mi="ainame" title="Let the phone AI describe and name it">✨</button>`}</div>
            ${it.role === 'event' ? (() => { const r = (m.rules || []).find(x => x.then && x.then.action === 'photo' && x.then.photo === it.key); const nm = Object.fromEntries([...Object.values(m.cast).map(c => [c.id, c.name || c.id]), ...(m.networks || []).map(n => [n.id, n.name])]); return `<div class="phx-prule">${r ? `<small>⚡ ${esc(ruleSummary(r, nm))}</small>` : '<small class="phx-warn">No rule yet: it is never sent.</small>'}<button class="menu_button phx-mini" data-mi="photorule">${r ? 'Edit rule' : '⚡ Add rule'}</button>${r ? '<button class="menu_button phx-mini" data-mi="unrule" title="Take this photo out of its rule (the rule is turned off)">Remove from rule</button>' : ''}</div>`; })() : ''}
            ${it.eventId ? `<button type="button" class="menu_button phx-mini" data-mi="openev" data-evid="${esc(it.eventId)}">📣 Open event</button>` : ''}
            <small title="${esc(it.path || it.url)}">${esc(it.id)} · ${esc(usesText(uses, it.id))}</small>
            <small class="phx-dim phx-break">${esc(it.src === 'folder' ? it.folder + '/' + it.file : it.src === 'phonesim' ? it.folder + '/' + it.file : ({ card: 'Character card', persona: 'Persona', des: 'DES portrait', sprite: 'Sprite' })[it.src] + ': ' + (it.label || it.file))}${it.why ? ' · matched by ' + esc(it.why) : ''}${it.alt ? ' · could also be ' + esc(nameOf(it.alt)) : ''}${it.tidiedTo ? ' · copied by Tidy' : ''}</small>
            <div class="phx-row phx-rmrow">${ownerFirst ? `<label class="checkbox_label" title="Tick to give several at once"><input type="checkbox" data-pick="${esc(it.key)}" ${ui.picked && ui.picked.has(it.key) ? 'checked' : ''}> pick</label>` : ''}${(it.hidden && it.kind !== 'ignore') || it.notHere ? '<button class="menu_button phx-mini" data-mi="unhide" title="Use it on the phones again">↩ Show again</button>' : `<button class="menu_button phx-mini" data-mi="hide" title="Hidden in every chat. The file stays.">🚫 Hide</button>${it.circuit === 'chat' ? '' : '<button class="menu_button phx-mini" data-mi="nothere" title="Not offered in this chat. Other chats keep it. The file stays.">⊘ Not in this chat</button>'}`}${it.src === 'phonesim' ? '<button class="menu_button phx-mini phx-danger" data-mi="delfile" title="Delete the file from user/images">🗑 Delete file</button>' : ''}${it.manual ? '<button class="menu_button phx-mini" data-mi="reset" title="Forget your changes to this picture">↺ Reset</button>' : ''}</div>
          </div></div>`;
    };

    const found = () => {
        const pend = api.pendingCast(); const sug = lib.suggestions || [];
        if (!pend.length && !sug.length && !lib.dismissedNames().length) return '';
        return `<div class="phx-note phx-found"><b>New characters found</b>
          ${pend.map(c => `<div class="phx-row"><span>🆕 ${esc(c.name || c.id)} <small>(from the story)</small></span><button class="menu_button phx-mini" data-mc="keep" data-id="${esc(c.id)}">✓ Keep</button><button class="menu_button phx-mini" data-mc="dismiss" data-id="${esc(c.id)}">✕ Dismiss</button></div>`).join('')}
          ${sug.slice(0, 12).map(x => `<div class="phx-row"><img class="phx-sugava" src="${esc(x.url)}" alt=""><span>${esc(x.name)} <small>(${x.src === 'card' ? 'character card' : 'persona'})</small></span><button class="menu_button phx-mini" data-mc="add" data-name="${esc(x.name)}">＋ Add to cast</button><button class="menu_button phx-mini" data-mc="nosug" data-name="${esc(x.name)}" title="Remove from this list (this chat)">✕</button></div>`).join('')}
          ${pend.length > 1 || sug.length > 1 || lib.dismissedNames().length ? `<div class="phx-row">${pend.length > 1 ? '<button class="menu_button phx-mini" data-mc="keepall">✓ Keep all new</button>' : ''}${sug.length > 1 ? `<button class="menu_button phx-mini" data-mc="nosugall" title="Remove the ${Math.min(12, sug.length)} shown suggestions and show the next ones">✕ Clear these${sug.length > 12 ? ` (${sug.length - 12} more)` : ''}</button>` : ''}${lib.dismissedNames().length ? `<button class="menu_button phx-mini" data-mc="sugback">↺ Restore ${lib.dismissedNames().length} removed</button>` : ''}</div>` : ''}
          <small>Auto-accept new characters: <label class="checkbox_label"><input type="checkbox" data-mc="auto" ${s.autoAcceptCast ? 'checked' : ''}> on</label></small></div>`;
    };

    const PROFILE_KINDS = ['profile', 'wallpaper', 'overlay', 'expression'];
    const tabOf = it => PROFILE_KINDS.includes(it.kind) ? 'profile' : it.role === 'event' ? 'events' : 'saved';
    const allOf = id => lib.items.filter(it => it.owner === id && !it.dupOf && it.src !== 'sprite');
    const filtered = (list, uses) => {
        const f = ui.pf; const q = f.q.trim().toLowerCase();
        return list.filter(it => {
            if (f.show === 'hidden' ? !it.hidden : it.hidden) return false;
            if (f.show === 'unused' && (uses.get(it.id) || []).length) return false;
            if (f.kind && it.kind !== f.kind) return false;
            if (f.ev && (it.eventId || '').toLowerCase() !== f.ev.toLowerCase()) return false;
            if (q && ![it.desc, it.file, it.id, (it.situation || []).join(' '), it.eventId].join(' ').toLowerCase().includes(q)) return false;
            return true;
        });
    };
    const filterBar = (list) => {
        const f = ui.pf; const kinds = [...new Set(list.map(it => it.kind))];
        return `<div class="phx-row phx-pfilter"><input class="text_pole" data-pf="q" value="${esc(f.q)}" placeholder="🔍 Search descriptions, files, places">
          <select class="text_pole" data-pf="kind">${opt('', f.kind, 'any type')}${kinds.map(k => opt(k, f.kind, KIND_LABEL[k] || k)).join('')}</select>
          <select class="text_pole" data-pf="ev">${opt('', f.ev, 'any event')}${(m.events || []).map(e => opt(e.id, f.ev, '📣 ' + e.name)).join('')}</select>
          <select class="text_pole" data-pf="show">${opt('all', f.show, 'in use + unused')}${opt('unused', f.show, 'not used yet')}${opt('hidden', f.show, 'hidden / removed')}</select></div>`;
    };
    const dropZone = (who, role, kind, label) => `<label class="phx-drop" data-drop="${esc(who)}" data-role="${esc(role)}" data-kind="${esc(kind)}">⬇ Drop pictures here or click to add ${esc(label)}<input type="file" accept="image/*" multiple hidden data-up="${esc(who)}" data-role="${esc(role)}" data-kind="${esc(kind)}"></label>`;
    const viewPeople = uses => {
        const ids = ['shared', ...castIds()];
        const live = id => allOf(id).filter(it => !it.hidden);
        const count = id => { const l = live(id); return { saved: l.filter(it => tabOf(it) === 'saved').length, events: l.filter(it => tabOf(it) === 'events').length, profile: l.filter(it => tabOf(it) === 'profile').length }; };
        const counts = Object.fromEntries(ids.map(id => [id, count(id)]));
        const total = id => counts[id].saved + counts[id].events + counts[id].profile;
        ui.picWho = ui.picWho && ids.includes(ui.picWho) ? ui.picWho : (castIds().find(id => total(id)) || ids[0]);
        const who = ui.picWho; const tab = ui.picTab = ui.picTab || 'saved';
        const mine = allOf(who).filter(it => tabOf(it) === tab);
        const shown = filtered(mine, uses);
        const c = counts[who];
        const tabs = [['saved', `📁 Saved (${c.saved})`, 'Camera roll: shows in their Photos app and is offered to the phone AI'], ['events', `⏳ Events (${c.events})`, 'Event photos: kept back until an event or photo rule shares them'], ['profile', `🪪 Profile (${c.profile})`, 'Profile photo, wallpaper, overlays']];
        const drop = tab === 'events' ? dropZone(who, 'event', '', 'event photos for ' + nameOf(who)) : tab === 'profile' ? dropZone(who, 'saved', 'profile', 'a profile photo or wallpaper') : dropZone(who, 'saved', '', 'camera-roll pictures for ' + nameOf(who));
        const kinds = MEDIA_KINDS.map(k => k[0]).filter(k => shown.some(it => it.kind === k));
        return `${found()}
          <div class="phx-piclayout"><div class="phx-picpeople">${ids.map(id => `<button class="phx-picperson ${id === who ? 'is-on' : ''}" data-mw="${esc(id)}"><b>${esc(nameOf(id))}</b><small>${counts[id].saved} saved · ${counts[id].events} events</small></button>`).join('')}</div>
          <div class="phx-picmain">
            <div class="phx-mtabs phx-subtabs">${tabs.map(([k, l, tip]) => `<button class="menu_button phx-mini ${tab === k ? 'is-on' : ''}" data-ptab="${k}" title="${esc(tip)}">${l}</button>`).join('')}</div>
            ${drop}
            ${filterBar(mine)}
            ${tab === 'events' ? '<small>Event photos wait in the <code>_events</code> folder. Give each one a photo rule (when it is shared, by whom, where, and who never sees it). When it is shared, the sender gets a copy in their camera roll.</small>' : ''}
            ${kinds.map(k => `<h4>${esc(KIND_LABEL[k] || k)} (${shown.filter(it => it.kind === k).length})</h4><div class="phx-imggrid">${shown.filter(it => it.kind === k).map(it => card(it, uses)).join('')}</div>`).join('') || `<small>${mine.length ? 'Nothing matches these filters.' : `No pictures here for ${esc(nameOf(who))} yet. Drop some in above, or name files with their name in any user/images folder.`}</small>`}
          </div></div>`;
    };
    const viewInbox = uses => {
        const list = filtered(lib.items.filter(it => it.status === 'inbox' && !it.dupOf && it.src !== 'sprite'), uses);
        ui.picked = ui.picked || new Set();
        const n = ui.picked.size;
        return `<small>Pictures nothing matched to a character. Pick whose they are one by one, tick several and give them all at once, or let the phone AI guess from the folder and file names.</small>
          ${dropZone('', 'saved', '', 'pictures you will sort later')}
          ${filterBar(list)}
          ${list.length ? `<div class="phx-row"><button class="menu_button" data-mi="aimatch">✨ Sort the Inbox with AI</button><button class="menu_button" data-mi="inboxname" title="Describe and name the Inbox pictures (reads each picture if Images in AI calls is on); you check every name first">✨ Describe and name</button>
            <span class="phx-bulk">${n ? `${n} picked:` : 'Tick pictures, then:'} <select class="text_pole" data-bulk="owner">${['', 'shared', ...castIds()].map(o => opt(o, '', o ? nameOf(o) : 'give to…')).join('')}</select>
            <button class="menu_button phx-mini" data-mi="pickall">Pick all ${Math.min(list.length, 120)}</button>${n ? '<button class="menu_button phx-mini" data-mi="picknone">Clear</button>' : ''}</span></div>` : ''}
          <div class="phx-imggrid">${list.slice(0, 120).map(it => card(it, uses, { ownerFirst: true })).join('') || '<small>The Inbox is empty.</small>'}</div>${list.length > 120 ? `<small>…and ${list.length - 120} more.</small>` : ''}`;
    };
    const viewNeeded = () => {
        const list = api.neededPhotos();
        return `<small>Photos the phones showed that have no picture yet. Generate one from the post or chat around it, drop in a file, or point it at a picture you already have. It then shows everywhere that photo appears.</small>
          ${list.length > 1 ? `<div class="phx-row"><button class="menu_button" data-ng="*">🎨 Generate all ${list.length}</button></div>` : ''}
          ${list.map(x => {
            const pool = lib.of(x.owner, ['photo', 'selfie', 'post', 'news', 'meme']).slice(0, 80);
            return `<div class="phx-imgrow"><div class="phx-imgph">📷</div><div class="phx-imgmain"><b>${esc(x.desc)}</b><small>${esc(nameOf(x.owner))} · in ${esc(x.where.join(', '))}${x.stamp ? ' · ' + esc(x.stamp) : ''}</small><small class="phx-dim phx-break">id: ${esc(x.id)}</small></div>
              <div class="phx-col"><button class="menu_button phx-mini" data-ng="${esc(x.id)}" title="The phone AI writes a prompt from the post or chat around it, then the picture is generated">🎨 Generate</button><label class="menu_button phx-mini phx-upload">⬆ Choose file<input type="file" accept="image/*" hidden data-need="${esc(x.id)}" data-owner="${esc(x.owner)}"></label>
              ${pool.length ? `<select class="text_pole" data-needpick="${esc(x.id)}">${opt('', '', 'use a picture I have…')}${pool.map(it => opt(it.key, '', it.desc.slice(0, 50))).join('')}</select>` : ''}</div></div>`;
        }).join('') || '<small>Nothing missing. Every photo on the phones has a picture.</small>'}`;
    };
    const viewEvents = uses => {
        const evs = m.events || [];
        const fired = new Set((m.eventLog || []).map(l => l.eventId));
        return `<small>Pictures for planned events (news photos, flyers, CCTV stills). They stay hidden from the phone AI until the event fires, then show up in its news or messages. Like events themselves, they can carry subtle clues, never reveals.</small>
          ${evs.map(e => {
            const pics = lib.items.filter(it => it.eventId && it.eventId.toLowerCase() === String(e.id).toLowerCase() && !it.hidden && !it.dupOf);
            return `<div class="phx-row"><h4 style="margin:6px 0;flex:1">📣 ${esc(e.name)} <small>${fired.has(e.id) ? 'fired' : 'not fired yet'} · ${pics.length} picture${pics.length === 1 ? '' : 's'}</small></h4><button type="button" class="menu_button phx-mini" data-mi="openev" data-evid="${esc(e.id)}">Open event</button></div>
              <div class="phx-row"><label class="menu_button phx-mini phx-upload">⬆ Add picture<input type="file" accept="image/*" multiple hidden data-evup="${esc(e.id)}"></label></div>
              <div class="phx-imggrid">${pics.map(it => card(it, uses)).join('')}</div>`;
        }).join('') || '<small>No events yet. Make one in the Events tab, then attach pictures here or with the event field on any picture.</small>'}`;
    };
    const viewGenerated = () => {
        const done = Object.entries(m.images || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
        const wait = m.imageSlots || [];
        const why = { limit: 'over the limit', manual: 'waiting for you', later: 'you said later', failed: 'failed last time' };
        return `${s.images.enabled ? '' : '<div class="phx-note">Picture generation is off. Turn it on in 🎨 Picture generation settings above. You can still manage pictures made earlier.</div>'}
        <h4>Waiting to be generated (${wait.length})</h4>
        ${wait.map((x, i) => `<div class="phx-imgrow"><div class="phx-imgph">📷</div><div class="phx-imgmain"><b>${esc(x.desc)}</b><small>${esc(x.use)} · ${esc(nameOf(x.owner))}'s phone · ${esc(why[x.reason] || '')}</small>${x.near ? `<small class="phx-imgnear">${esc(x.near)}</small>` : ''}</div>
          <div class="phx-col"><button class="menu_button" data-im="gen" data-i="${i}">🎨 Generate</button><button class="menu_button" data-im="drop" data-i="${i}">Dismiss</button></div></div>`).join('') || '<small>Nothing waiting.</small>'}
        ${wait.length > 1 ? '<div class="phx-row"><button class="menu_button" data-im="genall">🎨 Generate all</button><button class="menu_button" data-im="dropall">Dismiss all</button></div>' : ''}
        <h4>Generated in this chat (${done.length})</h4>
        <div class="phx-imggrid">${done.map(([id, v]) => `<div class="phx-imgcard"><img src="${esc(imgSrc(v.url))}" alt="" loading="lazy" onerror="this.style.opacity=.2"><div><b>${esc(v.desc || id)}</b><small>${esc(v.use || '')} · ${esc(nameOf(v.owner))} · day ${esc(v.day || '?')}</small>
          <details><summary>Prompt</summary><small>${esc(v.prompt || '')}</small></details>
          <div class="phx-row"><button class="menu_button phx-mini" data-im="redo" data-id="${esc(id)}">↻ Redo</button><button class="menu_button phx-mini" data-im="del" data-id="${esc(id)}">🗑</button></div></div></div>`).join('') || '<small>No generated pictures yet.</small>'}</div>`;
    };

    const draw = () => {
        if (!lib.scannedAt && !lib.loading) { busy = 'Looking for pictures…'; api.scanMedia().then(() => { busy = ''; draw(); }); }
        const uses = api.photoUses();
        const live = lib.items.filter(it => !it.hidden && !it.dupOf && it.src !== 'sprite');
        const matched = live.filter(it => it.owner);
        const owners = new Set(matched.map(it => it.owner).filter(o => o !== 'shared'));
        const inbox = lib.inbox.length, needed = api.neededPhotos().length;
        const tidyable = lib.items.filter(it => it.src === 'folder' && it.owner && !it.hidden && !it.dupOf && !it.tidiedTo && it.kind !== 'expression').length;
        const safeDec = s0 => { try { return decodeURIComponent(String(s0)); } catch (e) { return String(s0); } };
        const copiesFromYours = Object.values(lib.store.items || {}).some(v => v && v.from && !/^\/?user\/images\/PhoneSim/i.test(safeDec(v.from)));
        const unnamed = lib.items.filter(it => !it.named && !it.hidden && !it.dupOf && (it.src === 'folder' || it.src === 'phonesim') && it.kind !== 'expression' && !/^profile__|^ui__/.test(it.file)).length;
        const v = ui.picView;
        const tabs = [['people', `👤 People`], ['inbox', `📥 Inbox (${inbox})`], ['needed', `📷 Needed (${needed})`], ['events', '📣 Event pictures'], ['generated', '🎨 Generated']];
        host.innerHTML = `
          <div class="phx-note"><b>${live.length} pictures found</b>, ${matched.length} matched to ${owners.size} characters${inbox ? `, ${inbox} in the Inbox` : ''}${needed ? `, ${needed} photos still need a picture` : ''}.
            <small>Scanned: PhoneSim folders, every folder in user/images, character cards, personas, DES portraits and sprites. Files are never moved by a scan. This chat's pictures live in <code>${esc(api.state.store.chatFolder || '(open a chat)')}</code>; <code>PhoneSim_library</code> holds only what you share with every chat. Each file is stored once.</small>${busy ? `<div><small>⏳ ${esc(busy)}</small></div>` : ''}</div>
          ${(() => { const mis = 0; return mis ? `<div class="phx-note">⏳ ${mis} picture${mis === 1 ? '' : 's'} belong${mis === 1 ? 's' : ''} to an event but sit${mis === 1 ? 's' : ''} in a camera-roll folder, so the phone AI could offer ${mis === 1 ? 'it' : 'them'} early. <button class="menu_button phx-mini" data-mi="moveev">Move to _events folders</button></div>` : ''; })()}
          <div class="phx-row">
            <button class="menu_button" data-mi="rescan">🔄 Rescan</button>
            <button class="menu_button" data-mi="create" title="Describe a picture; the phone AI writes the prompt and name, then it is generated and installed">＋ Create with AI</button>
            ${unnamed ? `<button class="menu_button" data-mi="ainameall" title="The phone AI describes each picture and renames it to the naming schema (copies; originals stay until you remove them)">✨ Name ${unnamed} with AI</button>` : ''}
            <label title="Where new camera-roll pictures (uploads, generated, created) are saved">New camera-roll pictures: <select class="text_pole" data-mi="scope">${opt('chat', s.photos.scope, 'this chat only')}${opt('story', s.photos.scope, 'the library (every chat)')}</select></label>

            <button class="menu_button" data-mi="tidy" ${tidyable ? '' : 'disabled'} title="Move matched pictures from your own folders into this chat's folder with phone names (each ends up stored once)">🧹 Move into this chat (${tidyable})</button>
            ${copiesFromYours ? `<button class="menu_button" data-mi="restoreorig" title="Older versions deleted the originals after copying. This puts any missing ones back in their own folder from the phone's copy.">♻️ Put back originals</button>` : ''}
            <button class="menu_button" data-mi="storage" title="Sizes, duplicates, old-layout folders, folders of deleted chats">🗄 Storage & clean-up</button>
            <label class="checkbox_label" title="The phone AI sees a short list of existing photos and picks one when someone shares a picture"><input type="checkbox" data-mi="offer" ${s.photos.offerToAI ? 'checked' : ''}> Offer these photos to the phone AI</label>
            <label class="checkbox_label" title="Each phone's Photos app also shows that character's own photos and selfies from your folders"><input type="checkbox" data-mi="roll" ${s.photos.rollLibrary ? 'checked' : ''}> Photos app shows saved pictures</label>
          </div>
          ${ui.picCreate ? createForm() : ''}
          ${ui.storage ? storagePanel(ui.storage, s) : ''}
          <details class="phx-guide" data-dkey="pic-guide"><summary>📛 Naming guide: name files so the phone AI finds the right one</summary>
            <p><code>TYPE__event-situation-character-short_description.ext</code>, for example <code>GIF__school-maya-happy_dance.gif</code>, <code>SOCIAL__rooftop-night-jordan-city_view.png</code>, <code>NEWS__blackout-downtown-police_cordon.jpg</code>.</p>
            <small>TYPE: SOCIAL (a photo someone sends), SELFIE, POST, MEME, GIF (reaction GIF, emoji, sticker), SCENE (a place), NEWS, PROFILE, WALLPAPER, OVERLAY. Event id and situation words (place, time, weather, mood) are optional. The character is found by name, nickname or id anywhere in the name; the words after it describe the picture. Case does not matter, and _ or - both work between words. Files can sit in any folder of user/images; put them in <code>PhoneSim_&lt;character&gt;</code> for all chats or use "This chat only" on the card.</small>
            <div class="phx-row phx-builder">
              <select class="text_pole" data-b="kind">${Object.keys(KIND_TYPE).filter(k => k !== 'expression').map(k => opt(k, ui.b.kind, KIND_TYPE[k])).join('')}</select>
              <select class="text_pole" data-b="eventId">${opt('', ui.b.eventId, 'no event')}${(m.events || []).map(e => opt(e.id, ui.b.eventId, e.name)).join('')}</select>
              <input class="text_pole" data-b="situation" value="${esc(ui.b.situation)}" placeholder="situation: school, night">
              <select class="text_pole" data-b="owner">${['shared', ...castIds()].map(o => opt(o, ui.b.owner, nameOf(o))).join('')}</select>
              <input class="text_pole" data-b="desc" value="${esc(ui.b.desc)}" placeholder="1-3 words: happy dance">
            </div>
            <div class="phx-row"><code class="phx-bout">${esc(schemaName({ kind: ui.b.kind, eventId: ui.b.eventId, situation: ui.b.situation.split(/[ ,]+/), owner: ui.b.owner, desc: ui.b.desc }))}.png</code><button class="menu_button phx-mini" data-mi="copyname">Copy</button></div>
          </details>
          <div class="phx-mtabs phx-subtabs">${tabs.map(([k, l]) => `<button class="menu_button phx-mini ${v === k ? 'is-on' : ''}" data-pv="${k}">${l}</button>`).join('')}</div>
          <div class="phx-picbody">${v === 'inbox' ? viewInbox(uses) : v === 'needed' ? viewNeeded() : v === 'events' ? viewEvents(uses) : v === 'generated' ? viewGenerated() : viewPeople(uses)}</div>`;
    };
    function storagePanel(st, s) {
        if (st.loading) return '<div class="phx-note phx-storage"><small>⏳ Measuring…</small></div>';
        if (st.error) return `<div class="phx-note phx-storage phx-warn">${esc(st.error)}</div>`;
        const r = st.report; const f = r.fmt; const p = st.plan;
        return `<div class="phx-note phx-storage"><b>🗄 Picture storage</b>
          <div class="phx-grid2"><div>📁 This chat <code>${esc(r.chatFolder || '–')}</code><br><b>${r.chat.files}</b> files · ${f(r.chat.size)}</div><div>📚 Library <code>PhoneSim_library</code><br><b>${r.library.files}</b> files · ${f(r.library.size)}</div></div>
          ${r.largest.length ? `<small>Largest: ${r.largest.map(x => `${esc(x.file)} (${f(x.size)})`).join(', ')}</small>` : ''}
          <div class="phx-row"><label class="checkbox_label" title="Resize big photos when they are uploaded, generated or moved in. GIFs and transparent pictures keep their format."><input type="checkbox" data-mi="shrink" ${s.photos.shrink !== false ? 'checked' : ''}> Shrink photos over</label><input class="text_pole" type="number" min="512" max="8192" step="256" style="flex:0 0 6.5em;width:6.5em" data-mi="shrinkmax" value="${esc(s.photos.shrinkMax || 2048)}"><small>px on the long side</small></div>
          ${r.duplicates ? `<div class="phx-row">⚠ ${r.duplicates} picture${r.duplicates === 1 ? ' is' : 's are'} stored more than once (${f(r.dupBytes)}). <button class="menu_button phx-mini" data-mi="dedupe">Merge duplicates</button></div>` : '<div><small>✓ No duplicates.</small></div>'}
          ${r.legacyFiles ? `<h4>Old layout: ${r.legacyFiles} files in ${r.legacy.length} folders</h4>
            <small>Before 4.26 each character had up to four folders. Reorganize moves this chat's files into its own folder and the files every chat used into the library, merges duplicates, updates everything that points at them, and deletes each old copy only after the new one reads back the same. Other chats' old folders are moved when you open those chats.</small>
            ${p ? `<div class="phx-plan"><b>Preview</b><ul>
                <li>${p.toChat} files → <code>${esc(p.chatFolder)}</code></li><li>${p.toLibrary} files → <code>PhoneSim_library</code></li>
                <li>${p.duplicates} duplicates merged (${f(p.saved)} freed of ${f(p.total)})</li>
                ${p.idFixes.length ? `<li>Id spellings unified: ${esc(p.idFixes.join(', '))}</li>` : ''}
                ${p.noOwner.length ? `<li>No matching character (kept under that name): ${esc(p.noOwner.join(', '))}</li>` : ''}
                ${p.refs ? `<li>${p.refs} files are referenced by this chat's phones; those references are updated</li>` : ''}
                ${p.skipped.length ? `<li>Left for later (other chats): ${p.skipped.map(x => esc(x.folder)).join(', ')}</li>` : ''}
                ${p.failed.length ? `<li class="phx-warn">${p.failed.length} files could not be read and stay where they are</li>` : ''}
              </ul>${p.moves.length ? '<button class="menu_button" data-mi="reorgapply">✓ Reorganize now</button>' : '<small>Nothing to move for this chat.</small>'}</div>`
            : '<button class="menu_button" data-mi="reorgplan">🔍 Preview Reorganize</button>'}` : '<div><small>✓ No files left in the old layout.</small></div>'}
          ${st.last && st.last.errors && st.last.errors.length ? `<details><summary class="phx-warn">${st.last.errors.length} files could not be moved</summary><small>${st.last.errors.map(esc).join('<br>')}</small></details>` : ''}
          ${(r.others || []).length ? `<h4>Other chats' folders</h4>${r.others.map(o => `<div class="phx-row"><span style="flex:1"><code>${esc(o.folder)}</code> · ${o.files} files · ${esc(o.name)}${o.exists === false ? ' · <b class="phx-warn">chat not found</b>' : o.exists === true ? ' · chat exists' : ' · <small>status unknown</small>'}</span>${o.exists === true ? '' : `<button class="menu_button phx-mini phx-danger" data-mi="delchatfolder" data-folder="${esc(o.folder)}" ${o.exists === false ? '' : 'disabled title="Could not verify whether this chat still exists"'}>🗑 Delete</button>`}</div>`).join('')}` : ''}
          <div class="phx-row"><button class="menu_button phx-mini" data-mi="split" title="For a branch: copy the shared pictures into a folder for this chat only">✂ Split this chat's pictures from its branch family</button></div>
          ${st.busy ? `<div class="phx-stbusy">⏳ ${esc(st.busy)}</div>` : ''}
        </div>`;
    }
    function createForm() {
        const c = ui.cf;
        return `<div class="phx-note phx-create"><b>＋ Create a picture with AI</b> <small>One phone AI call writes the prompt and the file name, one image call paints it. It is saved under the naming schema.</small>
          <textarea class="text_pole" rows="2" data-cf="request" placeholder="e.g. Maya doing a happy little dance in the school hallway">${esc(c.request)}</textarea>
          <div class="phx-row"><select class="text_pole" data-cf="owner">${opt('', c.owner, 'whose: let the AI decide')}${['shared', ...castIds()].map(o => opt(o, c.owner, nameOf(o))).join('')}</select>
            <select class="text_pole" data-cf="kind">${opt('', c.kind, 'type: let the AI decide')}${Object.keys(KIND_TYPE).filter(k => k !== 'expression').map(k => opt(k, c.kind, KIND_TYPE[k])).join('')}</select>
            <select class="text_pole" data-cf="eventId">${opt('', c.eventId, 'no event')}${(m.events || []).map(e => opt(e.id, c.eventId, '📣 ' + e.name)).join('')}</select>
            <select class="text_pole" data-cf="scope">${opt('chat', c.scope || s.photos.scope, 'this chat only')}${opt('story', c.scope || s.photos.scope, 'all chats')}</select></div>
          <div class="phx-row"><button class="menu_button" data-mi="createGo">🎨 Create</button>${api.estimateCall ? `<span class="phx-est">${esc(api.estimateCall('pictures', { images: 1 }).badge)}</span>` : ''}<button class="menu_button" data-mi="createX">Cancel</button></div></div>`;
    }
    const after = () => { api.rebuildEngine(); api.refreshPopout(); draw(); };

    host.addEventListener('input', ev => {
        const t = ev.target;
        if (t.dataset.b) { ui.b[t.dataset.b] = t.value; const o = host.querySelector('.phx-bout'); if (o) o.textContent = schemaName({ kind: ui.b.kind, eventId: ui.b.eventId, situation: ui.b.situation.split(/[ ,]+/), owner: ui.b.owner, desc: ui.b.desc }) + '.png'; }
        if (t.dataset.cf) ui.cf[t.dataset.cf] = t.value;
        if (t.dataset.pf === 'q') {
            ui.pf.q = t.value; clearTimeout(ui.pfT);
            ui.pfT = setTimeout(() => { const pos = t.selectionStart; draw(); const q = host.querySelector('[data-pf="q"]'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } }, 300);
        }
    });
    const dropOf = ev => ev.target.closest && ev.target.closest('.phx-drop');
    host.addEventListener('dragover', ev => { const d = dropOf(ev); if (!d) return; ev.preventDefault(); ev.stopPropagation(); d.classList.add('is-over'); });
    host.addEventListener('dragleave', ev => { const d = dropOf(ev); if (d) d.classList.remove('is-over'); });
    host.addEventListener('drop', async ev => {
        const d = dropOf(ev); if (!d) return; ev.preventDefault(); ev.stopPropagation(); d.classList.remove('is-over');
        const files = [...(ev.dataTransfer && ev.dataTransfer.files || [])].filter(f => /^image\//.test(f.type));
        if (!files.length) return toastr.info('Only picture files can be dropped here.', 'Phone Sim');
        const owner = d.dataset.drop;
        const rows = await uploadDetails(files, owner, api, m, { role: d.dataset.role || 'saved', kind: d.dataset.kind || '' }); if (!rows) return;
        busy = `Uploading ${rows.length}…`; draw();
        try { for (const r of rows) await api.uploadPicture(r.file, Object.assign({ owner }, r)); toastr.success('Saved to your phone pictures.', 'Phone Sim'); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
        busy = ''; after();
    });
    host.addEventListener('change', async ev => {
        const t = ev.target;
        const cardEl = t.closest('[data-key]');
        if (t.dataset.mwhere !== undefined && cardEl) { busy = t.value === 'library' ? 'Moving it to the library…' : 'Moving it into this chat…'; draw(); try { await api.refileMedia(cardEl.dataset.key, t.value); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } busy = ''; return after(); }
        if (t.dataset.mi === 'shrink') { s.photos.shrink = t.checked; api.saveSettings(); return; }
        if (t.dataset.mi === 'shrinkmax') { s.photos.shrinkMax = Math.max(512, Math.min(8192, Number(t.value) || 2048)); api.saveSettings(); return; }
        if (t.dataset.mf && cardEl) {
            const f = t.dataset.mf; let val = t.value;
            if (f === 'tags' || f === 'situation') val = val.split(/[,]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
            if (f === 'notBefore') val = Number(val) > 0 ? Math.round(Number(val)) : null;
            const cur = lib.byKey.get(cardEl.dataset.key);
            await lib.setOverride(cardEl.dataset.key, { [f]: val });
            if (f === 'chat' && cur && cur.src === 'phonesim') { busy = 'Moving it to the right folder…'; draw(); try { await api.refileMedia(cardEl.dataset.key); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } busy = ''; }
            if (f === 'desc' || f === 'tags') { api.rebuildEngine(); return; } // keep focus while typing through cards
            return after();
        }
        if (t.dataset.b) { ui.b[t.dataset.b] = t.value; const o = host.querySelector('.phx-bout'); if (o) o.textContent = schemaName({ kind: ui.b.kind, eventId: ui.b.eventId, situation: ui.b.situation.split(/[ ,]+/), owner: ui.b.owner, desc: ui.b.desc }) + '.png'; return; }
        if (t.dataset.cf) { ui.cf[t.dataset.cf] = t.value; return; }
        if (t.dataset.pf && t.dataset.pf !== 'q') { ui.pf[t.dataset.pf] = t.value; return draw(); }
        if (t.dataset.pick) { ui.picked = ui.picked || new Set(); t.checked ? ui.picked.add(t.dataset.pick) : ui.picked.delete(t.dataset.pick); return draw(); }
        if (t.dataset.bulk === 'owner' && t.value) {
            const keys = [...(ui.picked || [])]; if (!keys.length) { toastr.info('Tick some pictures first.', 'Phone Sim'); return draw(); }
            const id = lib.chatId || ''; await lib.loadStore(); if (!lib.storeLoaded || lib.loadedFor !== id || (lib.chatId || '') !== id) return;
            for (const k of keys) lib.store.items[k] = Object.assign(lib.store.items[k] || {}, { owner: t.value, at: Date.now() });
            await lib.saveStore(); lib.rebuild(); ui.picked.clear();
            toastr.success(`${keys.length} picture${keys.length === 1 ? '' : 's'} given to ${nameOf(t.value)}.`, 'Phone Sim'); return after();
        }
        if (t.dataset.mi === 'scope') { s.photos.scope = t.value; api.saveSettings(); return; }
        if (t.dataset.mi === 'evscope') { s.photos.eventScope = t.value; api.saveSettings(); return; }
        if (t.dataset.mi === 'offer') { s.photos.offerToAI = t.checked; api.saveSettings(); return; }
        if (t.dataset.mi === 'roll') { s.photos.rollLibrary = t.checked; api.saveSettings(); api.refreshPopout(); return; }
        if (t.dataset.mc === 'auto') { s.autoAcceptCast = t.checked; api.saveSettings(); return; }
        if (t.dataset.needpick) { const it = lib.byKey.get(t.value); if (it) { await lib.setOverride(it.key, { id: t.dataset.needpick }); toastr.success('That picture now shows wherever the photo appears.', 'Phone Sim'); after(); } return; }
        const files = t.files && [...t.files]; if (!files || !files.length) return;
        try {
            busy = `Uploading ${files.length}…`; draw();
            if ('up' in t.dataset) { busy = ''; draw(); const rows = await uploadDetails(files, t.dataset.up, api, m, { role: t.dataset.role || 'saved', kind: t.dataset.kind || '' }); if (!rows) return; busy = `Uploading ${rows.length}…`; draw(); for (const r of rows) await api.uploadPicture(r.file, Object.assign({ owner: t.dataset.up }, r)); }
            else if (t.dataset.need) { const safe = fileSafe(t.dataset.need); const url = await api.uploadPicture(files[0], { owner: t.dataset.owner || 'shared', name: `photo__${safe}` }); if (url && safe !== t.dataset.need) await lib.setOverride(url, { id: t.dataset.need }); }
            else if (t.dataset.evup) {
                for (const f of files) {
                    const base = 'news__' + String(f.name || 'picture').replace(/\.[a-z0-9]+$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
                    const url = await api.uploadPicture(f, { owner: 'shared', role: 'event', eventId: t.dataset.evup, kind: 'news', desc: base.replace(/^news__/, '').replace(/-/g, ' ') });
                    await lib.setOverride(url, { eventId: t.dataset.evup, kind: 'news', share: 'public' });
                }
            }
            toastr.success('Saved to your phone pictures.', 'Phone Sim');
        } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
        busy = ''; after();
    });
    host.addEventListener('click', async ev => {
        const t = ev.target;
        const ng = t.closest('button[data-ng]');
        if (ng) {
            ng.disabled = true; busy = 'Writing the prompt and painting…'; draw();
            try { const done = await api.generateNeeded(ng.dataset.ng === '*' ? null : [ng.dataset.ng]); if (done.length) toastr.success(`${done.length} picture${done.length === 1 ? '' : 's'} made.`, 'Phone Sim'); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
            busy = ''; return after();
        }
        const pv = t.closest('[data-pv]'); if (pv) { ui.picView = pv.dataset.pv; return draw(); }
        const mw = t.closest('[data-mw]'); if (mw) { ui.picWho = mw.dataset.mw; return draw(); }
        const pt = t.closest('[data-ptab]'); if (pt) { ui.picTab = pt.dataset.ptab; return draw(); }
        const mc = t.closest('button[data-mc]');
        if (mc) {
            const a = mc.dataset.mc;
            if (a === 'keep') api.acceptCast([mc.dataset.id]);
            if (a === 'keepall') api.acceptCast(api.pendingCast().map(c => c.id));
            if (a === 'dismiss') api.dismissCast([mc.dataset.id]);
            if (a === 'nosug') await lib.dismissSuggestions([mc.dataset.name]);
            if (a === 'nosugall') await lib.dismissSuggestions((lib.suggestions || []).slice(0, 12).map(x => x.name));
            if (a === 'sugback') await lib.dismissSuggestions([], true);
            if (a === 'add') { api.addSuggestedChar(mc.dataset.name); toastr.success(`${mc.dataset.name} added. Their picture is matched by name.`, 'Phone Sim'); }
            return draw();
        }
        const mi = t.closest('button[data-mi]');
        if (mi) {
            const a = mi.dataset.mi; const cardEl = mi.closest('[data-key]');
            if (a === 'hide' && cardEl) { await lib.setOverride(cardEl.dataset.key, { hidden: true }); return after(); }
            if (a === 'unhide' && cardEl) { const o = lib.store.items[cardEl.dataset.key] || {}; await lib.setOverride(cardEl.dataset.key, { hidden: false, notIn: (o.notIn || []).filter(k => k !== lib.chatKey), kind: o.kind === 'ignore' ? undefined : o.kind }); return after(); }
            if (a === 'nothere' && cardEl) { const o = lib.store.items[cardEl.dataset.key] || {}; await lib.setOverride(cardEl.dataset.key, { notIn: [...new Set([...(o.notIn || []), lib.chatKey])] }); toastr.info('Not offered in this chat any more. Find it again under “hidden / removed”.', 'Phone Sim'); return after(); }
            if (a === 'delfile' && cardEl) {
                const it = lib.byKey.get(cardEl.dataset.key); if (!it || it.src !== 'phonesim') return;
                const ok = await ctx().callGenericPopup(`<h3>Delete this file?</h3><p><code>${esc(it.folder + '/' + it.file)}</code></p><p>It is removed from user/images for every chat and can't be undone. Photos the phones already showed go back to a placeholder. A photo rule using it is turned off.</p>`, ctx().POPUP_TYPE.CONFIRM);
                if (!ok) return;
                busy = 'Deleting…'; draw();
                try { const r = await api.deleteMediaFile(it.key); toastr.success('File deleted.' + (r.rules ? ` ${r.rules} photo rule turned off.` : ''), 'Phone Sim'); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
                busy = ''; return after();
            }
            if (a === 'unrule' && cardEl) { for (const r of m.rules || []) if (r.then && r.then.action === 'photo' && r.then.photo === cardEl.dataset.key) { r.then.photo = ''; r.enabled = false; } M.save(); toastr.info('Removed from the rule. The rule is off until you pick another photo.', 'Phone Sim'); return after(); }
            if (a === 'pickall') { ui.picked = new Set(lib.inbox.slice(0, 120).map(it => it.key)); return draw(); }
            if (a === 'picknone') { ui.picked = new Set(); return draw(); }
            if (a === 'inboxname') {
                const keys = (ui.picked && ui.picked.size ? [...ui.picked] : lib.inbox.map(it => it.key)).slice(0, 60);
                if (api.S().vision.enabled) {
                    const n = Math.min(20, keys.filter(k => lib.byKey.get(k)).length);
                    if (n > 1) {
                        const est = api.estimateCall('vision', { count: n });
                        const ok = await ctx().callGenericPopup(`<p>Read and name <b>${n}</b> pictures with your vision model? This sends <b>${n}</b> separate vision calls (capped at 20 per batch).</p><p><span class="phx-est">${esc(est.badge)}</span></p>`, ctx().POPUP_TYPE.CONFIRM, '', { okButton: `Run ${n} calls`, cancelButton: 'Cancel' });
                        if (!ok) return;
                    }
                }
                busy = api.S().vision.enabled ? 'Looking at the pictures…' : 'Reading file names…'; draw(); let rows = [];
                try { rows = await api.aiNameMedia(keys); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
                busy = ''; draw(); if (rows.length) await reviewNames(rows, api, lib, m); else toastr.info('Nothing to name.', 'Phone Sim'); return after();
            }
            if (a === 'reset' && cardEl) { const id = lib.chatId || ''; await lib.loadStore(); if (!lib.storeLoaded || lib.loadedFor !== id || (lib.chatId || '') !== id) return; delete lib.store.items[cardEl.dataset.key]; await lib.saveStore(); lib.rebuild(); return after(); }
            if (a === 'rename' && cardEl) { busy = 'Renaming…'; draw(); try { await api.applySchemaNames([cardEl.dataset.key]); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } busy = ''; return after(); }
            if (a === 'ainame' && cardEl) { busy = api.S().vision.enabled ? 'Looking at the picture…' : 'Reading the file name…'; draw(); let rows = []; try { rows = await api.aiNameMedia([cardEl.dataset.key]); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } busy = ''; draw(); if (rows.length) await reviewNames(rows, api, lib, m); return after(); }
            if (a === 'ainameall') {
                if (api.S().vision.enabled) {
                    const n = Math.min(20, (lib.items || []).filter(it => !it.named && !it.hidden && !it.dupOf && (it.src === 'folder' || it.src === 'phonesim') && !['expression', 'profile', 'wallpaper'].includes(it.kind) && !/^profile__|^ui__/.test(it.file)).length);
                    if (n > 1) {
                        const est = api.estimateCall('vision', { count: n });
                        const ok = await ctx().callGenericPopup(`<p>Read and name <b>${n}</b> pictures with your vision model? This sends <b>${n}</b> separate vision calls (capped at 20 per batch).</p><p><span class="phx-est">${esc(est.badge)}</span></p>`, ctx().POPUP_TYPE.CONFIRM, '', { okButton: `Run ${n} calls`, cancelButton: 'Cancel' });
                        if (!ok) return;
                    }
                }
                busy = api.S().vision.enabled ? 'Looking at the pictures…' : 'Reading file names…'; draw(); let rows = [];
                try { rows = await api.aiNameMedia(); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
                busy = ''; draw(); if (rows.length) await reviewNames(rows, api, lib, m); return after();
            }
            if (a === 'openev' && mi.dataset.evid) {
                if (ui && typeof ui.openTab === 'function') ui.openTab('events', mi.dataset.evid);
                else if (typeof api.openManager === 'function') api.openManager(null, { tab: 'events', event: mi.dataset.evid });
                return;
            }
            if (a === 'photorule' && cardEl) {
                const it = lib.byKey.get(cardEl.dataset.key); if (!it) return;
                m.rules = m.rules || []; let r = m.rules.find(x => x.then && x.then.action === 'photo' && x.then.photo === it.key);
                if (!r) { r = newRule({ name: 'Share: ' + String(it.desc).replace(/^[^:]*:\s*/, '').slice(0, 40), when: { event: it.eventId || '', chance: 100 }, often: { mode: 'once', n: 1 }, then: { action: 'photo', photo: it.key, photoLabel: String(it.desc).replace(/^[^:]*:\s*/, ''), who: 'owner', where: 'dm' } }); m.rules.push(r); api.state.memory.save(); }
                ui.openRule = r.id; ui.focusEvent = 'rule:' + r.id;
                if (ui && typeof ui.openTab === 'function') ui.openTab('events', 'rule:' + r.id);
                else if (typeof api.openManager === 'function') api.openManager(null, { tab: 'events', event: 'rule:' + r.id });
                return;
            }
            if (a === 'moveev') { busy = 'Moving event pictures…'; draw(); try { const r = await api.moveEventPictures(); toastr.success(`${r.moved} moved${r.left ? `; ${r.left} need a description first` : ''}.`, 'Phone Sim'); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } busy = ''; return after(); }
            if (a === 'create') { ui.picCreate = true; return draw(); }
            if (a === 'createX') { ui.picCreate = false; return draw(); }
            if (a === 'createGo') {
                busy = 'Writing the prompt and painting…'; draw();
                try { const key = await api.createMedia(ui.cf); if (key) { toastr.success('Picture created and added to the library.', 'Phone Sim'); ui.picCreate = false; ui.cf.request = ''; const it = lib.byKey.get(key); if (it && it.owner) { ui.picView = 'people'; ui.picWho = it.owner; } } } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
                busy = ''; return after();
            }
            if (a === 'copyname') { const o = host.querySelector('.phx-bout'); try { await navigator.clipboard.writeText(o.textContent); toastr.info('Copied.', 'Phone Sim'); } catch (e) { /* ignore */ } return; }
            if (a === 'rescan') { busy = 'Looking for pictures…'; draw(); await api.state.store.refresh(); await api.scanMedia(); busy = ''; return after(); }
            if (a === 'aimatch') {
                mi.disabled = true; busy = 'Asking the phone AI to sort the Inbox…'; draw();
                try { const n = await api.aiMatchInbox(); toastr.success(`${n} pictures sorted. Check them in their character's page.`, 'Phone Sim'); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
                busy = ''; return after();
            }
            if (a === 'tidy') {
                const list = await api.tidyMedia({ dry: true });
                const ok = await ctx().callGenericPopup(`<h3>🧹 Copy ${list.length} pictures into this chat?</h3><p>Each matched picture is copied into <code>user/images/${esc(api.state.store.chatFolder)}/</code> with a phone name. <b>The originals stay where they are</b>: Phone Sim never deletes or moves files outside its own PhoneSim folders, so other extensions (DES, sprites, galleries) keep working. Pictures already saved there are reused. Your descriptions, tags and share settings carry over.</p>`, ctx().POPUP_TYPE.CONFIRM);
                if (!ok) return;
                busy = `Copying ${list.length} pictures…`; draw();
                const n = await api.tidyMedia(); busy = ''; toastr.success(`${n} pictures copied into this chat. Your originals were left in place.`, 'Phone Sim'); return after();
            }
            if (a === 'storage') { ui.storage = ui.storage ? null : { loading: true }; draw(); if (ui.storage) { try { ui.storage = { report: await api.storageReport() }; } catch (e) { ui.storage = { error: String(e.message || e) }; } draw(); } return; }
            if (a === 'reorgplan') { ui.storage.busy = 'Checking every old file (fingerprints)…'; draw(); try { ui.storage.plan = await api.reorganizePlan(); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } ui.storage.busy = ''; return draw(); }
            if (a === 'reorgapply' && ui.storage.plan) {
                ui.storage.busy = 'Reorganizing…'; draw();
                try { const r = await api.reorganizeApply(ui.storage.plan, (i, n) => { const el = host.querySelector('.phx-stbusy'); if (el) el.textContent = `⏳ Reorganizing ${i} of ${n}…`; }); toastr.success(`${r.moved} moved, ${r.merged} duplicates merged, ${ui.storage.report.fmt(r.freed)} freed.${r.errors.length ? ` ${r.errors.length} could not be moved (see the list).` : ''}`, 'Phone Sim'); ui.storage = { report: await api.storageReport(), last: r }; } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); ui.storage.busy = ''; }
                return after();
            }
            if (a === 'dedupe') { ui.storage.busy = 'Merging duplicates…'; draw(); try { const r = await api.mergeDuplicates(); toastr.success(`${r.merged} duplicates merged, ${ui.storage.report.fmt(r.freed)} freed.`, 'Phone Sim'); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } ui.storage = { report: await api.storageReport() }; return after(); }
            if (a === 'delchatfolder') {
                const f = mi.dataset.folder; const row = (ui.storage.report.others || []).find(x => x.folder === f); if (!row) return;
                const ok = await ctx().callGenericPopup(`<h3>Delete ${row.files} pictures of “${esc(row.name)}”?</h3><p>This removes <code>${esc(f)}</code> and its picture index. ${row.exists === false ? 'That chat was not found in SillyTavern.' : 'Make sure that chat is really gone: its phones lose these pictures.'} It can't be undone.</p>`, ctx().POPUP_TYPE.CONFIRM);
                if (!ok) return; const n = await api.deleteChatFolder(f); toastr.success(`${n} files deleted.`, 'Phone Sim'); ui.storage = { report: await api.storageReport() }; return draw();
            }
            if (a === 'split') {
                const ok = await ctx().callGenericPopup(`<h3>Give this chat its own copy of its pictures?</h3><p>Branches share the folder of the chat they came from, so nothing is stored twice. Splitting copies the ${ui.storage.report.chat.files} pictures (${ui.storage.report.fmt(ui.storage.report.chat.size)}) into a new folder for this chat only, so the two timelines are fully separate. It uses that much more disk.</p>`, ctx().POPUP_TYPE.CONFIRM);
                if (!ok) return; ui.storage.busy = 'Copying…'; draw(); try { const n = await api.splitPictures(); toastr.success(`${n} pictures copied; this chat now has its own folder.`, 'Phone Sim'); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); } ui.storage = { report: await api.storageReport() }; return after();
            }
            if (a === 'restoreorig') {
                busy = 'Checking which originals are missing…'; draw();
                const list = await api.restoreOriginals({ dry: true }); busy = '';
                if (!list.length) { toastr.info('All originals are still in their folders. Nothing to put back.', 'Phone Sim'); return draw(); }
                const folders = [...new Set(list.map(x => x.folder))];
                const ok = await ctx().callGenericPopup(`<h3>♻️ Put back ${list.length} originals?</h3><p>These files were deleted from your own folders by an older version after they were copied. Each one is written back under its old name, from the phone's copy, into: ${folders.map(f => '<code>' + esc(f) + '</code>').join(', ')}. Existing files are not touched.</p>`, ctx().POPUP_TYPE.CONFIRM);
                if (!ok) return draw();
                busy = `Putting back ${list.length} files…`; draw();
                try { const r = await api.restoreOriginals(); toastr.success(`${r.restored} originals put back.${r.errors.length ? ' ' + r.errors.length + ' failed (see console).' : ''}`, 'Phone Sim'); if (r.errors.length) console.warn('[Phone Sim] restore', r.errors); } catch (e) { toastr.error(String(e.message || e), 'Phone Sim'); }
                busy = ''; return after();
            }
        }
        const b = t.closest('[data-im]'); if (!b) return; ev.preventDefault();
        const a = b.dataset.im; const i = Number(b.dataset.i);
        if (a === 'drop') { m.imageSlots.splice(i, 1); M.save(); return draw(); }
        if (a === 'dropall') { m.imageSlots = []; M.save(); return draw(); }
        if (a === 'gen' || a === 'genall') {
            const list = a === 'gen' ? [m.imageSlots[i]] : [...m.imageSlots];
            b.disabled = true; await api.generateImages(list.filter(Boolean), { ask: s.images.approval === 'ask' }); return draw();
        }
        if (a === 'redo') { b.disabled = true; await api.redoImage(b.dataset.id); return draw(); }
        if (a === 'del') {
            const ok = await ctx().callGenericPopup('Remove this picture from the phones? (The file stays in your images folder; the photo goes back to its plain placeholder.)', ctx().POPUP_TYPE.CONFIRM);
            if (ok) { api.removeImage(b.dataset.id); draw(); }
        }
    });
    draw();
}

/** Review list for ✨ Name with AI: nothing is renamed until you apply. Rows without a description are unticked. */
async function reviewNames(rows, api, lib, m) {
    const names = id => id === 'shared' ? 'Anyone (shared)' : id ? api.E().charById(id).name : '— whose? —';
    const owners = ['', 'shared', ...Object.keys((m && m.cast) || {})];
    const evs = (m && m.events) || [];
    const o = (v, cur, l) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
    const box = document.createElement('div'); box.className = 'phx-namerev';
    const vision = api.S().vision.enabled;
    box.innerHTML = `<h3>✨ Check the new names</h3><small>${vision ? 'Each picture was looked at by the picture reader.' : 'Names come only from words already in the file names. Pictures with nothing to go on need a few words from you (or turn on “Images in AI calls” in settings).'} Nothing changes until you press Apply. Copies go to the PhoneSim folders; originals stay.</small>
      ${rows.map((r, i) => `<div class="phx-nrow" data-n="${i}"><input type="checkbox" data-nk ${r.desc ? 'checked' : ''}><img src="${esc(r.url)}" alt="">
        <div class="phx-ncol"><small class="phx-dim phx-break">${esc(r.folder ? r.folder + '/' : '')}${esc(r.file)}${r.error ? ' · ⚠ ' + esc(r.error) : ''}</small>
          <div class="phx-row"><input class="text_pole" data-nf="desc" value="${esc(r.desc)}" placeholder="what it shows (2-4 words)">
            <select class="text_pole" data-nf="owner">${owners.map(x => o(x, r.owner, names(x))).join('')}</select>
            <select class="text_pole" data-nf="kind">${MEDIA_KINDS.map(([k, l]) => o(k, r.kind, l)).join('')}</select></div>
          <div class="phx-row"><input class="text_pole" data-nf="situation" value="${esc((r.situation || []).join(', '))}" placeholder="when / where">
            <select class="text_pole" data-nf="eventId">${o('', r.eventId, 'no event')}${evs.map(e => o(e.id, r.eventId, '📣 ' + e.name)).join('')}</select>
            <select class="text_pole" data-nf="role">${o('saved', r.role, '📁 Camera roll')}${o('event', r.role, '⏳ Event photo')}</select></div>
          <code data-nn>${esc(r.newName || '(needs a description)')}</code></div></div>`).join('')}`;
    const read = el => { const v = k => el.querySelector(`[data-nf="${k}"]`).value; return { desc: v('desc').trim(), owner: v('owner'), kind: v('kind'), situation: v('situation').split(',').map(x => x.trim()).filter(Boolean).slice(0, 3), eventId: v('eventId'), role: v('role') }; };
    box.addEventListener('input', e => { const el = e.target.closest('[data-n]'); if (!el) return; const r = read(el); const nn = el.querySelector('[data-nn]'); nn.textContent = r.desc ? schemaName({ kind: r.kind, eventId: r.eventId, situation: r.situation, owner: r.owner, desc: r.desc.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) }) : '(needs a description)'; if (e.target.dataset.nf === 'desc') el.querySelector('[data-nk]').checked = !!r.desc; });
    box.addEventListener('change', e => { if (e.target.tagName === 'SELECT') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
    const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Apply ticked', cancelButton: 'Cancel', wide: true, large: true, allowVerticalScrolling: true });
    if (!ok) return 0;
    const keep = [...box.querySelectorAll('[data-n]')].filter(el => el.querySelector('[data-nk]').checked).map(el => Object.assign({}, rows[Number(el.dataset.n)], read(el))).filter(r => r.desc);
    if (!keep.length) return 0;
    const n = await api.applyNameProposals(keep);
    toastr.success(`${n} picture${n === 1 ? '' : 's'} named and filed.`, 'Phone Sim');
    return n;
}

/** Ask what each uploaded picture shows (and whether it is a camera-roll or an event photo) so it gets a real name. */
async function uploadDetails(files, owner, api, m, { role = 'saved', kind = '' } = {}) {
    const evs = (m && m.events) || []; const o = (v, cur, l) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
    const ownWords = new Set(owner && owner !== 'shared' ? [owner, ...String((api.E().charById(owner) || {}).name || '').toLowerCase().split(/[^a-z]+/)] : []);
    const guess = f => String(f.name || '').replace(/\.[a-z0-9]+$/i, '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !ownWords.has(w) && !/^(img|image|photo|pic|dsc|screenshot|copy|final|edit)$/.test(w)).slice(0, 4).join(' ');
    const box = document.createElement('div'); box.className = 'phx-namerev';
    const previews = files.map(f => URL.createObjectURL(f));
    box.innerHTML = `<h3>⬆ Add ${files.length} picture${files.length === 1 ? '' : 's'} ${owner === '' ? 'to the Inbox' : 'for ' + esc(owner === 'shared' ? 'anyone' : api.E().charById(owner).name)}</h3><small>${owner === '' ? 'They go to the PhoneSim_inbox folder until you pick whose they are. ' : ''}A few words on what each shows gives it a name the phone AI understands. Leave blank to describe later.</small>
      ${files.map((f, i) => `<div class="phx-nrow" data-n="${i}"><img src="${esc(previews[i])}" alt=""><div class="phx-ncol"><small class="phx-dim phx-break">${esc(f.name)}</small>
        <div class="phx-row"><input class="text_pole" data-nf="desc" value="${esc(guess(f))}" placeholder="what it shows (2-4 words)"><select class="text_pole" data-nf="kind">${MEDIA_KINDS.filter(([k]) => k !== 'ignore').map(([k, l]) => o(k, kind || (owner === 'shared' ? 'meme' : 'photo'), l)).join('')}</select></div>
        <div class="phx-row"><input class="text_pole" data-nf="situation" placeholder="when / where (optional)"><select class="text_pole" data-nf="role">${o('saved', role, '📁 Camera roll')}${o('event', role, '⏳ Event photo')}</select><select class="text_pole" data-nf="eventId">${o('', '', 'no event')}${evs.map(e => o(e.id, '', '📣 ' + e.name)).join('')}</select></div></div></div>`).join('')}`;
    const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Upload', cancelButton: 'Cancel', wide: true, allowVerticalScrolling: true });
    previews.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } });
    if (!ok) return null;
    return [...box.querySelectorAll('[data-n]')].map(el => { const v = k => el.querySelector(`[data-nf="${k}"]`).value; return { file: files[Number(el.dataset.n)], desc: v('desc').trim(), kind: v('kind'), role: v('role'), eventId: v('eventId'), situation: v('situation').split(',').map(x => x.trim()).filter(Boolean).slice(0, 3) }; });
}
