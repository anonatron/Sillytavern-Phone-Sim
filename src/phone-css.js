import { APPS_CSS } from './phone-apps-css.js';
// Phone CSS (v3 look + real app styles). Injected into each phone iframe.
const CSS = `:root{--tx:rgba(250,250,255,.96);--tx2:rgba(240,242,255,.86);--ln:rgba(255,255,255,.26)}
button{font:inherit;color:inherit}
.glass{background:linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,.06));border:1px solid var(--ln);box-shadow:inset 0 1px 0 rgba(255,255,255,.2);backdrop-filter:blur(9px) saturate(160%);-webkit-backdrop-filter:blur(9px) saturate(160%)}
.qt-phone-frame{position:relative;width:339px;height:659px;max-width:100%;margin:.9rem auto;border-radius:26px;padding:6px;background:linear-gradient(135deg,rgba(255,255,255,.2),rgba(255,255,255,.06));box-shadow:0 6px 16px rgba(0,0,0,.35),0 0 0 2px rgba(255,255,255,.14),inset 0 1px 0 rgba(255,255,255,.22);display:flex;isolation:isolate}
.qt-phone-frame.qt-buzz{animation:qt-buzz .45s linear}
@keyframes qt-buzz{0%,100%{transform:translate(0)}15%{transform:translate(-3px,1px) rotate(-.4deg)}30%{transform:translate(3px,-1px) rotate(.4deg)}45%{transform:translate(-3px,0)}60%{transform:translate(3px,1px)}75%{transform:translate(-2px,0)}}
.qt-phone-shell{position:relative;flex:1;min-height:0;min-width:0;border-radius:22px;overflow:hidden;background-color:#0b0b14;background-image:linear-gradient(160deg,#1e2a4a,#3b1d3f 60%,#0b0b14);background-size:cover;background-position:center;display:flex;flex-direction:column;box-shadow:0 0 0 1px rgba(255,255,255,.08)}
.qt-phone-shell::before{content:"";position:absolute;inset:0;background:linear-gradient(140deg,rgba(255,255,255,.16),rgba(255,255,255,.05) 30%,rgba(0,0,0,.35) 65%,rgba(0,0,0,.85));mix-blend-mode:soft-light;pointer-events:none;z-index:1}
.qt-phone-shell--day{background-image:var(--bg-image-day),linear-gradient(160deg,#4f7cc4,#c78bb8 60%,#2a2547)}.qt-phone-shell--night{background-image:var(--bg-image-night),linear-gradient(160deg,#141b33,#2d1537 60%,#07070d)}
.qt-notch{position:absolute;top:6px;left:50%;transform:translateX(-50%);width:82px;height:14px;border-radius:99px;background:radial-gradient(circle at top,#000,#151627 65%,#000);box-shadow:0 0 0 1px rgba(255,255,255,.12);z-index:9}
.qt-status-bar{position:relative;z-index:4;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;padding:4px 10px 0;font-size:.62rem;color:rgba(243,236,255,.96);text-shadow:0 1px 2px rgba(0,0,0,.75)}
.qt-status-side{display:flex;align-items:center;gap:4px}
.qt-signal{display:flex;gap:1px;align-items:flex-end}.qt-signal span{width:2px;border-radius:1px;background:rgba(243,236,255,.9)}.qt-signal.is-off span{background:rgba(255,255,255,.25)}
.qt-signal span:nth-child(1){height:4px}.qt-signal span:nth-child(2){height:6px}.qt-signal span:nth-child(3){height:8px}.qt-signal span:nth-child(4){height:10px}
.qt-battery{display:flex;align-items:center;gap:3px}.qt-battery-body{width:18px;height:8px;border-radius:2px;border:1px solid rgba(255,255,255,.55);position:relative;overflow:hidden;background:rgba(0,0,0,.2)}
.qt-battery-level{position:absolute;top:1px;bottom:1px;left:1px;border-radius:1px;background:linear-gradient(90deg,rgba(255,255,255,.9),rgba(255,255,255,.55))}.qt-battery-level.is-low{background:#ff4d4d}
.qt-battery-tip{width:2px;height:4px;border-radius:1px;background:rgba(243,236,255,.9)}.qt-battery-text{font-size:.6rem;opacity:.8}.qt-battery-text.is-low{color:#ff8080;opacity:1}
.qt-screens{position:relative;flex:1 1 auto;min-height:0;z-index:2}
.qt-screen{position:absolute;inset:0;display:none;flex-direction:column;min-height:0}.qt-screen.is-active{display:flex;animation:qt-in .18s ease-out}
@keyframes qt-in{from{opacity:.4;transform:translateY(4px)}to{opacity:1;transform:none}}
.qt-nav{position:relative;z-index:3;flex:0 0 auto;display:flex;justify-content:space-around;align-items:center;height:22px;margin:0 36px 2px;font-size:.8rem;color:var(--tx2);text-shadow:0 1px 2px rgba(0,0,0,.8)}
.qt-nav span{cursor:pointer;padding:0 14px;line-height:22px}
.qt-header{position:relative;flex:0 0 auto;margin:4px 6px 2px;padding:4px 7px 5px;border-radius:16px}
.qt-header-mainbar{display:flex;align-items:center;gap:6px}.qt-header-left{display:flex;align-items:center;gap:4px;flex:1 1 auto;min-width:0}
.qt-header-back{font-size:.95rem;opacity:.9;cursor:pointer;padding:0 4px}.qt-header-left-body{display:flex;align-items:center;gap:6px;min-width:0}
.qt-header-avatar-main,.qt-header-avatar-circle,.qt-header-owner-avatar,.qt-avatar-bubble,.qt-input-avatar,.qt-li-ava,.qt-call-ava,.qt-ccard-ava{position:relative;border-radius:99px;overflow:hidden;flex-shrink:0;border:1px solid rgba(255,255,255,.6);background:linear-gradient(135deg,rgba(255,255,255,.25),rgba(0,0,0,.25));display:grid;place-items:center}
.qt-header-avatar-main>b,.qt-header-avatar-circle>b,.qt-header-owner-avatar>b,.qt-avatar-bubble>b,.qt-input-avatar>b,.qt-li-ava>b,.qt-call-ava>b,.qt-ccard-ava>b{font-size:.7em;opacity:.85;position:absolute}
.qt-header-avatar-main img,.qt-header-avatar-circle img,.qt-header-owner-avatar img,.qt-avatar-bubble img,.qt-input-avatar img,.qt-li-ava img,.qt-call-ava img,.qt-ccard-ava img,.qt-cs-ava img{position:relative;z-index:1;width:100%;height:100%;object-fit:cover;display:block}
.qt-header-avatar-main{width:24px;height:24px}.qt-header-text{display:flex;flex-direction:column;min-width:0}.qt-header-main{font-size:.8rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qt-header-sub{font-size:.62rem;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qt-header-right{margin-left:auto;flex-shrink:0;display:flex;align-items:center;gap:6px}.qt-hbtn{cursor:pointer;font-size:.8rem}.qt-header-owner{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:99px;font-size:.62rem}
.qt-header-owner-avatar{width:16px;height:16px}.qt-header-owner-name{max-width:70px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qt-header-participants{margin-top:3px;display:flex;justify-content:center;gap:5px;flex-wrap:wrap}.qt-header-avatar-circle{width:24px;height:24px;font-size:.8rem}.qt-more{font-size:.58rem}
.qt-timestamp{position:relative;flex:0 0 auto;margin:4px 10px;padding:2px 10px;font-size:.68rem;text-align:center;border-radius:99px;text-shadow:0 1px 2px rgba(0,0,0,.75)}
.qt-thread-scroll{position:relative;flex:1 1 auto;min-height:0;margin-top:2px;padding:4px 4px 6px;display:flex;flex-direction:column;gap:3px;overflow-y:auto;overscroll-behavior:contain}
.qt-oldwrap{display:none}.qt-oldwrap.is-shown{display:contents}.qt-live{display:contents}.qt-live.is-hidden{display:none}
.qt-older{align-self:center;border:1px solid var(--ln);background:rgba(255,255,255,.12);color:var(--tx);border-radius:99px;padding:3px 12px;font-size:.66rem;cursor:pointer;text-shadow:0 1px 2px rgba(0,0,0,.7)}
.qt-divider{align-self:center;font-size:.6rem;opacity:.75;margin:6px 0;padding:1px 10px;border-radius:99px;background:rgba(0,0,0,.25)}
.qt-row{display:flex;width:100%;align-items:flex-end}.qt-row--left{justify-content:flex-start}.qt-row--right{justify-content:flex-end;padding-right:6px}.qt-row--system{justify-content:center}
.qt-avatar-bubble{width:24px;height:24px;margin-right:4px;font-size:.75rem}
.qt-bubble{position:relative;max-width:76%;padding:4px 8px 5px;border-radius:16px;font-size:.88rem;line-height:1.35;backdrop-filter:blur(7px) saturate(165%);-webkit-backdrop-filter:blur(7px) saturate(165%);color:var(--tx);text-shadow:0 1px 2px rgba(0,0,0,.72)}
.qt-row--left .qt-bubble{color:var(--bubble-left-text);background:radial-gradient(circle at top left,var(--bubble-left-bg,rgba(255,255,255,.1)) 0%,rgba(255,255,255,0) 65%),linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,.06));border:1px solid var(--bubble-left-border,rgba(255,255,255,.28));box-shadow:inset 0 1px 0 rgba(255,255,255,.22);border-bottom-left-radius:4px}
.qt-row--right .qt-bubble{color:var(--bubble-right-text);background:radial-gradient(circle at top right,var(--bubble-right-bg,rgba(255,255,255,.1)) 0%,rgba(255,255,255,0) 65%),linear-gradient(180deg,rgba(255,255,255,.18),rgba(255,255,255,.06));border:1px solid var(--bubble-right-border,rgba(255,255,255,.28));box-shadow:inset 0 1px 0 rgba(255,255,255,.22);border-bottom-right-radius:4px}
.qt-row--right .qt-author{display:none}.qt-bubble--old{opacity:.82}
.qt-author{font-size:.66rem;opacity:.92;margin-bottom:1px;color:var(--tx2)}.qt-text{white-space:pre-wrap;word-break:break-word}
.qt-reacts{position:absolute;bottom:-9px;right:6px;padding:0 4px;border-radius:99px;font-size:.66rem;background:rgba(20,20,30,.85);border:1px solid rgba(255,255,255,.3)}.qt-row--right .qt-reacts{right:auto;left:6px}
.qt-row-meta{font-size:.6rem;line-height:1.1;margin:3px 10px 5px;color:rgba(246,240,255,.92);text-shadow:0 1px 2px rgba(0,0,0,.75);opacity:.9}.qt-row-meta--left{text-align:left;padding-left:28px}.qt-row-meta--right{text-align:right;padding-right:4px}.qt-row-meta.is-fail{color:#ff8a8a;opacity:1}
.qt-bubble--typing{background:none!important;border:none!important;box-shadow:none!important;padding:0}.qt-typing-img{width:70px;height:auto;display:block;filter:drop-shadow(0 0 4px rgba(0,0,0,.9))}
.qt-dots{display:inline-flex;gap:4px;padding:9px 12px;border-radius:16px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.28)}.qt-dots i{width:6px;height:6px;border-radius:99px;background:#fff;opacity:.4;animation:qt-dot 1.2s infinite}.qt-dots i:nth-child(2){animation-delay:.2s}.qt-dots i:nth-child(3){animation-delay:.4s}
@keyframes qt-dot{30%{opacity:1;transform:translateY(-3px)}60%{opacity:.4;transform:none}}
.qt-txtt-anchor{height:1px;width:100%;visibility:hidden}.qt-txtt-block{width:100%}
.qt-bubble--meme,.qt-bubble--social{background:none!important;border:none!important;box-shadow:none!important;padding:0}
.qt-meme-card,.qt-social-card{position:relative;min-height:70px;min-width:150px;border-radius:18px;overflow:hidden;box-shadow:0 8px 22px rgba(0,0,0,.55);background:#000;margin:0}.qt-meme-img,.qt-social-img{display:block;width:100%;height:auto}
.qt-social-card figcaption{display:none}.qt-photo-missing .qt-social-card{background:linear-gradient(135deg,#334,#556);padding:22px 12px}.qt-photo-missing figcaption{display:block;font-size:.75rem;text-align:center}
.qt-meme-caption-top,.qt-meme-caption-bottom{position:absolute;left:50%;transform:translateX(-50%);width:92%;text-align:center;font-family:Impact,"Anton",system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em;color:#fff;text-shadow:0 0 4px #000,0 0 10px #000,0 0 18px #000;font-size:.78rem}.qt-meme-caption-top{top:6%}.qt-meme-caption-bottom{bottom:5%}
.qt-bubble--mech{background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.06))!important}.qt-mech-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:99px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.22);font-size:.7rem}.qt-mech-code{font-weight:700}
.qt-bubble--loc{padding:4px;width:180px}.qt-map{position:relative;height:84px;border-radius:12px;overflow:hidden;background:linear-gradient(135deg,#2f4f3a,#3b5b6e)}.qt-map-grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.18) 2px,transparent 2px),linear-gradient(90deg,rgba(255,255,255,.18) 2px,transparent 2px),linear-gradient(35deg,transparent 45%,rgba(255,230,150,.5) 46%,rgba(255,230,150,.5) 50%,transparent 51%);background-size:28px 28px,34px 34px,100% 100%}
.qt-map-pin{position:absolute;left:50%;top:50%;transform:translate(-50%,-70%);font-size:1.4rem;animation:qt-pin 1.6s ease-in-out infinite}@keyframes qt-pin{50%{transform:translate(-50%,-90%)}}.qt-map-label{font-size:.76rem;font-weight:600;padding:4px 4px 0}.qt-map-label small{display:block;font-weight:400;opacity:.75;font-size:.6rem}
.qt-bubble--system{max-width:90%;background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,.05));border:1px solid rgba(255,255,255,.2);border-radius:12px;font-size:.7rem;padding:4px 9px;text-align:center}.qt-bubble--danger{border-color:rgba(255,90,90,.6);color:#ffd4d4}
.qt-red{color:#ff8080;font-weight:600}.qt-vm-text{margin-top:4px;font-style:italic;opacity:.9;text-align:left}.qt-bubble--system summary{cursor:pointer;list-style:none}
.qt-unsent{font-style:italic;opacity:.85;cursor:pointer}.qt-unsent u{text-decoration:none;opacity:.7}.qt-unsent .qt-ghost{display:block;margin-top:3px;text-decoration:line-through;opacity:.55}
.qt-call{margin:4px 6px;padding:8px 10px;border-radius:18px;display:flex;align-items:center;gap:8px;width:92%;animation:qt-pulse 1.4s ease-in-out infinite}.qt-call.is-done{animation:none;opacity:.8}
@keyframes qt-pulse{50%{box-shadow:0 0 0 4px rgba(52,199,89,.35)}}
.qt-call-ava{width:34px;height:34px}.qt-call-info{flex:1;min-width:0}.qt-call-name{font-weight:700;font-size:.85rem}.qt-call-status{font-size:.68rem;opacity:.85}
.qt-btn{width:32px;height:32px;border-radius:99px;border:none;color:#fff;font-size:.9rem;cursor:pointer;flex-shrink:0}.qt-btn--green{background:#34c759}.qt-btn--red{background:#ff453a}
.qt-input-bar{position:relative;flex:0 0 auto;margin:4px 4px 6px;padding:4px 2px 0;display:flex;align-items:center;gap:6px}
.qt-input-plus{width:22px;height:22px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);display:flex;align-items:center;justify-content:center;font-size:.9rem}
.qt-input-field{flex:1 1 auto;height:30px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);padding:0 12px;font-size:.76rem;display:flex;align-items:center;overflow:hidden;white-space:nowrap}.qt-input-placeholder{opacity:.72}
.qt-input-field.is-typing .qt-input-placeholder{display:none}.qt-input-field.is-typing .qt-input-typed::after{content:"";display:inline-block;width:1px;height:12px;margin-left:1px;background:#fff;vertical-align:middle;animation:qt-caret 1s steps(1) infinite}@keyframes qt-caret{50%{opacity:0}}
.qt-input-avatar{width:26px;height:26px;font-size:.75rem}
.qt-appbar{flex:0 0 auto;margin:4px 6px;padding:5px 10px;border-radius:14px;display:flex;align-items:center;gap:8px;font-size:.85rem}.qt-appbar span{cursor:pointer;font-size:1rem}.qt-appbar small{margin-left:auto;opacity:.7;font-size:.62rem}
.qt-pane{flex:1 1 auto;min-height:0;overflow-y:auto;padding:4px 8px 8px;text-shadow:0 1px 2px rgba(0,0,0,.7)}.qt-sub{display:block;opacity:.7;font-size:.6rem;margin:6px 2px 0}
.qt-li{display:flex;align-items:center;gap:8px;padding:7px 8px;margin:4px 0;border-radius:14px;cursor:pointer}.qt-li.is-blocked{opacity:.45}.qt-li.is-blocked .qt-li-name::after{content:" 🚫"}
.qt-li-ava{width:30px;height:30px;font-size:.85rem}
.qt-li-main{flex:1;min-width:0}.qt-li-name{font-size:.8rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qt-li-prev{font-size:.68rem;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qt-li-time{font-size:.6rem;opacity:.85;text-align:right}
.qt-dot{display:block;width:8px;height:8px;border-radius:99px;background:#4aa3ff;margin:3px 0 0 auto}.qt-unread{display:block;margin:3px 0 0 auto;min-width:16px;height:16px;padding:0 4px;border-radius:99px;background:#4aa3ff;font-size:.58rem;line-height:16px;text-align:center;width:max-content}
.qt-mini{max-width:80%;width:max-content;margin:4px 0;padding:5px 9px;border-radius:14px;font-size:.78rem;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22)}.qt-mini small{display:block;font-size:.58rem;opacity:.7}.qt-mini--me{margin-left:auto;background:rgba(255,255,255,.26)}
.qt-hint{text-align:center;font-size:.68rem;opacity:.65;margin:10px 0}
.qt-home-time{text-align:center;font-size:2.2rem;font-weight:300;margin-top:14px;text-shadow:0 2px 8px rgba(0,0,0,.6)}.qt-home-date{text-align:center;font-size:.7rem;opacity:.85}
.qt-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px 4px;padding:16px 2px}.qt-app{text-align:center;cursor:pointer;position:relative}.qt-app-ic{width:46px;height:46px;margin:0 auto 4px;border-radius:14px;display:grid;place-items:center;font-size:1.35rem;box-shadow:0 4px 10px rgba(0,0,0,.4)}.qt-app-lb{font-size:.6rem}
.qt-badge{position:absolute;top:-4px;right:6px;min-width:17px;height:17px;border-radius:99px;background:#ff3b30;color:#fff;font-size:.6rem;display:grid;place-items:center;padding:0 4px}.qt-badge.is-shared{background:#0284c7}
.qt-card{padding:8px 10px;margin:6px 0;border-radius:14px;font-size:.78rem}.qt-card small{display:block;font-size:.58rem;opacity:.7;margin-bottom:2px}.qt-card summary{cursor:pointer}.qt-res{margin-top:5px;font-size:.72rem;opacity:.88}
.qt-url{padding:6px 12px;border-radius:99px;font-size:.72rem;margin-bottom:4px}.qt-photo{width:100%;border-radius:12px;margin:5px 0;display:block}
.qt-post{display:flex;gap:8px;padding:8px;margin:6px 0;border-radius:14px;font-size:.76rem}.qt-post-main{flex:1;min-width:0}.qt-like{display:block;margin-top:4px;opacity:.8;cursor:pointer}.qt-like.is-on{color:#ff6b9a;opacity:1}
.qt-work{text-align:center}.qt-lock{font-size:1.6rem}.qt-work-name{font-weight:700;font-size:.8rem;margin:4px 0 8px}.qt-field{padding:6px;margin:5px 0;border-radius:8px;background:rgba(0,0,0,.35);font-size:.74rem}
.qt-signin{margin-top:6px;padding:6px 18px;border:none;border-radius:99px;background:#8b5cf6;color:#fff;cursor:pointer}.qt-work-in{display:none;text-align:left}.qt-work.is-in .qt-work-in{display:block}.qt-work.is-in .qt-work-form{display:none}.qt-notice{padding:6px 8px;margin:5px 0;border-radius:8px;background:rgba(255,255,255,.12);font-size:.72rem}
.qt-ccard{text-align:center;padding-top:20px}.qt-ccard-ava{width:84px;height:84px;margin:0 auto 10px;font-size:2rem}.qt-ccard-name{font-size:1.05rem;font-weight:700}.qt-ccard-sub{font-size:.7rem;opacity:.8;margin-top:2px}
.qt-ccard-btns{display:flex;justify-content:center;gap:10px;margin-top:18px}.qt-ccard-btns button{width:64px;padding:8px 0;border-radius:14px;border:1px solid var(--ln);background:rgba(255,255,255,.14);cursor:pointer;font-size:1rem}.qt-ccard-btns button small{display:block;font-size:.58rem;margin-top:2px}.qt-ccard-btns button[disabled]{opacity:.35;cursor:default}.qt-ccard-btns button.is-on{background:rgba(255,69,58,.45)}
.qt-lock-screen{align-items:center;padding:14px 10px 0;background:rgba(0,0,0,.18)}.qt-lock-ic{font-size:.8rem;opacity:.85}.qt-lock-date{font-size:.78rem;margin-top:6px;text-shadow:0 1px 3px rgba(0,0,0,.8)}.qt-lock-time{font-size:3.6rem;font-weight:200;line-height:1;text-shadow:0 2px 10px rgba(0,0,0,.6)}
.qt-lock-notes{width:100%;margin-top:18px;display:flex;flex-direction:column;gap:6px;overflow:hidden}.qt-lock-note{padding:7px 10px;border-radius:16px;font-size:.74rem;background:rgba(25,25,35,.55)!important;animation:qt-drop .4s ease-out both}.qt-lock-note small{display:block;font-size:.58rem;opacity:.75}.qt-lock-note b{font-size:.76rem}
.qt-lock-note div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@keyframes qt-drop{from{opacity:0;transform:translateY(-10px)}}
.qt-lock-hint{margin-top:auto;margin-bottom:8px;font-size:.7rem;padding:6px 18px;border-radius:99px;background:rgba(255,255,255,.14);cursor:pointer;animation:qt-breathe 2.2s ease-in-out infinite}@keyframes qt-breathe{50%{opacity:.55}}
.qt-callscreen{position:absolute;inset:0;z-index:8;display:none;flex-direction:column;align-items:center;padding:56px 16px 30px;background:linear-gradient(180deg,rgba(10,12,24,.86),rgba(30,20,40,.94));backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}.qt-callscreen:not([data-state=off]){display:flex;animation:qt-in .25s}
.qt-cs-top{text-align:center}.qt-cs-ava{position:relative;display:grid;place-items:center;font-size:2.4rem;width:96px;height:96px;margin:0 auto 12px;border-radius:99px;overflow:hidden;border:2px solid rgba(255,255,255,.6);background:rgba(255,255,255,.1)}.qt-callscreen[data-state=ring] .qt-cs-ava,.qt-callscreen[data-state=dial] .qt-cs-ava{animation:qt-ring 1.5s ease-out infinite}
@keyframes qt-ring{0%{box-shadow:0 0 0 0 rgba(52,199,89,.6)}100%{box-shadow:0 0 0 22px rgba(52,199,89,0)}}
.qt-cs-ava b{position:absolute}.qt-cs-name{font-size:1.4rem;font-weight:600}.qt-cs-status{font-size:.78rem;opacity:.8;margin-top:4px}
.qt-cs-caption{flex:1;width:100%;margin-top:22px;font-size:.84rem;line-height:1.45;font-style:italic;text-align:center;opacity:.92;overflow-y:auto}
.qt-cs-btns{display:flex;gap:56px}.qt-cs-btns .qt-btn{width:58px;height:58px;font-size:1.4rem;position:relative}.qt-cs-btns small{position:absolute;top:62px;left:50%;transform:translateX(-50%);font-size:.6rem;white-space:nowrap}
.qt-cs-hang{display:none}.qt-callscreen[data-state=live] [data-act=answer],.qt-callscreen[data-state=live] [data-act=decline],.qt-callscreen[data-state=dial] [data-act=answer],.qt-callscreen[data-state=dial] [data-act=decline],.qt-callscreen[data-state=ended] .qt-cs-btns{display:none}
.qt-callscreen[data-state=live] .qt-cs-hang,.qt-callscreen[data-state=dial] .qt-cs-hang{display:block}
.qt-banners{position:absolute;top:24px;left:8px;right:8px;z-index:10;pointer-events:none}
.qt-banner{pointer-events:auto;position:absolute;left:0;right:0;padding:7px 10px;border-radius:16px;font-size:.76rem;transform:translateY(-160%);opacity:0;transition:transform .35s,opacity .35s;cursor:pointer;background:rgba(30,30,40,.8)!important}.qt-banner small{display:block;font-size:.58rem;opacity:.7}.qt-banner.is-on{transform:none;opacity:1}
.qt-fx{position:absolute;inset:0;z-index:11;pointer-events:none;overflow:hidden}
.qt-rain{position:absolute;top:-20px;width:1.5px;height:16px;background:linear-gradient(transparent,rgba(190,215,255,.75));animation:qt-fall linear infinite}@keyframes qt-fall{to{transform:translateY(700px)}}
.qt-drop{position:absolute;border-radius:50%;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.55),rgba(200,225,255,.12) 50%,rgba(255,255,255,.03) 70%);box-shadow:0 1px 1px rgba(0,0,0,.15),inset 0 -1px 1px rgba(255,255,255,.3);backdrop-filter:blur(1.5px);-webkit-backdrop-filter:blur(1.5px);animation:qt-dropfade 9s ease-in infinite}@keyframes qt-dropfade{0%,100%{opacity:0}10%,80%{opacity:1}}
.qt-tear{position:absolute;top:-14px;border-radius:50% 50% 50% 50%/60% 60% 40% 40%;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.85),rgba(170,210,255,.35) 60%,rgba(170,210,255,.1));box-shadow:0 2px 6px rgba(120,170,255,.4);animation:qt-slide linear infinite}@keyframes qt-slide{0%{transform:translateY(0);opacity:0}8%{opacity:1}100%{transform:translateY(680px);opacity:.7}}
.qt-smear{position:absolute;inset:0;background:radial-gradient(ellipse at 30% 60%,rgba(255,255,255,.08),transparent 40%),radial-gradient(ellipse at 70% 30%,rgba(255,255,255,.06),transparent 35%);filter:blur(2px)}
.qt-snow{position:absolute;top:-8px;width:5px;height:5px;border-radius:99px;background:rgba(255,255,255,.85);animation:qt-snowf linear infinite}@keyframes qt-snowf{to{transform:translate(30px,700px)}}
.qt-crack{position:absolute;inset:0;background-size:100% 100%;opacity:.9}.qt-deadpx{position:absolute;top:0;bottom:0;width:1px;opacity:.55;background:linear-gradient(180deg,transparent,#0f8 20%,#f0f 60%,transparent)}
.qt-phone-frame[data-fx~=BROKEN] .qt-screens{animation:qt-flicker 7s infinite}@keyframes qt-flicker{0%,93%,100%{filter:none}94%{filter:brightness(1.6) hue-rotate(40deg)}96%{filter:brightness(.6)}}
.qt-scan{position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,255,140,.05) 0 2px,transparent 2px 4px);animation:qt-scan 6s linear infinite;mix-blend-mode:screen}@keyframes qt-scan{to{background-position:0 120px}}
.qt-phone-frame.qt-glitching .qt-screens{animation:qt-gl .22s steps(2,end) 3;filter:hue-rotate(90deg) saturate(2)}
.qt-overlay{position:absolute;inset:0;pointer-events:none;z-index:5;background-repeat:no-repeat;background-position:center;background-size:cover}
.qt-dead{position:absolute;inset:0;z-index:12;display:none;flex-direction:column;align-items:center;justify-content:center;gap:6px;background:#000;color:#ff453a;font-size:2.2rem;cursor:pointer;opacity:0;transition:opacity 1.2s}.qt-dead small{font-size:.7rem;color:#888}.qt-dead.is-on{display:flex}.qt-dead.is-vis{opacity:1}

.qt-overlay{mix-blend-mode:screen;opacity:.85}
.qt-overlay-glitch{opacity:0}.qt-overlay-glitch.is-visible{opacity:.85;animation:qt-gl .22s steps(2,end) infinite}@keyframes qt-gl{20%{transform:translate(-1px,1px)}40%{transform:translate(1px,-1px)}60%{transform:translate(-2px,0)}80%{transform:translate(2px,-1px)}}
/* interactive input */
.qt-input-real{flex:1;min-width:0;background:transparent;border:none;outline:none;color:#fff;font:inherit;font-size:.78rem}.qt-input-real::placeholder{color:rgba(255,255,255,.6)}
.qt-send{border:none;background:#4aa3ff;color:#fff;width:22px;height:22px;border-radius:99px;font-size:.7rem;cursor:pointer;flex-shrink:0;margin-right:-8px}
.qt-phone-frame.is-interactive .qt-input-field{padding-right:10px}
.qt-sending .qt-bubble{opacity:.6}
.qt-ccard-bio{font-size:.72rem;opacity:.85;margin:10px 16px 0;line-height:1.35}
/* custom AI app frame */
.qt-pane--app{padding:0;overflow:hidden;display:flex}.qt-appframe{flex:1;width:100%;height:100%;border:0;background:transparent}
/* ---------- real apps ---------- */
.qa{display:flex;flex-direction:column;min-height:100%}
.qa-hero{padding:10px 12px 8px}.qa-hero h2{margin:0;font-size:1.05rem;font-weight:800;letter-spacing:.01em}.qa-hero small{opacity:.75;font-size:.64rem}
.qa-tabs{display:flex;gap:6px;padding:0 10px 6px;overflow-x:auto;flex-shrink:0}.qa-tab{padding:4px 10px;border-radius:99px;font-size:.66rem;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);cursor:pointer;white-space:nowrap}.qa-tab.is-on{background:#fff;color:#111;text-shadow:none}
.qa-list{padding:2px 8px 10px}.qa-tabpane{display:none}.qa-tabpane.is-on{display:block}
.qa-item{display:flex;gap:9px;align-items:flex-start;padding:8px;margin:5px 0;border-radius:14px;cursor:pointer;background:rgba(15,15,25,.45);border:1px solid rgba(255,255,255,.14);transition:transform .12s}.qa-item:active{transform:scale(.98)}
.qa-thumb{width:52px;height:52px;border-radius:10px;flex-shrink:0;display:grid;place-items:center;font-size:1.3rem;background-size:cover;background-position:center;box-shadow:inset 0 0 0 1px rgba(255,255,255,.2)}
.qa-main{flex:1;min-width:0}.qa-title{font-size:.78rem;font-weight:700;line-height:1.25}.qa-sub{font-size:.64rem;opacity:.75;margin-top:2px}.qa-snip{font-size:.68rem;opacity:.85;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.qa-chip{display:inline-block;font-size:.56rem;font-weight:800;letter-spacing:.06em;padding:1px 6px;border-radius:99px;background:rgba(255,255,255,.18);margin-right:4px;text-transform:uppercase}.qa-chip.is-new{background:#ff3b30}
.qa-detail{padding:12px 14px 16px}.qa-detail h3{margin:6px 0 4px;font-size:1rem;line-height:1.25}.qa-detail .qa-body{font-size:.78rem;line-height:1.5;white-space:pre-wrap;opacity:.95;margin-top:8px}
.qa-banner{height:110px;border-radius:14px;margin-bottom:8px;background-size:cover;background-position:center;display:grid;place-items:center;font-size:2.4rem}
.qa-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:7px 16px;border-radius:99px;border:none;background:var(--qa-accent,#4aa3ff);color:#fff;font-weight:700;font-size:.74rem;cursor:pointer;margin:10px 6px 0 0}.qa-btn.is-ghost{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25)}.qa-btn.is-done{background:#34c759}
.qa-rank{width:40px;height:40px;border-radius:10px;display:grid;place-items:center;font-weight:900;font-size:1.05rem;flex-shrink:0;box-shadow:inset 0 0 0 2px rgba(255,255,255,.35)}
.qa-rank-S{background:linear-gradient(135deg,#f59e0b,#ef4444)}.qa-rank-A{background:linear-gradient(135deg,#ef4444,#a855f7)}.qa-rank-B{background:linear-gradient(135deg,#3b82f6,#8b5cf6)}.qa-rank-C{background:linear-gradient(135deg,#10b981,#3b82f6)}.qa-rank-D,.qa-rank-E,.qa-rank-X{background:linear-gradient(135deg,#64748b,#334155)}
/* social */
.qs-stories{display:flex;gap:8px;padding:4px 10px 8px;overflow-x:auto;flex-shrink:0}.qs-story{text-align:center;font-size:.54rem;width:46px;flex-shrink:0}.qs-story .qt-li-ava{width:42px;height:42px;margin:0 auto 2px;box-shadow:0 0 0 2px #e1306c}
.qs-post{margin:6px 8px 10px;border-radius:16px;overflow:hidden;background:rgba(15,15,25,.5);border:1px solid rgba(255,255,255,.14)}
.qs-head{display:flex;align-items:center;gap:7px;padding:7px 9px}.qs-head .qt-li-ava{width:26px;height:26px}.qs-head b{font-size:.74rem}.qs-head small{margin-left:auto;font-size:.58rem;opacity:.7}
.qs-media{aspect-ratio:1/1;background-size:cover;background-position:center;display:flex;align-items:center;justify-content:center;padding:18px;text-align:center;font-size:.95rem;font-weight:700;line-height:1.3;text-shadow:0 2px 8px rgba(0,0,0,.6)}.qs-media.is-text{aspect-ratio:4/3}
.qs-acts{display:flex;gap:14px;padding:6px 10px 0;font-size:1rem}.qs-acts span{cursor:pointer;user-select:none}.qs-acts .is-on{color:#ff3b6b;animation:qs-pop .3s}@keyframes qs-pop{50%{transform:scale(1.4)}}
.qs-likes{padding:2px 10px;font-size:.66rem;font-weight:700}.qs-cap{padding:0 10px 4px;font-size:.72rem;line-height:1.35}.qs-cap b{margin-right:4px}
.qs-comments{display:none;padding:0 10px 8px;font-size:.66rem;opacity:.9}.qs-comments.is-on{display:block}.qs-comments div{margin:2px 0}.qs-more{padding:0 10px 8px;font-size:.62rem;opacity:.65;cursor:pointer}
.qs-heart{position:absolute;inset:0;display:grid;place-items:center;font-size:4rem;pointer-events:none;opacity:0}.qs-heart.is-on{animation:qs-big .7s ease-out}@keyframes qs-big{30%{opacity:1;transform:scale(1.15)}100%{opacity:0;transform:scale(1)}}
.qs-compose{display:flex;gap:6px;margin:4px 8px;padding:6px;border-radius:14px;background:rgba(15,15,25,.45);border:1px solid rgba(255,255,255,.14)}.qs-compose input,.qa-search input,.qn-edit{flex:1;min-width:0;background:transparent;border:none;outline:none;color:#fff;font:inherit;font-size:.74rem}
/* browser */
.qa-search{display:flex;align-items:center;gap:6px;margin:6px 8px;padding:7px 12px;border-radius:99px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.25)}
.qb-result{padding:8px 10px;margin:6px 8px;border-radius:12px;background:rgba(255,255,255,.92);color:#1a1a2e;text-shadow:none;cursor:pointer}.qb-result small{color:#188038;font-size:.58rem;display:block}.qb-result b{color:#1a0dab;font-size:.78rem;display:block;margin:1px 0}.qb-result div{font-size:.68rem;color:#4d5156}
.qb-chiprow{display:flex;flex-wrap:wrap;gap:5px;padding:0 8px}.qb-chiprow span{font-size:.62rem;padding:3px 8px;border-radius:99px;background:rgba(255,255,255,.14);cursor:pointer}
/* notes */
.qn-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;padding:4px 8px}.qn-card{min-height:84px;padding:8px;border-radius:12px;background:#fde68a;color:#3b2f00;text-shadow:none;font-size:.66rem;cursor:pointer;box-shadow:0 3px 8px rgba(0,0,0,.35);overflow:hidden}.qn-card b{display:block;font-size:.72rem;margin-bottom:3px}.qn-card:nth-child(3n+2){background:#bfdbfe;color:#0c2a55}.qn-card:nth-child(3n){background:#fbcfe8;color:#4a0d2e}
.qn-edit{display:block;width:100%;min-height:300px;padding:12px;font-size:.8rem;line-height:1.5;white-space:pre-wrap;background:rgba(253,230,138,.95);color:#3b2f00;text-shadow:none;border-radius:12px}
/* gallery */
.qg-day{font-size:.62rem;font-weight:600;opacity:.75;padding:8px 8px 3px}.qg-cell{position:relative}.qg-tag{position:absolute;right:3px;bottom:2px;font-size:.6rem;filter:drop-shadow(0 0 2px #000)}.qg-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;padding:2px}.qg-cell{aspect-ratio:1/1;background-size:cover;background-position:center;cursor:pointer;display:grid;place-items:center;font-size:.6rem;text-align:center;padding:4px;background-color:rgba(255,255,255,.08)}
.qc{display:flex;flex-direction:column;height:100%;background:#000}.qc-view{flex:1;min-height:260px;margin:6px;border-radius:10px;background-size:cover;background-position:center;cursor:pointer;position:relative}.qc-empty{display:grid;place-items:center;text-align:center;font-size:.75rem;opacity:.8;background:repeating-linear-gradient(0deg,transparent 0 33%,rgba(255,255,255,.12) 33% calc(33% + 1px)),repeating-linear-gradient(90deg,transparent 0 33%,rgba(255,255,255,.12) 33% calc(33% + 1px)),#111;cursor:default}.qc-hint{margin:0 10px 6px;padding:6px 10px;border-radius:99px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;font-size:.7rem}.qc-bar{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:10px 18px 16px}.qc-thumb{width:40px;height:40px;border-radius:8px;background-size:cover;background-position:center;background-color:rgba(255,255,255,.1);cursor:pointer}.qc-count{justify-self:end;font-size:.65rem;opacity:.7}.qc-shutter{width:62px;height:62px;border-radius:50%;border:4px solid #fff;background:#fff;box-shadow:inset 0 0 0 3px #000;cursor:pointer;padding:0}.qc-shutter:active{transform:scale(.93)}.qc-shutter.is-busy{background:#888;animation:qcpulse 1s infinite}.qc-shutter.is-off{opacity:.4}@keyframes qcpulse{50%{opacity:.5}}.qc-flash{position:absolute;inset:0;background:#fff;z-index:8;pointer-events:none;animation:qcflash .5s forwards}@keyframes qcflash{to{opacity:0}}
.qg-viewer{position:absolute;inset:0;z-index:7;background:rgba(0,0,0,.92);display:none;align-items:center;justify-content:center;flex-direction:column;gap:8px;cursor:pointer}.qg-viewer.is-on{display:flex}.qg-nav{position:absolute;top:45%;background:rgba(255,255,255,.14);color:#fff;border:0;border-radius:50%;width:32px;height:32px;font-size:20px;line-height:30px;cursor:pointer;padding:0}.qg-prev{left:8px}.qg-next{right:8px}.qg-nav:hover{background:rgba(255,255,255,.28)}.qg-count{color:#bbb;font-size:.62rem}.qg-viewer img{max-width:100%;max-height:80%}.qg-viewer div{font-size:.72rem;opacity:.85;padding:0 14px;text-align:center}
/* work portal */
.qw-dash{display:none}.qt-work.is-in .qw-dash{display:block}.qw-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:6px 0}.qw-kpi{padding:6px;border-radius:10px;background:rgba(139,92,246,.25);text-align:center;font-size:.58rem}.qw-kpi b{display:block;font-size:.95rem}
.qw-row{display:flex;gap:6px;align-items:center;padding:7px 8px;margin:4px 0;border-radius:8px;background:rgba(255,255,255,.1);font-size:.7rem;cursor:pointer}.qw-row i{font-style:normal;font-size:.55rem;padding:1px 5px;border-radius:4px;background:#ef4444;margin-left:auto}.qw-row i.is-low{background:#64748b}
.qw-open{display:none;padding:6px 8px 8px;font-size:.68rem;opacity:.9;white-space:pre-wrap}.qw-open.is-on{display:block}
/* phone app */
.qp-row{display:flex;align-items:center;gap:8px;padding:7px 8px;border-bottom:1px solid rgba(255,255,255,.08);font-size:.74rem}.qp-row .qt-li-ava{width:30px;height:30px}.qp-row small{display:block;font-size:.6rem;opacity:.7}.qp-row .is-miss{color:#ff6b6b}.qp-call{margin-left:auto;cursor:pointer;font-size:1rem}
.qp-pad{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:10px 30px}.qp-key{aspect-ratio:1/1;border-radius:99px;background:rgba(255,255,255,.14);display:grid;place-items:center;font-size:1.1rem;cursor:pointer}.qp-num{text-align:center;font-size:1.3rem;min-height:30px;letter-spacing:.1em}
.qt-toast{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);z-index:13;padding:6px 12px;border-radius:99px;background:rgba(20,20,30,.9);font-size:.68rem;opacity:0;transition:opacity .25s;pointer-events:none;white-space:nowrap}.qt-toast.is-on{opacity:1}

.qz{padding:6px 10px 18px;display:flex;flex-direction:column;gap:10px;font-size:12.5px}
.qz-me{display:flex;gap:10px;align-items:center;padding:10px;border-radius:12px;background:rgba(255,255,255,.07)}.qz-me b{display:block;font-size:14px}.qz-me small{opacity:.6}
.qz-h{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;opacity:.55;margin:0 4px 4px}
.qz-group{border-radius:12px;overflow:hidden;background:rgba(255,255,255,.07)}
.qz-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;border-bottom:1px solid rgba(255,255,255,.07);cursor:default}
.qz-row:last-child{border-bottom:none}.qz-col{flex-direction:column;align-items:stretch}
.qz-lab{display:flex;flex-direction:column;gap:1px;min-width:0}.qz-lab small{opacity:.55;font-size:10.5px}
.qz-in{background:rgba(0,0,0,.25);color:inherit;border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:4px 6px;font:inherit;max-width:150px}.qz-col .qz-in{max-width:none}.qz-num{width:56px}
.qz-tg{display:none}.qz-sw{flex:0 0 auto;width:38px;height:22px;border-radius:99px;background:rgba(255,255,255,.2);position:relative;transition:.2s;cursor:pointer}
.qz-sw:after{content:'';position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:.2s;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.qz-tg:checked+.qz-sw{background:#34c759}.qz-tg:checked+.qz-sw:after{left:18px}
.qz-btn{cursor:pointer}.qz-btn:active{background:rgba(255,255,255,.08)}.qz-btn.is-danger .qz-lab{color:#ff453a}.qz-chev{opacity:.4;font-size:16px}.qz-val{opacity:.6}
.qz-note{font-size:10.5px;opacity:.5;margin:4px 6px 0}

.qy-pad{padding:8px 10px 18px;display:flex;flex-direction:column;gap:8px;font-size:12.5px}
.qy-h{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;opacity:.55;margin:6px 2px 0}
.qy-in{width:100%;box-sizing:border-box;background:rgba(0,0,0,.28);color:inherit;border:1px solid rgba(255,255,255,.15);border-radius:10px;padding:7px 9px;font:inherit;resize:vertical}
.qy-row{display:flex;gap:6px}.qy-row .qy-in{flex:1;min-width:0}
.qy-go{border:0;border-radius:12px;padding:9px;font:inherit;font-weight:700;color:#fff;background:linear-gradient(135deg,#f59e0b,#b45309);cursor:pointer}
.qy-note{font-size:10.5px;opacity:.55}
.qy-chips{display:flex;flex-wrap:wrap;gap:5px}.qy-chips span{padding:4px 9px;border-radius:99px;background:rgba(255,255,255,.09);cursor:pointer}
.qy-kv{display:flex;justify-content:space-between;padding:7px 10px;border-radius:10px;background:rgba(255,255,255,.06)}.qy-kv[data-act]{cursor:pointer}
.qy-card{border-radius:12px;background:rgba(255,255,255,.07);padding:8px 10px;display:flex;flex-direction:column;gap:6px}.qy-card.is-off{opacity:.55}
.qy-top{display:flex;flex-direction:column;gap:1px}.qy-top small{opacity:.6}.qy-st{color:#fbbf24;opacity:.9!important}
.qy-btns{display:flex;gap:6px;flex-wrap:wrap}.qy-btns span{font-size:11px;padding:3px 8px;border-radius:99px;background:rgba(255,255,255,.1);cursor:pointer}
.qt-nc{position:absolute;inset:0;z-index:60;background:rgba(10,10,18,.82);backdrop-filter:blur(14px);transform:translateY(-100%);transition:transform .3s ease;display:flex;flex-direction:column;padding:34px 10px 10px;border-radius:inherit}.qt-nc.is-on{transform:none}
.qt-nc-head{display:flex;justify-content:space-between;align-items:center;padding:4px 6px 8px;color:#fff}.qt-nc-head span{cursor:pointer;opacity:.7}.qt-nc-list{overflow:auto;display:flex;flex-direction:column;gap:6px}
.qt-status-bar[data-act="nc"]{cursor:pointer}.is-interactive .qt-notch{pointer-events:none}
.qt-msgmenu{position:absolute;left:10%;right:10%;bottom:70px;z-index:70;display:flex;flex-direction:column;gap:4px;padding:10px;border-radius:16px;background:rgba(28,28,36,.95)}
.qt-msgmenu button{border:0;border-radius:10px;padding:8px;background:rgba(255,255,255,.1);color:#fff;text-align:left;cursor:pointer;font:inherit;font-size:13px}.qt-msgmenu button:hover{background:rgba(255,255,255,.18)}
.qt-msgmenu textarea{width:100%;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.3);color:#fff;font:inherit;font-size:13px;padding:6px}
.qy-day{display:flex;gap:8px;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,.07)}.qy-day.is-empty{opacity:.45}.qy-day.is-today{background:rgba(251,191,36,.12);border-radius:10px}
.qy-dlab{width:92px;flex:0 0 auto;display:flex;flex-direction:column;font-size:12px}.qy-dlab small{opacity:.6;font-size:10px}.qy-ditems{display:flex;flex-wrap:wrap;gap:4px;align-items:flex-start}
.qy-di{font-size:11px;padding:2px 7px;border-radius:99px;background:rgba(255,255,255,.1)}.qy-di--soon{background:rgba(59,130,246,.3)}.qy-di--fired{background:rgba(234,88,12,.3)}.qy-di--clue{background:rgba(168,85,247,.25)}
`;
/* readability (v4.23.5): text size and bubble frost follow the Phone look settings (--phx-fs, --phx-frost) */
const LOOK = `
.qt-bubble{font-size:calc(.88rem * var(--phx-fs,1.15));backdrop-filter:blur(var(--phx-blur,16px)) saturate(140%);-webkit-backdrop-filter:blur(var(--phx-blur,16px)) saturate(140%);text-shadow:0 1px 1px rgba(0,0,0,.55)}
.qt-row--left .qt-bubble{background-color:var(--bubble-left-frost,rgba(14,16,28,var(--phx-frost,.55)));text-shadow:var(--bubble-left-shadow,0 1px 1px rgba(0,0,0,.55))}
.qt-row--right .qt-bubble{background-color:var(--bubble-right-frost,rgba(14,16,28,var(--phx-frost,.55)));text-shadow:var(--bubble-right-shadow,0 1px 1px rgba(0,0,0,.55))}
.qt-row--left .qt-bubble:not(.qt-bubble--meme):not(.qt-bubble--social):not(.qt-bubble--typing) .qt-author{color:inherit;opacity:.75}
.qt-row .qt-bubble--mech,.qt-row .qt-bubble--meme,.qt-row .qt-bubble--social,.qt-photo-missing .qt-social-card{color:var(--tx);text-shadow:0 1px 1px rgba(0,0,0,.55)}
.qt-author{font-size:calc(.66rem * var(--phx-fs,1.15))}
.qt-row-meta,.qt-time{font-size:calc(.6rem * var(--phx-fs,1.15))}
.qt-header-main{font-size:calc(.8rem * var(--phx-fs,1.15))}
.qt-li-name{font-size:calc(.8rem * var(--phx-fs,1.15))}.qt-li-prev{font-size:calc(.68rem * var(--phx-fs,1.15))}
.qt-header-avatar-main{width:32px;height:32px}
.qt-header-avatar-circle{width:30px;height:30px}
.qt-header-participants{gap:6px;margin-top:5px}
.qt-input-real{font-size:calc(.8rem * var(--phx-fs,1.15))}
.qt-mini{font-size:calc(.8rem * var(--phx-fs,1.15));line-height:1.35;background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,.05)),rgba(14,16,28,var(--phx-frost,.55));backdrop-filter:blur(var(--phx-blur,16px)) saturate(140%);-webkit-backdrop-filter:blur(var(--phx-blur,16px)) saturate(140%);text-shadow:0 1px 1px rgba(0,0,0,.55);color:#fff}
.qt-mini--me{background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.08)),rgba(20,22,40,var(--phx-frost,.55))}
.qt-mini small{font-size:calc(.6rem * var(--phx-fs,1.15))}
.qt-mrow{display:flex;align-items:flex-end;gap:6px}.qt-mrow .qt-mini{margin:4px 0}.qt-mrow .qt-avatar-bubble{width:26px;height:26px;margin-bottom:4px}
.qt-appbar{font-size:calc(.85rem * var(--phx-fs,1.15))}.qt-appbar .qt-header-avatar-main{width:30px;height:30px}.qt-appbar-avas{display:flex;gap:3px}.qt-appbar-avas .qt-header-avatar-circle{width:24px;height:24px}
.qt-hint{font-size:calc(.62rem * var(--phx-fs,1.15))}
`;
export const PHONE_CSS_FN = () => CSS + LOOK + APPS_CSS;
