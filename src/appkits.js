// App kits (v4.11): ready-made multi-screen apps whose data lives in the app's profile (shared by every phone in
// the chat) and whose actions come back to the extension: forum posts, game scores, shop orders.
// Each kit returns { html, css, js } for the sandboxed app frame; the frame reads PHX.data and calls PHX.send().

export const KITS = [
    ['forum', '🗨️ Message board', 'Forums with boards, threads and older posts. Characters post; you can post as the phone owner.'],
    ['game', '🎮 Playable game', 'A quick tap game with a high-score table per character, including scores you set while playing as them.'],
    ['shop', '🛍️ Shop / delivery', 'A catalog, cart and checkout. Orders land in the buyer\'s inventory and the story hears about them.'],
];
export const KIT_LEVERS = {
    forum: { postsPerFill: 6, activeIds: '', tone: 'casual, in-jokes, a few lurkers' },
    game: { title: 'Tap Rush', seconds: 15, npcScores: true, difficulty: 'normal' },
    shop: { currency: '$', priceLevel: 'normal', delivery: '30–45 min', itemsPerFill: 8 },
};
export function kitDefaults(kind) {
    return {
        forum: { boards: [{ id: 'general', name: 'General', about: 'Anything goes', threads: [] }] },
        game: { scores: [] },
        shop: { catalog: [], orders: [] },
    }[kind] || {};
}

const BASE_CSS = `body{background:var(--phx-bg,#10131a);color:var(--phx-ink,#eef2f7);font-family:var(--phx-font-body,system-ui,sans-serif)}
.top{padding:14px 12px 8px;background:linear-gradient(135deg,color-mix(in srgb,var(--accent,var(--phx-accent,#3b82f6)) 18%,var(--phx-surface,#181d27)),var(--phx-surface,#181d27));color:var(--phx-ink,#eef2f7);border-bottom:1px solid var(--phx-border,rgba(148,163,184,.22));position:sticky;top:0;z-index:2}.top h1{margin:0;font-size:18px;font-family:var(--phx-font-heading,inherit)}.top small{color:inherit;opacity:.82}
.row{display:flex;gap:8px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--phx-border,rgba(148,163,184,.18));cursor:pointer}.row:hover{background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 6%,transparent))}.row b{display:block}.row small{color:var(--phx-muted,inherit);opacity:.82}
.grow{flex:1;min-width:0}.pill{font-size:11px;padding:2px 8px;border-radius:99px;background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 10%,transparent));color:var(--phx-ink,#eef2f7);border:1px solid var(--phx-border,transparent)}.btn{border:1px solid transparent;border-radius:var(--phx-radius,99px);padding:8px 14px;background:var(--accent,var(--phx-accent,#3b82f6));color:var(--phx-accent-ink,#fff);font-weight:600;cursor:pointer}
.btn.ghost{background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 10%,transparent));color:var(--phx-ink,#eef2f7);border:1px solid var(--phx-border,color-mix(in srgb,var(--phx-ink,#eef2f7) 24%,transparent))}.back{cursor:pointer;opacity:.85;margin-right:6px}.post{padding:10px 12px;border-bottom:1px solid var(--phx-border,rgba(148,163,184,.16))}.post .who{font-weight:600}.post .t{color:var(--phx-muted,inherit);opacity:.78;font-size:11px;margin-left:6px}
textarea,input{width:100%;background:var(--phx-surface2,rgba(128,128,128,.12));color:var(--phx-ink,inherit);border:1px solid var(--phx-border,rgba(148,163,184,.25));border-radius:var(--phx-radius-sm,10px);padding:8px;font:inherit}.pad{padding:10px 12px}.tabs{display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid var(--phx-border,transparent)}.tab{padding:5px 12px;border-radius:99px;background:var(--phx-surface2,color-mix(in srgb,var(--phx-ink,#eef2f7) 10%,transparent));color:var(--phx-ink,#eef2f7);border:1px solid var(--phx-border,transparent);cursor:pointer}.tab.on{background:var(--accent,var(--phx-accent,#3b82f6));color:var(--phx-accent-ink,#fff);border-color:transparent}
.empty{padding:24px;text-align:center;color:var(--phx-muted,inherit);opacity:.78}`;
const COMMON_JS = `const D=PHX.data||{};const N=id=>(PHX.names&&Object.prototype.hasOwnProperty.call(PHX.names,id)&&PHX.names[id])||id;const $=s=>document.querySelector(s);const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));const app=document.getElementById('app');`;

function forum() {
    const js = `${COMMON_JS}
let view={b:null,t:null};D.boards=D.boards||[];
function draw(){
 if(view.t!=null){const b=D.boards[view.b],t=b.threads[view.t];app.innerHTML='<div class="top"><span class="back" data-back>‹</span><b>'+esc(t.title)+'</b><br><small>'+esc(b.name)+' · '+t.posts.length+' posts</small></div>'+t.posts.map(p=>'<div class="post"><span class="who">'+esc(N(p.by))+'</span><span class="t">'+esc(p.time||'')+'</span><div>'+esc(p.text)+'</div></div>').join('')+'<div class="pad"><textarea id="re" rows="2" placeholder="Reply as '+esc(PHX.owner.handle)+'…"></textarea><p><button class="btn" data-reply>Post reply</button></p></div>';return}
 if(view.b!=null){const b=D.boards[view.b];app.innerHTML='<div class="top"><span class="back" data-back>‹</span><b>'+esc(b.name)+'</b><br><small>'+esc(b.about||'')+'</small></div><div class="pad"><input id="nt" placeholder="New thread title"><p><textarea id="nb" rows="2" placeholder="First post"></textarea></p><button class="btn" data-new>Start thread</button></div>'+(b.threads.length?b.threads.slice().reverse().map(t=>{const i=b.threads.indexOf(t);const last=t.posts[t.posts.length-1]||{};return '<div class="row" data-t="'+i+'"><div class="grow"><b>'+esc(t.title)+'</b><small>'+esc(N(t.by))+' · '+t.posts.length+' posts · last: '+esc(N(last.by||''))+' '+esc(last.time||'')+'</small></div>'+(t.pinned?'<span class="pill">📌</span>':'')+'</div>'}).join(''):'<div class="empty">No threads yet.</div>');return}
 app.innerHTML='<div class="top"><h1>'+esc(PHX.app.label)+'</h1><small>'+D.boards.length+' boards</small></div>'+D.boards.map((b,i)=>'<div class="row" data-b="'+i+'"><div class="grow"><b>'+esc(b.name)+'</b><small>'+esc(b.about||'')+'</small></div><span class="pill">'+b.threads.length+'</span></div>').join('');
}
app.addEventListener('click',e=>{const t=e.target;
 if(t.closest('[data-back]')){if(view.t!=null)view.t=null;else view.b=null;return draw()}
 const b=t.closest('[data-b]');if(b){view.b=+b.dataset.b;return draw()}
 const th=t.closest('[data-t]');if(th){view.t=+th.dataset.t;return draw()}
 if(t.closest('[data-reply]')){const v=$('#re').value.trim();if(!v)return;const bd=D.boards[view.b],tt=bd.threads[view.t];tt.posts.push({by:PHX.owner.id,text:v,time:'now'});PHX.send('post',{board:bd.id,thread:tt.id,title:tt.title,text:v});draw()}
 if(t.closest('[data-new]')){const ti=$('#nt').value.trim(),v=$('#nb').value.trim();if(!ti)return;const bd=D.boards[view.b];const id='t'+Date.now().toString(36);bd.threads.push({id,title:ti,by:PHX.owner.id,posts:v?[{by:PHX.owner.id,text:v,time:'now'}]:[]});PHX.send('post',{board:bd.id,thread:id,title:ti,text:v,newThread:true});view.t=bd.threads.length-1;draw()}
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

function game(levers) {
    const secs = Math.max(5, Math.min(60, Number(levers.seconds) || 15));
    const js = `${COMMON_JS}
D.scores=D.scores||[];let tab='play',score=0,left=${secs},timer=null;
const best=()=>{const m=Object.create(null);D.scores.forEach(s=>{if(!m[s.by]||Number(s.score)>Number(m[s.by].score))m[s.by]=s});return Object.values(m).sort((a,b)=>Number(b.score)-Number(a.score))};
function board(){const b=best();return b.length?b.map((s,i)=>'<div class="row"><b style="width:22px">'+(i+1)+'</b><div class="grow"><b>'+esc(N(s.by))+(s.by===PHX.owner.id?' (you)':'')+'</b><small>'+esc(s.when||'')+'</small></div><span class="pill">'+esc(s.score)+'</span></div>').join(''):'<div class="empty">No scores yet. Be the first.</div>'}
function draw(){app.innerHTML='<div class="top"><h1>'+esc((PHX.levers&&PHX.levers.title)||PHX.app.label)+'</h1><small>Playing as '+esc(PHX.owner.name)+'</small></div><div class="tabs"><span class="tab '+(tab==='play'?'on':'')+'" data-tab="play">Play</span><span class="tab '+(tab==='top'?'on':'')+'" data-tab="top">High scores</span></div>'+(tab==='top'?board():'<div class="pad"><div id="hud">Tap the target as many times as you can in ${secs}s.</div><div id="arena" style="position:relative;height:300px;border-radius:var(--phx-radius,14px);background:var(--phx-surface2,rgba(128,128,128,.12));border:1px solid var(--phx-border,transparent);margin:8px 0;overflow:hidden"></div><button class="btn" data-start>Start</button></div>')}
function spot(){const a=$('#arena');if(!a)return;a.innerHTML='';const d=document.createElement('div');const sz=${levers.difficulty === 'hard' ? 34 : levers.difficulty === 'easy' ? 64 : 48};d.style.cssText='position:absolute;width:'+sz+'px;height:'+sz+'px;border-radius:99px;background:var(--accent);box-shadow:0 0 18px var(--accent);cursor:pointer;left:'+Math.random()*(a.clientWidth-sz)+'px;top:'+Math.random()*(a.clientHeight-sz)+'px';d.onclick=ev=>{ev.stopPropagation();score++;hud();spot()};a.appendChild(d)}
function hud(){const h=$('#hud');if(h)h.textContent='Score '+score+' · '+left+'s'}
function start(){score=0;left=${secs};hud();spot();clearInterval(timer);timer=setInterval(()=>{left--;hud();if(left<=0){clearInterval(timer);const a=$('#arena');if(a)a.innerHTML='<div class="empty" style="padding-top:110px">Time! '+score+' points</div>';D.scores.push({by:PHX.owner.id,score,when:'just now'});PHX.send('score',{score});}},1000)}
app.addEventListener('click',e=>{const t=e.target.closest('[data-tab]');if(t){tab=t.dataset.tab;clearInterval(timer);return draw()}if(e.target.closest('[data-start]'))start()});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

function shop(levers) {
    const js = `${COMMON_JS}
D.catalog=D.catalog||[];D.orders=D.orders||[];const cur=${JSON.stringify(String(levers.currency || '$')).replace(/</g, '\\u003c')};const delivery=${JSON.stringify(String(levers.delivery || '')).replace(/</g, '\\u003c')};let cart={},tab='shop',q='';
const price=n=>esc(cur)+Number(n||0).toFixed(2);const total=()=>Object.entries(cart).reduce((s,[i,n])=>s+(D.catalog[i]?D.catalog[i].price*n:0),0);
function draw(){const n=Object.values(cart).reduce((a,b)=>a+b,0);
 let body='';
 if(tab==='shop'){const cats=[...new Set(D.catalog.map(c=>c.cat).filter(Boolean))];body='<div class="pad"><input id="q" placeholder="Search" value="'+esc(q)+'"></div>'+(D.catalog.length?D.catalog.map((c,i)=>({c,i})).filter(x=>!q||(x.c.name+' '+(x.c.desc||'')).toLowerCase().includes(q.toLowerCase())).map(({c,i})=>'<div class="row"><span style="font-size:26px">'+esc(c.emoji||'📦')+'</span><div class="grow"><b>'+esc(c.name)+'</b><small>'+esc(c.desc||'')+(c.cat?' · '+esc(c.cat):'')+'</small></div><div style="text-align:right"><b>'+price(c.price)+'</b><br><button class="btn ghost" data-add="'+i+'">'+(cart[i]?'+'+cart[i]:'Add')+'</button></div></div>').join(''):'<div class="empty">The catalog is empty. Fill it from the Apps tab.</div>')}
 if(tab==='cart'){const rows=Object.entries(cart).map(([i,k])=>'<div class="row"><div class="grow"><b>'+esc(D.catalog[i].name)+'</b><small>'+k+' × '+price(D.catalog[i].price)+'</small></div><button class="btn ghost" data-rm="'+i+'">−</button></div>').join('');body=rows?rows+'<div class="pad"><b>Total '+price(total())+'</b><p><input id="note" placeholder="Note for the order (optional)"></p><button class="btn" data-buy>Place order</button><p><small>Delivery: '+esc(delivery)+'</small></p></div>':'<div class="empty">Your cart is empty.</div>'}
 if(tab==='orders'){const mine=D.orders.filter(o=>o.by===PHX.owner.id);body=mine.length?mine.slice().reverse().map(o=>'<div class="row"><div class="grow"><b>'+esc(o.items.map(x=>x.n+'× '+x.name).join(', '))+'</b><small>'+esc(o.when||'')+' · '+esc(o.status||'placed')+'</small></div><b>'+price(o.total)+'</b></div>').join(''):'<div class="empty">No orders yet.</div>'}
 app.innerHTML='<div class="top"><h1>'+esc(PHX.app.label)+'</h1><small>'+esc(PHX.owner.name)+'</small></div><div class="tabs"><span class="tab '+(tab==='shop'?'on':'')+'" data-tab="shop">Shop</span><span class="tab '+(tab==='cart'?'on':'')+'" data-tab="cart">Cart'+(n?' · '+n:'')+'</span><span class="tab '+(tab==='orders'?'on':'')+'" data-tab="orders">Orders</span></div>'+body;
 const qi=$('#q');if(qi)qi.oninput=()=>{q=qi.value;const p=qi.selectionStart;draw();const n2=$('#q');n2.focus();n2.setSelectionRange(p,p)};
}
app.addEventListener('click',e=>{const t=e.target;const tb=t.closest('[data-tab]');if(tb){tab=tb.dataset.tab;return draw()}
 const a=t.closest('[data-add]');if(a){cart[a.dataset.add]=(cart[a.dataset.add]||0)+1;return draw()}
 const r=t.closest('[data-rm]');if(r){const i=r.dataset.rm;cart[i]--;if(cart[i]<=0)delete cart[i];return draw()}
 if(t.closest('[data-buy]')){const items=Object.entries(cart).map(([i,k])=>({id:D.catalog[i].id||D.catalog[i].name,name:D.catalog[i].name,n:k,price:D.catalog[i].price,emoji:D.catalog[i].emoji}));const o={by:PHX.owner.id,items,total:total(),when:'just now',status:'on the way',note:($('#note')||{}).value||''};D.orders.push(o);PHX.send('order',o);cart={};tab='orders';draw()}
});draw();`;
    return { html: '<div id="app"></div>', css: BASE_CSS, js };
}

export function kitCode(kind, levers = {}) {
    const lv = Object.assign({}, KIT_LEVERS[kind] || {}, levers || {});
    if (kind === 'forum') return forum(lv);
    if (kind === 'game') return game(lv);
    if (kind === 'shop') return shop(lv);
    return null;
}
