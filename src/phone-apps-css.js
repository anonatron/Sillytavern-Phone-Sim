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
.qx-chats{--qx-bg:#0b0d10;--qx-card:#0b0d10;--qa-accent:#34c759}
.qx-chats .qt-li{padding:10px 12px}.qx-chats .qt-li-ava{width:40px;height:40px}.qx-chats .qt-pane{padding:0}
.qx-chats .qt-unread,.qx-chats .qt-dot{background:#34c759;color:#04210d;font-weight:800}

/* Contacts */
.qx-contacts{--qx-bg:#111214;--qx-card:#111214;--qa-accent:#0a84ff}.qx-contacts .qt-pane{padding:0}
.qco-me{display:flex;gap:10px;align-items:center;padding:12px;border-bottom:1px solid var(--qx-line)}.qco-me .qt-li-ava{width:46px;height:46px}.qco-me b{display:block;font-size:${fs(.9)}}.qco-me small{color:var(--qx-mute);font-size:${fs(.66)}}
.qco-letter{position:sticky;top:0;z-index:1;padding:3px 12px;font-size:${fs(.62)};font-weight:800;color:#0a84ff;background:#1b1c1f}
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

/* Social */
.qx-social{--qx-bg:#000;--qx-card:#000;--qx-line:rgba(255,255,255,.1);--qx-bar:#000;--qa-accent:#ff3b6b}
.qx-social .qs-post{background:#000;border:0;border-bottom:1px solid var(--qx-line);border-radius:0;margin:0 0 6px}
.qx-social .qs-story .qt-li-ava{box-shadow:0 0 0 2px #000,0 0 0 4px #e1306c;background:#222}
.qx-social .qs-compose{background:#111;border-color:var(--qx-line)}.qx-social .qs-cap,.qx-social .qs-comments{font-size:${fs(.72)}}.qx-social .qs-likes{font-size:${fs(.68)}}
.qx-social .qs-media.is-text{background:linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045);color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.4)}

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
.qx-gallery{--qx-bg:#000;--qx-card:#111;--qx-line:rgba(255,255,255,.1);--qx-bar:#000;--qa-accent:#0a84ff}
.qx-gallery .qg-day{font-size:${fs(.7)};color:#fff;opacity:1;padding:10px 8px 4px;font-weight:700}
.qg-albums{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:8px 10px}.qg-album b{display:block;font-size:${fs(.72)};margin-top:4px}.qg-album small{color:var(--qx-mute);font-size:${fs(.6)}}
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
.qx-phone{--qx-bg:#000;--qx-card:#000;--qx-line:rgba(255,255,255,.1);--qx-bar:#000;--qa-accent:#30d158}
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
`;
