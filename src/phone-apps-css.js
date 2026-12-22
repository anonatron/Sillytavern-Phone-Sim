/* Built-in app designs. Every built-in app screen carries .qx and .qx-<type>.
   Uses --phx-app-* / --phx-* / --qx-* / --qa-accent tokens with classic fallbacks when unthemed. */
const fs = (r) => `calc(${r}rem * var(--phx-fs,1.15))`;
export const APPS_CSS = `
.qx{--qx-bg:var(--phx-app-bg,#0f1115);--qx-fg:var(--phx-app-fg,#f3f4f6);--qx-mute:var(--phx-app-mute,rgba(243,244,246,.62));--qx-card:var(--phx-app-card,#1a1d24);--qx-line:var(--phx-app-line,rgba(255,255,255,.08));--qx-bar:var(--phx-app-bar,rgba(15,17,21,.96));background:var(--qx-bg);color:var(--qx-fg);font-family:var(--phx-app-font-body,var(--phx-font-body,system-ui,sans-serif));border-radius:inherit}
.qx .qt-pane{text-shadow:none}
.qx .qt-appbar{margin:0;border-radius:0;padding:9px 12px;background:var(--qx-bar);backdrop-filter:none;-webkit-backdrop-filter:none;border:0;border-bottom:1px solid var(--qx-line);box-shadow:none;color:var(--qx-fg);font-size:${fs(.9)};text-shadow:none}
.qx .qt-appbar b{font-weight:700;font-family:var(--phx-app-font-heading,var(--phx-font-heading,inherit))}.qx .qt-appbar small{color:var(--qx-mute);opacity:1}
.qx-appic{position:relative;display:inline-grid;place-items:center;width:22px;height:22px;border-radius:7px;font-size:.8rem;overflow:hidden;cursor:default!important}
.qx .qa-hero h2{font-size:${fs(1.15)}}.qx .qa-hero small{color:var(--qx-mute);opacity:1;font-size:${fs(.64)}}
.qx .qa-item{background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-fg)}
.qx .qa-title{font-size:${fs(.8)}}.qx .qa-sub{font-size:${fs(.64)};color:var(--qx-mute);opacity:1}.qx .qa-snip{font-size:${fs(.7)};opacity:.9}
.qx .qa-tab{background:var(--qx-card);border-color:var(--qx-line);color:var(--qx-fg);font-size:${fs(.66)}}.qx .qa-tab.is-on{background:var(--qa-accent,var(--phx-accent,#4aa3ff));border-color:transparent;color:var(--qa-accent-ink,var(--phx-accent-ink,#fff))}
.qx .qa-detail .qa-body{font-size:${fs(.8)}}.qx .qa-detail h3{font-size:${fs(1.05)}}
.qx .qt-hint{color:var(--qx-mute);opacity:1}
.qx-search{display:flex;align-items:center;gap:6px;margin:8px 10px 4px;padding:7px 12px;border-radius:var(--phx-radius-sm,10px);background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-mute);font-size:${fs(.75)}}
.qx-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--qx-fg);font:inherit}
.qx .qt-li{background:var(--qx-card);border:1px solid var(--qx-line);backdrop-filter:none;box-shadow:none;margin:0;border-radius:0;border-width:0 0 1px}
.qx .qt-li:first-of-type{border-top-width:0}.qx .qt-li-prev,.qx .qt-li-time{color:var(--qx-mute);opacity:1}
.qx .qt-li-name{font-size:${fs(.82)}}.qx .qt-li-prev{font-size:${fs(.7)}}

/* Messages */
.qx-chats{--qa-accent:var(--phx-app-accent,#34c759)}
.qx-chats .qt-li{padding:10px 12px}.qx-chats .qt-li-ava{width:40px;height:40px}.qx-chats .qt-pane{padding:0}
.qx-chats .qt-unread,.qx-chats .qt-dot{background:var(--qa-accent,var(--phx-ok,#34c759));color:var(--qa-accent-ink,#04210d);font-weight:800}

/* Contacts */
.qx-contacts{--qa-accent:var(--phx-app-accent,#0a84ff)}.qx-contacts .qt-pane{padding:0}
.qco-me{display:flex;gap:10px;align-items:center;padding:12px;border-bottom:1px solid var(--qx-line)}.qco-me .qt-li-ava{width:46px;height:46px}.qco-me b{display:block;font-size:${fs(.9)}}.qco-me small{color:var(--qx-mute);font-size:${fs(.66)}}
.qco-letter{position:sticky;top:0;z-index:1;padding:3px 12px;font-size:${fs(.62)};font-weight:800;color:var(--qa-accent-text,var(--qa-accent,var(--phx-accent,#64b5ff)));background:var(--qx-bar,rgba(20,22,30,.55));backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.qx-contacts .qt-li{padding:9px 12px}.qx-contacts .qt-ccard{padding:22px 14px}.qx-contacts .qt-ccard-name{font-size:${fs(1.15)}}.qx-contacts .qt-ccard-sub,.qx-contacts .qt-ccard-bio{color:var(--qx-mute);opacity:1;font-size:${fs(.72)}}
.qx-contacts .qt-ccard-btns button{background:var(--qx-card,var(--phx-surface2,#1f2937));color:var(--qx-fg,#e5e7eb);border:1px solid var(--qx-line)}
.qx-contacts .qt-ccard-btns button.is-on{background:color-mix(in srgb,var(--phx-danger,#ff453a) 45%,transparent);border-color:var(--phx-danger,#ff453a);color:var(--qx-fg,#fff)}

/* News */
.qx-news,.qx-feed{--qx-bg:var(--phx-app-bg,#f6f3ec);--qx-fg:var(--phx-app-fg,#16130f);--qx-mute:var(--phx-app-mute,#6b645a);--qx-card:var(--phx-app-card,#fffdf8);--qx-line:var(--phx-app-line,rgba(22,19,15,.12));--qx-bar:var(--phx-app-bar,#f6f3ec);--qa-accent:var(--phx-app-accent,#b91c1c)}
.qn-mast{position:relative;padding:12px 14px 6px;text-align:center;border-bottom:3px double var(--qx-fg);margin:0 10px}
.qn-name{font-family:var(--phx-app-font-heading,Georgia,"Times New Roman",serif);font-weight:900;font-size:${fs(1.45)};letter-spacing:.01em;line-height:1.05}
.qn-date{font-size:${fs(.6)};text-transform:uppercase;letter-spacing:.12em;color:var(--qx-mute);margin-top:4px}
.qn-ticker{display:flex;gap:8px;align-items:center;margin:8px 10px 2px;padding:5px 8px;background:var(--qa-accent,var(--phx-danger,#b91c1c));color:var(--qa-accent-ink,#fff);border-radius:var(--phx-radius-sm,6px);font-size:${fs(.68)};overflow:hidden;white-space:nowrap}
.qn-ticker b{flex-shrink:0;font-size:.62rem;letter-spacing:.1em;background:var(--qa-accent-ink,#fff);color:var(--qa-accent,var(--phx-danger,#b91c1c));padding:1px 5px;border-radius:3px}.qn-ticker span{overflow:hidden;text-overflow:ellipsis}
.qx-news .qx-tags{padding:8px 10px 6px}
.qn-hero{position:relative;margin:4px 10px 6px;height:170px;border-radius:var(--phx-radius,12px);overflow:hidden;background:var(--phx-surface2,#2b2b2b) center/cover;cursor:pointer;display:grid;place-items:center}
.qn-hero-ic{font-size:3rem;opacity:.6}
.qn-hero-txt{position:absolute;left:0;right:0;bottom:0;padding:26px 12px 10px;background:linear-gradient(transparent,rgba(0,0,0,.88));color:#fff}
.qn-hero-txt b{display:block;font-family:var(--phx-app-font-heading,Georgia,serif);font-size:${fs(1)};line-height:1.2}.qn-hero-txt small{opacity:.8;font-size:${fs(.6)}}
.qx-news .qa-item,.qx-feed .qa-item{border-radius:0;border-width:0 0 1px;background:transparent;margin:0;padding:10px 4px}
.qx-news .qa-title,.qx-feed .qa-title{font-family:var(--phx-app-font-heading,Georgia,serif);font-size:${fs(.86)}}
.qx-news .qa-chip{background:var(--qx-fg);color:var(--qx-bg)}.qx-news .qa-chip.is-new{background:var(--qa-accent,var(--phx-danger,#b91c1c));color:var(--qa-accent-ink,#fff)}
.qx-news .qa-detail h3{font-family:var(--phx-app-font-heading,Georgia,serif);font-size:${fs(1.2)}}.qx-news .qa-detail .qa-body{font-family:var(--phx-app-font-body,Georgia,serif);line-height:1.6}
.qn-refresh{position:absolute;right:0;top:10px;width:28px;height:28px;border-radius:99px;border:1px solid var(--qx-line);background:var(--qx-card);color:var(--qx-fg);cursor:pointer;font-size:.9rem}
.qx-news[data-variant="broadsheet"] .qn-mast,.qx-feed[data-variant="broadsheet"] .qn-mast{border-bottom:3px double var(--qx-fg)}
.qx-news[data-variant="tabloid"] .qn-mast,.qx-feed[data-variant="tabloid"] .qn-mast{background:var(--qa-accent);color:var(--qa-accent-ink,#fff);margin:0;border-bottom:0}.qx-news[data-variant="tabloid"] .qn-date,.qx-feed[data-variant="tabloid"] .qn-date{color:inherit;opacity:.85}.qx-news[data-variant="tabloid"] .qn-name,.qx-feed[data-variant="tabloid"] .qn-name{text-transform:uppercase;letter-spacing:.06em}
.qx-news[data-variant="wire"] .qn-mast,.qx-feed[data-variant="wire"] .qn-mast{text-align:left;border-bottom:1px solid var(--qx-line)}.qx-news[data-variant="wire"] .qn-hero,.qx-feed[data-variant="wire"] .qn-hero{height:110px}.qx-news[data-variant="wire"] .qa-thumb,.qx-feed[data-variant="wire"] .qa-thumb{display:none}
.qx-news[data-variant="terminal"],.qx-feed[data-variant="terminal"]{font-family:var(--phx-font-mono)}.qx-news[data-variant="terminal"] .qn-name,.qx-news[data-variant="terminal"] .qa-title,.qx-news[data-variant="terminal"] .qn-hero-txt b,.qx-feed[data-variant="terminal"] .qn-name,.qx-feed[data-variant="terminal"] .qa-title,.qx-feed[data-variant="terminal"] .qn-hero-txt b{font-family:var(--phx-font-mono)}.qx-news[data-variant="terminal"] .qn-mast,.qx-feed[data-variant="terminal"] .qn-mast{border-bottom:1px dashed var(--qa-accent);text-align:left}

/* Jobs / board */
.qx-board{--qx-bg:var(--phx-app-bg,#0c1424);--qx-fg:var(--phx-app-fg,#f3f4f6);--qx-card:var(--phx-app-card,#131f36);--qx-line:var(--phx-app-line,rgba(148,163,184,.16));--qx-bar:var(--phx-app-bar,#0c1424);--qx-mute:var(--phx-app-mute,#94a3b8);--qa-accent:var(--phx-app-accent,#f59e0b)}
.qj-card{border-left-width:4px!important}.qj-S{border-left-color:var(--phx-danger,#ef4444)!important}.qj-A{border-left-color:var(--phx-accent2,#a855f7)!important}.qj-B{border-left-color:var(--phx-accent,#3b82f6)!important}.qj-C{border-left-color:var(--phx-ok,#22c55e)!important}.qj-D,.qj-E,.qj-X{border-left-color:var(--qx-mute,#64748b)!important}
.qj-meta{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.qj-meta span{font-size:${fs(.6)};padding:1px 7px;border-radius:99px;background:color-mix(in srgb,var(--qx-fg) 10%,transparent);color:var(--qx-mute)}.qj-meta .qj-pay{background:color-mix(in srgb,var(--qa-accent,var(--phx-warn,#f59e0b)) 18%,transparent);color:var(--qa-accent-text,var(--qa-accent,var(--phx-warn,#fbbf24)));font-weight:700}
.qx-board[data-variant="modern"] .qj-card{border-radius:var(--phx-radius,12px)}.qx-board[data-variant="guild-bounty"] .qj-card{border-style:double;border-width:3px!important}.qx-board[data-variant="classifieds"] .qj-card{border-radius:0;border-left-width:1px!important;border-style:dashed}.qx-board[data-variant="case-board"] .qj-card{border-radius:2px;border-top:3px solid var(--qa-accent)}.qx-board[data-variant="gig"] .qj-card{border-radius:var(--phx-radius-sm,8px)}

/* Mail */
.qx-mail{--qx-bg:var(--phx-app-bg,#ffffff);--qx-fg:var(--phx-app-fg,#202124);--qx-mute:var(--phx-app-mute,#5f6368);--qx-card:var(--phx-app-card,#ffffff);--qx-line:var(--phx-app-line,#e8eaed);--qx-bar:var(--phx-app-bar,#f6f8fc);--qa-accent:var(--phx-app-accent,#0b57d0)}
.qm-row{border-radius:0!important;border-width:0 0 1px!important;margin:0!important;padding:10px 8px!important;position:relative}
.qm-row .qa-title,.qm-row .qa-sub{font-weight:400!important}.qm-row.is-unread .qa-title b,.qm-row.is-unread .qa-sub{font-weight:800!important;color:var(--qx-fg)}
.qm-row.is-unread::before{content:"";position:absolute;left:2px;top:50%;width:6px;height:6px;margin-top:-3px;border-radius:99px;background:var(--qa-accent,var(--phx-accent,#0b57d0))}
.qx-mail .qa-chip.is-new{display:none}

/* Browser */
.qx-browser{--qx-bg:var(--phx-app-bg,#f1f3f4);--qx-fg:var(--phx-app-fg,#202124);--qx-mute:var(--phx-app-mute,#5f6368);--qx-card:var(--phx-app-card,#ffffff);--qx-line:var(--phx-app-line,#dadce0);--qx-bar:var(--phx-app-bar,#e8eaed);--qa-accent:var(--phx-app-accent,#1a73e8)}
.qx-browser .qa-search{background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-fg);box-shadow:0 1px 4px rgba(0,0,0,.08);margin:6px 12px}.qx-browser .qa-search input{color:var(--qx-fg)}
.qbr-logo{text-align:center;margin:22px 0 10px;font-size:${fs(1.3)}}.qbr-logo b{font-weight:800;font-family:var(--phx-app-font-heading,var(--phx-font-heading));letter-spacing:-.01em;color:var(--qa-accent-text,var(--qa-accent,var(--phx-accent,#1a73e8)))}
.qbr-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px 4px;padding:14px 10px}
.qbr-tile{text-align:center;cursor:pointer}.qbr-tile span{display:grid;place-items:center;width:42px;height:42px;margin:0 auto 4px;border-radius:99px;background:color-mix(in srgb,var(--qa-accent,var(--phx-accent,#1a73e8)) 14%,var(--qx-card));color:var(--qa-accent-text,var(--qa-accent,var(--phx-accent,#1a73e8)));font-weight:800}.qbr-tile small{font-size:${fs(.55)};color:var(--qx-mute);display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qx-browser .qb-chiprow span{background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-fg)}.qx-browser .qt-sub{color:var(--qx-mute);opacity:1}
.qx-browser .qb-result{background:var(--qx-card);box-shadow:0 1px 2px rgba(0,0,0,.08)}.qx-browser .qb-result.is-answer{background:color-mix(in srgb,var(--qa-accent,var(--phx-accent,#1a73e8)) 14%,var(--qx-card))}

/* Notes */
.qx-notes{--qx-bg:var(--phx-app-bg,#fffbea);--qx-fg:var(--phx-app-fg,#3b2f00);--qx-mute:var(--phx-app-mute,#8a7a3c);--qx-card:var(--phx-app-card,#fffdf4);--qx-line:var(--phx-app-line,rgba(120,90,0,.15));--qx-bar:var(--phx-app-bar,#fff6d1);--qa-accent:var(--phx-app-accent,#d97706)}
.qx-notes .qn-card{background:var(--qx-card);color:var(--qx-fg);box-shadow:0 1px 3px rgba(0,0,0,.12);border:1px solid var(--qx-line);border-top:4px solid var(--qa-accent,var(--phx-warn,#f59e0b));font-size:${fs(.68)}}.qx-notes .qn-card b{font-size:${fs(.78)}}
.qx-notes .qn-edit{background:repeating-linear-gradient(var(--qx-card),var(--qx-card) 23px,var(--qx-line) 24px);color:var(--qx-fg);font-size:${fs(.82)};line-height:24px}

/* Photos */
.qx-gallery{--qa-accent:var(--phx-app-accent,#0a84ff)}
.qx-gallery .qg-day{font-size:${fs(.7)};color:var(--qx-fg);opacity:1;padding:10px 8px 4px;font-weight:700}
.qg-album{cursor:pointer}.qg-albsec{display:none}.qg-albsec.is-on{display:block}.qg-albhead{display:flex;align-items:center;gap:8px;padding:8px 10px}.qg-albhead small{color:var(--qx-mute);margin-left:auto}.qg-back{cursor:pointer;color:var(--qa-accent-text,var(--qa-accent,var(--phx-accent,#0a84ff)));font-size:${fs(.7)}}.qg-albums{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:8px 10px}.qg-album b{display:block;font-size:${fs(.72)};margin-top:4px}.qg-album small{color:var(--qx-mute);font-size:${fs(.6)}}
.qg-cover{aspect-ratio:1/1;border-radius:var(--phx-radius-sm,10px);background:var(--qx-card,#222) center/cover}

/* Camera */
.qx-camera{--qx-bg:#000;--qx-fg:#fff;--qx-bar:#000;--qx-card:#1c1c1e;--qx-mute:rgba(255,255,255,.72);--qx-line:rgba(255,255,255,.22);color-scheme:dark}
.qc-top{display:flex;justify-content:space-between;align-items:center;padding:6px 10px;font-size:${fs(.62)};color:#fff;gap:8px}
.qc-tbtn{display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:99px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.12);color:#fff;font-size:${fs(.6)};cursor:pointer}
.qc-grid-on::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 33.1%,rgba(255,255,255,.25) 33.3%,transparent 33.5%,transparent 66.4%,rgba(255,255,255,.25) 66.6%,transparent 66.8%),linear-gradient(transparent 33.1%,rgba(255,255,255,.25) 33.3%,transparent 33.5%,transparent 66.4%,rgba(255,255,255,.25) 66.6%,transparent 66.8%);border-radius:inherit}
.qc-modes{display:flex;justify-content:flex-start;gap:6px;padding:6px 10px 4px;font-size:${fs(.54)};letter-spacing:.06em;overflow-x:auto;white-space:nowrap}.qc-mode{border:0;background:transparent;color:rgba(255,255,255,.6);padding:3px 6px;border-radius:99px;cursor:pointer;font-size:inherit;letter-spacing:inherit;flex-shrink:0}.qc-mode.is-on{color:#ffd60a;font-weight:800;background:rgba(255,255,255,.12)}
.qc-preview{position:absolute;inset:0;z-index:5;background:rgba(0,0,0,.95);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:12px}.qc-preview img{max-width:100%;max-height:66%;border-radius:10px;object-fit:contain}.qc-pcap{font-size:${fs(.68)};text-align:center;opacity:.9}
.qx-camera .qc-hint{background:var(--phx-surface2,#1c1c1e);color:var(--phx-ink,#fff);border:0}

/* Work portal */
.qx-login{--qx-bg:var(--phx-app-bg,linear-gradient(180deg,#0b1f3a,#0a1628));--qx-fg:var(--phx-app-fg,#f3f4f6);--qx-card:var(--phx-app-card,#12294a);--qx-line:var(--phx-app-line,rgba(147,197,253,.16));--qx-bar:var(--phx-app-bar,#0b1f3a);--qx-mute:var(--phx-app-mute,#93c5fd);--qa-accent:var(--phx-app-accent,#3b82f6)}
.qx-login .qt-work{background:var(--qx-card)!important;border:1px solid var(--qx-line)!important;backdrop-filter:none;color:var(--qx-fg)}.qx-login .qt-field{background:color-mix(in srgb,var(--qx-fg) 6%,transparent);border:1px solid var(--qx-line);text-align:left;padding:9px 10px}
.qx-login .qt-signin{background:var(--qa-accent,var(--phx-accent,#3b82f6));color:var(--qa-accent-ink,#fff);font-weight:700;padding:9px 26px}.qx-login .qwk-kpi{background:color-mix(in srgb,var(--qa-accent,var(--phx-accent,#3b82f6)) 20%,var(--qx-card))}.qx-login .qwk-row{background:color-mix(in srgb,var(--qx-fg) 5%,var(--qx-card));font-size:${fs(.72)}}
.qx-login[data-variant="corporate"] .qt-work{border-radius:var(--phx-radius,12px)}
.qx-login[data-variant="ship-console"]{font-family:var(--phx-font-mono)}.qx-login[data-variant="ship-console"] .qt-work{border-radius:2px;border-color:var(--qa-accent)!important}
.qx-login[data-variant="guild"] .qt-work{border-style:double!important;border-width:3px!important}
.qx-login[data-variant="agency"] .qt-work{border-radius:2px;border-top:3px solid var(--qa-accent)!important}
.qx-login[data-variant="school"] .qt-work{border-radius:var(--phx-radius,12px);border-top:4px solid var(--qa-accent)!important}.qx-login[data-variant="school"] .qt-work-name{letter-spacing:.02em}
.qx-login[data-variant="hospital"] .qt-work{border-radius:var(--phx-radius-sm,6px);border-left:4px solid var(--phx-ok,var(--qa-accent))!important}.qx-login[data-variant="hospital"] .qwk-kpi{border:1px solid var(--qx-line)}

/* Phone */
.qx-phone{--qa-accent:var(--phx-app-accent,#30d158)}
.qx-phone .qp-row{font-size:${fs(.78)};padding:9px 12px}.qx-phone .qp-row small{color:var(--qx-mute);opacity:1}
.qx-phone .qp-pad{gap:14px;padding:14px 34px}.qx-phone .qp-key{background:color-mix(in srgb,var(--qx-fg) 14%,var(--qx-card,#2c2c2e));color:var(--qx-fg);font-size:${fs(1.25)};font-weight:400}.qx-phone .qp-key:active{background:color-mix(in srgb,var(--qa-accent) 35%,var(--qx-card))}
.qx-phone .qp-num{font-size:${fs(1.4)};text-align:center;min-height:32px;padding-top:10px;letter-spacing:.06em}
.qx-phone .qp-call{display:grid;place-items:center;width:30px;height:30px;border-radius:99px;background:color-mix(in srgb,var(--qa-accent,var(--phx-ok,#30d158)) 18%,transparent)}

/* Settings & global search */
.qx-settings{--qx-bg:var(--phx-app-bg,#000000);--qx-fg:var(--phx-app-fg,#f3f4f6);--qx-card:var(--phx-app-card,#1c1c1e);--qx-line:var(--phx-app-line,rgba(255,255,255,.08));--qx-bar:var(--phx-app-bar,#000000);--qx-mute:var(--phx-app-mute,rgba(243,244,246,.62));--qa-accent:var(--phx-app-accent,#0a84ff)}
.qx-settings .qz{font-size:${fs(.78)}}.qx-settings .qz-group,.qx-settings .qz-me{background:var(--qx-card)}.qx-settings .qz-h,.qx-settings .qz-note{color:var(--qx-mute);opacity:1}
.qx-search-all{--qa-accent:var(--phx-accent,#4aa3ff)}

/* Frosted wallpaper for Messages, Contacts, Phone, Photos, Social (classic & frosted surface mode) */
.qx-chats,.qx-contacts,.qx-phone,.qx-gallery,.qx-social{--qx-bg:transparent;--qx-fg:#f3f4f6;--qx-card:rgba(255,255,255,.045);--qx-line:rgba(255,255,255,.1);--qx-bar:rgba(12,14,22,.28);--qx-mute:rgba(240,242,250,.72);
  background:linear-gradient(180deg,rgba(10,12,20,calc(.2 + var(--phx-frost,.55) * .3)),rgba(10,12,20,calc(.3 + var(--phx-frost,.55) * .3)));backdrop-filter:blur(36px) saturate(160%);-webkit-backdrop-filter:blur(36px) saturate(160%)}
.qt-phone-frame[data-themed="1"][data-surface="frosted"] .qx-chats,
.qt-phone-frame[data-themed="1"][data-surface="frosted"] .qx-contacts,
.qt-phone-frame[data-themed="1"][data-surface="frosted"] .qx-phone,
.qt-phone-frame[data-themed="1"][data-surface="frosted"] .qx-gallery,
.qt-phone-frame[data-themed="1"][data-surface="frosted"] .qx-social{
  --qx-fg:var(--phx-app-fg,var(--phx-ink));--qx-mute:var(--phx-app-mute,var(--phx-muted));
  --qx-card:color-mix(in srgb,var(--phx-card,var(--phx-surface)) 72%,transparent);
  --qx-line:var(--phx-app-line,var(--phx-border));--qx-bar:color-mix(in srgb,var(--phx-bg) 72%,transparent);
  background:linear-gradient(180deg,color-mix(in srgb,var(--phx-bg) 76%,transparent),color-mix(in srgb,var(--phx-bg) 86%,transparent))}
.qt-phone-frame[data-themed="1"]:not([data-surface="frosted"]) .qx-chats,
.qt-phone-frame[data-themed="1"]:not([data-surface="frosted"]) .qx-contacts,
.qt-phone-frame[data-themed="1"]:not([data-surface="frosted"]) .qx-phone,
.qt-phone-frame[data-themed="1"]:not([data-surface="frosted"]) .qx-gallery,
.qt-phone-frame[data-themed="1"]:not([data-surface="frosted"]) .qx-social{
  --qx-bg:var(--phx-app-bg,var(--phx-bg));--qx-fg:var(--phx-app-fg,var(--phx-ink));--qx-card:var(--phx-app-card,var(--phx-card));
  --qx-line:var(--phx-app-line,var(--phx-border));--qx-bar:var(--phx-app-bar,var(--phx-bar));--qx-mute:var(--phx-app-mute,var(--phx-muted));
  background:var(--qx-bg);backdrop-filter:none;-webkit-backdrop-filter:none}
.qx-chats .qt-appbar,.qx-contacts .qt-appbar,.qx-phone .qt-appbar,.qx-gallery .qt-appbar,.qx-social .qt-appbar{background:var(--qx-bar)}
.qx-chats .qt-li,.qx-contacts .qt-li{background:transparent}.qx-chats .qt-li:hover,.qx-contacts .qt-li:hover{background:color-mix(in srgb,var(--qx-fg) 6%,transparent)}
.qx-gallery .qg-cell{box-shadow:0 0 0 1px var(--qx-line)}

/* Social */
.qx-social{font-family:var(--phx-app-font-body,"Plus Jakarta Sans",var(--phx-font-body,system-ui,sans-serif));letter-spacing:-.005em;-webkit-font-smoothing:antialiased;--qa-accent:var(--phx-app-accent,#ff3d7f);background:radial-gradient(120% 70% at 0% 0%,color-mix(in srgb,var(--qa-accent) 22%,transparent),transparent 60%),radial-gradient(110% 70% at 100% 100%,color-mix(in srgb,var(--phx-accent2,#7c3aed) 22%,transparent),transparent 62%),linear-gradient(180deg,rgba(12,8,20,calc(.28 + var(--phx-frost,.55) * .3)),rgba(12,8,20,calc(.38 + var(--phx-frost,.55) * .3)))}
.qs-top{display:flex;align-items:center;padding:10px 14px 2px}.qs-brand{font-family:var(--phx-app-font-heading,"Playfair Display",Georgia,serif);font-style:italic;font-weight:600;font-size:${fs(1.4)};background:linear-gradient(90deg,var(--qx-fg),var(--qa-accent) 55%,var(--phx-accent2,#a855f7));-webkit-background-clip:text;background-clip:text;color:transparent;letter-spacing:.01em}.qs-top-ic{margin-left:auto;font-size:${fs(.9)};opacity:.85}
.qx-social .qs-tabs{padding:6px 10px 4px}.qx-social .qa-tab{border-radius:99px;background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-fg)}.qx-social .qa-tab.is-on{background:linear-gradient(90deg,var(--qa-accent),var(--phx-accent2,#a855f7));color:var(--qa-accent-ink,#fff);border-color:transparent}
.qx-social .qs-stories{padding:6px 10px 10px}.qx-social .qs-story{cursor:pointer;font-size:${fs(.52)};opacity:.92}.qx-social .qs-story .qt-li-ava{width:46px;height:46px;box-shadow:0 0 0 2px var(--phx-bg,#0a0812);background:linear-gradient(var(--phx-surface,#222),var(--phx-surface,#222)) padding-box,linear-gradient(45deg,var(--phx-warn,#feda75),var(--qa-accent),var(--phx-accent2,#962fbf)) border-box;border:2.5px solid transparent}
.qx-social .qs-compose{margin:2px 10px 10px;background:var(--qx-card);border:1px solid var(--qx-line);border-radius:var(--phx-radius,16px);align-items:center}.qx-social .qs-compose .qt-li-ava{width:26px;height:26px}
.qx-social .qs-post{background:var(--qx-card);border:1px solid var(--qx-line);border-radius:var(--phx-radius,18px);margin:0 10px 12px;box-shadow:0 6px 18px rgba(0,0,0,.18)}
.qx-social .qs-head{cursor:pointer;padding:9px 11px}.qs-who{display:flex;flex-direction:column;line-height:1.15}.qs-who b{font-size:${fs(.74)};font-weight:700;letter-spacing:-.01em}.qs-who small{font-size:${fs(.56)};color:var(--qx-mute);opacity:1;margin:0!important}.qs-dots{margin-left:auto;opacity:.6;letter-spacing:.1em}
.qx-social .qs-media{border-radius:0}.qx-social .qs-media.is-text{background:linear-gradient(135deg,color-mix(in srgb,var(--qa-accent) 20%,var(--phx-surface,#161a22)),color-mix(in srgb,var(--phx-accent2,#7c3aed) 20%,var(--phx-surface,#161a22)))!important;color:var(--phx-ink,#f3f4f6);text-shadow:none;font-family:var(--phx-app-font-heading,"Playfair Display",Georgia,serif);font-style:italic;font-weight:600;font-size:${fs(.95)};line-height:1.35;padding:26px}
.qx-social[data-variant="microblog"] .qs-post{border-radius:0;margin:0;border-width:0 0 1px;box-shadow:none}.qx-social[data-variant="microblog"] .qs-media.is-text{aspect-ratio:auto;background:transparent!important;color:var(--qx-fg);font-family:inherit;font-style:normal;font-weight:400;text-align:left;justify-content:flex-start;padding:4px 12px 6px;text-shadow:none;font-size:${fs(.76)}}
.qx-social[data-variant="editorial"] .qs-post{border-radius:var(--phx-radius-sm,4px)}.qx-social[data-variant="editorial"] .qs-media.is-text{aspect-ratio:auto;padding:18px 14px;background:var(--qx-card)!important;color:var(--qx-fg);text-shadow:none;border-top:1px solid var(--qx-line);border-bottom:1px solid var(--qx-line)}
.qx-social .qs-acts{padding:8px 12px 0}.qs-save{margin-left:auto}.qx-social .qs-cap,.qx-social .qs-comments{font-size:${fs(.72)}}.qx-social .qs-likes{font-size:${fs(.68)};padding:2px 12px}.qx-social .qs-cap{padding:0 12px 6px}.qx-social .qs-more,.qx-social .qs-comments{padding-left:12px;padding-right:12px}
.qs-person{display:flex;align-items:center;gap:10px;padding:9px 12px;cursor:pointer;border-bottom:1px solid var(--qx-line)}.qs-person .qt-li-ava{width:40px;height:40px}.qs-person b{display:block;font-size:${fs(.78)}}.qs-person small{color:var(--qx-mute);font-size:${fs(.62)}}.qs-person .qs-btn{margin-left:auto}
.qs-attach{display:inline-grid;place-items:center;flex:0 0 auto;width:26px;height:26px;padding:0;border:0;border-radius:99px;background:transparent;box-shadow:none;color:var(--qx-fg);font-size:1rem;cursor:pointer;opacity:.82}.qs-attach:hover{opacity:1;background:color-mix(in srgb,var(--qx-fg) 10%,transparent)}.qx-social .qs-compose .qt-send{margin-right:0}
.qs-btn{padding:5px 12px;border-radius:var(--phx-radius-sm,9px);background:color-mix(in srgb,var(--qx-fg) 10%,transparent);border:1px solid var(--qx-line);color:var(--qx-fg);font:inherit;font-size:${fs(.64)};font-weight:700;cursor:pointer}.qs-btn.is-on{background:linear-gradient(90deg,var(--qa-accent),var(--phx-accent2,#a855f7));color:var(--qa-accent-ink,#fff);border-color:transparent}
.qs-prof{padding:14px 14px 10px}.qs-prof-top{display:flex;align-items:center;gap:16px}.qs-prof-ava{position:relative;width:76px;height:76px;border-radius:99px;overflow:hidden;flex-shrink:0;display:grid;place-items:center;font-size:1.6rem;background:linear-gradient(var(--phx-surface,#222),var(--phx-surface,#222)) padding-box,linear-gradient(45deg,var(--phx-warn,#feda75),var(--qa-accent),var(--phx-accent2,#962fbf)) border-box;border:3px solid transparent}.qs-prof-ava img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.qs-stats{display:flex;flex:1;justify-content:space-around;text-align:center}.qs-stats b{display:block;font-size:${fs(.92)}}.qs-stats small{font-size:${fs(.58)};color:var(--qx-mute)}
.qs-prof-name{margin-top:10px;font-weight:800;font-size:${fs(.82)}}.qs-prof-rel{font-size:${fs(.62)};color:var(--qa-accent-text,var(--qa-accent))}.qs-prof-bio{font-size:${fs(.7)};margin-top:3px;line-height:1.35;opacity:.9}.qs-prof-btns{display:flex;gap:6px;margin-top:10px}.qs-prof-btns .qs-btn{flex:1}
.qs-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;border-top:1px solid var(--qx-line)}.qs-tile{aspect-ratio:1/1;background:var(--qx-card,#222) center/cover;cursor:pointer;display:grid;place-items:center;overflow:hidden}.qs-tile.is-text{background:linear-gradient(135deg,color-mix(in srgb,var(--qa-accent) 20%,var(--phx-surface,#161a22)),color-mix(in srgb,var(--phx-accent2,#7c3aed) 20%,var(--phx-surface,#161a22)))!important;color:var(--phx-ink,#f3f4f6);text-shadow:none;cursor:default;padding:6px}.qs-tile span{font-size:${fs(.52)};text-align:center;line-height:1.25}
.qx-social .qs-compose input::placeholder{color:var(--qx-mute)}

/* Forum */
.qx-forum{--qx-bg:var(--phx-app-bg,#0e1113);--qx-fg:var(--phx-app-fg,#e8ecef);--qx-mute:var(--phx-app-mute,#8ba2ad);--qx-card:var(--phx-app-card,#181c1f);--qx-line:var(--phx-app-line,rgba(255,255,255,.08));--qx-bar:var(--phx-app-bar,#0e1113);--qa-accent:var(--phx-app-accent,#ff4500)}
.qf-top{display:flex;align-items:center;gap:8px;padding:8px 12px 2px}.qf-top small{color:var(--qx-mute);font-size:${fs(.62)}}
.qf-new{margin-left:auto;padding:5px 11px;border-radius:99px;border:0;background:var(--qa-accent,var(--phx-accent,#ff4500));color:var(--qa-accent-ink,#fff);font:inherit;font-weight:700;font-size:${fs(.62)};cursor:pointer}.qf-new.is-busy,.qn-refresh.is-busy{opacity:.5;pointer-events:none}
.qf-favs{display:flex;gap:6px;overflow-x:auto;padding:4px 10px 8px}.qf-favs span{flex-shrink:0;padding:4px 10px;border-radius:99px;background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.62)};cursor:pointer}
.qf-post{display:flex;gap:8px;margin:0 8px 8px;padding:9px 10px;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);cursor:pointer}
.qf-vote{display:flex;flex-direction:column;align-items:center;min-width:30px;font-size:${fs(.62)};color:var(--qx-mute)}.qf-vote span{cursor:pointer;line-height:1}.qf-vote span.is-on{color:var(--qa-accent-text,var(--qa-accent,var(--phx-accent,#ff4500)))}.qf-vote b{color:var(--qx-fg);margin:2px 0}.qf-down{color:var(--qx-mute);opacity:1}
.qf-main{flex:1;min-width:0}.qf-meta{font-size:${fs(.56)};color:var(--qx-mute)}.qf-board{color:var(--qx-fg);font-weight:700}.qf-title{font-weight:700;font-size:${fs(.8)};line-height:1.25;margin:3px 0}.qf-snip{font-size:${fs(.68)};color:var(--qx-mute);line-height:1.35;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.qf-foot{margin-top:5px;font-size:${fs(.58)};color:var(--qx-mute)}
.qf-flair{display:inline-block;margin-right:5px;padding:0 6px;border-radius:99px;background:color-mix(in srgb,var(--qa-accent) 20%,var(--qx-card));color:var(--qx-fg);font-size:${fs(.52)};font-weight:700;vertical-align:1px}
.qf-boardrow,.qf-bhead{display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--qx-line);cursor:pointer}.qf-boardrow b,.qf-bhead b{display:block;font-size:${fs(.76)}}.qf-boardrow small,.qf-bhead small{color:var(--qx-mute);font-size:${fs(.6)}}
.qf-bic{display:grid;place-items:center;width:32px;height:32px;flex-shrink:0;border-radius:99px;background:color-mix(in srgb,var(--qx-fg) 10%,var(--qx-card));font-size:1rem}.qf-star{margin-left:auto;font-size:1.15rem;color:var(--qx-mute);cursor:pointer;padding:2px 4px}.qf-star.is-on{color:var(--phx-warn,#ffb000)}
.qf-bhead{cursor:default;margin-bottom:8px;background:linear-gradient(90deg,color-mix(in srgb,var(--qa-accent) 20%,transparent),transparent)}
.qf-thread{padding:10px 12px}.qf-thread h3{margin:6px 0;font-size:${fs(1)}}.qf-thread .qa-body{font-size:${fs(.76)};line-height:1.5}.qf-acts{display:flex;gap:14px;margin:10px 0;font-size:${fs(.64)};color:var(--qx-mute)}.qf-acts span{cursor:pointer}.qf-acts .is-on{color:var(--qa-accent-text,var(--qa-accent,var(--phx-accent,#ff4500)))}
.qf-com{padding:7px 0 7px 10px;border-left:2px solid var(--qx-line);margin:6px 0;font-size:${fs(.7)};line-height:1.4}.qf-com .qf-meta b{color:var(--qx-fg)}

/* Camera: jump to Photos */
.qc-thumb{cursor:pointer;display:grid;place-items:center;font-size:1.1rem}
.qc-photos{justify-self:end;display:flex;flex-direction:column;align-items:center;gap:1px;cursor:pointer;font-size:1.15rem;padding:4px 8px;border-radius:12px;background:rgba(255,255,255,.08)}.qc-photos small{font-size:${fs(.52)};color:rgba(255,255,255,.8)}

/* Older chats: a small clock time in each bubble */
.qt-mini-time{display:block;margin-top:2px;font-style:normal;font-size:${fs(.5)};opacity:.6;text-align:right}

/* Home screen folders + drag (750ms hold to merge) */
.qt-grid[data-home]{grid-template-columns:repeat(4,1fr);gap:14px 4px}
.qt-grid[data-home] .qt-folder{grid-column:span 2}
.qt-grid[data-home] .qt-folder .qt-folder-ic{width:112px;height:112px;border-radius:calc(var(--phx-radius,14px) + 8px);padding:8px;gap:5px}
.qt-grid[data-home] .qt-folder .qt-folder-ic i{position:relative;border-radius:8px;font-size:1rem;box-shadow:0 2px 5px rgba(0,0,0,.25)}
.qt-grid[data-home] .qt-folder .qt-app-lb{font-size:${fs(.7)};font-weight:600;margin-top:2px}
.qt-grid[data-home] .qt-folder .qt-badge{right:calc(50% - 62px)}
.qt-folder-ic{background:color-mix(in srgb,var(--phx-surface,#ffffff) 32%,rgba(255,255,255,.16))!important;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);display:grid!important;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:2px;padding:5px;place-items:stretch!important;overflow:hidden;border:1px solid var(--phx-border,rgba(255,255,255,.18))}
.qt-folder-ic i{display:grid;place-items:center;border-radius:3px;font-size:.42rem;font-style:normal;min-width:0;min-height:0;overflow:hidden;line-height:1}
.qt-folder-pop{position:absolute;inset:0;z-index:6;display:grid;place-items:center;background:rgba(0,0,0,.28);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);animation:qt-in .16s ease-out}
.qt-folder-box{width:84%;padding:12px 10px 10px;border-radius:calc(var(--phx-radius,14px) + 10px);background:color-mix(in srgb,var(--phx-surface,#222) 82%,transparent);color:var(--phx-ink,#fff);border:1px solid var(--phx-border,rgba(255,255,255,.22));box-shadow:0 18px 50px rgba(0,0,0,.35)}
.qt-folder-name{display:block;width:100%;box-sizing:border-box;margin:0 0 6px;padding:4px 8px;border:0;border-radius:10px;background:transparent;color:var(--phx-ink,#fff);font:inherit;font-weight:700;font-size:${fs(.95)};text-align:center;outline:0}.qt-folder-name:not([readonly]):focus{background:color-mix(in srgb,var(--phx-bg,#000) 40%,transparent)}
.qt-folder-grid{padding:6px 0!important}.qt-folder-tip{display:block;text-align:center;font-size:${fs(.52)};opacity:.65}
.is-editable .qt-app[data-hid]{touch-action:none;user-select:none;-webkit-user-select:none}
.qt-app.is-dragging{opacity:.25}
.qt-drag-ghost{position:fixed;z-index:50;pointer-events:none;transform:scale(1.12);filter:drop-shadow(0 10px 18px rgba(0,0,0,.45))}
.qt-app.is-hover .qt-app-ic{transform:scale(1.06);transition:transform .2s;box-shadow:0 0 0 2px rgba(255,255,255,.35),0 4px 10px rgba(0,0,0,.4)}
.qt-app.is-hover::after{content:"";position:absolute;top:-4px;left:50%;width:54px;height:54px;transform:translateX(-50%);border-radius:17px;border:2px solid var(--phx-accent,#fff);pointer-events:none;z-index:3;clip-path:inset(100% 0 0 0);animation:qt-hold .75s linear forwards}
.qt-grid[data-home] .qt-folder.is-hover::after{width:120px;height:120px;border-radius:calc(var(--phx-radius,14px) + 12px)}
.qt-app .qt-app-ic{position:relative}
.qt-app.is-merge{filter:drop-shadow(0 0 6px color-mix(in srgb,var(--phx-accent,#fff) 75%,transparent))}
.qt-app.is-merge .qt-app-ic{transform:scale(1.15);box-shadow:0 0 0 3px var(--phx-accent,#fff),0 0 18px color-mix(in srgb,var(--phx-accent,#fff) 60%,transparent)}
.qt-app.is-merge::after{border-width:3px;clip-path:inset(0 0 0 0);box-shadow:0 0 14px color-mix(in srgb,var(--phx-accent,#fff) 60%,transparent)}
@keyframes qt-hold{to{clip-path:inset(0 0 0 0)}}

/* Weather & Calendar */
.qx-weather{--qx-bg:var(--phx-app-bg,#0b1220);--qx-fg:var(--phx-app-fg,#fff)}
.qx-calendar{--qa-accent:var(--phx-app-accent,#ef4444)}
.qw{position:relative;min-height:100%;padding:14px 12px 18px;color:#fff;color-scheme:dark;overflow:hidden;background:linear-gradient(180deg,#3b82c4,#69a9e0)}
.qw-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.qw-fx i{position:absolute;inset:-50%;display:block}
.qw-hero{position:relative;text-align:center;padding:18px 0 14px;text-shadow:0 1px 6px rgba(0,0,0,.35)}
.qw-place{font-size:calc(15px*var(--phx-fs,1));font-weight:600;opacity:.95}
.qw-temp{font-size:calc(64px*var(--phx-fs,1));font-weight:200;font-family:var(--phx-font-heading);line-height:1.05}
.qw-cond{font-size:calc(16px*var(--phx-fs,1));font-weight:600}
.qw-hilo,.qw-date{font-size:calc(13px*var(--phx-fs,1));opacity:.9;margin-top:2px}
.qw-week{position:relative;margin-top:8px;border-radius:var(--phx-radius,16px);padding:8px 10px;background:rgba(0,0,0,.22);backdrop-filter:blur(10px)}
.qw-wtitle{font-size:11px;text-transform:uppercase;letter-spacing:.06em;opacity:.75;padding:2px 0 6px;border-bottom:1px solid rgba(255,255,255,.18)}
.qw-day{display:grid;grid-template-columns:52px 30px 1fr auto;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.1);font-size:calc(13px*var(--phx-fs,1))}
.qw-day:last-child{border-bottom:0}.qw-day small{opacity:.8}.qw-day.is-past{opacity:.5}.qw-day.is-today{font-weight:700}
.qw-ic{font-size:18px;text-align:center}.qw-t{white-space:nowrap}.qw-t b{margin-right:4px}
.qw-foot{position:relative;text-align:center;font-size:11px;opacity:.7;margin-top:8px}
.qw-btn{margin-top:10px;border:0;border-radius:99px;padding:7px 14px;background:var(--phx-surface,#fff);color:var(--phx-accent,#0b4a7a);font-weight:700;cursor:pointer}
.qcal{background:var(--qx-bg);color:var(--qx-fg)}
.qcal-hero{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;padding:14px 14px 10px;background:linear-gradient(135deg,var(--qa-accent,var(--phx-danger,#ef4444)),color-mix(in srgb,var(--qa-accent,#ef4444) 65%,var(--phx-warn,#f97316)));color:var(--qa-accent-ink,#fff)}.qcal-hero h2{margin:0;font-size:22px;font-family:var(--phx-font-heading)}.qcal-hero small{opacity:.9}.qcal-hright{display:flex;flex-direction:column;align-items:flex-end;gap:4px}
.qcal-vtabs{padding-top:8px}.qcal-layers{display:flex;flex-wrap:wrap;gap:4px;padding:0 10px 6px}
.qcal-row{display:flex;gap:10px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--qx-line,rgba(127,127,127,.15))}.qcal-row.is-past{color:var(--qx-mute)}.qcal-row.is-past .qcal-date{opacity:.75}.qcal-row.is-today .qcal-date{background:var(--qa-accent,var(--phx-danger,#ef4444));color:var(--qa-accent-ink,#fff)}
.qcal-date{display:flex;flex-direction:column;align-items:center;min-width:44px;padding:4px;border-radius:var(--phx-radius-sm,10px);background:color-mix(in srgb,var(--qa-accent,var(--phx-danger,#ef4444)) 14%,transparent);line-height:1.1;flex-shrink:0}.qcal-date b{font-size:15px}.qcal-date small{font-size:9.5px;text-transform:uppercase;opacity:.82}
.qcal-main{display:flex;flex-direction:column;flex:1;min-width:0;font-size:${fs(.72)}}.qcal-main small{color:var(--qx-mute);font-size:${fs(.6)}}.qcal-sep{padding:8px 10px 4px;font-size:11px;text-transform:uppercase;color:var(--qx-mute);font-weight:700}.qcal-eacts{display:flex;gap:2px;flex-shrink:0}.qcal-rem{display:flex;align-items:center;gap:6px;font-size:${fs(.62)};color:var(--qx-fg)}
.qcal-mhead{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;font-size:${fs(.78)}}.qcal-wds,.qcal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;padding:0 8px}.qcal-wds span{text-align:center;font-size:.56rem;color:var(--qx-mute);padding:2px 0;font-weight:700}.qcal-cell{min-height:38px;border:1px solid var(--qx-line);border-radius:6px;background:var(--qx-card);color:var(--qx-fg);display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:2px;font-size:.64rem;cursor:pointer}.qcal-cell.is-pad{background:transparent;border-color:transparent;cursor:default}.qcal-cell.is-today{border-color:var(--qa-accent);background:color-mix(in srgb,var(--qa-accent) 20%,var(--qx-card));font-weight:800}.qcal-cell.is-sel{box-shadow:0 0 0 2px var(--qa-accent)}.qcal-cell em{font-style:normal;font-size:.55rem;line-height:1}.qcal-dots{display:flex;gap:2px;margin-top:auto}.qcal-dots b{width:4px;height:4px;border-radius:99px;background:var(--qa-accent)}.qcal-daylist{padding:8px 10px;display:flex;flex-direction:column;gap:4px;font-size:${fs(.68)}}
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

/* Shared base-app controls (tokenized for all 8 Theme Packs) */
.qx .qa-btn.is-ghost{background:color-mix(in srgb,var(--qx-fg) 10%,var(--qx-card));color:var(--qx-fg);border:1px solid color-mix(in srgb,var(--qx-fg) 28%,transparent)}
.qx .qa-btn.is-ghost.is-on{border-color:var(--qa-accent);color:var(--qa-accent-text,var(--qx-fg));background:color-mix(in srgb,var(--qa-accent) 18%,var(--qx-card))}
.qx-in{width:100%;box-sizing:border-box;padding:6px 9px;border-radius:var(--phx-radius-sm,8px);border:1px solid var(--qx-line,var(--phx-border,rgba(255,255,255,.18)));background:var(--qx-card,var(--phx-card,#1a1d24));color:var(--qx-fg,var(--phx-ink,#f3f4f6));font:inherit;font-size:${fs(.68)};outline:none}
.qx-in::placeholder{color:var(--qx-mute,var(--phx-muted,#9ca3af))}.qx-in:focus-visible{outline:2px solid var(--qa-accent,var(--phx-accent,#4aa3ff));outline-offset:1px;border-color:var(--qa-accent,var(--phx-accent,#4aa3ff))}.qx-in-sm{width:auto;min-width:0;flex:1}
.qx-form{display:flex;flex-direction:column;gap:7px;padding:10px 12px;text-align:left}.qx-lbl{display:flex;flex-direction:column;gap:3px;font-size:${fs(.6)};color:var(--qx-mute,var(--phx-muted,#9ca3af))}
.qx-sublbl{font-size:${fs(.58)};font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--qx-mute,var(--phx-muted,#9ca3af));margin:4px 0 2px}
.qx-btnrow{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center}.qx-btnrow .qa-btn{margin:0;padding:6px 12px;font-size:${fs(.64)}}
.qx-row-inline{display:flex;gap:6px;align-items:center}.qx-row-inline>.qx-in{flex:1 1 0;width:auto;min-width:0}.qx-row-between{display:flex;align-items:center;justify-content:space-between;gap:6px}
.qx-hero-row{display:flex;align-items:center;justify-content:space-between;gap:8px}.qx-hero-acts{display:flex;align-items:center;gap:6px;margin-left:auto;flex-shrink:0}
.qx-icbtn{display:inline-grid;place-items:center;min-width:26px;height:26px;padding:0 5px;border-radius:99px;border:1px solid transparent;background:transparent;color:inherit;cursor:pointer;font-size:.85rem;flex-shrink:0}.qx-icbtn:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
.qx-mini-btn{padding:4px 10px;border-radius:99px;border:1px solid var(--qx-line,var(--phx-border,rgba(255,255,255,.2)));background:color-mix(in srgb,var(--qx-fg,var(--phx-ink,#fff)) 10%,var(--qx-card,var(--phx-surface,#1a1d24)));color:var(--qx-fg,var(--phx-ink,#fff));font-size:${fs(.6)};font-weight:600;cursor:pointer;white-space:nowrap}.qx-mini-btn.is-accent{background:var(--qa-accent,var(--phx-accent,#4aa3ff));color:var(--qa-accent-ink,var(--phx-accent-ink,#fff));border-color:transparent}
.qx-chip{padding:3px 9px;border-radius:99px;border:1px solid var(--qx-line,var(--phx-border,rgba(255,255,255,.2)));background:var(--qx-card,var(--phx-surface2,#222734));color:var(--qx-fg,var(--phx-ink,#fff));font-size:${fs(.58)};cursor:pointer;white-space:nowrap}.qx-chip.is-on{background:var(--qa-accent,var(--phx-accent,#4aa3ff));color:var(--qa-accent-ink,var(--phx-accent-ink,#fff));border-color:transparent;font-weight:700}.qx-chip.is-past{border-color:var(--phx-ok,#34c759)}
.is-danger{color:var(--phx-danger,#ff453a)!important}
.qx-more-wrap{display:flex;justify-content:center;padding:6px 10px 14px}.qx-more-wrap .qa-btn{margin:0}
.qn-facets{display:flex;gap:6px;padding:2px 10px 6px}

/* Messages, Contacts, Phone, Mail additions */
.qch-filters,.qco-filters{padding-top:6px}.qch-vibe{display:inline-block;margin-left:5px;padding:0 5px;border-radius:99px;font-size:.54rem;font-weight:600;background:color-mix(in srgb,var(--qa-accent) 18%,var(--qx-card));color:var(--qa-accent-text,var(--qx-fg))}.qch-flag{margin-right:3px;font-size:.7em}.qt-li-prev.is-draft,.qx .qt-li-prev.is-draft{color:color-mix(in srgb,var(--phx-warn,#f59e0b) 45%,var(--qx-fg,var(--phx-ink,#f3f4f6)));font-style:italic}.qch-jump{text-align:center;margin:6px 0 12px}.qch-picklist{display:flex;flex-direction:column;gap:4px;max-height:260px;overflow-y:auto}.qch-pick{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:var(--phx-radius-sm,8px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.72)};cursor:pointer}
.qco-fav{margin-left:auto}.qco-fav.is-on{color:var(--phx-warn,#ffb000)}.qco-fields{margin:14px 0 8px;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);text-align:left;overflow:hidden}.qco-field{display:flex;justify-content:space-between;gap:8px;padding:7px 10px;border-bottom:1px solid var(--qx-line);font-size:${fs(.68)}}.qco-field:last-child{border-bottom:0}.qco-field small{color:var(--qx-mute);flex-shrink:0}.qco-field span{text-align:right;word-break:break-word}.qco-sec{margin:10px 0;text-align:left}.qco-note{padding:8px 10px;border-radius:var(--phx-radius-sm,8px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)};white-space:pre-wrap}.qco-photos{display:flex;gap:6px;overflow-x:auto;padding:2px 0}.qco-pthumb{width:54px;height:54px;border-radius:8px;object-fit:cover;cursor:pointer;flex-shrink:0}.qco-callrow{display:flex;justify-content:space-between;padding:4px 2px;font-size:${fs(.64)};border-bottom:1px solid var(--qx-line)}.qco-edit{margin-top:10px;text-align:left;border:1px solid var(--qx-line);border-radius:var(--phx-radius,12px);background:var(--qx-card)}.qco-edit summary{padding:8px 10px;font-size:${fs(.68)};font-weight:600;cursor:pointer}
.qp-rmain{flex:1;min-width:0}.qx-phone .qp-call{border:0;color:var(--qx-fg);flex-shrink:0}.qp-detail{display:none;padding:6px 12px 10px;background:color-mix(in srgb,var(--qx-fg) 4%,transparent);border-bottom:1px solid var(--qx-line);font-size:${fs(.66)}}.qp-detail.is-on{display:block}.qp-tx{font-style:italic;white-space:pre-wrap}.qp-tx.is-mute{color:var(--qx-mute)}.qp-turn{margin:2px 0}.qp-vm{padding:4px 10px 8px;border-bottom:1px solid var(--qx-line)}.qp-vm.is-unread .qp-rmain span{font-weight:800}.qp-vm .qp-row{padding:6px 0;border-bottom:0}.qp-match{text-align:center;min-height:18px;font-size:${fs(.64)};color:var(--qa-accent-text,var(--phx-ok,#30d158));font-weight:600}.qx-phone .qp-key{border:0}.qp-pad-bar{display:flex;align-items:center;justify-content:center;gap:24px;padding:2px 0 8px}.qp-dialbtn{width:52px;height:52px;font-size:1.3rem}.qp-aux{width:38px;height:38px;border-radius:99px;border:1px solid var(--qx-line);background:var(--qx-card);color:var(--qx-fg);font-size:1rem;cursor:pointer}.qp-save-wrap{text-align:center;margin-bottom:6px}.qp-hotlines{padding:6px 12px 12px;display:flex;flex-direction:column;gap:4px}.qp-hl{display:flex;justify-content:space-between;align-items:center;padding:6px 10px;border-radius:var(--phx-radius-sm,8px);border:1px solid var(--qx-line);background:var(--qx-card);color:var(--qx-fg);font-size:${fs(.66)};cursor:pointer;text-align:left}.qp-hl small{color:var(--qx-mute)}.qp-quick{margin:4px 10px 8px;padding:8px;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);display:flex;flex-direction:column;gap:6px}.qp-quick .qa-btn{margin:0}
.qm-side{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex-shrink:0}.qm-star.is-on{color:var(--phx-warn,#f59e0b)}.qm-from{display:flex;gap:8px;align-items:center;margin:6px 0}.qm-unsub{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;margin-bottom:8px;border-radius:var(--phx-radius-sm,8px);background:color-mix(in srgb,var(--qa-accent) 12%,var(--qx-card));border:1px solid var(--qx-line);font-size:${fs(.62)}}.qm-unsub.is-done{opacity:.75}.qm-atts{display:flex;flex-direction:column;gap:6px;margin-top:10px}.qm-img{max-width:100%;border-radius:var(--phx-radius-sm,10px);cursor:pointer}.qm-att{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:var(--phx-radius-sm,8px);border:1px solid var(--qx-line);background:var(--qx-card);font-size:${fs(.66)}}.qm-att img{width:40px;height:40px;border-radius:6px;object-fit:cover}.qm-att small{display:block;color:var(--qx-mute)}.qm-recips{padding:0}.qm-draft-atts{display:flex;flex-wrap:wrap;gap:4px;padding:6px 8px;border-radius:var(--phx-radius-sm,8px);border:1px dashed var(--qx-line);background:color-mix(in srgb,var(--qx-fg) 4%,var(--qx-card));color:var(--qx-mute);font-size:${fs(.6)}}.qm-draft-atts span{display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:99px;background:var(--qx-card);border:1px solid var(--qx-line);color:var(--qx-fg);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* News, Social, Forum, Jobs, Browser additions */
.qn-comments{margin-top:14px;padding-top:10px;border-top:1px solid var(--qx-line)}.qn-com{padding:6px 0;border-bottom:1px solid var(--qx-line);font-size:${fs(.68)}}.qn-com small{color:var(--qx-mute)}.qn-cform{margin-top:8px}
.qx-social[data-variant="photo-grid"] .qs-media:not(.is-text){aspect-ratio:1/1}.qs-top-ic{display:flex;gap:4px;align-items:center}.qs-pin{padding:4px 12px 0;font-size:${fs(.56)};color:var(--qx-mute);font-weight:700}.qs-shared{padding:6px 10px 0}.qs-cform{margin-top:6px}.qs-save.is-on{color:var(--phx-warn,#f59e0b)}.qx-social .qs-story.is-viewed .qt-li-ava,.qx-social .qs-story.is-empty .qt-li-ava{background:var(--qx-card);border:1.5px solid var(--qx-line)}.qs-story-add{border:0;background:transparent;color:var(--qx-fg);padding:0}.qs-story-form{margin:0 10px 10px;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line)}.qs-bg-row{display:flex;gap:6px}.qs-bg-dot{width:22px;height:22px;border-radius:99px;border:2px solid transparent;cursor:pointer}.qs-bg-dot.is-on{border-color:#fff;box-shadow:0 0 0 1px #000}
.qf-foot{display:flex;gap:12px;align-items:center}.qf-fbtn{cursor:pointer}.qf-fbtn.is-on{color:var(--qa-accent-text,var(--qa-accent))}.qf-down.is-on{color:var(--phx-accent2,#818cf8)!important;opacity:1}.qf-thumb,.qf-img,.qf-cimg{display:block;max-width:100%;max-height:180px;object-fit:cover;border-radius:var(--phx-radius-sm,8px);margin-top:6px;cursor:pointer}.qf-cimg{max-height:120px}.qf-depth-1{margin-left:10px}.qf-depth-2{margin-left:20px}.qf-depth-3{margin-left:30px}.qf-depth-4{margin-left:38px}.qf-reply-btn{border:0;background:transparent;color:var(--qx-mute);font-size:${fs(.56)};padding:2px 0;cursor:pointer}.qf-rform{padding:8px 0}.qf-rparent{display:flex;align-items:center;gap:6px;font-size:${fs(.6)};color:var(--qx-mute)}.qf-acts{flex-wrap:wrap;align-items:center;gap:10px}.qf-bchips{padding:0;margin-top:-2px}
.qj-ic{width:38px;height:38px;border-radius:var(--phx-radius-sm,10px);display:grid;place-items:center;font-size:1.1rem;background:color-mix(in srgb,var(--qx-fg) 8%,var(--qx-card));border:1px solid var(--qx-line);flex-shrink:0}.qj-dhead{display:flex;gap:10px;align-items:center}.qj-flow{margin-top:12px;display:flex;flex-direction:column;gap:6px}.qj-steps{display:flex;flex-wrap:wrap;gap:5px}.qj-st{background:color-mix(in srgb,var(--qa-accent) 22%,var(--qx-card));color:var(--qa-accent-text,var(--qx-fg))}.qj-st-paid,.qj-st-done{background:color-mix(in srgb,var(--phx-ok,#34c759) 24%,var(--qx-card));color:var(--qx-fg)}
.qbr-bar{display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid var(--qx-line)}.qbr-tabs{display:flex;gap:4px;overflow-x:auto;flex:1;min-width:0;align-items:center}.qbr-tab{display:inline-flex;align-items:center;gap:2px;padding:2px 6px 2px 8px;border-radius:8px;background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.58)};cursor:pointer;flex-shrink:0}.qbr-tab.is-on{border-color:var(--qa-accent);font-weight:700}.qbr-tab .qx-icbtn{min-width:16px;height:16px;font-size:.7rem;padding:0}.qbr-root.is-incognito{--qx-bg:#161822;--qx-card:#222634;--qx-fg:#f1f5f9;--qx-mute:#94a3b8;--qx-line:rgba(255,255,255,.14);--qa-accent:#60a5fa;--qa-accent-ink:#0f172a;--qa-accent-text:#93c5fd;--phx-ok:#4ade80;color-scheme:dark;background:var(--qx-bg);color:var(--qx-fg)}.qbr-incog-badge{margin:6px 10px 0;padding:5px 9px;border-radius:8px;background:#312e81;color:#e0e7ff;font-size:${fs(.58)};text-align:center}.qbr-logo small{display:block;font-size:${fs(.56)};color:var(--qx-mute)}.qbr-sacts{display:flex;justify-content:center;gap:6px;margin-bottom:4px}.qbr-sh{margin:6px 10px 4px}.qbr-bms{display:flex;flex-direction:column;gap:4px;padding:0 10px}.qbr-bm{display:flex;align-items:center;justify-content:space-between;padding:5px 8px;border-radius:8px;background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.66)};cursor:pointer}.qbr-rurl{font-size:${fs(.58)};color:var(--qx-mute);word-break:break-all;padding:4px 8px;border-radius:6px;background:var(--qx-card);border:1px solid var(--qx-line);margin-bottom:6px}

/* Work, Notes, Photos, Weather additions */
.qwk-head{display:flex;align-items:center;justify-content:space-between;gap:6px}.qwk-tabs{padding:4px 0 6px}.qwk-task,.qwk-shift,.qwk-dir{display:flex;align-items:center;gap:6px;padding:6px 4px;border-bottom:1px solid var(--qx-line);font-size:${fs(.68)}}.qwk-task.is-done .qwk-tmain span{text-decoration:line-through;opacity:.6}.qwk-tmain{flex:1;min-width:0;display:flex;flex-direction:column}.qwk-tmain small,.qwk-shift small{color:var(--qx-mute);font-size:${fs(.58)};display:block}.qwk-add{padding:6px 0}.qwk-img{max-width:100%;border-radius:8px;margin-top:6px;cursor:pointer}.qwk-badge{margin:8px 0;border-radius:var(--phx-radius,12px);border:2px solid var(--qa-accent);overflow:hidden;background:var(--qx-card)}.qwk-badge-top{display:flex;justify-content:space-between;padding:6px 10px;background:var(--qa-accent);color:var(--qa-accent-ink,#fff);font-size:${fs(.64)};font-weight:800}.qwk-badge-mid{display:flex;gap:10px;align-items:center;padding:12px 10px}.qwk-badge-ava{position:relative;width:54px;height:54px;border-radius:10px;overflow:hidden;flex-shrink:0;display:grid;place-items:center;border:1px solid var(--qx-line)}.qwk-badge-ava img{position:relative;z-index:1;width:100%;height:100%;object-fit:cover}.qwk-badge-ava b{position:absolute}.qwk-badge-mid b,.qwk-badge-mid span,.qwk-badge-mid small{display:block}.qwk-badge-mid small{color:var(--qx-mute);font-size:${fs(.58)}}.qwk-badge-code{padding:5px 10px;border-top:1px dashed var(--qx-line);font-family:var(--phx-font-mono);font-size:${fs(.58)};letter-spacing:.12em;text-align:center;color:var(--qx-mute)}
.qn-wrap{display:flex;flex-direction:column;gap:8px;padding:8px;border-radius:var(--phx-radius,12px)}.qn-title-in{font-weight:700;font-size:${fs(.86)}}.qn-cprev{opacity:.88;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.qn-cmeta{display:block;margin-top:4px;font-size:.54rem;color:var(--qx-mute)}.qn-checks{display:flex;flex-direction:column;gap:4px}.qn-chk{display:flex;align-items:center;gap:4px;font-size:${fs(.7)}}.qn-chk span{flex:1;min-width:0}.qn-chk.is-done span{text-decoration:line-through;opacity:.6}.qn-photo img{max-width:100%;border-radius:8px;cursor:pointer}.qn-meta-form{display:flex;flex-direction:column;gap:6px}.qn-tints{display:flex;gap:6px;align-items:center}.qn-tdot{width:20px;height:20px;border-radius:99px;border:2px solid var(--qx-line);background:var(--qx-card);cursor:pointer}.qn-tdot.is-on{border-color:var(--qx-fg);transform:scale(1.12)}.qn-pinbox{display:flex;gap:6px;align-items:center}.qn-lockbox{display:flex;flex-direction:column;align-items:center;gap:8px;padding:28px 14px;text-align:center}.qn-err{font-size:${fs(.6)};color:var(--phx-danger,#ff453a);min-height:.4em}.qn-delrow{flex-direction:column;align-items:stretch}.qn-del-lock{padding:4px 0 0;gap:5px;width:100%;box-sizing:border-box}.qn-del-lock .qx-in-sm{width:100%}.qn-del-lock .qx-btnrow{margin-top:0}
.qx-notes [data-tint="amber"]{background:color-mix(in srgb,#f59e0b 20%,var(--qx-card))}.qx-notes [data-tint="rose"]{background:color-mix(in srgb,#f43f5e 20%,var(--qx-card))}.qx-notes [data-tint="sage"]{background:color-mix(in srgb,#10b981 20%,var(--qx-card))}.qx-notes [data-tint="sky"]{background:color-mix(in srgb,#0ea5e9 20%,var(--qx-card))}.qx-notes [data-tint="violet"]{background:color-mix(in srgb,#8b5cf6 20%,var(--qx-card))}.qx-notes [data-tint="slate"]{background:color-mix(in srgb,#64748b 22%,var(--qx-card))}
.qg-cover-lock{display:grid;place-items:center;font-size:2rem;border:1px solid var(--qx-line)}.qg-gate{display:flex;flex-direction:column;align-items:center;gap:8px;padding:26px 16px;text-align:center}.qg-fav{position:absolute;left:3px;bottom:2px;font-size:.62rem;color:#ff4d79;filter:drop-shadow(0 0 2px #000)}.qg-delbar{position:absolute;top:2px;right:2px;display:flex;gap:2px}.qg-delbar button{border:0;border-radius:4px;background:rgba(0,0,0,.72);color:#fff;font-size:.62rem;padding:2px 5px;cursor:pointer}
.qw-bar{position:relative;z-index:1;display:flex;justify-content:space-between;align-items:center;gap:6px}.qw-area{max-width:62%;padding:3px 8px;border-radius:99px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.32);color:#fff;font:inherit;font-size:.66rem}.qw-area option{background:#0f172a;color:#fff}.qw-units{display:inline-flex;border-radius:99px;overflow:hidden;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.28)}.qw-units button{border:0;background:transparent;color:rgba(255,255,255,.78);padding:3px 8px;font-size:.64rem;font-weight:700;cursor:pointer}.qw-units button.is-on{background:#fff;color:#0f172a}.qw-units span{padding:3px 8px;font-size:.64rem;font-weight:700;color:#fff}.qw-pin{display:inline-block;margin-top:3px;padding:1px 8px;border-radius:99px;background:rgba(0,0,0,.35);font-size:.58rem;font-weight:700}.qw-note{margin-top:4px;font-size:.66rem;opacity:.92;font-style:italic}.qw-advs{position:relative;display:flex;flex-direction:column;gap:5px;margin-bottom:6px}.qw-advisory{display:flex;flex-direction:column;gap:2px;padding:7px 10px;border-radius:var(--phx-radius-sm,10px);background:rgba(180,83,9,.85);border:1px solid rgba(253,224,71,.6);font-size:.66rem}.qw-advisory.is-watch{background:rgba(194,65,12,.88);border-color:rgba(253,186,116,.7)}.qw-advisory.is-warning{background:rgba(153,27,27,.9);border-color:rgba(252,165,165,.7)}.qw-hourly{display:flex;gap:8px;overflow-x:auto;padding:8px 2px 4px}.qw-hr{display:flex;flex-direction:column;align-items:center;gap:3px;min-width:36px;font-size:.6rem;flex-shrink:0}.qw-hr.is-now{background:rgba(255,255,255,.16);border-radius:10px;padding:3px 2px;font-weight:800}.qw-hbar{width:5px;height:30px;border-radius:99px;background:rgba(255,255,255,.18);display:flex;align-items:flex-end;overflow:hidden}.qw-hbar i{display:block;width:100%;border-radius:99px;background:rgba(255,255,255,.9)}.qw-hr em{font-style:normal;font-size:.52rem;color:#bae6fd}.qw-metrics{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}.qw-mcard{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:var(--phx-radius-sm,12px);background:rgba(0,0,0,.26);font-size:.68rem}.qw-mcard small{font-size:.56rem;text-transform:uppercase;opacity:.78}.qw-mcard span{font-size:.58rem;opacity:.85}
.qt-phone-frame[data-surface][data-themed="1"] .qw .qw-week,.qt-phone-frame[data-surface][data-themed="1"] .qw .qw-mcard{background:rgba(0,0,0,.28);border-color:rgba(255,255,255,.22);color:#fff;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.qw.is-night{background:linear-gradient(180deg,#090d1f,#172042 65%,#1e293b)}.qw.is-night.qw-sunny .qw-fx i:first-child{background:radial-gradient(circle,rgba(226,232,240,.85),rgba(148,163,184,.25) 42%,transparent 68%)}.qw.is-night.qw-storm{background:linear-gradient(180deg,#05070e,#151b2b)}.qw.is-night.qw-rain,.qw.is-night.qw-drizzle{background:linear-gradient(180deg,#0f172a,#1e293b)}
.qw.qw-acid_rain{background:linear-gradient(180deg,#1a2e05,#3f6212 65%,#4d7c0f)}.qw.qw-ashfall{background:linear-gradient(180deg,#292524,#57534e 70%,#78716c)}.qw.qw-mana_storm{background:linear-gradient(180deg,#2e1065,#6d28d9 65%,#4c1d95)}.qw.qw-eclipse{background:linear-gradient(180deg,#09090b,#1c1917 65%,#7c2d12)}.qw.qw-blood_moon{background:linear-gradient(180deg,#1f070b,#7f1d1d 70%,#450a0a)}.qw.qw-dust_storm{background:linear-gradient(180deg,#78350f,#b45309 70%,#d97706)}.qw.qw-aurora{background:linear-gradient(180deg,#042f2e,#0f766e 50%,#312e81)}.qw.qw-aether_fog{background:linear-gradient(180deg,#1e1b4b,#3730a3 65%,#0e7490)}.qw.is-night.qw-acid_rain{background:linear-gradient(180deg,#0c1702,#1f3308 65%,#2f4d0a)}.qw.is-night.qw-ashfall{background:linear-gradient(180deg,#12100f,#292524 70%,#44403c)}.qw.is-night.qw-dust_storm{background:linear-gradient(180deg,#2d1305,#5c260a 70%,#78350f)}
/* Social throwback chip & lightbox button */
.qs-cb-chip{top:8px;left:8px;font-size:${fs(.52)}}
.qs-cb-view{position:absolute;top:8px;right:8px;z-index:2;width:24px;height:24px;padding:0;border-radius:99px;border:1px solid rgba(255,255,255,.3);background:rgba(12,14,22,.72);color:#fff;font-size:.72rem;display:grid;place-items:center;cursor:pointer;text-shadow:none}

/* Shared opt-in app & snoop gate primitives */
.qx-extra-err{margin:4px 10px;padding:5px 8px;border-radius:var(--phx-radius-sm,8px);background:color-mix(in srgb,var(--phx-danger,#ff453a) 16%,var(--qx-card,var(--phx-card,#1a1d24)));border:1px solid color-mix(in srgb,var(--phx-danger,#ff453a) 50%,transparent);color:var(--qx-fg,var(--phx-ink,#f3f4f6));font-size:${fs(.6)}}
.qx-extra-err:empty{display:none}
.qx-extra-note{margin:4px 10px;padding:5px 8px;border-radius:var(--phx-radius-sm,8px);background:color-mix(in srgb,var(--qa-accent,var(--phx-accent,#4aa3ff)) 14%,var(--qx-card,var(--phx-card,#1a1d24)));border:1px solid var(--qx-line,var(--phx-border));color:var(--qx-fg,var(--phx-ink,#f3f4f6));font-size:${fs(.58)}}
.qx-fold{margin:6px 10px;border:1px solid var(--qx-line,var(--phx-border));border-radius:var(--phx-radius,12px);background:var(--qx-card,var(--phx-card,#1a1d24));overflow:hidden}
.qx-fold>summary{padding:8px 10px;font-size:${fs(.66)};font-weight:700;cursor:pointer;color:var(--qx-fg,var(--phx-ink,#f3f4f6))}
.qx-fold .qx-form{padding:4px 10px 10px}
.qsn-gate{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:34px 18px;text-align:center;color:var(--qx-fg,var(--phx-ink,#f3f4f6));min-height:220px}
.qsn-gate small{color:var(--qx-mute,var(--phx-muted,#9ca3af));font-size:${fs(.62)}}
.qsn-gate .qx-in{max-width:200px;text-align:center;letter-spacing:.14em}
.qsn-log-row{display:flex;flex-direction:column;gap:2px;padding:7px 12px;border-bottom:1px solid var(--qx-line,var(--phx-border));font-size:${fs(.66)}}
.qsn-log-row:last-child{border-bottom:0}
.qsn-log-row small{color:var(--qx-mute,var(--phx-muted,#9ca3af));font-size:${fs(.56)}}
.qsn-log-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
.qsn-risk{padding:1px 6px;border-radius:99px;font-size:.52rem;font-weight:700;background:color-mix(in srgb,var(--phx-warn,#f59e0b) 22%,var(--qx-card));color:var(--qx-fg)}
.qsn-risk.is-caught{background:color-mix(in srgb,var(--phx-danger,#ff453a) 28%,var(--qx-card))}

/* Wallet (qwl-*) */
.qx-wallet{--qa-accent:var(--phx-app-accent,#10b981)}
.qwl-card{margin:8px 10px;padding:12px 14px;border-radius:var(--phx-radius,16px);background:linear-gradient(135deg,color-mix(in srgb,var(--qa-accent,var(--phx-accent,#10b981)) 32%,var(--qx-card,#1a1d24)),var(--qx-card,#1a1d24));border:1px solid color-mix(in srgb,var(--qa-accent,var(--phx-accent,#10b981)) 45%,var(--qx-line,var(--phx-border)));color:var(--qx-fg,var(--phx-ink,#f3f4f6));box-shadow:0 6px 18px rgba(0,0,0,.18)}
.qwl-card-top{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:${fs(.6)};color:var(--qx-mute,var(--phx-muted))}
.qwl-bal{font-size:${fs(1.55)};font-weight:800;font-family:var(--phx-font-heading);font-variant-numeric:tabular-nums;margin:4px 0 2px;line-height:1.1}
.qwl-bal.is-neg{color:var(--phx-danger,#ff453a)}
.qwl-accts{display:flex;gap:6px;overflow-x:auto;margin-top:8px;padding-bottom:2px}
.qwl-acct{flex:0 0 auto;min-width:104px;padding:6px 8px;border-radius:var(--phx-radius-sm,10px);background:color-mix(in srgb,var(--qx-bg,var(--phx-bg,#0f1115)) 48%,var(--qx-card));border:1px solid var(--qx-line,var(--phx-border));font-size:${fs(.58)}}
.qwl-acct b{display:block;font-size:${fs(.7)};font-variant-numeric:tabular-nums;margin-top:1px}
.qwl-acct small{color:var(--qx-mute);display:block}
.qwl-row{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:8px 10px;margin:4px 0;border-radius:var(--phx-radius-sm,10px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)}}
.qwl-rmain{flex:1;min-width:0}.qwl-rmain b{display:block;font-size:${fs(.72)}}.qwl-rmain small{display:block;color:var(--qx-mute);font-size:${fs(.56)}}
.qwl-amt{font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0;font-size:${fs(.72)}}
.qwl-amt.is-in{color:color-mix(in srgb,var(--phx-ok,#34c759) 45%,var(--qx-fg,var(--phx-ink,#f3f4f6)))}.qwl-amt.is-out{color:var(--qx-fg)}
.qwl-pass{padding:10px 12px;margin:6px 0;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);border-left:4px solid var(--qa-accent,var(--phx-accent));display:flex;flex-direction:column;gap:3px;font-size:${fs(.66)}}
.qwl-pass-code{font-family:var(--phx-font-mono);font-size:${fs(.62)};letter-spacing:.1em;padding:3px 6px;border-radius:6px;background:color-mix(in srgb,var(--qx-fg) 8%,transparent);align-self:flex-start}
.qwl-inv{display:flex;flex-direction:column;gap:5px;padding:8px 10px;margin:5px 0;border-radius:var(--phx-radius-sm,10px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)}}
.qwl-inv-top{display:flex;align-items:center;gap:8px}.qwl-inv-ic{font-size:1.15rem;flex-shrink:0}.qwl-inv-qty{font-weight:800;font-variant-numeric:tabular-nums;padding:1px 7px;border-radius:99px;background:color-mix(in srgb,var(--qa-accent) 18%,var(--qx-card));font-size:${fs(.6)}}
.qwl-rc-items{margin:4px 0 0;padding-left:14px;font-size:${fs(.58)};color:var(--qx-mute)}

/* Maps (qmp-*) */
.qx-maps{--qa-accent:var(--phx-app-accent,#0ea5e9)}
.qmp-canvas{position:relative;margin:6px 10px;height:185px;border-radius:var(--phx-radius,14px);overflow:hidden;border:1px solid var(--qx-line,var(--phx-border));background:linear-gradient(135deg,color-mix(in srgb,var(--phx-ok,#22c55e) 18%,var(--qx-card,#1a1d24)),color-mix(in srgb,var(--qa-accent,#0ea5e9) 24%,var(--qx-bg,#0f1115)));cursor:crosshair}
.qmp-canvas.is-ro{cursor:default}
.qmp-grid{position:absolute;inset:0;background-image:linear-gradient(color-mix(in srgb,var(--qx-fg,#fff) 10%,transparent) 1px,transparent 1px),linear-gradient(90deg,color-mix(in srgb,var(--qx-fg,#fff) 10%,transparent) 1px,transparent 1px);background-size:28px 28px;pointer-events:none}
.qmp-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.qmp-pin{position:absolute;transform:translate(-50%,-90%);padding:1px 5px;border-radius:99px;border:1px solid rgba(255,255,255,.7);background:var(--qa-accent,var(--phx-accent,#0ea5e9));color:var(--qa-accent-ink,#fff);font-size:.6rem;font-weight:700;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.4);max-width:96px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;z-index:2}
.qmp-pin.is-shared{background:var(--phx-accent2,#8b5cf6);color:var(--phx-accent2-ink,#fff)}
.qmp-pin.is-sel{box-shadow:0 0 0 2px #fff,0 3px 10px rgba(0,0,0,.55);z-index:3}
.qmp-row{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:8px 10px;margin:4px 0;border-radius:var(--phx-radius-sm,10px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)}}
.qmp-rmain{flex:1;min-width:0}.qmp-rmain b{display:block}.qmp-rmain small{display:block;color:var(--qx-mute);font-size:${fs(.56)}}
.qmp-checks{display:flex;flex-direction:column;gap:4px;max-height:140px;overflow-y:auto}
.qmp-chk{display:flex;align-items:center;gap:6px;font-size:${fs(.64)};cursor:pointer}

/* Voice Memos (qvm-*) */
.qx-voicememos{--qa-accent:var(--phx-app-accent,#ef4444)}
.qvm-card{display:flex;flex-direction:column;gap:6px;padding:9px 10px;margin:6px 0;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)}}
.qvm-card.is-found{border-left:3px solid var(--phx-warn,#f59e0b)}
.qvm-head{display:flex;align-items:flex-start;justify-content:space-between;gap:6px}
.qvm-head b{display:block;font-size:${fs(.74)}}.qvm-head small{display:block;color:var(--qx-mute);font-size:${fs(.56)}}
.qvm-player{display:flex;align-items:center;gap:8px}
.qvm-play{width:30px;height:30px;border-radius:99px;border:0;background:var(--qa-accent,var(--phx-accent,#ef4444));color:var(--qa-accent-ink,#fff);font-size:.76rem;display:grid;place-items:center;cursor:pointer;flex-shrink:0}
.qvm-wave{flex:1;display:flex;align-items:center;gap:2px;height:28px;min-width:0}
.qvm-wave i{flex:1;min-width:2px;border-radius:99px;background:color-mix(in srgb,var(--qx-fg,var(--phx-ink,#fff)) 26%,transparent);transition:background-color .15s,transform .15s}
.qvm-wave i.is-lit{background:var(--qa-accent,var(--phx-accent,#ef4444))}
.qvm-card.is-playing .qvm-wave i.is-lit{animation:qvm-bob .9s ease-in-out infinite alternate}
@keyframes qvm-bob{to{transform:scaleY(1.12)}}
.qvm-time{font-size:${fs(.58)};font-family:var(--phx-font-mono);font-variant-numeric:tabular-nums;color:var(--qx-mute);flex-shrink:0}
.qvm-tx{display:flex;flex-direction:column;gap:3px;padding:6px 8px;border-radius:var(--phx-radius-sm,8px);background:color-mix(in srgb,var(--qx-fg) 5%,var(--qx-bg,var(--phx-bg)));font-size:${fs(.64)};line-height:1.38}
.qvm-line{opacity:.78;transition:opacity .15s,color .15s;word-break:break-word}
.qvm-line.is-active{opacity:1;font-weight:700;color:var(--qa-accent-text,var(--qx-fg))}
.qvm-line.is-done{opacity:.95}
.qvm-line.is-pending{opacity:.38}
.qvm-disc{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-radius:var(--phx-radius-sm,8px);background:color-mix(in srgb,var(--phx-warn,#f59e0b) 18%,var(--qx-card));border:1px solid color-mix(in srgb,var(--phx-warn,#f59e0b) 50%,transparent);font-size:${fs(.58)}}

/* Music & Audio (qmu-*) */
.qx-music{--qa-accent:var(--phx-app-accent,#ec4899)}
.qmu-np{margin:8px 10px;padding:10px 12px;border-radius:var(--phx-radius,14px);background:linear-gradient(135deg,color-mix(in srgb,var(--qa-accent,#ec4899) 24%,var(--qx-card)),var(--qx-card));border:1px solid var(--qx-line);display:flex;flex-direction:column;gap:6px}
.qmu-np-top{display:flex;align-items:center;gap:9px}.qmu-art{width:42px;height:42px;border-radius:var(--phx-radius-sm,10px);display:grid;place-items:center;font-size:1.25rem;background:color-mix(in srgb,var(--qa-accent) 28%,var(--qx-bg));border:1px solid var(--qx-line);flex-shrink:0}
.qmu-np-meta{flex:1;min-width:0}.qmu-np-meta b{display:block;font-size:${fs(.78)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qmu-np-meta small{display:block;font-size:${fs(.58)};color:var(--qx-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qmu-prog{height:4px;border-radius:99px;background:color-mix(in srgb,var(--qx-fg) 16%,transparent);overflow:hidden}
.qmu-prog-fill{display:block;height:100%;width:0%;border-radius:99px;background:var(--qa-accent,var(--phx-accent,#ec4899));transition:width .25s linear}
.qmu-ctrls{display:flex;align-items:center;justify-content:center;gap:8px}
.qmu-row{display:flex;align-items:center;gap:8px;padding:7px 10px;margin:4px 0;border-radius:var(--phx-radius-sm,10px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)}}
.qmu-rmain{flex:1;min-width:0}.qmu-rmain b{display:block;font-size:${fs(.7)}}.qmu-rmain small{display:block;color:var(--qx-mute);font-size:${fs(.56)}}
.qmu-like.is-on{color:var(--phx-danger,#ff3b6b)}
.qmu-tx{margin-top:5px;padding:6px 8px;border-radius:var(--phx-radius-sm,8px);background:color-mix(in srgb,var(--qx-fg) 5%,var(--qx-bg));font-size:${fs(.62)};line-height:1.4;white-space:pre-wrap}
.qmu-box{display:flex;flex-direction:column;gap:4px;padding:8px 10px;margin:5px 0;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)}}

/* Clock (qck-*) */
.qx-clock{--qa-accent:var(--phx-app-accent,#f59e0b)}
.qck-hero{text-align:center;padding:10px 12px 6px}
.qck-now{font-size:${fs(1.8)};font-weight:300;font-family:var(--phx-font-heading);font-variant-numeric:tabular-nums;line-height:1.05}
.qck-hero small{color:var(--qx-mute);font-size:${fs(.6)}}
.qck-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;margin:5px 0;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);font-size:${fs(.68)}}
.qck-row.is-off .qck-time{opacity:.48}
.qck-time{font-size:${fs(1.15)};font-weight:600;font-variant-numeric:tabular-nums;line-height:1.1}
.qck-rmain{flex:1;min-width:0}.qck-rmain small{display:block;color:var(--qx-mute);font-size:${fs(.56)}}
.qck-days{display:flex;flex-wrap:wrap;gap:4px}
.qck-day{display:inline-flex;align-items:center;gap:2px;padding:2px 6px;border-radius:99px;border:1px solid var(--qx-line);background:var(--qx-bg);font-size:${fs(.54)};cursor:pointer}
.qck-rem{font-weight:800;font-variant-numeric:tabular-nums;font-size:${fs(.68)};color:var(--qa-accent-text,var(--qa-accent));white-space:nowrap}
.qck-rem.is-past{color:var(--qx-mute)}

/* Clue / Evidence Case Folder (qcl-*) */
.qx-clues{--qa-accent:var(--phx-app-accent,#f59e0b)}
.qcl-card{display:flex;flex-direction:column;gap:6px;padding:9px 10px;margin:6px 0;border-radius:var(--phx-radius,12px);background:var(--qx-card);border:1px solid var(--qx-line);border-left:3px solid var(--qa-accent,var(--phx-warn,#f59e0b));font-size:${fs(.68)}}
.qcl-card.is-resolved{border-left-color:var(--phx-ok,#34c759);opacity:.88}
.qcl-card.is-linked{border-left-color:var(--phx-accent,#4aa3ff)}
.qcl-head{display:flex;align-items:flex-start;justify-content:space-between;gap:6px}
.qcl-head b{font-size:${fs(.74)};line-height:1.25}
.qcl-st{padding:1px 6px;border-radius:99px;font-size:.52rem;font-weight:800;text-transform:uppercase;background:color-mix(in srgb,var(--qa-accent) 20%,var(--qx-card));color:var(--qx-fg);flex-shrink:0}
.qcl-card.is-resolved .qcl-st{background:color-mix(in srgb,var(--phx-ok,#34c759) 24%,var(--qx-card))}
.qcl-img{display:block;max-width:100%;max-height:140px;object-fit:cover;border-radius:var(--phx-radius-sm,8px);cursor:pointer}
.qcl-tags{display:flex;flex-wrap:wrap;gap:4px}
.qcl-tag{display:inline-flex;align-items:center;gap:3px;padding:1px 7px;border-radius:99px;background:color-mix(in srgb,var(--qx-fg) 10%,transparent);font-size:${fs(.56)}}
.qcl-tag button{border:0;background:transparent;color:inherit;padding:0 1px;cursor:pointer;font-size:.7rem;line-height:1}
.qcl-confirm{display:flex;align-items:center;gap:6px;font-size:${fs(.6)};color:var(--qx-fg,var(--phx-ink,#f3f4f6));cursor:pointer}

@media (prefers-reduced-motion: reduce){.qw-fx i,.qt-app.is-hover::after,.qt-folder-pop,.qvm-card.is-playing .qvm-wave i.is-lit{animation:none!important}.qt-app.is-hover .qt-app-ic,.qvm-wave i,.qvm-line,.qmu-prog-fill{transition:none!important}}
`;
