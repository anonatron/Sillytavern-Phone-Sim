// App kits: ready-made multi-screen apps whose data lives in the app's profile (shared by every phone in
// the chat) and whose actions come back to the extension: gated forum posts, game scores, shop orders.
// Each kit returns { html, css, js } for the sandboxed app frame; the frame reads PHX.data and calls PHX.send().

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const BAD_KEYS = new Set([
    '__proto__', 'constructor', 'prototype', 'toString', 'valueOf',
    'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
    '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const safeCopy = src => {
    const out = {};
    if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
    for (const [k, v] of Object.entries(src)) {
        if (!BAD_KEYS.has(k) && !(k in Object.prototype)) out[k] = v;
    }
    return out;
};
const safeJson = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
function kitHash(str) {
    const s = String(str || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
}

export const FORUM_PRESETS = Object.freeze(['club', 'guild', 'darknet', 'custom']);
export const GAME_VARIANTS = Object.freeze(['tap', 'cipher', 'dice']);
export const WIKI_PRESETS = Object.freeze(['codex', 'transit', 'directory', 'menu']);
export const TRACKER_PRESETS = Object.freeze(['vitals', 'arcane', 'cyberware', 'casefile']);
export const BOOKINGS_PRESETS = Object.freeze(['venue', 'transit', 'clinic', 'guild']);
export const BOOKING_STATUSES = Object.freeze(['pending', 'booked', 'cancelled']);
export const ORDER_STATUSES = Object.freeze(['placed', 'preparing', 'on the way', 'delivered', 'cancelled']);
const ORDER_STEPS = Object.freeze(['placed', 'preparing', 'on the way', 'delivered']);
/** True when transitioning a shop order from `fromStatus` to `toStatus` moves forward from a non-terminal state (or cancels it). */
export function canTransitionOrderStatus(fromStatus, toStatus) {
    const cur = String(fromStatus || 'placed').trim().toLowerCase();
    const next = String(toStatus || '').trim().toLowerCase();
    const curIdx = ORDER_STEPS.indexOf(cur);
    if (curIdx < 0 || curIdx >= ORDER_STEPS.length - 1) return false;
    if (next === 'cancelled') return true;
    const nextIdx = ORDER_STEPS.indexOf(next);
    return nextIdx > curIdx;
}

export const KITS = [
    ['forum', '🗨️ Private board', 'Niche or gated boards (guild, club, darknet) with optional passphrase gate, tags, pinned threads, and anonymous handles.'],
    ['game', '🎮 Playable arcade', 'Three zero-token mini-games (Tap Rush, Cipher, and Dice Duel) with persisted high-score tables per character.'],
    ['shop', '🛍️ Shop / delivery', 'A catalog with category chips, item photos, cart, order-status tracking, inventory delivery, and optional Wallet link.'],
    ['wiki', '📖 Wiki / directory', 'Searchable, category-filtered in-world codex, transit schedule, campus directory, or restaurant menu with bookmarks.'],
    ['tracker', '📊 Tracker / vitals', 'Clamped health, mana, cyberware, sanity, or case-file meters with status badges, logs, and optional flag sync.'],
    ['bookings', '📅 Bookings / reservations', 'Appointments, transit tickets, or venue reservations with slots, party size, and Calendar sync via PHX.schedule.'],
];
export const KIT_LEVERS = {
    forum: { postsPerFill: 6, activeIds: '', tone: 'casual, in-jokes, a few lurkers', preset: 'club', allowAnon: true, gateLabel: '', passphrase: '' },
    game: { title: 'Tap Rush', seconds: 15, npcScores: true, difficulty: 'normal', variant: 'tap' },
    shop: { currency: '$', priceLevel: 'normal', delivery: '30–45 min', itemsPerFill: 8 },
    wiki: { preset: 'codex', allowNotes: true, itemsPerFill: 8, tone: 'concise, in-world reference' },
    tracker: { preset: 'vitals', allowEdit: true, syncFlags: true, sharedMeters: false, step: 5, itemsPerFill: 5 },
    bookings: { preset: 'venue', currency: '$', maxParty: 8, defaultTime: '18:00', itemsPerFill: 6 },
};
export function kitDefaults(kind) {
    if (kind === 'forum') return { boards: [{ id: 'general', name: 'General', about: 'Members-only lounge', tags: [], gated: false, threads: [] }] };
    if (kind === 'game') return { scores: [] };
    if (kind === 'shop') return { catalog: [], orders: [] };
    if (kind === 'wiki') return { entries: [], categories: [] };
    if (kind === 'tracker') return { meters: [], logs: [] };
    if (kind === 'bookings') return { services: [], bookings: [] };
    return {};
}

const BASE_CSS = `*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--phx-bg,#10131a);color:var(--phx-ink,#eef2f7);font-family:var(--phx-font-body,system-ui,sans-serif);font-size:14px;line-height:1.4}
.top{padding:14px 12px 8px;background:linear-gradient(135deg,color-mix(in srgb,var(--accent,var(--phx-accent,#2563eb)) 18%,var(--phx-surface,#181d27)),var(--phx-surface,#181d27));color:var(--phx-ink,#eef2f7);border-bottom:1px solid var(--phx-border,rgba(148,163,184,.22));position:sticky;top:0;z-index:2}.top h1{margin:0;font-size:18px;font-family:var(--phx-font-heading,inherit)}.top small{color:inherit;opacity:.82}
.top-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.row{display:flex;gap:10px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--phx-border,rgba(148,163,184,.18));cursor:pointer}.row:hover{background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 6%,transparent))}.row b{display:block}.row small{color:var(--phx-muted,inherit)}
.row.is-static{cursor:default}.row.is-static:hover{background:transparent}
.row.is-pinned{background:color-mix(in srgb,var(--accent,var(--phx-accent,#2563eb)) 8%,var(--phx-surface,transparent))}
.grow{flex:1;min-width:0}.pill{display:inline-block;font-size:11px;padding:2px 8px;border-radius:99px;background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 10%,transparent));color:var(--phx-ink,#eef2f7);border:1px solid var(--phx-border,rgba(148,163,184,.22));white-space:nowrap}
.pill.is-ok{border-color:var(--phx-ok,#22c55e)}.pill.is-warn{border-color:var(--phx-warn,#f59e0b)}.pill.is-bad{border-color:var(--phx-danger,#ef4444)}
.btn{border:1px solid transparent;border-radius:var(--phx-radius,99px);padding:8px 14px;background:var(--accent,var(--phx-accent,#2563eb));color:var(--phx-accent-ink,#fff);font:inherit;font-weight:600;cursor:pointer}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn.sm{padding:4px 10px;font-size:12px}
.btn.ghost{background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 10%,transparent));color:var(--phx-ink,#eef2f7);border:1px solid var(--phx-border,color-mix(in srgb,var(--phx-ink,#eef2f7) 24%,transparent))}
.back{cursor:pointer;opacity:.88;margin-right:6px;font-weight:700;background:none;border:0;color:inherit;font-size:18px;padding:0 4px}
.post{padding:10px 12px;border-bottom:1px solid var(--phx-border,rgba(148,163,184,.16))}.post .who{font-weight:600}.post .t{color:var(--phx-muted,inherit);font-size:11px;margin-left:6px}.post .body{margin-top:4px;white-space:pre-wrap;word-break:break-word}
textarea,input,select{width:100%;background:var(--phx-surface2,rgba(128,128,128,.12));color:var(--phx-ink,inherit);border:1px solid var(--phx-border,rgba(148,163,184,.25));border-radius:var(--phx-radius-sm,10px);padding:8px;font:inherit}
.pad{padding:10px 12px}.stack{display:flex;flex-direction:column;gap:8px}.inline{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.tabs,.chips{display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid var(--phx-border,rgba(148,163,184,.16));overflow-x:auto;flex-wrap:wrap}
.chips{border-bottom:0;padding-top:0}
.tab,.chip{padding:5px 12px;border-radius:99px;background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 10%,transparent));color:var(--phx-ink,#eef2f7);border:1px solid var(--phx-border,rgba(148,163,184,.2));cursor:pointer;font:inherit;font-size:12px}
.tab.on,.chip.on{background:var(--accent,var(--phx-accent,#2563eb));color:var(--phx-accent-ink,#fff);border-color:transparent}
.card{margin:10px 12px;padding:12px;border-radius:var(--phx-radius,12px);background:var(--phx-surface,rgba(128,128,128,.08));border:1px solid var(--phx-border,rgba(148,163,184,.22))}
.thumb{width:46px;height:46px;border-radius:var(--phx-radius-sm,10px);background:var(--phx-surface2,rgba(128,128,128,.14));border:1px solid var(--phx-border,rgba(148,163,184,.18));display:flex;align-items:center;justify-content:center;font-size:24px;overflow:hidden;flex-shrink:0}
.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-top:8px}
.step{font-size:10px;text-align:center;padding:3px 2px;border-radius:6px;background:var(--phx-surface2,rgba(128,128,128,.12));color:var(--phx-muted,inherit);border:1px solid var(--phx-border,rgba(148,163,184,.18))}
.step.on{background:color-mix(in srgb,var(--accent,var(--phx-accent,#2563eb)) 22%,var(--phx-surface,#181d27));color:var(--phx-ink,#eef2f7);border-color:var(--accent,var(--phx-accent,#2563eb));font-weight:600}
.mono{font-family:var(--phx-font-mono,ui-monospace,monospace);letter-spacing:.12em}
.dice{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:var(--phx-radius-sm,10px);background:var(--phx-surface2,rgba(128,128,128,.16));color:var(--phx-ink,#eef2f7);border:2px solid var(--phx-border,rgba(148,163,184,.3));font-size:22px;font-weight:700;cursor:pointer}
.dice.held{border-color:var(--accent,var(--phx-accent,#2563eb));background:color-mix(in srgb,var(--accent,var(--phx-accent,#2563eb)) 20%,var(--phx-surface,#181d27))}
.meter-bar{height:10px;border-radius:99px;background:var(--phx-surface2,rgba(128,128,128,.2));border:1px solid var(--phx-border,rgba(148,163,184,.2));overflow:hidden;margin:6px 0}
.meter-fill{height:100%;border-radius:99px;background:var(--accent,var(--phx-accent,#2563eb));transition:width .15s ease}
.msg{font-size:12px;color:var(--phx-muted,inherit);margin-top:4px}.msg.err{color:var(--phx-danger,#ef4444)}
.empty{padding:24px;text-align:center;color:var(--phx-muted,inherit)}`;

const COMMON_JS = `const hasOwn=(o,k)=>!!o&&typeof o==='object'&&Object.prototype.hasOwnProperty.call(o,k);const safeCopy=o=>{const r={};if(!o||typeof o!=='object'||Array.isArray(o))return r;for(const k of Object.keys(o)){if(k!=='__proto__'&&k!=='constructor'&&k!=='prototype'&&!(k in Object.prototype))r[k]=o[k]}return r};const D=(PHX.data&&typeof PHX.data==='object')?PHX.data:{};const ST=safeCopy(PHX.state);const saveSt=()=>{if(typeof PHX.save==='function'){try{PHX.save(ST)}catch(e){}}};const N=id=>(PHX.names&&hasOwn(PHX.names,id)&&PHX.names[id])||id;const $=s=>document.querySelector(s);const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const fnv=s=>{let h=0x811c9dc5;const x=String(s||'');for(let i=0;i<x.length;i++){h^=x.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return('00000000'+h.toString(16)).slice(-8)};const app=document.getElementById('app');`;

function forum(levers) {
    const preset = FORUM_PRESETS.includes(String(levers.preset || '').toLowerCase()) ? String(levers.preset).toLowerCase() : 'club';
    const allowAnon = levers.allowAnon !== false;
    const gateLabel = String(levers.gateLabel || '').slice(0, 60);
    const rawPass = typeof levers.passphrase === 'string' ? levers.passphrase.trim() : '';
    const rawHash = typeof levers.passHash === 'string' ? levers.passHash.trim().toLowerCase() : '';
    const appPassHash = rawPass ? kitHash(rawPass.toLowerCase()) : (/^[0-9a-f]{8}$/.test(rawHash) ? rawHash : '');
    const appGated = levers.gated === true || !!rawHash || (typeof levers.passphrase === 'number' && Number.isFinite(levers.passphrase));
    const presetMeta = {
        guild: { badge: '🛡️ Guild Hall', gate: 'Guild seal required' },
        club: { badge: '🔑 Private Club', gate: 'Members-only board' },
        darknet: { badge: '🕶️ Hidden Relay', gate: 'Passphrase required' },
        custom: { badge: '🔒 Private Board', gate: 'Restricted board' },
    }[preset];
    const js = `${COMMON_JS}
const PRESET=${safeJson(preset)},PMETA=${safeJson(presetMeta)},ALLOW_ANON=${allowAnon ? 'true' : 'false'},GATE_LABEL=${safeJson(gateLabel)},APP_PASS_HASH=${safeJson(appPassHash)},APP_GATED=${appGated ? 'true' : 'false'};
delete ST.anonHandle;
let view={b:null,t:null},tagFilter='',gateErr='',anon=${preset === 'darknet' ? 'true' : 'false'},anonName='';
const unlocked=new Set(Array.isArray(ST.unlockedBoards)?ST.unlockedBoards.map(String):[]);
D.boards=Array.isArray(D.boards)?D.boards.filter(b=>b&&typeof b==='object'):[];
const HASH_RE=/^[0-9a-f]{8}$/;
const hasValidAppHash=()=>HASH_RE.test(APP_PASS_HASH);
const appUnlockKey=()=>'app:'+APP_PASS_HASH;
const boardHash=b=>{if(!b||typeof b!=='object')return '';if(typeof b.passHash==='string'&&b.passHash.trim()){const h=b.passHash.trim().toLowerCase();return HASH_RE.test(h)?h:''}if(typeof b.passphrase==='string'&&b.passphrase.trim())return fnv(b.passphrase.trim().toLowerCase());return ''};
const boardHasRawHash=b=>!!(b&&typeof b==='object'&&typeof b.passHash==='string'&&b.passHash.trim());
const boardUnlockKey=(b,i)=>{const bh=boardHash(b);const id=b&&b.id!=null&&String(b.id)!==''?String(b.id):String(i);return 'b:'+id+':'+bh};
const isAppLocked=()=>{if(APP_PASS_HASH){if(!hasValidAppHash())return true;return !unlocked.has(appUnlockKey())}return APP_GATED};
const isBoardLocked=(b,i)=>{if(!b||typeof b!=='object')return false;const bh=boardHash(b);if(!bh)return !!(b.gated||boardHasRawHash(b));return !unlocked.has(boardUnlockKey(b,i))};
const whoOf=p=>(!p||typeof p!=='object')?'':(p.anon?String(p.by||'anon'):N(p.by));
const tagList=t=>Array.isArray(t&&t.tags)?t.tags.map(x=>String(x||'').trim()).filter(Boolean).slice(0,5):[];
function gateCard(title,hint,key){
 return '<div class="card stack"><b>🔒 '+esc(title)+'</b><small>'+esc(hint||GATE_LABEL||PMETA.gate)+'</small><input id="gp" type="password" placeholder="Enter passphrase" autocomplete="off"><div class="inline"><button class="btn" data-unlock="'+esc(key)+'">Unlock</button>'+(key!=='__app__'?'<button class="btn ghost" data-back>Back</button>':'')+'</div>'+(gateErr?'<div class="msg err">'+esc(gateErr)+'</div>':'')+'</div>';
}
function anonControls(){
 if(!ALLOW_ANON)return '';
 return '<div class="inline"><label style="display:inline-flex;align-items:center;gap:6px;font-size:12px"><input type="checkbox" id="an-on" style="width:auto"'+(anon?' checked':'')+'> Post anonymously</label><input id="an-h" style="max-width:160px" placeholder="Handle (e.g. ghost)" value="'+esc(anonName)+'" maxlength="40"></div>';
}
function readAnon(){
 if(!ALLOW_ANON)return '';
 const cb=$('#an-on'),inp=$('#an-h');
 anon=!!(cb&&cb.checked);
 anonName=inp?inp.value.trim().slice(0,40):anonName;
 return anon?(anonName||'anon'):'';
}
function syncReplyPh(){
 const cb=$('#an-on'),inp=$('#an-h');
 if(cb)anon=ALLOW_ANON&&!!cb.checked;
 if(inp)anonName=inp.value.trim().slice(0,40);
 const re=$('#re');
 if(re)re.placeholder='Reply as '+(anon&&ALLOW_ANON?(anonName||'anon'):PHX.owner.handle)+'…';
}
function draw(){
 if(isAppLocked()){app.innerHTML='<div class="top"><div class="top-row"><h1>'+esc(PHX.app.label)+'</h1><span class="pill">'+esc(PMETA.badge)+'</span></div><small>'+esc(GATE_LABEL||PMETA.gate)+'</small></div>'+gateCard(PHX.app.label,GATE_LABEL||PMETA.gate,'__app__');return}
 if(view.t!=null){
  const b=D.boards[view.b],t=(b&&typeof b==='object'&&Array.isArray(b.threads))?b.threads[view.t]:null;
  if(!b||typeof b!=='object'||isBoardLocked(b,view.b)||!t||typeof t!=='object'){view.t=null;return draw()}
  const posts=Array.isArray(t.posts)?t.posts.filter(p=>p&&typeof p==='object'):[];const tags=tagList(t);
  app.innerHTML='<div class="top"><button class="back" data-back aria-label="Back">‹</button><b>'+esc(t.title)+'</b>'+(t.pinned?' <span class="pill">📌 Pinned</span>':'')+'<br><small>'+esc(b.name)+' · '+posts.length+' posts</small></div>'
   +(tags.length?'<div class="pad inline">'+tags.map(g=>'<span class="pill">#'+esc(g)+'</span>').join('')+'</div>':'')
   +posts.map(p=>'<div class="post"><span class="who">'+esc(whoOf(p))+'</span>'+(p.anon?' <span class="pill">anon</span>':'')+'<span class="t">'+esc(p.time||'')+'</span><div class="body">'+esc(p.text)+'</div></div>').join('')
   +'<div class="pad stack"><textarea id="re" rows="2" placeholder="Reply as '+esc(anon&&ALLOW_ANON?(anonName||'anon'):PHX.owner.handle)+'…"></textarea>'+anonControls()+'<div><button class="btn" data-reply>Post reply</button></div></div>';
  return;
 }
 if(view.b!=null){
  const b=D.boards[view.b];if(!b||typeof b!=='object'){view.b=null;return draw()}
  if(isBoardLocked(b,view.b)){app.innerHTML='<div class="top"><button class="back" data-back aria-label="Back">‹</button><b>'+esc(b.name)+'</b><br><small>'+esc(PMETA.badge)+'</small></div>'+gateCard(b.name,b.gateHint||PMETA.gate,'b:'+view.b);return}
  const threads=Array.isArray(b.threads)?b.threads:[];
  const validThreads=threads.map((t,i)=>({t,i})).filter(x=>x.t&&typeof x.t==='object');
  const allTags=[...new Set([...tagList(b),...validThreads.flatMap(x=>tagList(x.t))])];
  const ordered=validThreads.filter(x=>!tagFilter||tagList(x.t).includes(tagFilter)).sort((a,c)=>((c.t.pinned?1:0)-(a.t.pinned?1:0))||(c.i-a.i));
  app.innerHTML='<div class="top"><button class="back" data-back aria-label="Back">‹</button><b>'+esc(b.name)+'</b><br><small>'+esc(b.about||'')+'</small></div>'
   +(allTags.length?'<div class="chips" style="padding-top:8px"><button class="chip '+(!tagFilter?'on':'')+'" data-tag="">All</button>'+allTags.map(g=>'<button class="chip '+(tagFilter===g?'on':'')+'" data-tag="'+esc(g)+'">#'+esc(g)+'</button>').join('')+'</div>':'')
   +'<div class="pad stack"><input id="nt" placeholder="New thread title" maxlength="120"><textarea id="nb" rows="2" placeholder="First post"></textarea><input id="ng" placeholder="Tags (comma-separated, optional)" maxlength="80">'+anonControls()+'<div class="inline"><label style="display:inline-flex;align-items:center;gap:6px;font-size:12px"><input type="checkbox" id="np" style="width:auto"> Pin</label><button class="btn" data-new>Start thread</button></div></div>'
   +(ordered.length?ordered.map(({t,i})=>{const ps=Array.isArray(t.posts)?t.posts.filter(p=>p&&typeof p==='object'):[];const last=ps[ps.length-1]||{};const ts=tagList(t);return '<div class="row'+(t.pinned?' is-pinned':'')+'" data-t="'+i+'"><div class="grow"><b>'+esc(t.title)+'</b><small>'+esc(whoOf(t))+' · '+ps.length+' posts'+(last.by?' · last: '+esc(whoOf(last))+' '+esc(last.time||''):'')+'</small>'+(ts.length?'<div class="inline" style="margin-top:4px">'+ts.map(g=>'<span class="pill">#'+esc(g)+'</span>').join('')+'</div>':'')+'</div>'+(t.pinned?'<span class="pill">📌</span>':'')+'</div>'}).join(''):'<div class="empty">No threads yet.</div>');
  return;
 }
 const boards=D.boards.map((b,i)=>({b,i})).filter(x=>x.b&&typeof x.b==='object');
 app.innerHTML='<div class="top"><div class="top-row"><h1>'+esc(PHX.app.label)+'</h1><span class="pill">'+esc(PMETA.badge)+'</span></div><small>'+boards.length+' boards</small></div>'
  +(boards.length?boards.map(({b,i})=>{const cnt=Array.isArray(b.threads)?b.threads.filter(x=>x&&typeof x==='object').length:0;const lk=isBoardLocked(b,i);return '<div class="row" data-b="'+i+'"><div class="grow"><b>'+(lk?'🔒 ':'')+esc(b.name)+'</b><small>'+esc(lk?(b.gateHint||PMETA.gate):(b.about||''))+'</small></div><span class="pill">'+(lk?'Locked':cnt)+'</span></div>'}).join(''):'<div class="empty">No boards yet.</div>');
}
app.addEventListener('change',e=>{if(e&&e.target&&e.target.id==='an-on')syncReplyPh()});
app.addEventListener('input',e=>{if(e&&e.target&&e.target.id==='an-h')syncReplyPh()});
app.addEventListener('click',e=>{const t=e&&e.target;if(!t||!t.closest)return;
 const ul=t.closest('[data-unlock]');if(ul){const k=String(ul.dataset.unlock||'');const val=(($('#gp')||{}).value||'').trim().toLowerCase();if(!val){gateErr='Enter a passphrase.';return draw()}let want='',storeKey='';if(k==='__app__'){want=hasValidAppHash()?APP_PASS_HASH:'';storeKey=want?appUnlockKey():''}else if(k.startsWith('b:')){const bi=k.slice(2);const bd=/^\\d+$/.test(bi)&&hasOwn(D.boards,bi)?D.boards[bi]:null;want=boardHash(bd);storeKey=(bd&&want)?boardUnlockKey(bd,bi):''}if(want&&storeKey&&fnv(val)===want){unlocked.add(storeKey);ST.unlockedBoards=[...unlocked].slice(-40);saveSt();gateErr=''}else{gateErr=want?'Incorrect passphrase.':'This board cannot be unlocked here.'}return draw()}
 if(t.closest('[data-back]')){gateErr='';if(view.t!=null)view.t=null;else{view.b=null;tagFilter=''}return draw()}
 const tg=t.closest('[data-tag]');if(tg){tagFilter=tg.dataset.tag||'';return draw()}
 const b=t.closest('[data-b]');if(b){const bi=String(b.dataset.b||'');if(/^\\d+$/.test(bi)&&hasOwn(D.boards,bi)){gateErr='';tagFilter='';view.b=+bi;draw()}return}
 const th=t.closest('[data-t]');if(th){const ti=String(th.dataset.t||'');if(/^\\d+$/.test(ti)){view.t=+ti;draw()}return}
 if(t.closest('[data-reply]')){if(isAppLocked())return;const v=(($('#re')||{}).value||'').trim();if(!v)return;const bd=D.boards[view.b];if(!bd||typeof bd!=='object'||isBoardLocked(bd,view.b))return;const tt=Array.isArray(bd.threads)?bd.threads[view.t]:null;if(!tt||typeof tt!=='object')return;const ah=readAnon();const by=ah||PHX.owner.id;tt.posts=Array.isArray(tt.posts)?tt.posts:[];tt.posts.push({by,anon:!!ah,text:v,time:'now'});const payload={board:bd.id,thread:tt.id,title:tt.title,text:v};if(ah){payload.anon=true;payload.anonHandle=ah}PHX.send('post',payload);draw()}
 if(t.closest('[data-new]')){if(isAppLocked())return;const ti=(($('#nt')||{}).value||'').trim(),v=(($('#nb')||{}).value||'').trim();if(!ti)return;const bd=D.boards[view.b];if(!bd||typeof bd!=='object'||isBoardLocked(bd,view.b))return;const ah=readAnon();const by=ah||PHX.owner.id;const tags=(($('#ng')||{}).value||'').split(',').map(x=>x.trim().replace(/^#+/,'').slice(0,20)).filter(Boolean).slice(0,5);const pinned=!!(($('#np')||{}).checked);const id='t'+Date.now().toString(36);bd.threads=Array.isArray(bd.threads)?bd.threads:[];bd.threads.push({id,title:ti,by,anon:!!ah,tags,pinned,posts:v?[{by,anon:!!ah,text:v,time:'now'}]:[]});const payload={board:bd.id,thread:id,title:ti,text:v,newThread:true,tags,pinned};if(ah){payload.anon=true;payload.anonHandle=ah}PHX.send('post',payload);view.t=bd.threads.length-1;draw()}
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

function game(levers) {
    const rawSecs = Number(levers.seconds);
    const secs = Number.isFinite(rawSecs) && rawSecs > 0 ? Math.max(5, Math.min(60, Math.round(rawSecs))) : 15;
    const diff = ['easy', 'normal', 'hard'].includes(String(levers.difficulty || '').toLowerCase()) ? String(levers.difficulty).toLowerCase() : 'normal';
    const initVar = GAME_VARIANTS.includes(String(levers.variant || '').toLowerCase()) ? String(levers.variant).toLowerCase() : 'tap';
    const sz = diff === 'hard' ? 34 : diff === 'easy' ? 64 : 48;
    const js = `${COMMON_JS}
D.scores=Array.isArray(D.scores)?D.scores:[];
const VARS=[['tap','Tap Rush'],['cipher','Cipher'],['dice','Dice Duel']];
const DIFF=${safeJson(diff)},MAX_REROLLS=DIFF==='easy'?2:1;
const WORDS=['SIGNAL','LANTERN','HARBOR','CIPHER','COMPASS','ARCHIVE','BEACON','TRANSIT','MIRROR','QUARTZ','COBALT','HORIZON','STATION','KEYCARD','VELVET','ORBIT'];
let variant=${safeJson(initVar)},tab='play',score=0,left=${secs},timer=null;
let ciph={word:'',shift:3,code:'',tries:3,streak:0,pts:0,hint:false,msg:'',done:false};
let duel={round:1,maxRounds:5,you:[1,1],foe:[1,1],held:[false,false],rerolls:MAX_REROLLS,rolled:false,youPts:0,foePts:0,msg:'Roll to start round 1.',done:false};
const stopTimer=()=>{if(timer!=null){clearInterval(timer);timer=null}};
const varLabel=()=>(VARS.find(x=>x[0]===variant)||VARS[0])[1];
const shiftWord=(w,k)=>w.replace(/[A-Z]/g,ch=>String.fromCharCode(65+((ch.charCodeAt(0)-65+k)%26)));
function newCipher(reset){
 if(reset){ciph.streak=0;ciph.pts=0}
 const w=WORDS[Math.floor(Math.random()*WORDS.length)];
 const k=${diff === 'easy' ? '1+Math.floor(Math.random()*3)' : diff === 'hard' ? '4+Math.floor(Math.random()*18)' : '2+Math.floor(Math.random()*9)'};
 ciph=Object.assign({},ciph,{word:w,shift:k,code:shiftWord(w,k),tries:3,hint:false,msg:'',done:false});
}
function newDuel(){duel={round:1,maxRounds:5,you:[1,1],foe:[1,1],held:[false,false],rerolls:MAX_REROLLS,rolled:false,youPts:0,foePts:0,msg:'Roll to start round 1.',done:false}}
function recScore(val,g){const n=Number(val);const v=Number.isFinite(n)?Math.min(1000000,Math.max(0,Math.round(n))):0;D.scores.push({by:PHX.owner.id,score:v,game:g,when:'just now'});PHX.send('score',{score:v,game:g})}
const best=()=>{const m=Object.create(null);D.scores.forEach(s=>{if(!s||typeof s!=='object'||!s.by)return;const g=s.game||'tap';if(g!==variant)return;if(typeof s.score!=='number'&&typeof s.score!=='string')return;if(typeof s.score==='string'&&!s.score.trim())return;const sc=Number(s.score);if(!Number.isFinite(sc))return;const k=String(s.by);if(!m[k]||sc>Number(m[k].score))m[k]=s});return Object.values(m).sort((a,b)=>Number(b.score)-Number(a.score))};
function board(){const b=best();return b.length?b.map((s,i)=>'<div class="row is-static"><b style="width:22px">'+(i+1)+'</b><div class="grow"><b>'+esc(N(s.by))+(s.by===PHX.owner.id?' (you)':'')+'</b><small>'+esc(s.when||'')+'</small></div><span class="pill">'+esc(s.score)+'</span></div>').join(''):'<div class="empty">No scores yet. Be the first.</div>'}
function playHtml(){
 if(variant==='cipher'){
  if(!ciph.word)newCipher(true);
  return '<div class="card stack"><div class="top-row"><b>Decode the Caesar shift</b><span class="pill">Pts '+ciph.pts+' · Streak '+ciph.streak+'</span></div><div class="mono" style="font-size:24px;text-align:center;padding:12px 0">'+esc(ciph.code)+'</div><small>Shift back by '+ciph.shift+' letter'+(ciph.shift===1?'':'s')+' · '+ciph.tries+' tries left'+(ciph.hint?' · Starts with '+esc(ciph.word[0]):'')+'</small>'+(ciph.done?'<div class="inline"><button class="btn" data-cnew>Play again</button></div>':'<input id="cg" placeholder="Your answer" maxlength="20" autocomplete="off"><div class="inline"><button class="btn" data-cguess>Submit</button><button class="btn ghost" data-chint'+(ciph.hint?' disabled':'')+'>Hint</button><button class="btn ghost" data-cbank'+(ciph.pts>0?'':' disabled')+'>Save score</button></div>')+(ciph.msg?'<div class="msg">'+esc(ciph.msg)+'</div>':'')+'</div>';
 }
 if(variant==='dice'){
  const sum=a=>a[0]+a[1];
  return '<div class="card stack"><div class="top-row"><b>Round '+Math.min(duel.round,duel.maxRounds)+' / '+duel.maxRounds+'</b><span class="pill">You '+duel.youPts+' · House '+duel.foePts+'</span></div><div><small>Your dice (tap to hold before reroll)</small><div class="inline" style="margin-top:6px">'+duel.you.map((v,i)=>'<button class="dice'+(duel.held[i]?' held':'')+'" data-dhold="'+i+'">'+(duel.rolled?v:'?')+'</button>').join('')+'<span class="pill">'+(duel.rolled?'Sum '+sum(duel.you):'—')+'</span></div></div><div><small>House ('+esc(DIFF)+')</small><div class="inline" style="margin-top:6px">'+duel.foe.map(v=>'<span class="dice" style="cursor:default">'+(duel.rolled?v:'?')+'</span>').join('')+'<span class="pill">'+(duel.rolled?'Sum '+sum(duel.foe):'—')+'</span></div></div><div class="inline">'+(duel.done?'<button class="btn" data-dnew>New duel</button>':(!duel.rolled?'<button class="btn" data-droll>Roll</button>':'<button class="btn ghost" data-dreroll'+(duel.rerolls>0?'':' disabled')+'>Reroll ('+duel.rerolls+')</button><button class="btn" data-dlock>Lock round</button>'))+'</div><div class="msg">'+esc(duel.msg)+'</div></div>';
 }
 return '<div class="pad"><div id="hud">Tap the target as many times as you can in ${secs}s.</div><div id="arena" style="position:relative;height:280px;border-radius:var(--phx-radius,14px);background:var(--phx-surface2,rgba(128,128,128,.12));border:1px solid var(--phx-border,rgba(148,163,184,.2));margin:8px 0;overflow:hidden"></div><button class="btn" data-start>Start</button></div>';
}
function draw(){
 const rawTitle=(PHX.levers&&typeof PHX.levers.title==='string')?PHX.levers.title.trim():'';
 const vl=varLabel();
 const headTitle=(rawTitle&&rawTitle!=='Tap Rush')?rawTitle:(variant==='tap'?(rawTitle||PHX.app.label||vl):vl);
 app.innerHTML='<div class="top"><h1>'+esc(headTitle)+'</h1><small>'+esc(vl)+' · Playing as '+esc(PHX.owner.name)+'</small></div>'
  +'<div class="tabs">'+VARS.map(([id,lb])=>'<button class="chip '+(variant===id?'on':'')+'" data-var="'+id+'">'+esc(lb)+'</button>').join('')+'</div>'
  +'<div class="tabs"><button class="tab '+(tab==='play'?'on':'')+'" data-tab="play">Play</button><button class="tab '+(tab==='top'?'on':'')+'" data-tab="top">High scores</button></div>'
  +(tab==='top'?board():playHtml());
}
function spot(){const a=$('#arena');if(!a)return;a.innerHTML='';const d=document.createElement('div');const sz=${sz};const mw=Math.max(0,(a.clientWidth||240)-sz),mh=Math.max(0,(a.clientHeight||240)-sz);d.style.cssText='position:absolute;width:'+sz+'px;height:'+sz+'px;border-radius:99px;background:var(--accent,var(--phx-accent,#2563eb));box-shadow:0 0 18px var(--accent,var(--phx-accent,#2563eb));cursor:pointer;left:'+Math.random()*mw+'px;top:'+Math.random()*mh+'px';d.addEventListener('click',ev=>{if(ev&&ev.stopPropagation)ev.stopPropagation();if(left<=0||timer==null)return;score++;hud();spot()});a.appendChild(d)}
function hud(){const h=$('#hud');if(h)h.textContent='Score '+score+' · '+left+'s'}
function start(){score=0;left=${secs};stopTimer();timer=setInterval(()=>{left--;hud();if(left<=0){stopTimer();const a=$('#arena');if(a)a.innerHTML='<div class="empty" style="padding-top:100px">Time! '+score+' points</div>';recScore(score,'tap')}},1000);hud();spot()}
const d6=()=>1+Math.floor(Math.random()*6);
const foeDie=()=>DIFF==='hard'?Math.max(d6(),d6()):(DIFF==='easy'?Math.min(d6(),d6()):d6());
if(typeof window!=='undefined'&&window&&typeof window.addEventListener==='function')window.addEventListener('pagehide',stopTimer);
app.addEventListener('click',e=>{const el=e&&e.target;if(!el||!el.closest)return;
 const vr=el.closest('[data-var]');if(vr){const nv=vr.dataset.var;if(VARS.some(x=>x[0]===nv)){variant=nv;stopTimer();draw()}return}
 const tb=el.closest('[data-tab]');if(tb){const nt=tb.dataset.tab;if(nt==='play'||nt==='top'){tab=nt;stopTimer();draw()}return}
 if(el.closest('[data-start]'))return start();
 if(el.closest('[data-cnew]')){newCipher(true);return draw()}
 if(el.closest('[data-chint]')){if(!ciph.done&&!ciph.hint){ciph.hint=true;draw()}return}
 if(el.closest('[data-cbank]')){if(!ciph.done&&ciph.pts>0){recScore(ciph.pts,'cipher');ciph.msg='Saved '+ciph.pts+' points!';ciph.done=true;draw()}return}
 if(el.closest('[data-cguess]')){if(ciph.done||!ciph.word)return;const g=(($('#cg')||{}).value||'').trim().toUpperCase();if(!g)return;if(g===ciph.word){const gain=(ciph.hint?50:100)+ciph.tries*20+ciph.streak*25;ciph.pts+=gain;ciph.streak++;const prev=ciph.word;newCipher(false);ciph.msg='Decoded '+prev+' (+'+gain+')!'}else{ciph.tries--;if(ciph.tries<=0){ciph.done=true;if(ciph.pts>0)recScore(ciph.pts,'cipher');ciph.msg='Out of tries — it was '+ciph.word+'. Final: '+ciph.pts+' pts.'}else{ciph.msg='Not quite. Try again.'}}return draw()}
 if(el.closest('[data-dnew]')){newDuel();return draw()}
 if(el.closest('[data-droll]')){if(duel.done||duel.rolled)return;duel.you=[d6(),d6()];duel.foe=[foeDie(),d6()];duel.held=[false,false];duel.rerolls=MAX_REROLLS;duel.rolled=true;duel.msg='Hold any die and reroll, or lock the round.';return draw()}
 const dh=el.closest('[data-dhold]');if(dh&&duel.rolled&&!duel.done){const ri=String(dh.dataset.dhold||'');if(ri==='0'||ri==='1'){const i=+ri;duel.held[i]=!duel.held[i];draw()}return}
 if(el.closest('[data-dreroll]')&&duel.rolled&&!duel.done&&duel.rerolls>0){duel.you=duel.you.map((v,i)=>duel.held[i]?v:d6());duel.rerolls--;duel.msg='Rerolled. Lock the round to score.';return draw()}
 if(el.closest('[data-dlock]')&&duel.rolled&&!duel.done){const ys=duel.you[0]+duel.you[1],fs=duel.foe[0]+duel.foe[1];duel.youPts+=ys+(ys>fs?5:0);duel.foePts+=fs+(fs>ys?5:0);const outcome=ys>fs?'You won the round!':ys<fs?'House took the round.':'Tie round.';if(duel.round>=duel.maxRounds){duel.done=true;const bonus=duel.youPts>duel.foePts?25:0;const finalScore=duel.youPts+bonus;recScore(finalScore,'dice');duel.msg=outcome+' Duel over — score '+finalScore+(bonus?' (+25 win bonus)':'')+'.'}else{duel.round++;duel.rolled=false;duel.held=[false,false];duel.msg=outcome+' Roll for round '+duel.round+'.'}return draw()}
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

function shop(levers) {
    const js = `${COMMON_JS}
D.catalog=Array.isArray(D.catalog)?D.catalog:[];D.orders=Array.isArray(D.orders)?D.orders:[];
const cur=${safeJson(String(levers.currency || '').trim().slice(0, 16) || '$')};const delivery=${safeJson(String(levers.delivery || ''))};
const MAX_CART_LINES=30;
const STEPS=['placed','preparing','on the way','delivered'];
const RASTER_RE=/^data:image\\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[A-Za-z0-9+/=]+$/i;
const imgCache=Object.create(null);const imgPending=Object.create(null);
let cart=Object.create(null),tab='shop',q='',cat='',noteText='',walletBal=null,payErr='',buying=false;
const walletApi=!!(PHX.wallet&&typeof PHX.wallet.pay==='function');
let walletReady=walletApi&&typeof PHX.capabilities!=='function';
const isUnlinked=x=>{const cd=x&&typeof x==='object'?String(x.code||''):'';return cd==='unavailable'||cd==='permission_denied'||cd==='off'};
const isTransient=x=>{const cd=x&&typeof x==='object'?String(x.code||''):'';return cd==='busy'||cd==='rate_limited'||cd==='timeout'};
const walletMode=()=>{
 if(!walletApi)return Promise.resolve('off');
 if(typeof PHX.capabilities!=='function')return Promise.resolve('allow');
 return Promise.resolve().then(()=>PHX.capabilities()).then(info=>{
  const perms=info&&info.permissions&&typeof info.permissions==='object'?info.permissions:null;
  const mode=perms&&hasOwn(perms,'wallet')?String(perms.wallet||''):'off';
  const reg=info&&Array.isArray(info.registered)?info.registered.some(r=>r&&(r.namespace==='wallet'||r.name==='wallet')):true;
  return (reg&&(mode==='allow'||mode==='ask'))?mode:'off';
 },()=>'off');
};
function drawKeepFocus(){
 const ae=typeof document!=='undefined'?document.activeElement:null;
 const fid=ae&&(ae.id==='q'||ae.id==='note')?ae.id:'';
 const p=fid&&typeof ae.selectionStart==='number'?ae.selectionStart:null;
 draw();
 if(fid){const el=$('#'+fid);if(el&&typeof el.focus==='function'){el.focus();if(p!=null&&typeof el.setSelectionRange==='function')el.setSelectionRange(p,p)}}
}
if(walletApi){
 walletMode().then(mode=>{
  const prev=walletReady;
  walletReady=mode!=='off';
  if(mode==='allow'&&PHX.wallet&&typeof PHX.wallet.balance==='function'){
   return Promise.resolve().then(()=>PHX.wallet.balance()).then(r=>{
    if(r&&r.ok===false){if(isUnlinked(r))walletReady=false;if(prev!==walletReady&&tab==='cart')drawKeepFocus();return}
    const v=typeof r==='number'?r:(r&&typeof r.balance==='number'?r.balance:null);
    if(v!=null&&Number.isFinite(v)){walletBal=v;drawKeepFocus()}
    else if(prev!==walletReady&&tab==='cart')drawKeepFocus();
   },err=>{if(isUnlinked(err))walletReady=false;if(prev!==walletReady&&tab==='cart')drawKeepFocus()});
  }
  if(prev!==walletReady&&tab==='cart')drawKeepFocus();
 });
}
const toCents=v=>{if(typeof v!=='number'&&typeof v!=='string')return 0;const s=String(v).trim();if(!s)return 0;const n=Number(s);if(!Number.isFinite(n)||n<=0||n>1e9)return 0;const pm=/^[+]?(?:(\\d+)(?:\\.(\\d*))?|\\.(\\d+))(?:e([+-]?\\d+))?$/i.exec(s);if(!pm)return Math.round(n*100);const ip=pm[1]||'',fp=pm[2]||pm[3]||'',exp=pm[4]?parseInt(pm[4],10):0;const dg=ip+fp,k=ip.length+exp+2;if(k<0)return 0;if(k===0)return dg[0]>='5'?1:0;if(k>=dg.length)return Number(dg+'0'.repeat(k-dg.length));return Number(dg.slice(0,k))+(dg[k]>='5'?1:0)};
const cleanPrice=v=>toCents(v)/100;
const catAt=i=>(/^\\d+$/.test(String(i))&&hasOwn(D.catalog,i)&&D.catalog[i]&&typeof D.catalog[i]==='object')?D.catalog[i]:null;
const price=n=>esc(cur)+cleanPrice(n).toFixed(2);
const totalCents=()=>Object.entries(cart).reduce((s,[i,n])=>{const c=catAt(i);return s+(c?toCents(c.price)*n:0)},0);
const total=()=>totalCents()/100;
function loadImg(ref){
 const k=String(ref||'').trim();if(!k||hasOwn(imgCache,k)||imgPending[k])return;
 if(RASTER_RE.test(k)){imgCache[k]=k;return}
 if(!PHX.images||typeof PHX.images.get!=='function'){imgCache[k]='';return}
 imgPending[k]=true;
 Promise.resolve().then(()=>PHX.images.get(k)).then(u=>{delete imgPending[k];if(u&&u.ok===false&&isTransient(u))return;const s=typeof u==='string'?u:(u&&typeof u.url==='string'?u.url:'');imgCache[k]=RASTER_RE.test(s)?s:'';if(imgCache[k]&&(tab==='shop'||tab==='cart'))drawKeepFocus()},err=>{delete imgPending[k];if(!isTransient(err))imgCache[k]=''});
}
function thumbHtml(c){
 const ref=c&&(c.img||c.image||'');
 const fallback=esc((c&&c.emoji)||'📦');
 if(ref){const k=String(ref).trim();if(!hasOwn(imgCache,k))loadImg(k);if(hasOwn(imgCache,k)&&imgCache[k])return '<span class="thumb"><img src="'+esc(imgCache[k])+'" alt="'+esc(c.name||'')+'" data-fb="'+fallback+'"></span>'}
 return '<span class="thumb">'+fallback+'</span>';
}
function stepperHtml(status){
 const st=String(status||'placed').toLowerCase();
 if(st==='cancelled')return '<div class="msg err">Cancelled</div>';
 const idx=Math.max(0,STEPS.indexOf(st));
 return '<div class="steps">'+STEPS.map((s,i)=>'<span class="step'+(i<=idx?' on':'')+'">'+esc(s)+'</span>').join('')+'</div>';
}
function draw(){
 const n=Object.values(cart).reduce((a,b)=>a+b,0);
 let body='';
 if(tab==='shop'){
  const cats=[...new Set(D.catalog.map(c=>c&&typeof c==='object'?String(c.cat||'').trim():'').filter(Boolean))];
  const chips=cats.length?'<div class="chips"><button class="chip '+(!cat?'on':'')+'" data-cat="">All</button>'+cats.map(g=>'<button class="chip '+(cat===g?'on':'')+'" data-cat="'+esc(g)+'">'+esc(g)+'</button>').join('')+'</div>':'';
  const rows=D.catalog.map((c,i)=>({c,i})).filter(x=>x.c&&typeof x.c==='object'&&(!cat||String(x.c.cat||'').trim()===cat)&&(!q||(String(x.c.name||'')+' '+String(x.c.desc||'')+' '+String(x.c.cat||'')).toLowerCase().includes(q.toLowerCase())));
  body='<div class="pad"><input id="q" placeholder="Search" value="'+esc(q)+'">'+(payErr?'<div class="msg err">'+esc(payErr)+'</div>':'')+'</div>'+chips+(D.catalog.length?(rows.length?rows.map(({c,i})=>'<div class="row is-static">'+thumbHtml(c)+'<div class="grow"><b>'+esc(c.name)+'</b><small>'+esc(c.desc||'')+(c.cat?' · '+esc(c.cat):'')+'</small></div><div style="text-align:right"><b>'+price(c.price)+'</b><br><button class="btn sm ghost" data-add="'+i+'"'+(buying?' disabled':'')+'>'+(cart[i]?'+'+cart[i]:'Add')+'</button></div></div>').join(''):'<div class="empty">No matching items.</div>'):'<div class="empty">The catalog is empty. Fill it from the Apps tab.</div>');
 }
 if(tab==='cart'){
  const rows=Object.entries(cart).map(([i,k])=>({i,k,c:catAt(i)})).filter(x=>x.c).map(({i,k,c})=>'<div class="row is-static">'+thumbHtml(c)+'<div class="grow"><b>'+esc(c.name)+'</b><small>'+k+' × '+price(c.price)+'</small></div><button class="btn sm ghost" data-rm="'+i+'"'+(buying?' disabled':'')+'>−</button></div>').join('');
  body=rows?rows+'<div class="pad stack"><b>Total '+price(total())+'</b>'+(walletBal!=null?'<small>Wallet balance: '+price(walletBal)+'</small>':'')+'<input id="note" placeholder="Note for the order (optional)" maxlength="240" value="'+esc(noteText)+'"'+(buying?' disabled':'')+'><div class="inline"><button class="btn" data-buy'+(buying?' disabled':'')+'>'+(buying?'Placing…':(walletReady?'Pay & place order':'Place order'))+'</button></div>'+(payErr?'<div class="msg err">'+esc(payErr)+'</div>':'')+'<small>Delivery: '+esc(delivery)+'</small></div>':'<div class="empty">Your cart is empty.</div>';
 }
 if(tab==='orders'){
  const mine=D.orders.filter(o=>o&&typeof o==='object'&&o.by===PHX.owner.id);
  body=mine.length?mine.slice().reverse().map(o=>{const st=String(o.status||'placed').toLowerCase();const idx=STEPS.indexOf(st);const nextSt=(idx>=0&&idx<STEPS.length-1)?STEPS[idx+1]:'';const oid=String(o.id||'');const its=(Array.isArray(o.items)?o.items:[]).filter(x=>x&&typeof x==='object');const payTag=(o.paidVia==='refunded'||o.refunded===true)?' · Refunded':(o.dryRun===true?' · Dry run (unpaid)':(o.paidVia==='wallet'?(o.walletUnverified?' · Wallet (unverified)':' · Paid via Wallet'):''));return '<div class="card"><div class="top-row"><div class="grow"><b>'+esc(its.map(x=>(Number(x.n)||0)+'× '+(x.name||'')).join(', '))+'</b><small>'+esc(o.when||'')+' · '+esc(st)+payTag+'</small></div><b>'+price(o.total)+'</b></div>'+stepperHtml(st)+(oid&&nextSt?'<div class="inline" style="margin-top:8px"><button class="btn sm ghost" data-adv="'+esc(oid)+'" data-next="'+esc(nextSt)+'">Mark '+esc(nextSt)+'</button></div>':'')+'</div>'}).join(''):'<div class="empty">No orders yet.</div>';
 }
 app.innerHTML='<div class="top"><div class="top-row"><h1>'+esc(PHX.app.label)+'</h1>'+(walletBal!=null?'<span class="pill">💳 '+price(walletBal)+'</span>':'')+'</div><small>'+esc(PHX.owner.name)+'</small></div><div class="tabs"><button class="tab '+(tab==='shop'?'on':'')+'" data-tab="shop">Shop</button><button class="tab '+(tab==='cart'?'on':'')+'" data-tab="cart">Cart'+(n?' · '+n:'')+'</button><button class="tab '+(tab==='orders'?'on':'')+'" data-tab="orders">Orders</button></div>'+body;
 app.querySelectorAll('.thumb img').forEach(im=>im.addEventListener('error',()=>{const p=im.parentNode;if(p)p.textContent=im.dataset.fb||'📦'}));
 const qi=$('#q');if(qi)qi.addEventListener('input',()=>{q=qi.value;const p=qi.selectionStart;draw();const n2=$('#q');if(n2){n2.focus();if(p!=null&&typeof n2.setSelectionRange==='function')n2.setSelectionRange(p,p)}});
 const ni=$('#note');if(ni)ni.addEventListener('input',()=>{noteText=String(ni.value||'').slice(0,240)});
}
function finishOrder(items,amt,note,paidVia,receiptId,localMeta){
 const id='ord_'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
 const o={id,by:PHX.owner.id,items,total:amt,when:'just now',status:'placed',note,paidVia};
 if(paidVia==='wallet'&&receiptId)o.receiptId=receiptId;
 const shown=localMeta?Object.assign({},o,localMeta):o;
 D.orders.push(shown);PHX.send('order',o);cart=Object.create(null);noteText='';payErr='';buying=false;tab='orders';draw();
}
app.addEventListener('click',e=>{const t=e&&e.target;if(!t||!t.closest)return;
 const tb=t.closest('[data-tab]');if(tb){const nt=tb.dataset.tab;if(nt==='shop'||nt==='cart'||nt==='orders'){tab=nt;payErr='';draw()}return}
 const ct=t.closest('[data-cat]');if(ct){cat=ct.dataset.cat||'';return draw()}
 const a=t.closest('[data-add]');if(a){if(buying)return;const i=String(a.dataset.add||'');if(catAt(i)){if(!hasOwn(cart,i)&&Object.keys(cart).length>=MAX_CART_LINES){payErr='Cart limit is '+MAX_CART_LINES+' distinct items.';draw();return}payErr='';cart[i]=Math.min(999,(cart[i]||0)+1);draw()}return}
 const r=t.closest('[data-rm]');if(r){if(buying)return;const i=String(r.dataset.rm||'');if(/^\\d+$/.test(i)&&hasOwn(cart,i)){cart[i]--;if(cart[i]<=0)delete cart[i];payErr='';draw()}return}
 const adv=t.closest('[data-adv]');if(adv){const oid=String(adv.dataset.adv||''),ns=String(adv.dataset.next||'').toLowerCase();const ord=D.orders.find(o=>o&&typeof o==='object'&&String(o.id||'')===oid&&o.by===PHX.owner.id);if(ord){const curIdx=STEPS.indexOf(String(ord.status||'placed').toLowerCase());const nextIdx=STEPS.indexOf(ns);if(curIdx>=0&&curIdx<STEPS.length-1&&(nextIdx>curIdx||ns==='cancelled')){ord.status=ns;PHX.send('order',{op:'status',orderId:oid,status:ns});draw()}}return}
 if(t.closest('[data-buy]')&&!buying){
  const items=Object.entries(cart).map(([i,k])=>({c:catAt(i),k})).filter(x=>x.c).map(({c,k})=>({id:c.id||c.name,name:c.name,n:Math.min(999,k),price:cleanPrice(c.price),emoji:c.emoji}));
  if(!items.length)return;
  if(items.length>MAX_CART_LINES){payErr='Cart limit is '+MAX_CART_LINES+' distinct items.';return draw()}
  const amtCents=totalCents();
  const amt=amtCents/100;
  const ni=$('#note');if(ni)noteText=String(ni.value||'').slice(0,240);
  const orderNote=noteText;
  if(walletApi&&amtCents>0){
   buying=true;payErr='';draw();
   const handleOk=res=>{
    if(!res||typeof res!=='object'){buying=false;payErr='Payment declined.';return draw()}
    if(res.ok===false){if(isUnlinked(res))return finishOrder(items,amt,orderNote,'unlinked');buying=false;payErr=String(res.error||'Payment declined.');return draw()}
    if(res.dryRun===true)return finishOrder(items,amt,orderNote,'unlinked','',{dryRun:true});
    const rid=(typeof res.receiptId==='string')?res.receiptId.trim().slice(0,96):'';
    if(!rid&&res.ok!==true){buying=false;payErr='Payment could not be verified.';return draw()}
    if(typeof res.balance==='number'&&Number.isFinite(res.balance))walletBal=res.balance;else if(walletBal!=null)walletBal=Math.max(0,(toCents(walletBal)-amtCents)/100);
    finishOrder(items,amt,orderNote,'wallet',rid,rid?null:{walletUnverified:true});
   };
   const handleErr=err=>{
    if(isUnlinked(err))return finishOrder(items,amt,orderNote,'unlinked');
    buying=false;payErr=String((err&&err.message)||'Payment failed.');draw();
   };
   const toLabel=String((PHX.app&&PHX.app.label)||'Shop').slice(0,80);
   walletMode().then(mode=>{
    walletReady=mode!=='off';
    if(mode==='off')return finishOrder(items,amt,orderNote,'unlinked');
    return Promise.resolve().then(()=>PHX.wallet.pay({amount:amt,currency:cur.slice(0,16),to:toLabel,note:(orderNote||'Shop order').slice(0,240)})).then(handleOk,handleErr);
   }).catch(err=>{buying=false;payErr=String((err&&err.message)||'Order failed.');draw()});
   return;
  }
  finishOrder(items,amt,orderNote,'unlinked');
 }
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

const IMG_HELPER_JS = `const RASTER_RE=/^data:image\\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[A-Za-z0-9+/=]+$/i;
const isPlain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.prototype.toString.call(v)==='[object Object]';
const isTransient=x=>{const cd=x&&typeof x==='object'?String(x.code||''):'';return cd==='busy'||cd==='rate_limited'||cd==='timeout'};
const isDenied=x=>{const cd=x&&typeof x==='object'?String(x.code||''):'';return cd==='unavailable'||cd==='permission_denied'||cd==='off'||cd==='forbidden'};
const imgCache=Object.create(null),imgPending=Object.create(null);
function capMode(name){
 if(typeof PHX.capabilities!=='function')return Promise.resolve('allow');
 return Promise.resolve().then(()=>PHX.capabilities()).then(info=>{
  const perms=info&&info.permissions&&typeof info.permissions==='object'?info.permissions:null;
  const mode=perms&&hasOwn(perms,name)?String(perms[name]||''):'off';
  return (mode==='allow'||mode==='ask')?mode:'off';
 },()=>'off');
}
function loadImg(ref,doneCb){
 const k=String(ref||'').trim();if(!k||hasOwn(imgCache,k)||imgPending[k])return;
 if(RASTER_RE.test(k)){imgCache[k]=k;return}
 if(!PHX.images||typeof PHX.images.get!=='function'){imgCache[k]='';return}
 imgPending[k]=true;
 Promise.resolve().then(()=>PHX.images.get(k)).then(u=>{delete imgPending[k];if(u&&u.ok===false&&isTransient(u))return;const s=typeof u==='string'?u:(u&&typeof u.url==='string'?u.url:'');imgCache[k]=RASTER_RE.test(s)?s:'';if(imgCache[k]&&typeof doneCb==='function')doneCb()},err=>{delete imgPending[k];if(!isTransient(err))imgCache[k]=''});
}
function thumbHtml(it,fb,doneCb){
 const ref=it&&(it.img||it.image||'');const fallback=esc((it&&it.emoji)||fb||'📄');
 if(ref){const k=String(ref).trim();if(!hasOwn(imgCache,k))loadImg(k,doneCb);if(hasOwn(imgCache,k)&&imgCache[k])return '<span class="thumb"><img src="'+esc(imgCache[k])+'" alt="'+esc((it&&(it.title||it.name))||'')+'" data-fb="'+fallback+'"></span>'}
 return '<span class="thumb">'+fallback+'</span>';
}
function bindThumbErrors(fb){app.querySelectorAll('.thumb img').forEach(im=>im.addEventListener('error',()=>{const p=im.parentNode;if(p)p.textContent=im.dataset.fb||fb}))}`;

function wiki(levers) {
    const preset = WIKI_PRESETS.includes(String(levers.preset || '').toLowerCase()) ? String(levers.preset).toLowerCase() : 'codex';
    const allowNotes = levers.allowNotes !== false;
    const meta = {
        codex: { badge: '📖 Codex', icon: '📖', noun: 'entries', add: 'Add entry', metaPh: 'Subtitle or code (optional)' },
        transit: { badge: '🚇 Transit', icon: '🚇', noun: 'routes', add: 'Add route note', metaPh: 'Line / schedule (e.g. Every 12 min)' },
        directory: { badge: '🏢 Directory', icon: '🏢', noun: 'listings', add: 'Add listing', metaPh: 'Room / hours / contact' },
        menu: { badge: '🍽️ Menu', icon: '🍽️', noun: 'items', add: 'Add item', metaPh: 'Price or dietary note' },
    }[preset];
    const js = `${COMMON_JS}
${IMG_HELPER_JS}
const PRESET=${safeJson(preset)},META=${safeJson(meta)},ALLOW_NOTES=${allowNotes ? 'true' : 'false'};
D.entries=Array.isArray(D.entries)?D.entries.filter(isPlain):[];
const MAX_BM=120,MAX_NOTES=200;
const saved=new Set(Array.isArray(ST.bookmarks)?ST.bookmarks.map(x=>String(x||'').trim()).filter(Boolean).slice(-MAX_BM):[]);
const notes=Object.assign(Object.create(null),safeCopy(ST.notes));
const trimNotes=()=>{const ks=Object.keys(notes);if(ks.length>MAX_NOTES){for(const k of ks.slice(0,ks.length-MAX_NOTES))delete notes[k]}};
trimNotes();
const noteDrafts=Object.create(null);
let addDraft={t:'',c:'',m:'',b:'',g:''};
let tab='all',q='',cat='',openId='',msg='';
const eid=(e,i)=>String((e&&e.id)||('e_'+i));
const tagsOf=e=>Array.isArray(e&&e.tags)?e.tags.filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean).slice(0,6):[];
const catOf=e=>String((e&&(e.cat||e.category))||'').trim();
const allEntries=()=>D.entries.map((e,i)=>({e,i,id:eid(e,i)})).filter(x=>isPlain(x.e));
function drawKeep(){
 if(!openId&&tab==='add')return;
 const ae=typeof document!=='undefined'?document.activeElement:null;
 const fid=ae&&(ae.id==='wq'||ae.id==='wn')?ae.id:'';const p=fid&&typeof ae.selectionStart==='number'?ae.selectionStart:null;
 draw();
 if(fid){const el=$('#'+fid);if(el&&typeof el.focus==='function'){el.focus();if(p!=null&&typeof el.setSelectionRange==='function')el.setSelectionRange(p,p)}}
}
function draw(){
 const list=allEntries();
 if(openId){
  const hit=list.find(x=>x.id===openId);
  if(!hit){openId='';return draw()}
  const e=hit.e,isBm=saved.has(hit.id),ts=tagsOf(e),c=catOf(e);
  const myNote=hasOwn(noteDrafts,hit.id)?noteDrafts[hit.id]:(hasOwn(notes,hit.id)?String(notes[hit.id]||''):'');
  const bodyText=String(e.body||e.desc||e.summary||'');
  app.innerHTML='<div class="top"><div class="top-row"><div class="grow"><button class="back" data-back aria-label="Back">‹</button><b>'+esc(e.title||e.name||'Untitled')+'</b></div><button class="btn sm ghost" data-bm="'+esc(hit.id)+'">'+(isBm?'★ Saved':'☆ Save')+'</button></div><small>'+esc([c,e.meta||e.price||e.hours||''].filter(Boolean).join(' · ')||META.badge)+'</small></div>'
   +'<div class="card stack"><div class="inline">'+thumbHtml(e,META.icon,drawKeep)+'<div class="grow">'+(e.summary?'<b>'+esc(e.summary)+'</b>':'')+(e.by?'<small>By '+esc(N(e.by))+'</small>':'')+'</div></div>'
   +(bodyText?'<div style="white-space:pre-wrap;word-break:break-word">'+esc(bodyText)+'</div>':'<small>No details listed.</small>')
   +(ts.length?'<div class="inline">'+ts.map(g=>'<span class="pill">#'+esc(g)+'</span>').join('')+'</div>':'')
   +'</div>'
   +(ALLOW_NOTES?'<div class="pad stack"><small>Personal note (saved on this phone)</small><textarea id="wn" rows="2" maxlength="500" placeholder="Add a private margin note…">'+esc(myNote)+'</textarea><div><button class="btn sm ghost" data-savenote="'+esc(hit.id)+'">Save note</button></div>'+(msg?'<div class="msg">'+esc(msg)+'</div>':'')+'</div>':'');
  bindThumbErrors(META.icon);
  const wn=$('#wn');if(wn&&ALLOW_NOTES)wn.addEventListener('input',()=>{noteDrafts[hit.id]=String(wn.value||'').slice(0,500)});
  return;
 }
 const seedCats=Array.isArray(D.categories)?D.categories.filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean):[];
 const cats=[...new Set([...seedCats,...list.map(x=>catOf(x.e)).filter(Boolean)])];
 let body='';
 if(tab==='add'&&ALLOW_NOTES){
  body='<div class="pad stack"><input id="wt" placeholder="Title" maxlength="120" value="'+esc(addDraft.t)+'"><input id="wc" placeholder="Category (optional)" maxlength="48" value="'+esc(addDraft.c)+'"><input id="wm" placeholder="'+esc(META.metaPh)+'" maxlength="80" value="'+esc(addDraft.m)+'"><textarea id="wb" rows="4" maxlength="2000" placeholder="Details">'+esc(addDraft.b)+'</textarea><input id="wg" placeholder="Tags (comma-separated, optional)" maxlength="100" value="'+esc(addDraft.g)+'"><div><button class="btn" data-add>'+esc(META.add)+'</button></div>'+(msg?'<div class="msg err">'+esc(msg)+'</div>':'')+'</div>';
 }else{
  const ql=q.trim().toLowerCase();
  const rows=list.filter(x=>{
   if(tab==='saved'&&!saved.has(x.id))return false;
   if(cat&&catOf(x.e)!==cat)return false;
   if(!ql)return true;
   const hay=(String(x.e.title||x.e.name||'')+' '+String(x.e.summary||'')+' '+String(x.e.body||x.e.desc||'')+' '+catOf(x.e)+' '+String(x.e.meta||x.e.price||'')+' '+tagsOf(x.e).join(' ')).toLowerCase();
   return hay.includes(ql);
  });
  const chips=cats.length?'<div class="chips"><button class="chip '+(!cat?'on':'')+'" data-cat="">All</button>'+cats.map(g=>'<button class="chip '+(cat===g?'on':'')+'" data-cat="'+esc(g)+'">'+esc(g)+'</button>').join('')+'</div>':'';
  body='<div class="pad"><input id="wq" placeholder="Search '+esc(META.noun)+'…" value="'+esc(q)+'"></div>'+chips
   +(rows.length?rows.map(x=>{const e=x.e,c=catOf(e),mt=String(e.meta||e.price||e.hours||'').trim(),isBm=saved.has(x.id);return '<div class="row" data-open="'+esc(x.id)+'">'+thumbHtml(e,META.icon,drawKeep)+'<div class="grow"><b>'+esc(e.title||e.name||'Untitled')+'</b><small>'+esc(e.summary||String(e.body||e.desc||'').slice(0,90))+'</small>'+(c||mt?'<div class="inline" style="margin-top:3px">'+(c?'<span class="pill">'+esc(c)+'</span>':'')+(mt?'<span class="pill">'+esc(mt)+'</span>':'')+'</div>':'')+'</div><button class="btn sm ghost" data-bm="'+esc(x.id)+'" aria-label="Bookmark">'+(isBm?'★':'☆')+'</button></div>'}).join(''):'<div class="empty">'+(tab==='saved'?'No saved bookmarks yet.':'No matching '+esc(META.noun)+'.')+'</div>');
 }
 app.innerHTML='<div class="top"><div class="top-row"><h1>'+esc(PHX.app.label)+'</h1><span class="pill">'+esc(META.badge)+'</span></div><small>'+list.length+' '+esc(META.noun)+'</small></div>'
  +'<div class="tabs"><button class="tab '+(tab==='all'?'on':'')+'" data-tab="all">Browse</button><button class="tab '+(tab==='saved'?'on':'')+'" data-tab="saved">Saved'+(saved.size?' · '+saved.size:'')+'</button>'+(ALLOW_NOTES?'<button class="tab '+(tab==='add'?'on':'')+'" data-tab="add">+ Add</button>':'')+'</div>'+body;
 bindThumbErrors(META.icon);
 if(tab==='add'&&ALLOW_NOTES){
  for(const [id,k,mx] of [['wt','t',120],['wc','c',48],['wm','m',80],['wb','b',2000],['wg','g',100]]){const el=$('#'+id);if(el)el.addEventListener('input',()=>{addDraft[k]=String(el.value||'').slice(0,mx)})}
 }
 const qi=$('#wq');if(qi)qi.addEventListener('input',()=>{q=String(qi.value||'');const p=qi.selectionStart;draw();const n2=$('#wq');if(n2&&typeof n2.focus==='function'){n2.focus();if(p!=null&&typeof n2.setSelectionRange==='function')n2.setSelectionRange(p,p)}});
}
app.addEventListener('click',e=>{const t=e&&e.target;if(!t||!t.closest)return;
 const bm=t.closest('[data-bm]');if(bm){const id=String(bm.dataset.bm||'');if(id){if(saved.has(id))saved.delete(id);else{saved.add(id);while(saved.size>MAX_BM){saved.delete(saved.values().next().value)}}ST.bookmarks=[...saved];saveSt();draw()}return}
 if(t.closest('[data-back]')){openId='';msg='';return draw()}
 const sn=t.closest('[data-savenote]');if(sn&&ALLOW_NOTES){const id=String(sn.dataset.savenote||'');if(id&&id!=='__proto__'&&id!=='constructor'&&id!=='prototype'&&!(id in Object.prototype)){const v=String((($('#wn')||{}).value||'')).trim().slice(0,500);if(hasOwn(notes,id))delete notes[id];if(v){notes[id]=v;trimNotes()}delete noteDrafts[id];ST.notes=safeCopy(notes);saveSt();msg='Note saved.';draw()}return}
 const tb=t.closest('[data-tab]');if(tb){const nt=String(tb.dataset.tab||'');if(nt==='all'||nt==='saved'||(nt==='add'&&ALLOW_NOTES)){tab=nt;msg='';draw()}return}
 const ct=t.closest('[data-cat]');if(ct){cat=String(ct.dataset.cat||'');return draw()}
 const op=t.closest('[data-open]');if(op){openId=String(op.dataset.open||'');msg='';return draw()}
 if(t.closest('[data-add]')&&ALLOW_NOTES){
  const title=String((($('#wt')||{}).value||'')).trim().slice(0,120);
  const category=String((($('#wc')||{}).value||'')).trim().slice(0,48);
  const mt=String((($('#wm')||{}).value||'')).trim().slice(0,80);
  const body=String((($('#wb')||{}).value||'')).trim().slice(0,2000);
  const rawTags=String((($('#wg')||{}).value||'')).slice(0,100);
  if(!title){addDraft={t:title,c:category,m:mt,b:body,g:rawTags};msg='Enter a title.';return draw()}
  const tags=rawTags.split(',').map(x=>x.trim().replace(/^#+/,'').slice(0,24)).filter(Boolean).slice(0,6);
  const id='wk_'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
  const row={id,title,cat:category,meta:mt,summary:body.slice(0,140),body,tags,by:PHX.owner.id,preset:PRESET};
  addDraft={t:'',c:'',m:'',b:'',g:''};
  D.entries.push(row);PHX.send('entry',row);msg='';tab='all';openId=id;draw();
 }
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

function tracker(levers) {
    const preset = TRACKER_PRESETS.includes(String(levers.preset || '').toLowerCase()) ? String(levers.preset).toLowerCase() : 'vitals';
    const allowEdit = levers.allowEdit !== false;
    const syncFlags = levers.syncFlags !== false;
    const sharedMeters = levers.sharedMeters === true;
    const rawStep = Number(levers.step);
    const defaultStep = Number.isFinite(rawStep) && rawStep > 0 ? Math.max(1, Math.min(100, Math.round(rawStep))) : 5;
    const meta = {
        vitals: { badge: '❤️ Vitals', defaults: [{ id: 'hp', label: 'Health', value: 100, min: 0, max: 100, color: 'ok' }, { id: 'stamina', label: 'Stamina', value: 80, min: 0, max: 100, color: 'accent' }] },
        arcane: { badge: '✨ Arcane', defaults: [{ id: 'mana', label: 'Mana', value: 100, min: 0, max: 100, color: 'accent' }, { id: 'focus', label: 'Focus', value: 75, min: 0, max: 100, color: 'ok' }] },
        cyberware: { badge: '⚡ Cyberware', defaults: [{ id: 'integrity', label: 'Integrity', value: 100, min: 0, max: 100, color: 'ok' }, { id: 'load', label: 'Neural Load', value: 25, min: 0, max: 100, color: 'warn', invert: true }] },
        casefile: { badge: '🗂️ Case File', defaults: [{ id: 'progress', label: 'Lead Progress', value: 20, min: 0, max: 100, color: 'accent' }, { id: 'heat', label: 'Heat', value: 10, min: 0, max: 100, color: 'danger', invert: true }] },
    }[preset];
    const js = `${COMMON_JS}
${IMG_HELPER_JS}
const PRESET=${safeJson(preset)},META=${safeJson(meta)},ALLOW_EDIT=${allowEdit ? 'true' : 'false'},SYNC_FLAGS=${syncFlags ? 'true' : 'false'},SHARED_METERS=${sharedMeters ? 'true' : 'false'},DEF_STEP=${defaultStep};
const COLOR_TOKENS=Object.assign(Object.create(null),{accent:'var(--accent,var(--phx-accent,#2563eb))',ok:'var(--phx-ok,#22c55e)',warn:'var(--phx-warn,#f59e0b)',danger:'var(--phx-danger,#ef4444)'});
const safeColor=c=>{const s=String(c||'').trim().toLowerCase();if(hasOwn(COLOR_TOKENS,s))return COLOR_TOKENS[s];if(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(s))return s;return COLOR_TOKENS.accent};
const safeNum=(v,fb)=>{if(typeof v!=='number'&&typeof v!=='string')return fb;if(typeof v==='string'&&!v.trim())return fb;const n=Number(v);return Number.isFinite(n)?n:fb};
const ownerId=String((PHX.owner&&PHX.owner.id)||'');
const ownerSeg=ownerId.toLowerCase().replace(/[^a-z0-9._-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,32);
const isBadSeg=s=>!s||s==='__proto__'||s==='constructor'||s==='prototype';
const safeFlagKey=id=>{const aid=String((PHX.app&&PHX.app.id)||'').trim();const suf=String(id||'').toLowerCase().replace(/[^a-z0-9._-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40);if(!aid||isBadSeg(suf))return '';let tail=suf;if(!SHARED_METERS){if(isBadSeg(ownerSeg))return '';tail=ownerSeg+'_'+suf}const base='app:'+aid+':meter_';if(base.length+tail.length<=120)return base+tail;const room=120-base.length-9;return room>=1?(base+tail.slice(0,room)+'_'+fnv(tail)):''};
const serverVals=(!SHARED_METERS&&ownerId&&isPlain(D.metersByOwner)&&hasOwn(D.metersByOwner,ownerId)&&isPlain(D.metersByOwner[ownerId]))?safeCopy(D.metersByOwner[ownerId]):{};
const vals=Object.assign(Object.create(null),SHARED_METERS?{}:Object.assign({},serverVals,safeCopy(ST.values)));
const editedLocal=new Set();
const flagPending=Object.create(null),flagQueued=Object.create(null);
const localLogs=Array.isArray(ST.logs)?ST.logs.filter(isPlain).slice(-80):[];
D.logs=Array.isArray(D.logs)?D.logs.filter(isPlain):[];
let tab='meters',statusMsg='',logDraft={text:'',tag:''};
const flagsApi=!!(SYNC_FLAGS&&PHX.flags&&typeof PHX.flags.set==='function');
function metersList(){
 const src=(Array.isArray(D.meters)&&D.meters.some(isPlain))?D.meters:META.defaults;
 return src.filter(isPlain).slice(0,24).map((m,i)=>{
  const id=String(m.id||('m_'+i)).trim().slice(0,48);
  const mn=safeNum(m.min,0);const mx=Math.max(mn+1,safeNum(m.max,100));
  const rawV=hasOwn(vals,id)?safeNum(vals[id],safeNum(m.value,mn)):safeNum(m.value,mn);
  const value=Math.max(mn,Math.min(mx,Math.round(rawV*100)/100));
  const step=Math.max(1,Math.min(mx-mn,Math.round(safeNum(m.step,DEF_STEP))));
  const pct=Math.max(0,Math.min(100,Math.round(((value-mn)/(mx-mn))*100)));
  const inv=m.invert===true;
  const eff=inv?(100-pct):pct;
  const badge=String(m.status||'').trim()||(eff<=25?'Critical':eff<=55?'Caution':'Nominal');
  const cls=eff<=25?'is-bad':eff<=55?'is-warn':'is-ok';
  const flag=typeof m.flag==='string'&&m.flag.trim()?m.flag.trim():safeFlagKey(id);
  return {id,label:String(m.label||m.name||id),unit:String(m.unit||''),min:mn,max:mx,value,step,pct,badge,cls,color:safeColor(m.color),flag};
 });
}
if(flagsApi){
 capMode('flags').then(mode=>{
  if((mode==='allow'||mode==='ask')&&typeof PHX.flags.get==='function'){
   const ms=metersList();
   const prefix='app:'+String((PHX.app&&PHX.app.id)||'')+':';
   Promise.all(ms.filter(m=>m.flag&&(mode==='allow'||m.flag.startsWith(prefix))).map(m=>
    Promise.resolve().then(()=>PHX.flags.get(m.flag)).then(v=>{
     const n=safeNum(v,null);
     if(n===null||editedLocal.has(m.id)||isBadSeg(m.id)||(m.id in Object.prototype))return false;
     const cl=Math.max(m.min,Math.min(m.max,Math.round(n*100)/100));
     if(vals[m.id]!==cl){vals[m.id]=cl;return true}
     return false;
    },()=>false)
   )).then(rs=>{if(rs.some(Boolean)&&tab==='meters')draw()});
  }
 });
}
function syncFlag(flag,val){
 if(flagPending[flag]){flagQueued[flag]={val};return}
 flagPending[flag]=true;
 const done=()=>{delete flagPending[flag];if(hasOwn(flagQueued,flag)){const nxt=flagQueued[flag];delete flagQueued[flag];syncFlag(flag,nxt.val)}};
 capMode('flags').then(mode=>{
  if(mode!=='allow'&&mode!=='ask'){if(statusMsg){statusMsg='';if(tab==='meters')draw()}return}
  return Promise.resolve().then(()=>PHX.flags.set(flag,val)).then(res=>{
   if(res&&res.ok===false){if(isDenied(res)){statusMsg='';delete flagQueued[flag]}else statusMsg='Saved locally (flag sync failed).'}
   else{statusMsg='Synced to flag.'}
   if(tab==='meters')draw();
  },err=>{
   if(isDenied(err)){statusMsg='';delete flagQueued[flag]}else statusMsg='Saved locally (flag sync failed).';
   if(tab==='meters')draw();
  });
 }).then(done,done);
}
function clockStamp(){const c=(PHX.clock&&typeof PHX.clock==='object')?PHX.clock:{};return [c.date||(c.day?'Day '+c.day:''),c.time||''].filter(Boolean).join(' ')||'just now'}
function draw(){
 const ms=metersList();
 const ownerLogs=D.logs.filter(l=>!l.by||l.by===PHX.owner.id);
 const seen=new Set();const logs=[];
 for(const l of [...ownerLogs,...localLogs]){const k=String(l.id||'')||JSON.stringify([l.when,l.text]);if(!seen.has(k)){seen.add(k);logs.push(l)}}
 let body='';
 if(tab==='log'){
  body=(ALLOW_EDIT?'<div class="pad stack"><input id="tl" placeholder="Log an update or observation…" maxlength="300" value="'+esc(logDraft.text)+'"><input id="tt" placeholder="Tag / status (optional)" maxlength="32" value="'+esc(logDraft.tag)+'"><div><button class="btn" data-addlog>Add log</button></div></div>':'')
   +(logs.length?logs.slice().reverse().map(l=>'<div class="post"><span class="who">'+esc(l.tag||'Entry')+'</span><span class="t">'+esc(l.when||'')+'</span><div class="body">'+esc(l.text||'')+'</div></div>').join(''):'<div class="empty">No log entries yet.</div>');
 }else{
  body=ms.map(m=>'<div class="card" data-meter="'+esc(m.id)+'"><div class="top-row"><b>'+esc(m.label)+'</b><span class="pill '+m.cls+'">'+esc(m.badge)+'</span></div><div class="meter-bar"><div class="meter-fill" style="width:'+m.pct+'%;background:'+m.color+'"></div></div><div class="top-row"><small class="mono">'+esc(m.value)+' / '+esc(m.max)+(m.unit?' '+esc(m.unit):'')+'</small>'+(ALLOW_EDIT?'<div class="inline"><button class="btn sm ghost" data-step="'+esc(m.id)+'" data-delta="-'+m.step+'">−'+m.step+'</button><button class="btn sm ghost" data-step="'+esc(m.id)+'" data-delta="'+m.step+'">+'+m.step+'</button></div>':'')+'</div></div>').join('')
   +(statusMsg?'<div class="pad"><div class="msg">'+esc(statusMsg)+'</div></div>':'');
 }
 app.innerHTML='<div class="top"><div class="top-row"><h1>'+esc(PHX.app.label)+'</h1><span class="pill">'+esc(META.badge)+'</span></div><small>'+esc(PHX.owner.name)+'</small></div>'
  +'<div class="tabs"><button class="tab '+(tab==='meters'?'on':'')+'" data-tab="meters">Meters</button><button class="tab '+(tab==='log'?'on':'')+'" data-tab="log">Log'+(logs.length?' · '+logs.length:'')+'</button></div>'+body;
 if(tab==='log'&&ALLOW_EDIT){
  const tl=$('#tl');if(tl)tl.addEventListener('input',()=>{logDraft.text=String(tl.value||'').slice(0,300)});
  const tt=$('#tt');if(tt)tt.addEventListener('input',()=>{logDraft.tag=String(tt.value||'').slice(0,32)});
 }
}
app.addEventListener('click',e=>{const t=e&&e.target;if(!t||!t.closest)return;
 const tb=t.closest('[data-tab]');if(tb){const nt=String(tb.dataset.tab||'');if(nt==='meters'||nt==='log'){tab=nt;draw()}return}
 const sp=t.closest('[data-step]');if(sp&&ALLOW_EDIT){
  const id=String(sp.dataset.step||'');const delta=safeNum(sp.dataset.delta,0);
  const m=metersList().find(x=>x.id===id);if(!m||!delta)return;
  if(id==='__proto__'||id==='constructor'||id==='prototype'||(id in Object.prototype))return;
  const next=Math.max(m.min,Math.min(m.max,Math.round((m.value+delta)*100)/100));
  editedLocal.add(id);vals[id]=next;ST.values=safeCopy(vals);saveSt();
  PHX.send('meter',{id,label:m.label,value:next,min:m.min,max:m.max,preset:PRESET});
  if(flagsApi&&m.flag)syncFlag(m.flag,next);
  draw();return;
 }
 if(t.closest('[data-addlog]')&&ALLOW_EDIT){
  const text=String((($('#tl')||{}).value||'')).trim().slice(0,300);if(!text)return;
  const tag=String((($('#tt')||{}).value||'')).trim().slice(0,32);
  const row={id:'lg_'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),by:PHX.owner.id,text,tag,when:clockStamp()};
  logDraft={text:'',tag:''};
  localLogs.push(row);if(localLogs.length>80)localLogs.splice(0,localLogs.length-80);
  ST.logs=localLogs.slice();saveSt();
  PHX.send('log',row);draw();
 }
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

function bookings(levers) {
    const preset = BOOKINGS_PRESETS.includes(String(levers.preset || '').toLowerCase()) ? String(levers.preset).toLowerCase() : 'venue';
    const currency = String(levers.currency || '$').slice(0, 12);
    const rawParty = Number(levers.maxParty);
    const maxParty = Number.isFinite(rawParty) && rawParty >= 1 ? Math.min(50, Math.round(rawParty)) : 8;
    const defaultTime = /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(String(levers.defaultTime || '').trim()) ? String(levers.defaultTime).trim() : '18:00';
    const meta = {
        venue: { badge: '🍽️ Reservations', icon: '🍽️', noun: 'venues', cta: 'Reserve' },
        transit: { badge: '🎟️ Tickets', icon: '🎟️', noun: 'departures', cta: 'Book ticket' },
        clinic: { badge: '🩺 Appointments', icon: '🩺', noun: 'services', cta: 'Book visit' },
        guild: { badge: '🛡️ Guild Desk', icon: '🛡️', noun: 'slots', cta: 'Request slot' },
    }[preset];
    const js = `${COMMON_JS}
${IMG_HELPER_JS}
const PRESET=${safeJson(preset)},META=${safeJson(meta)},CUR=${safeJson(currency)},MAX_PARTY=${maxParty},DEF_TIME=${safeJson(defaultTime)};
D.services=Array.isArray(D.services)?D.services.filter(isPlain):[];
D.bookings=Array.isArray(D.bookings)?D.bookings.filter(isPlain):[];
const localBookings=Array.isArray(ST.bookings)?ST.bookings.filter(isPlain).slice(-60):[];
let tab='browse',pickId='',busy=false,msg='',msgErr=false,draft=null;
const sid=(s,i)=>String((s&&s.id)||('sv_'+i));
const allServices=()=>D.services.map((s,i)=>({s,i,id:sid(s,i)})).filter(x=>isPlain(x.s));
const schedApi=typeof PHX.schedule==='function';
const cleanPrice=v=>{if(typeof v!=='number'&&typeof v!=='string')return 0;if(typeof v==='string'&&!v.trim())return 0;const n=Number(v);return Number.isFinite(n)&&n>0?Math.round(n*100)/100:0};
const validIso=s=>{const m=/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(String(s||''));if(!m)return '';const y=+m[1],mo=+m[2],d=+m[3];if(mo<1||mo>12||d<1||d>31)return '';const dt=new Date(Date.UTC(y,mo-1,d));return (dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d)?String(s):''};
function myBookings(){
 const map=new Map();
 for(const b of [...localBookings,...D.bookings]){
  if(!isPlain(b)||b.by!==PHX.owner.id)continue;
  const id=String(b.id||'');if(!id)continue;
  map.set(id,b);
 }
 return [...map.values()];
}
function saveLocalBooking(row){
 const idx=localBookings.findIndex(b=>b&&String(b.id)===String(row.id));
 if(idx>=0)localBookings[idx]=row;else localBookings.push(row);
 if(localBookings.length>60)localBookings.splice(0,localBookings.length-60);
 ST.bookings=localBookings.slice();saveSt();
}
function draw(){
 const svs=allServices();const mine=myBookings();
 const ck=(PHX.clock&&typeof PHX.clock==='object')?PHX.clock:{};
 let body='';
 let curDraft=null;
 if(pickId){
  const hit=svs.find(x=>x.id===pickId);
  if(!hit){pickId='';draft=null;return draw()}
  const s=hit.s;const slots=Array.isArray(s.slots)?s.slots.map(x=>String(x||'').trim()).filter(Boolean).slice(0,12):[];
  const defDate=(typeof ck.date==='string')?validIso(ck.date.trim()):'';
  const defDay=(!defDate&&(typeof ck.day==='number'||typeof ck.day==='string')&&String(ck.day).trim()!==''&&Number.isFinite(Number(ck.day))&&Number(ck.day)>=1)?String(Math.round(Number(ck.day))):'';
  curDraft=draft||{d:defDate,y:defDay,t:slots.length?slots[0]:DEF_TIME,p:'1',n:''};
  body='<div class="card stack"><div class="inline">'+thumbHtml(s,META.icon,draw)+'<div class="grow"><b>'+esc(s.title||s.name||'Service')+'</b><small>'+esc(s.desc||'')+'</small></div></div>'
   +'<label><small>Date (YYYY-MM-DD)</small><input id="bd" placeholder="2026-06-15" value="'+esc(curDraft.d)+'" maxlength="10"></label>'
   +'<label><small>Or story day</small><input id="by" type="number" min="1" max="100000" placeholder="1" value="'+esc(curDraft.y)+'"></label>'
   +(slots.length?'<label><small>Time slot</small><select id="bt">'+slots.map(sl=>'<option value="'+esc(sl)+'"'+(curDraft.t===sl?' selected':'')+'>'+esc(sl)+'</option>').join('')+'</select></label>':'<label><small>Time</small><input id="bt" value="'+esc(curDraft.t)+'" maxlength="20"></label>')
   +'<label><small>Party size (1–'+MAX_PARTY+')</small><input id="bp" type="number" min="1" max="'+MAX_PARTY+'" value="'+esc(curDraft.p)+'"></label>'
   +'<input id="bn" placeholder="Note (optional)" maxlength="240" value="'+esc(curDraft.n)+'">'
   +'<div class="inline"><button class="btn" data-confirm'+(busy?' disabled':'')+'>'+(busy?'Booking…':esc(META.cta))+'</button><button class="btn ghost" data-back'+(busy?' disabled':'')+'>Back</button></div>'
   +(msg?'<div class="msg'+(msgErr?' err':'')+'">'+esc(msg)+'</div>':'')+'</div>';
 }else if(tab==='mine'){
  body=(msg?'<div class="pad"><div class="msg'+(msgErr?' err':'')+'">'+esc(msg)+'</div></div>':'')
   +(mine.length?mine.slice().reverse().map(b=>{const st=String(b.status||'pending').toLowerCase();const cls=st==='booked'?'is-ok':(st==='cancelled'?'is-bad':'is-warn');const when=[b.date||(b.day?'Day '+b.day:''),b.time||''].filter(Boolean).join(' · ');return '<div class="card"><div class="top-row"><div class="grow"><b>'+esc(b.title||'Booking')+'</b><small>'+esc(when||'Unscheduled')+' · Party '+esc(b.party||1)+(b.synced===false&&st==='pending'?' · Local pending (not on Calendar)':'')+'</small>'+(b.note?'<div class="msg">'+esc(b.note)+'</div>':'')+'</div><span class="pill '+cls+'">'+esc(st)+'</span></div>'+(st!=='cancelled'?'<div class="inline" style="margin-top:8px"><button class="btn sm ghost" data-cancel="'+esc(b.id)+'"'+(busy?' disabled':'')+'>Cancel</button></div>':'')+'</div>'}).join(''):'<div class="empty">No bookings yet.</div>');
 }else{
  body=svs.length?svs.map(x=>{const s=x.s;const pv=cleanPrice(s.price);const pr=pv>0?CUR+pv.toFixed(2):'';return '<div class="row" data-pick="'+esc(x.id)+'">'+thumbHtml(s,META.icon,draw)+'<div class="grow"><b>'+esc(s.title||s.name||'Service')+'</b><small>'+esc(s.desc||'')+(s.location?' · '+esc(s.location):'')+'</small></div><div style="text-align:right">'+(pr?'<b>'+esc(pr)+'</b><br>':'')+'<button class="btn sm ghost" data-pick="'+esc(x.id)+'">'+esc(META.cta)+'</button></div></div>'}).join(''):'<div class="empty">No '+esc(META.noun)+' listed yet.</div>';
 }
 app.innerHTML='<div class="top"><div class="top-row"><h1>'+esc(PHX.app.label)+'</h1><span class="pill">'+esc(META.badge)+'</span></div><small>'+esc(PHX.owner.name)+'</small></div>'
  +'<div class="tabs"><button class="tab '+(tab==='browse'&&!pickId?'on':'')+'" data-tab="browse">Browse</button><button class="tab '+(tab==='mine'?'on':'')+'" data-tab="mine">My bookings'+(mine.length?' · '+mine.length:'')+'</button></div>'+body;
 bindThumbErrors(META.icon);
 if(curDraft){
  for(const [id,k,mx] of [['bd','d',10],['by','y',10],['bt','t',20],['bp','p',6],['bn','n',240]]){const el=$('#'+id);if(el){const upd=()=>{draft=Object.assign({},draft||curDraft,{[k]:String(el.value||'').slice(0,mx)})};el.addEventListener('input',upd);el.addEventListener('change',upd)}}
 }
}
function finishBooking(row,notice){
 const di=D.bookings.findIndex(b=>b&&String(b.id)===row.id);
 if(di>=0)D.bookings[di]=row;else D.bookings.push(row);
 saveLocalBooking(row);
 PHX.send('booking',Object.assign({op:'create'},row));
 busy=false;pickId='';draft=null;tab='mine';msg=notice;msgErr=false;draw();
}
app.addEventListener('click',e=>{const t=e&&e.target;if(!t||!t.closest||busy)return;
 if(t.closest('[data-back]')){pickId='';draft=null;msg='';msgErr=false;return draw()}
 const tb=t.closest('[data-tab]');if(tb){const nt=String(tb.dataset.tab||'');if(nt==='browse'||nt==='mine'){tab=nt;pickId='';draft=null;msg='';msgErr=false;draw()}return}
 const pk=t.closest('[data-pick]');if(pk){pickId=String(pk.dataset.pick||'');draft=null;msg='';msgErr=false;return draw()}
 if(t.closest('[data-confirm]')){
  const hit=allServices().find(x=>x.id===pickId);if(!hit)return;
  const s=hit.s;
  const dateRaw=String((($('#bd')||{}).value||'')).trim();
  const dayRaw=String((($('#by')||{}).value||'')).trim();
  const time=String((($('#bt')||{}).value||DEF_TIME)).trim().slice(0,20);
  const pRaw=String((($('#bp')||{}).value||'1')).trim();
  const note=String((($('#bn')||{}).value||'')).trim().slice(0,240);
  draft={d:dateRaw.slice(0,10),y:dayRaw.slice(0,10),t:time,p:pRaw.slice(0,6),n:note};
  const date=validIso(dateRaw);
  if(dateRaw&&!date){msg='Date must use a valid YYYY-MM-DD.';msgErr=true;return draw()}
  const dayN=dayRaw?Number(dayRaw):NaN;
  const day=(!date&&Number.isFinite(dayN)&&dayN>=1&&dayN<=100000)?Math.round(dayN):null;
  if(!date&&!day){msg='Enter a date or story day.';msgErr=true;return draw()}
  const pN=Number(pRaw||'1');
  const party=Number.isFinite(pN)?Math.max(1,Math.min(MAX_PARTY,Math.round(pN))):1;
  const id='bk'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
  const title=String(s.title||s.name||'Booking').slice(0,80);
  const base={id,serviceId:hit.id,title,by:PHX.owner.id,date,day,time,party,note,preset:PRESET,scheduleId:'',status:'pending',synced:false};
  if(!schedApi)return finishBooking(base,'Saved locally as pending (Calendar sync unavailable).');
  busy=true;msg='';msgErr=false;draw();
  capMode('schedule').then(mode=>{
   if(mode==='off')return finishBooking(base,'Saved locally as pending (Calendar permission is off).');
   const details='Party of '+party+(note?' — '+note:'');
   const req={id,title,time,details,where:'phone'};
   if(date)req.date=date;
   else if(day)req.day=day;
   return Promise.resolve().then(()=>PHX.schedule(req)).then(res=>{
    if(res===false||(res&&res.ok===false)){
     if(isDenied(res))return finishBooking(base,'Saved locally as pending (Calendar permission denied).');
     busy=false;msg=String((res&&res.error)||'Could not schedule booking.');msgErr=true;return draw();
    }
    const scId=(res&&typeof res.id==='string')?res.id:id;
    finishBooking(Object.assign({},base,{status:'booked',synced:true,scheduleId:scId}),'Booked and added to Calendar.');
   },err=>{
    if(isDenied(err))return finishBooking(base,'Saved locally as pending (Calendar permission denied).');
    busy=false;msg=String((err&&err.message)||'Could not schedule booking.');msgErr=true;draw();
   });
  }).catch(err=>{busy=false;msg=String((err&&err.message)||'Could not complete booking.');msgErr=true;draw()});
  return;
 }
 const cc=t.closest('[data-cancel]');if(cc){
  const id=String(cc.dataset.cancel||'');
  const b=myBookings().find(x=>String(x.id)===id);
  if(!b||b.status==='cancelled')return;
  const complete=notice=>{
   const next=Object.assign(safeCopy(b),{status:'cancelled'});
   const di=D.bookings.findIndex(x=>x&&String(x.id)===id);
   if(di>=0)D.bookings[di]=next;
   saveLocalBooking(next);
   PHX.send('booking',{op:'cancel',id,scheduleId:String(b.scheduleId||'')});
   busy=false;msg=notice;msgErr=false;draw();
  };
  if(b.synced&&b.scheduleId&&typeof PHX.unschedule==='function'){
   busy=true;draw();
   capMode('schedule').then(mode=>{
    if(mode==='off'){busy=false;msg='Cannot cancel synced booking while Calendar permission is off.';msgErr=true;return draw()}
    return Promise.resolve().then(()=>PHX.unschedule(b.scheduleId)).then(res=>{
     if(res===false||(res&&res.ok===false)){busy=false;msg=String((res&&res.error)||'Could not remove booking from Calendar.');msgErr=true;return draw()}
     return complete('Booking cancelled.');
    },err=>{busy=false;msg=String((err&&err.message)||'Could not remove booking from Calendar.');msgErr=true;draw()});
   }).catch(err=>{busy=false;msg=String((err&&err.message)||'Could not cancel booking.');msgErr=true;draw()});
   return;
  }
  complete('Booking cancelled.');
 }
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

export function kitCode(kind, levers = {}) {
    const base = hasOwn(KIT_LEVERS, kind) ? KIT_LEVERS[kind] : {};
    const lv = Object.assign(safeCopy(base), safeCopy(levers));
    if (kind === 'forum') return forum(lv);
    if (kind === 'game') return game(lv);
    if (kind === 'shop') return shop(lv);
    if (kind === 'wiki') return wiki(lv);
    if (kind === 'tracker') return tracker(lv);
    if (kind === 'bookings') return bookings(lv);
    return null;
}
