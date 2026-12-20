/* Built-in app designs (v4.24). Every built-in app screen carries .qx and .qx-<type>; each app has its own solid,
   themed surface (like a real app), so text never sits directly on the wallpaper. Sizes follow --phx-fs. */
const fs = (r) => `calc(${r}rem * var(--phx-fs,1.15))`;
export const APPS_CSS = `
.qx{--qx-bg:#0f1115;--qx-fg:#f3f4f6;--qx-mute:rgba(243,244,246,.62);--qx-card:#1a1d24;--qx-line:rgba(255,255,255,.08);--qx-bar:rgba(15,17,21,.96);background:var(--qx-bg);color:var(--qx-fg);border-radius:inherit}
.qx .qt-pane{text-shadow:none}
.qx .qt-appbar{margin:0;border-radius:0;padding:9px 12px;background:var(--qx-bar);backdrop-filter:none;-webkit-backdrop-filter:none;border:0;border-bottom:1px solid var(--qx-line);box-shadow:none;color:var(--qx-fg);font-size:${fs(.9)};text-shadow:none}
.qx .qt-appbar b{font-weight:700}.qx .qt-appbar small{color:var(--qx-mute);opacity:1}
.qx-appic{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:7px;font-size:.8rem;cursor:default!important}
.qx .qa-hero h2{font-size:${fs(1.15)}}.qx .qa-hero small{color:var(--qx-mute);opacity:1;font-size:${fs(.64)}}
.qx .qa-item{background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-fg)}
.qx .qa-title{font-size:${fs(.8)}}.qx .qa-sub{font-size:${fs(.64)};color:var(--qx-mute);opacity:1}.qx .qa-snip{font-size:${fs(.7)};opacity:.9}
.qx .qa-tab{background:var(--qx-card);border-color:var(--qx-line);color:var(--qx-fg);font-size:${fs(.66)}}.qx .qa-tab.is-on{background:var(--qa-accent,#4aa3ff);border-color:transparent;color:#fff}
.qx .qa-detail .qa-body{font-size:${fs(.8)}}.qx .qa-detail h3{font-size:${fs(1.05)}}
.qx .qt-hint{color:var(--qx-mute);opacity:1}
.qx-search{display:flex;align-items:center;gap:6px;margin:8px 10px 4px;padding:7px 12px;border-radius:10px;background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-mute);font-size:${fs(.75)}}
.qx-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--qx-fg);font:inherit}
.qx .qt-li{background:var(--qx-card);border:1px solid var(--qx-line);backdrop-filter:none;box-shadow:none;margin:0;border-radius:0;border-width:0 0 1px}
.qx .qt-li:first-of-type{border-top-width:0}.qx .qt-li-prev,.qx .qt-li-time{color:var(--qx-mute);opacity:1}
.qx .qt-li-name{font-size:${fs(.82)}}.qx .qt-li-prev{font-size:${fs(.7)}}

/* Messages */
.qx-chats{--qa-accent:#34c759}
.qx-chats .qt-li{padding:10px 12px}.qx-chats .qt-li-ava{width:40px;height:40px}.qx-chats .qt-pane{padding:0}
.qx-chats .qt-unread,.qx-chats .qt-dot{background:#34c759;color:#04210d;font-weight:800}

/* Contacts */
.qx-contacts{--qa-accent:#0a84ff}.qx-contacts .qt-pane{padding:0}
.qco-me{display:flex;gap:10px;align-items:center;padding:12px;border-bottom:1px solid var(--qx-line)}.qco-me .qt-li-ava{width:46px;height:46px}.qco-me b{display:block;font-size:${fs(.9)}}.qco-me small{color:var(--qx-mute);font-size:${fs(.66)}}
.qco-letter{position:sticky;top:0;z-index:1;padding:3px 12px;font-size:${fs(.62)};font-weight:800;color:#64b5ff;background:rgba(20,22,30,.55);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.qx-contacts .qt-li{padding:9px 12px}.qx-contacts .qt-ccard{padding:22px 14px}.qx-contacts .qt-ccard-name{font-size:${fs(1.15)}}.qx-contacts .qt-ccard-sub,.qx-contacts .qt-ccard-bio{color:var(--qx-mute);opacity:1;font-size:${fs(.72)}}
.qx-contacts .qt-ccard-btns button{background:#1f2937;color:#e5e7eb;border:1px solid var(--qx-line)}

/* News: newspaper */
.qx-news,.qx-feed{--qx-bg:#f6f3ec;--qx-fg:#16130f;--qx-mute:#6b645a;--qx-card:#fffdf8;--qx-line:rgba(22,19,15,.12);--qx-bar:#f6f3ec;--qa-accent:#b91c1c}
.qn-mast{padding:12px 14px 6px;text-align:center;border-bottom:3px double #16130f;margin:0 10px}
.qn-name{font-family:Georgia,"Times New Roman",serif;font-weight:900;font-size:${fs(1.45)};letter-spacing:.01em;line-height:1.05}
.qn-date{font-size:${fs(.6)};text-transform:uppercase;letter-spacing:.12em;color:var(--qx-mute);margin-top:4px}
.qn-ticker{display:flex;gap:8px;align-items:center;margin:8px 10px 2px;padding:5px 8px;background:#b91c1c;color:#fff;border-radius:6px;font-size:${fs(.68)};overflow:hidden;white-space:nowrap}
.qn-ticker b{flex-shrink:0;font-size:.62rem;letter-spacing:.1em;background:#fff;color:#b91c1c;padding:1px 5px;border-radius:3px}.qn-ticker span{overflow:hidden;text-overflow:ellipsis}
.qx-news .qx-tags{padding:8px 10px 6px}
.qn-hero{position:relative;margin:4px 10px 6px;height:170px;border-radius:12px;overflow:hidden;background:#2b2b2b center/cover;cursor:pointer;display:grid;place-items:center}
.qn-hero-ic{font-size:3rem;opacity:.6}
.qn-hero-txt{position:absolute;left:0;right:0;bottom:0;padding:26px 12px 10px;background:linear-gradient(transparent,rgba(0,0,0,.88));color:#fff}
.qn-hero-txt b{display:block;font-family:Georgia,serif;font-size:${fs(1)};line-height:1.2}.qn-hero-txt small{opacity:.8;font-size:${fs(.6)}}
.qx-news .qa-item,.qx-feed .qa-item{border-radius:0;border-width:0 0 1px;background:transparent;margin:0;padding:10px 4px}
.qx-news .qa-title,.qx-feed .qa-title{font-family:Georgia,serif;font-size:${fs(.86)}}
.qx-news .qa-chip{background:#16130f;color:#fff}.qx-news .qa-chip.is-new{background:#b91c1c}
.qx-news .qa-detail h3{font-family:Georgia,serif;font-size:${fs(1.2)}}.qx-news .qa-detail .qa-body{font-family:Georgia,serif;line-height:1.6}

/* Jobs / quest board */
.qx-board{--qx-bg:#0c1424;--qx-card:#131f36;--qx-line:rgba(148,163,184,.16);--qx-bar:#0c1424;--qx-mute:#94a3b8;--qa-accent:#f59e0b}
.qj-card{border-left-width:4px!important}.qj-S{border-left-color:#ef4444!important}.qj-A{border-left-color:#a855f7!important}.qj-B{border-left-color:#3b82f6!important}.qj-C{border-left-color:#22c55e!important}.qj-D,.qj-E{border-left-color:#64748b!important}
.qj-meta{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.qj-meta span{font-size:${fs(.6)};padding:1px 7px;border-radius:99px;background:rgba(148,163,184,.14);color:#cbd5e1}.qj-meta .qj-pay{background:rgba(245,158,11,.18);color:#fbbf24;font-weight:700}

/* Mail */
.qx-mail{--qx-bg:#ffffff;--qx-fg:#202124;--qx-mute:#5f6368;--qx-card:#fff;--qx-line:#e8eaed;--qx-bar:#f6f8fc;--qa-accent:#0b57d0}
.qm-row{border-radius:0!important;border-width:0 0 1px!important;margin:0!important;padding:10px 8px!important;position:relative}
.qm-row .qa-title,.qm-row .qa-sub{font-weight:400!important}.qm-row.is-unread .qa-title b,.qm-row.is-unread .qa-sub{font-weight:800!important;color:#202124}
.qm-row.is-unread::before{content:"";position:absolute;left:2px;top:50%;width:6px;height:6px;margin-top:-3px;border-radius:99px;background:#0b57d0}
.qx-mail .qa-chip.is-new{display:none}

/* Browser */
.qx-browser{--qx-bg:#f1f3f4;--qx-fg:#202124;--qx-mute:#5f6368;--qx-card:#fff;--qx-line:#dadce0;--qx-bar:#e8eaed;--qa-accent:#1a73e8}
.qx-browser .qa-search{background:#fff;border:1px solid #dadce0;color:#202124;box-shadow:0 1px 4px rgba(32,33,36,.12);margin:6px 12px}.qx-browser .qa-search input{color:#202124}
.qbr-logo{text-align:center;margin:22px 0 10px;font-size:${fs(1.3)}}.qbr-logo b{font-weight:800;letter-spacing:-.01em;color:#1a73e8}
.qbr-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px 4px;padding:14px 10px}
.qbr-tile{text-align:center;cursor:pointer}.qbr-tile span{display:grid;place-items:center;width:42px;height:42px;margin:0 auto 4px;border-radius:99px;background:#e8f0fe;color:#1a73e8;font-weight:800}.qbr-tile small{font-size:${fs(.55)};color:#3c4043;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qx-browser .qb-chiprow span{background:#fff;border:1px solid #dadce0;color:#3c4043}.qx-browser .qt-sub{color:#5f6368;opacity:1}
.qx-browser .qb-result{background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.08)}

/* Notes */
.qx-notes{--qx-bg:#fffbea;--qx-fg:#3b2f00;--qx-mute:#8a7a3c;--qx-card:#fff4c2;--qx-line:rgba(120,90,0,.15);--qx-bar:#fff6d1;--qa-accent:#d97706}
.qx-notes .qn-card{background:#fff;box-shadow:0 1px 3px rgba(120,90,0,.18);border-top:4px solid #f59e0b;font-size:${fs(.68)}}.qx-notes .qn-card b{font-size:${fs(.78)}}
.qx-notes .qn-edit{background:repeating-linear-gradient(#fffdf2,#fffdf2 23px,#efe3b0 24px);font-size:${fs(.82)};line-height:24px}
.qx-notes .qa-btn.is-ghost{color:#b45309;border-color:#f59e0b}

/* Photos */
.qx-gallery{--qa-accent:#0a84ff}
.qx-gallery .qg-day{font-size:${fs(.7)};color:#fff;opacity:1;padding:10px 8px 4px;font-weight:700}
.qg-album{cursor:pointer}.qg-albsec{display:none}.qg-albsec.is-on{display:block}.qg-albhead{display:flex;align-items:center;gap:8px;padding:8px 10px}.qg-albhead small{color:var(--qx-mute);margin-left:auto}.qg-back{cursor:pointer;color:var(--qx-accent,#0a84ff);font-size:${fs(.7)}}.qg-albums{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:8px 10px}.qg-album b{display:block;font-size:${fs(.72)};margin-top:4px}.qg-album small{color:var(--qx-mute);font-size:${fs(.6)}}
.qg-cover{aspect-ratio:1/1;border-radius:10px;background:#222 center/cover}

/* Camera */
.qx-camera{--qx-bg:#000;--qx-bar:#000;--qx-line:transparent}
.qc-top{display:flex;justify-content:space-around;padding:6px 10px;font-size:${fs(.6)};color:#ffd60a;letter-spacing:.04em}
.qc-grid-on::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 33.1%,rgba(255,255,255,.25) 33.3%,transparent 33.5%,transparent 66.4%,rgba(255,255,255,.25) 66.6%,transparent 66.8%),linear-gradient(transparent 33.1%,rgba(255,255,255,.25) 33.3%,transparent 33.5%,transparent 66.4%,rgba(255,255,255,.25) 66.6%,transparent 66.8%);border-radius:inherit}
.qc-modes{display:flex;justify-content:center;gap:12px;padding:6px 0 2px;font-size:${fs(.56)};letter-spacing:.08em;color:rgba(255,255,255,.55);overflow:hidden;white-space:nowrap}.qc-modes .is-on{color:#ffd60a;font-weight:800}
.qx-camera .qc-hint{background:#1c1c1e;color:#fff;border:0}

/* Work portal */
.qx-login{--qx-bg:linear-gradient(180deg,#0b1f3a,#0a1628);--qx-card:#12294a;--qx-line:rgba(147,197,253,.16);--qx-bar:#0b1f3a;--qx-mute:#93c5fd;--qa-accent:#3b82f6}
.qx-login .qt-work{background:#10233f!important;border:1px solid var(--qx-line)!important;backdrop-filter:none}.qx-login .qt-field{background:#0a1628;border:1px solid var(--qx-line);text-align:left;padding:9px 10px}
.qx-login .qt-signin{background:#3b82f6;font-weight:700;padding:9px 26px}.qx-login .qw-kpi{background:#163a69}.qx-login .qw-row{background:#0f2747;font-size:${fs(.72)}}

/* Phone */
.qx-phone{--qa-accent:#30d158}
.qx-phone .qp-row{font-size:${fs(.78)};padding:9px 12px}.qx-phone .qp-row small{color:var(--qx-mute)}
.qx-phone .qp-pad{gap:14px;padding:14px 34px}.qx-phone .qp-key{background:#2c2c2e;font-size:${fs(1.25)};font-weight:400}.qx-phone .qp-key:active{background:#636366}
.qx-phone .qp-num{font-size:${fs(1.4)};text-align:center;min-height:32px;padding-top:10px;letter-spacing:.06em}
.qx-phone .qp-call{display:grid;place-items:center;width:30px;height:30px;border-radius:99px;background:rgba(48,209,88,.16)}

/* Plot: director's desk */
.qx-plot{--qx-bg:#15110d;--qx-card:#211a13;--qx-line:rgba(251,191,36,.14);--qx-bar:#15110d;--qx-mute:#c8b48c;--qa-accent:#d97706}
.qx-plot .qy-card,.qx-plot .qy-in{background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-fg)}.qx-plot .qy-h{color:#fbbf24}

/* Settings */
.qx-settings{--qx-bg:#000;--qx-card:#1c1c1e;--qx-line:rgba(255,255,255,.08);--qx-bar:#000;--qa-accent:#0a84ff}
.qx-settings .qz{font-size:${fs(.78)}}.qx-settings .qz-group{background:#1c1c1e}.qx-settings .qz-h,.qx-settings .qz-note{color:var(--qx-mute);opacity:1}.qx-settings .qz-me{background:#1c1c1e}


/* v4.27: frosted wallpaper. Messages, Contacts, Phone, Photos and Social sit on a heavily blurred, tinted copy of the owner's wallpaper (no solid black). */
.qx-chats,.qx-contacts,.qx-phone,.qx-gallery,.qx-social{--qx-bg:transparent;--qx-card:rgba(255,255,255,.045);--qx-line:rgba(255,255,255,.1);--qx-bar:rgba(12,14,22,.28);--qx-mute:rgba(240,242,250,.72);
  background:linear-gradient(180deg,rgba(10,12,20,calc(.2 + var(--phx-frost,.55) * .3)),rgba(10,12,20,calc(.3 + var(--phx-frost,.55) * .3)));backdrop-filter:blur(36px) saturate(160%);-webkit-backdrop-filter:blur(36px) saturate(160%)}
.qx-chats .qt-appbar,.qx-contacts .qt-appbar,.qx-phone .qt-appbar,.qx-gallery .qt-appbar,.qx-social .qt-appbar{background:var(--qx-bar)}
.qx-chats .qt-li,.qx-contacts .qt-li{background:transparent}.qx-chats .qt-li:hover,.qx-contacts .qt-li:hover{background:rgba(255,255,255,.06)}
.qx-gallery .qg-cell{box-shadow:0 0 0 1px rgba(255,255,255,.06)}

/* Social: its own refined look on top of the frost (soft brand glow, glass cards, profiles) */
.qx-social{font-family:"Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;letter-spacing:-.005em;-webkit-font-smoothing:antialiased;--qa-accent:#ff3d7f;background:radial-gradient(120% 70% at 0% 0%,rgba(255,61,127,.20),transparent 60%),radial-gradient(110% 70% at 100% 100%,rgba(124,58,237,.22),transparent 62%),linear-gradient(180deg,rgba(12,8,20,calc(.28 + var(--phx-frost,.55) * .3)),rgba(12,8,20,calc(.38 + var(--phx-frost,.55) * .3)))}
.qs-top{display:flex;align-items:center;padding:10px 14px 2px}.qs-brand{font-family:"Playfair Display","Didot","Bodoni 72",Georgia,serif;font-style:italic;font-weight:600;font-size:${fs(1.4)};background:linear-gradient(90deg,#ffd1e3,#ff7aa8 45%,#c4a6ff);-webkit-background-clip:text;background-clip:text;color:transparent;letter-spacing:.01em}.qs-top-ic{margin-left:auto;font-size:${fs(.9)};opacity:.85}
.qx-social .qs-tabs{padding:6px 10px 4px}.qx-social .qa-tab{border-radius:99px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1)}.qx-social .qa-tab.is-on{background:linear-gradient(90deg,#ff3d7f,#a855f7);border-color:transparent}
.qx-social .qs-stories{padding:6px 10px 10px}.qx-social .qs-story{cursor:pointer;font-size:${fs(.52)};opacity:.92}.qx-social .qs-story .qt-li-ava{width:46px;height:46px;box-shadow:0 0 0 2px rgba(10,8,18,.9),0 0 0 4px transparent;background:linear-gradient(#222,#222) padding-box,linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf) border-box;border:2.5px solid transparent}
.qx-social .qs-compose{margin:2px 10px 10px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:16px;align-items:center}.qx-social .qs-compose .qt-li-ava{width:26px;height:26px}
.qx-social .qs-post{background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.09);border-radius:18px;margin:0 10px 12px;box-shadow:0 8px 24px rgba(0,0,0,.25)}
.qx-social .qs-head{cursor:pointer;padding:9px 11px}.qs-who{display:flex;flex-direction:column;line-height:1.15}.qs-who b{font-size:${fs(.74)};font-weight:700;letter-spacing:-.01em}.qs-who small{font-size:${fs(.56)};color:var(--qx-mute);margin:0!important}.qs-dots{margin-left:auto;opacity:.6;letter-spacing:.1em}
.qx-social .qs-media{border-radius:0}.qx-social .qs-media.is-text{background:linear-gradient(135deg,rgba(255,61,127,.55),rgba(124,58,237,.55))!important;color:#fff;font-family:"Playfair Display",Georgia,serif;font-style:italic;font-weight:600;font-size:${fs(.95)};line-height:1.35;padding:26px}
.qx-social .qs-acts{padding:8px 12px 0}.qs-save{margin-left:auto}.qx-social .qs-cap,.qx-social .qs-comments{font-size:${fs(.72)}}.qx-social .qs-likes{font-size:${fs(.68)};padding:2px 12px}.qx-social .qs-cap{padding:0 12px 6px}.qx-social .qs-more,.qx-social .qs-comments{padding-left:12px;padding-right:12px}
.qs-person{display:flex;align-items:center;gap:10px;padding:9px 12px;cursor:pointer;border-bottom:1px solid var(--qx-line)}.qs-person .qt-li-ava{width:40px;height:40px}.qs-person b{display:block;font-size:${fs(.78)}}.qs-person small{color:var(--qx-mute);font-size:${fs(.62)}}.qs-person .qx-social .qs-compose .qs-attach,.qs-attach{background:transparent!important;border:0!important;box-shadow:none!important;width:auto;color:inherit;font-size:1.05em;cursor:pointer;opacity:.8;padding:0 4px}.qs-attach:hover{opacity:1}.qs-btn{margin-left:auto}
.qs-btn{padding:5px 12px;border-radius:9px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.14);color:#fff;font:inherit;font-size:${fs(.64)};font-weight:700;cursor:pointer}.qs-btn.is-on{background:linear-gradient(90deg,#ff3d7f,#a855f7);border-color:transparent}
.qs-prof{padding:14px 14px 10px}.qs-prof-top{display:flex;align-items:center;gap:16px}.qs-prof-ava{position:relative;width:76px;height:76px;border-radius:99px;overflow:hidden;flex-shrink:0;display:grid;place-items:center;font-size:1.6rem;background:linear-gradient(#222,#222) padding-box,linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf) border-box;border:3px solid transparent}.qs-prof-ava img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.qs-stats{display:flex;flex:1;justify-content:space-around;text-align:center}.qs-stats b{display:block;font-size:${fs(.92)}}.qs-stats small{font-size:${fs(.58)};color:var(--qx-mute)}
.qs-prof-name{margin-top:10px;font-weight:800;font-size:${fs(.82)}}.qs-prof-rel{font-size:${fs(.62)};color:#ff9cc2}.qs-prof-bio{font-size:${fs(.7)};margin-top:3px;line-height:1.35;opacity:.9}.qs-prof-btns{display:flex;gap:6px;margin-top:10px}.qs-prof-btns .qs-btn{flex:1}
.qs-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;border-top:1px solid var(--qx-line)}.qs-tile{aspect-ratio:1/1;background:#222 center/cover;cursor:pointer;display:grid;place-items:center;overflow:hidden}.qs-tile.is-text{background:linear-gradient(135deg,rgba(255,61,127,.5),rgba(124,58,237,.5))!important;cursor:default;padding:6px}.qs-tile span{font-size:${fs(.52)};text-align:center;line-height:1.25}


.qx-social .qs-compose input::placeholder{color:rgba(255,255,255,.62)}
/* Forum (Reddit-like boards, shared by everyone) */
.qx-forum{--qx-bg:#0e1113;--qx-fg:#e8ecef;--qx-mute:#8ba2ad;--qx-card:#181c1f;--qx-line:rgba(255,255,255,.08);--qx-bar:#0e1113;--qa-accent:#ff4500}
.qf-top{display:flex;align-items:center;gap:8px;padding:8px 12px 2px}.qf-top small{color:var(--qx-mute);font-size:${fs(.62)}}
.qf-new{margin-left:auto;padding:5px 11px;border-radius:99px;border:0;background:#ff4500;color:#fff;font:inherit;font-weight:700;font-size:${fs(.62)};cursor:pointer}.qf-new.is-busy,.qn-refresh.is-busy{opacity:.5;pointer-events:none}
.qf-favs{display:flex;gap:6px;overflow-x:auto;padding:4px 10px 8px}.qf-favs span{flex-shrink:0;padding:4px 10px;border-radius:99px;background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.62)};cursor:pointer}
.qf-post{display:flex;gap:8px;margin:0 8px 8px;padding:9px 10px;border-radius:12px;background:var(--qx-card);border:1px solid var(--qx-line);cursor:pointer}
.qf-vote{display:flex;flex-direction:column;align-items:center;min-width:30px;font-size:${fs(.62)};color:var(--qx-mute)}.qf-vote span{cursor:pointer;line-height:1}.qf-vote span.is-on{color:#ff4500}.qf-vote b{color:var(--qx-fg);margin:2px 0}.qf-down{opacity:.6}
.qf-main{flex:1;min-width:0}.qf-meta{font-size:${fs(.56)};color:var(--qx-mute)}.qf-board{color:var(--qx-fg);font-weight:700}.qf-title{font-weight:700;font-size:${fs(.8)};line-height:1.25;margin:3px 0}.qf-snip{font-size:${fs(.68)};color:#c3ced4;line-height:1.35;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.qf-foot{margin-top:5px;font-size:${fs(.58)};color:var(--qx-mute)}
.qf-flair{display:inline-block;margin-right:5px;padding:0 6px;border-radius:99px;background:#33464f;font-size:${fs(.52)};font-weight:700;vertical-align:1px}
.qf-boardrow,.qf-bhead{display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--qx-line);cursor:pointer}.qf-boardrow b,.qf-bhead b{display:block;font-size:${fs(.76)}}.qf-boardrow small,.qf-bhead small{color:var(--qx-mute);font-size:${fs(.6)}}
.qf-bic{display:grid;place-items:center;width:32px;height:32px;flex-shrink:0;border-radius:99px;background:#272d31;font-size:1rem}.qf-star{margin-left:auto;font-size:1.15rem;color:var(--qx-mute);cursor:pointer;padding:2px 4px}.qf-star.is-on{color:#ffb000}
.qf-bhead{cursor:default;margin-bottom:8px;background:linear-gradient(90deg,rgba(255,69,0,.18),transparent)}
.qf-thread{padding:10px 12px}.qf-thread h3{margin:6px 0;font-size:${fs(1)}}.qf-thread .qa-body{font-size:${fs(.76)};line-height:1.5}.qf-acts{display:flex;gap:14px;margin:10px 0;font-size:${fs(.64)};color:var(--qx-mute)}.qf-acts span{cursor:pointer}.qf-acts .is-on{color:#ff4500}
.qf-com{padding:7px 0 7px 10px;border-left:2px solid #2c3438;margin:6px 0;font-size:${fs(.7)};line-height:1.4}.qf-com .qf-meta b{color:var(--qx-fg)}

/* News: get the latest edition */
.qn-mast{position:relative}.qn-refresh{position:absolute;right:0;top:10px;width:28px;height:28px;border-radius:99px;border:1px solid var(--qx-line);background:var(--qx-card);color:var(--qx-fg);cursor:pointer;font-size:.9rem}

/* Camera: jump to Photos */
.qc-thumb{cursor:pointer;display:grid;place-items:center;font-size:1.1rem}
.qc-photos{justify-self:end;display:flex;flex-direction:column;align-items:center;gap:1px;cursor:pointer;font-size:1.15rem;padding:4px 8px;border-radius:12px;background:rgba(255,255,255,.08)}.qc-photos small{font-size:${fs(.52)};color:rgba(255,255,255,.8)}

/* Older chats: a small clock time in each bubble */
.qt-mini-time{display:block;margin-top:2px;font-style:normal;font-size:${fs(.5)};opacity:.6;text-align:right}

/* Home screen folders + drag (v4.27.1: folders are big, two per row) */
.qt-grid[data-home]{grid-template-columns:repeat(4,1fr);gap:16px 4px}
.qt-grid[data-home] .qt-folder{grid-column:span 2}
.qt-grid[data-home] .qt-folder .qt-folder-ic{width:118px;height:118px;border-radius:26px;padding:9px;gap:6px}
.qt-grid[data-home] .qt-folder .qt-folder-ic i{border-radius:9px;font-size:1.05rem;box-shadow:0 2px 5px rgba(0,0,0,.25)}
.qt-grid[data-home] .qt-folder .qt-app-lb{font-size:${fs(.72)};font-weight:600;margin-top:2px}
.qt-grid[data-home] .qt-folder .qt-badge{right:calc(50% - 66px)}
.qt-folder-ic{background:rgba(255,255,255,.22)!important;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);display:grid!important;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:2px;padding:5px;place-items:stretch!important;overflow:hidden}
.qt-folder-ic i{display:grid;place-items:center;border-radius:3px;font-size:.42rem;font-style:normal;min-width:0;min-height:0;overflow:hidden;line-height:1}
.qt-folder-pop{position:absolute;inset:0;z-index:6;display:grid;place-items:center;background:rgba(0,0,0,.28);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);animation:qt-in .16s ease-out}
.qt-folder-box{width:84%;padding:12px 10px 10px;border-radius:26px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.22);box-shadow:0 18px 50px rgba(0,0,0,.35)}
.qt-folder-name{display:block;width:100%;box-sizing:border-box;margin:0 0 6px;padding:4px 8px;border:0;border-radius:10px;background:transparent;color:#fff;font:inherit;font-weight:700;font-size:${fs(.95)};text-align:center;outline:0}.qt-folder-name:not([readonly]):focus{background:rgba(0,0,0,.25)}
.qt-folder-grid{padding:6px 0!important}.qt-folder-tip{display:block;text-align:center;font-size:${fs(.52)};opacity:.65}
.is-editable .qt-app{touch-action:none;user-select:none;-webkit-user-select:none}
.qt-app.is-dragging{opacity:.25}
.qt-drag-ghost{position:fixed;z-index:50;pointer-events:none;transform:scale(1.12);filter:drop-shadow(0 10px 18px rgba(0,0,0,.45))}
.qt-app.is-hover .qt-app-ic{transform:scale(1.06);transition:transform .2s;box-shadow:0 0 0 2px rgba(255,255,255,.35),0 4px 10px rgba(0,0,0,.4)}
.qt-app.is-hover .qt-app-ic::after{content:"";position:absolute;inset:-5px;border-radius:17px;border:2px solid #fff;clip-path:inset(100% 0 0 0);animation:qt-hold 5s linear forwards}
.qt-app .qt-app-ic{position:relative}
.qt-app.is-merge .qt-app-ic{transform:scale(1.15);box-shadow:0 0 0 3px #fff,0 0 18px rgba(255,255,255,.6)}
@keyframes qt-hold{to{clip-path:inset(0 0 0 0)}}

/* v4.32 weather */
.qx-weather{--qx-bg:#0b1220;--qx-fg:#fff}
.qw{position:relative;min-height:100%;padding:14px 12px 18px;color:#fff;overflow:hidden;background:linear-gradient(180deg,#3b82c4,#69a9e0)}
.qw-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.qw-fx i{position:absolute;inset:-50%;display:block}
.qw-hero{position:relative;text-align:center;padding:18px 0 14px;text-shadow:0 1px 6px rgba(0,0,0,.35)}
.qw-place{font-size:calc(15px*var(--phx-fs,1));font-weight:600;opacity:.95}
.qw-temp{font-size:calc(64px*var(--phx-fs,1));font-weight:200;line-height:1.05}
.qw-cond{font-size:calc(16px*var(--phx-fs,1));font-weight:600}
.qw-hilo,.qw-date{font-size:calc(13px*var(--phx-fs,1));opacity:.9;margin-top:2px}
.qw-week{position:relative;margin-top:8px;border-radius:16px;padding:8px 10px;background:rgba(0,0,0,.22);backdrop-filter:blur(10px)}
.qw-wtitle{font-size:11px;text-transform:uppercase;letter-spacing:.06em;opacity:.75;padding:2px 0 6px;border-bottom:1px solid rgba(255,255,255,.18)}
.qw-day{display:grid;grid-template-columns:52px 30px 1fr auto;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.1);font-size:calc(13px*var(--phx-fs,1))}
.qw-day:last-child{border-bottom:0}.qw-day small{opacity:.8}.qw-day.is-past{opacity:.5}.qw-day.is-today{font-weight:700}
.qw-ic{font-size:18px;text-align:center}.qw-t{white-space:nowrap}.qw-t b{margin-right:4px}
.qw-foot{position:relative;text-align:center;font-size:11px;opacity:.7;margin-top:8px}
.qw-btn{margin-top:10px;border:0;border-radius:99px;padding:7px 14px;background:#fff;color:#0b4a7a;font-weight:700}
.qc-hero{display:flex;justify-content:space-between;align-items:flex-end;padding:16px 14px 10px;background:linear-gradient(135deg,#ef4444,#f97316);color:#fff}.qc-hero h2{margin:0;font-size:26px}.qc-hero small{opacity:.85}
.qc-row{display:flex;gap:10px;align-items:center;padding:8px 12px;border-bottom:1px solid rgba(127,127,127,.15)}.qc-row.is-past{opacity:.5}.qc-row.is-today .qc-date{background:#ef4444;color:#fff}
.qc-date{display:flex;flex-direction:column;align-items:center;min-width:44px;padding:4px;border-radius:10px;background:rgba(239,68,68,.1);line-height:1.1}.qc-date b{font-size:18px}.qc-date small{font-size:10px;text-transform:uppercase;opacity:.8}
.qc-main{display:flex;flex-direction:column;flex:1;min-width:0}.qc-main small{opacity:.75}.qc-sep{padding:6px 12px;font-size:11px;text-transform:uppercase;opacity:.6}
.qw-none{background:linear-gradient(180deg,#334155,#64748b)}.qw-big{font-size:48px}
.qw-sunny{background:linear-gradient(180deg,#1e88e5,#64b5f6 60%,#ffd54f)}
.qw-sunny .qw-fx i:first-child{inset:auto;top:-60px;right:-60px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(255,236,150,.95),rgba(255,200,60,.35) 45%,transparent 70%);animation:qw-pulse 6s ease-in-out infinite}
.qw-heat{background:linear-gradient(180deg,#f57c00,#ffb74d 60%,#ffe082)}
.qw-heat .qw-fx i:first-child{background:repeating-linear-gradient(180deg,transparent 0 18px,rgba(255,255,255,.08) 18px 20px);animation:qw-shimmer 3s linear infinite}
.qw-partly{background:linear-gradient(180deg,#3d7cc0,#90b8e0)}
.qw-cloudy,.qw-windy{background:linear-gradient(180deg,#5b6b7d,#98a6b5)}
.qw-partly .qw-fx i,.qw-cloudy .qw-fx i{inset:auto;width:220px;height:70px;border-radius:50px;background:rgba(255,255,255,.35);filter:blur(6px);animation:qw-drift 26s linear infinite}
.qw-partly .qw-fx i:nth-child(1),.qw-cloudy .qw-fx i:nth-child(1){top:40px;left:-240px}
.qw-partly .qw-fx i:nth-child(2),.qw-cloudy .qw-fx i:nth-child(2){top:120px;left:-300px;animation-duration:34s;opacity:.7}
.qw-partly .qw-fx i:nth-child(3),.qw-cloudy .qw-fx i:nth-child(3){top:200px;left:-260px;animation-duration:40s;opacity:.5}
.qw-windy .qw-fx i{background:repeating-linear-gradient(170deg,transparent 0 40px,rgba(255,255,255,.18) 40px 42px,transparent 42px 90px);animation:qw-wind 1.6s linear infinite}
.qw-fog{background:linear-gradient(180deg,#8f9aa6,#c3cbd3)}
.qw-fog .qw-fx i{inset:auto;left:-50%;width:200%;height:60px;background:linear-gradient(90deg,transparent,rgba(255,255,255,.45),transparent);filter:blur(10px);animation:qw-fogmove 14s ease-in-out infinite alternate}
.qw-fog .qw-fx i:nth-child(1){top:60px}.qw-fog .qw-fx i:nth-child(2){top:170px;animation-duration:19s}.qw-fog .qw-fx i:nth-child(3){top:280px;animation-duration:23s}
.qw-drizzle,.qw-rain{background:linear-gradient(180deg,#37474f,#607d8b)}
.qw-storm{background:linear-gradient(180deg,#1c2331,#3a4556)}
.qw-drizzle .qw-fx i:first-child,.qw-rain .qw-fx i:first-child,.qw-storm .qw-fx i:first-child{background:repeating-linear-gradient(105deg,transparent 0 9px,rgba(200,225,255,.45) 9px 10px,transparent 10px 22px);background-size:100% 120px;animation:qw-rain .45s linear infinite}
.qw-drizzle .qw-fx i:first-child{opacity:.45;animation-duration:.8s}
.qw-storm .qw-fx i:nth-child(2){background:#fff;opacity:0;animation:qw-flash 7s infinite}
.qw-snow,.qw-cold{background:linear-gradient(180deg,#6f8fb0,#c9d9ea)}
.qw-snow .qw-fx i,.qw-sleet .qw-fx i,.qw-hail .qw-fx i{background-image:radial-gradient(circle,rgba(255,255,255,.95) 0 2px,transparent 3px),radial-gradient(circle,rgba(255,255,255,.7) 0 1.5px,transparent 2.5px);background-size:46px 46px,29px 29px;background-position:0 0,13px 21px;animation:qw-snow 9s linear infinite}
.qw-snow .qw-fx i:nth-child(2){animation-duration:14s;opacity:.6}
.qw-sleet{background:linear-gradient(180deg,#4b5d70,#8ea2b5)}
.qw-sleet .qw-fx i:nth-child(2){background:repeating-linear-gradient(100deg,transparent 0 12px,rgba(220,235,255,.4) 12px 13px,transparent 13px 26px);animation:qw-rain .6s linear infinite}
.qw-hail{background:linear-gradient(180deg,#3e4b5a,#7c8b9b)}
.qw-hail .qw-fx i{background-size:34px 34px,22px 22px;animation-duration:2.2s}
.qw-cold .qw-fx i:first-child{background:radial-gradient(ellipse at top,rgba(255,255,255,.45),transparent 60%)}
@keyframes qw-pulse{50%{transform:scale(1.08);opacity:.85}}
@keyframes qw-drift{to{transform:translateX(780px)}}
@keyframes qw-rain{to{background-position:0 120px}}
@keyframes qw-snow{to{transform:translateY(46px)}}
@keyframes qw-flash{0%,91%,95%,100%{opacity:0}92%,94%{opacity:.55}93%{opacity:.1}}
@keyframes qw-fogmove{to{transform:translateX(25%)}}
@keyframes qw-wind{to{transform:translateX(90px)}}
@keyframes qw-shimmer{to{transform:translateY(20px)}}
`;
