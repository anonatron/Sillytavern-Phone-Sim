// Base-app renderers: News, Social, Forum, Jobs, and Browser.
// Depends only on phone-interactions and shared pure helpers in phone-apps-comms.

import {
    FORUM_FEED_CAP, JOB_STATUSES,
    hasOwn, isPlain, isBadKey, safeCopy, slugId, stableItemId, scopedKey, sortFeedChronological,
} from './phone-interactions.js';
import {
    esc, safeJsonAttr, safeCol, safeImgSrc, safeDisplayUrl, finiteNum, scalarStr, anonAvaHtml,
    formatCurrency, pageSizeOf, pageAttr, renderLoadMore, isScopedOn,
    isHiddenPerson, isSecretNetwork, isVisibleNetMembership, isValidFeedRaw, isHiddenItem,
    stampOf, shareAttrs, visiblePhotosFor, photoOptionsHtml, renderShareCard,
    renderBurnerPicker, activeBurnerFor, hasVisibleShareArcs,
} from './phone-apps-comms.js';

const uniq = arr => [...new Set(arr)];
const isSnoopActive = (ctx, env) => !!(
    (env && isPlain(env.snoop) && env.snoop.active === true)
    || (ctx && isPlain(ctx.snoop) && ctx.snoop.active === true)
);
const isAnonRow = o => !!(o && (o.anon === true || o.burner === true));
const cssBgUrl = u => {
    const s = safeImgSrc(u);
    if (!s || /[\u0000-\u001f\u007f\\]/.test(s)) return '';
    return s.replace(/['"()]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
};

/* ------------------------------------------------------------------ News */

export function renderNewsApp(env) {
    const { app, th, ctx, story, owner, items, fresh, wrap, detailScreen, search, hint, T, asObj, imgStyle, dateLabel, isNeverFor, getCharPublic } = env;
    const A = app.id;
    const pageSize = pageSizeOf(ctx, story);
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const saves = (inter && isPlain(inter.saves)) ? inter.saves : {};
    const canMut = !!(ctx.interactive && !isSnoopActive(ctx, env));
    const hasArcs = hasVisibleShareArcs(ctx, env.hasSpoiler);
    const arts = (Array.isArray(items) ? items : []).map((it, i) => {
        if (!isValidFeedRaw(it)) return null;
        if (isPlain(it) && isHiddenItem(it, { checkLocked: true, checkDeleted: true })) return null;
        const rawId = isPlain(it) ? stableItemId('news', it) : '';
        const o = asObj(it, ['title', 'body']);
        const id = rawId || stableItemId('news', o);
        const img = (o.img && !isNeverFor(o.img, owner.id)) ? o.img : '';
        return {
            ...safeCopy(o),
            _idx: i, _id: id, img,
            _title: String(o.title || o.text || ''),
            _source: String(o.source || app.label),
            _area: String(o.area || ''),
            _tag: String(o.tag || ''),
            _stamp: stampOf(o, story.clock),
            _saved: isScopedOn(saves, 'news', id),
            _new: i < fresh,
        };
    }).filter(Boolean);
    const tags = uniq(arts.map(a => a._tag).filter(Boolean)).slice(0, 8);
    const areas = uniq(arts.map(a => a._area).filter(Boolean)).slice(0, 12);
    const outlets = uniq(arts.map(a => a._source).filter(Boolean)).slice(0, 12);
    const savedArts = arts.filter(a => a._saved);
    const top = arts[0];
    const metaLine = a => [a._source, a._area ? `📍 ${a._area}` : '', a._stamp].filter(Boolean).join(' · ');
    const itemAttrs = (a, pos) => `data-fitem data-tag="${esc(a._tag)}" data-area="${esc(a._area)}" data-outlet="${esc(a._source)}" data-saved="${a._saved ? 1 : 0}"${pageAttr(pos, pageSize)} data-go="${esc(A)}-${a._idx}"`;
    const rowHtml = (a, pos) => `<div class="qa-item" ${itemAttrs(a, pos)}><div class="qa-thumb" style="${imgStyle(a.img, a._title || a._idx)}">${a.img ? '' : esc(app.icon || '📰')}</div><div class="qa-main"><div class="qa-title">${a._new ? '<span class="qa-chip is-new">new</span>' : ''}${esc(a._title)}</div><div class="qa-sub">${esc(metaLine(a))}</div>${a.body ? `<div class="qa-snip">${esc(a.body)}</div>` : ''}</div></div>`;

    const filterRow = (areas.length || outlets.length > 1)
        ? `<div class="qn-facets">${areas.length ? `<select class="qx-in qx-in-sm" data-facet="area" aria-label="Filter by area"><option value="">All areas</option>${areas.map(ar => `<option value="${esc(ar)}">${esc(ar)}</option>`).join('')}</select>` : ''}${outlets.length > 1 ? `<select class="qx-in qx-in-sm" data-facet="outlet" aria-label="Filter by outlet"><option value="">All outlets</option>${outlets.map(ou => `<option value="${esc(ou)}">${esc(ou)}</option>`).join('')}</select>` : ''}</div>`
        : '';

    const body = `<div class="qa">
      <div class="qn-mast">${canMut ? `<button type="button" class="qn-refresh" data-act="refreshfeed" data-app="${esc(A)}" data-kind="${esc(app.type === 'news' ? 'news' : A)}" data-busy-kind="refreshfeed" title="Get the latest edition" aria-label="Refresh">↻</button>` : ''}<div class="qn-name">${esc(app.label)}</div><div class="qn-date">${esc(dateLabel(th.day))}</div></div>
      ${top && top._new ? `<div class="qn-ticker"><b>${esc(T('news', 'breaking', 'BREAKING'))}</b><span>${esc(top._title)}</span></div>` : ''}
      <div class="qa-tabs qx-tags"><span class="qa-tab is-on" data-tab="${esc(A)}-all">${esc(T('news', 'top', 'Top'))}</span><span class="qa-tab" data-tab="${esc(A)}-saved">Saved${savedArts.length ? ` · ${savedArts.length}` : ''}</span></div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-all" data-page-scope>
        ${arts.length > 1 ? search(`Search ${app.label}`) : ''}
        ${tags.length ? `<div class="qa-tabs qx-tags"><span class="qa-tab is-on" data-ftag="">All</span>${tags.map(t => `<span class="qa-tab" data-ftag="${esc(t)}">${esc(t)}</span>`).join('')}</div>` : ''}
        ${filterRow}
        ${top ? `<div class="qn-hero" style="${imgStyle(top.img, top._title)}" ${itemAttrs(top, 0)}>${top.img ? '' : `<span class="qn-hero-ic">${esc(app.icon || '📰')}</span>`}<div class="qn-hero-txt">${top._tag ? `<span class="qa-chip">${esc(top._tag)}</span>` : ''}${top._area ? `<span class="qa-chip">${esc(top._area)}</span>` : ''}<b>${esc(top._title)}</b><small>${esc(metaLine(top))}</small></div></div>` : ''}
        <div class="qa-list">${arts.length > 1 ? arts.slice(1).map((a, k) => rowHtml(a, k + 1)).join('') : (arts.length ? '' : hint(esc(T('news', 'empty', 'Nothing here yet.'))))}</div>
        ${renderLoadMore(arts.length, pageSize)}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-saved" data-page-scope>
        <div class="qa-list">${savedArts.length ? savedArts.map((a, k) => rowHtml(a, k)).join('') : hint('No saved articles yet.')}</div>
        ${renderLoadMore(savedArts.length, pageSize)}
      </div>
    </div>`;

    const extra = arts.map(a => {
        const sBase = { app: A, appLabel: app.label, kind: 'news', id: a._id, title: a._title, body: a.body || '', source: a._source, img: a.img };
        const coms = (Array.isArray(a.comments) ? a.comments : [])
            .filter(x => isValidFeedRaw(x) && !(isPlain(x) && isHiddenItem(x, { checkDeleted: true })))
            .map(x => asObj(x, ['by', 'text']))
            .filter(c => { if (isAnonRow(c) || !c.by) return true; const ch = getCharPublic(scalarStr(c.by)); return ch.virtual || ch.id === owner.id || !isHiddenPerson(ch); });
        const readMin = Math.max(1, Math.round(String(a.body || '').split(/\s+/).filter(Boolean).length / 200));
        return detailScreen(`${A}-${a._idx}`, app.label, `<div class="qa-detail">
          <div class="qa-banner" style="${imgStyle(a.img, a._title || a._idx)}">${a.img ? '' : esc(app.icon || '📰')}</div>${a.img && typeof env.missPic === 'function' ? env.missPic(a.img, owner && owner.id) : ''}
          ${a._tag ? `<span class="qa-chip">${esc(a._tag)}</span>` : ''}${a._area ? `<span class="qa-chip">📍 ${esc(a._area)}</span>` : ''}
          <h3>${esc(a._title)}</h3>
          <div class="qa-sub">${esc([metaLine(a), `${readMin} min read`].filter(Boolean).join(' · '))}</div>
          <div class="qa-body">${esc(a.body || 'Developing story. More details to follow as they come in.')}</div>
          <div class="qx-btnrow">
            ${canMut ? `<button type="button" class="qa-btn is-ghost${a._saved ? ' is-on' : ''}" data-act="news-save" data-app="${esc(A)}" data-id="${esc(a._id)}" aria-pressed="${a._saved ? 'true' : 'false'}">${a._saved ? '🔖 Saved' : '🔖 Save'}</button>` : ''}
            <button type="button" class="qa-btn is-ghost" ${shareAttrs(sBase)}>↗ ${esc(T('news', 'share', 'Share'))}</button>
            ${(ctx.interactive && hasArcs) ? `<button type="button" class="qa-btn is-ghost" ${shareAttrs({ ...sBase, target: 'clue' })}>📌 Pin as Clue</button>` : ''}
          </div>
          <div class="qn-comments">
            <div class="qx-sublbl">Reader comments${coms.length ? ` · ${coms.length}` : ''}</div>
            ${coms.map(c => `<div class="qn-com"><b>${esc(isAnonRow(c) ? (scalarStr(c.by).trim() || 'anon') : getCharPublic(scalarStr(c.by) || 'reader').handle)}</b>${stampOf(c, story.clock) ? ` <small>${esc(stampOf(c, story.clock))}</small>` : ''}<div>${esc(scalarStr(c.text))}</div></div>`).join('') || '<div class="qt-hint">No comments yet.</div>'}
            ${canMut ? `<div class="qx-row-inline qn-cform"><input class="qx-in" type="text" maxlength="800" data-news-cinput placeholder="Add a comment…"><button type="button" class="qx-mini-btn is-accent" data-act="news-comment" data-app="${esc(A)}" data-id="${esc(a._id)}">Post</button></div>
            <div class="qx-btnrow"><button type="button" class="qx-mini-btn" data-act="news-ai" data-op="aiComment" data-app="${esc(A)}" data-id="${esc(a._id)}" data-busy-kind="refreshfeed" data-busy-id="${esc(a._id)}">✨ AI comments</button><button type="button" class="qx-mini-btn" data-act="news-ai" data-op="aiFollowup" data-app="${esc(A)}" data-id="${esc(a._id)}" data-busy-kind="refreshfeed" data-busy-id="${esc(a._id)}">✨ AI follow-up</button></div>` : ''}
          </div>
        </div>`);
    }).join('');
    return wrap(body, extra);
}

/* ------------------------------------------------------------------ Social */

const STORY_BGS = Object.freeze(['#1e293b', '#7c2d12', '#4c1d95', '#065f46', '#831843', '#1e3a8a']);

export function renderSocialApp(env) {
    const {
        app, th, rnd, extraFeeds, ctx, story, owner, variant, accent, items,
        wrap, search, hint, T, asObj, imgStyle, photoUrl, callbackUrls, isNeverFor,
        ava, getCharPublic, applyEmoji, seeded, socialPeople, relLabel,
    } = env;
    const A = app.id;
    const pageSize = pageSizeOf(ctx, story);
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const likesMap = (inter && isPlain(inter.likes)) ? inter.likes : {};
    const followsMap = (inter && isPlain(inter.follows)) ? inter.follows : {};
    const savesMap = (inter && isPlain(inter.saves)) ? inter.saves : {};
    const mutedSet = new Set(Array.isArray(inter && inter.mutedAuthors) ? inter.mutedAuthors.map(x => slugId(String(x || ''))).filter(Boolean) : []);
    const pinnedSet = new Set(Array.isArray(inter && inter.pinnedPosts) ? inter.pinnedPosts.map(String) : []);
    const reportedSet = new Set((Array.isArray(inter && inter.reportedPosts) ? inter.reportedPosts : []).map(r => r && String(r.id || '')).filter(Boolean));
    const snoopActive = isSnoopActive(ctx, env);
    const snooping = ctx.snooping === true || snoopActive;
    const canMut = !!(ctx.interactive && !snoopActive);
    const showCbBadge = ctx.callbackBadge !== undefined
        ? ctx.callbackBadge !== false
        : (env.callbackBadge !== undefined ? env.callbackBadge !== false : !(story && story.callbackBadge === false));
    const hasSpoiler = typeof env.hasSpoiler === 'function' ? env.hasSpoiler : (() => false);

    const okRawPost = it => isValidFeedRaw(it) && !(isPlain(it) && isHiddenItem(it, { checkLocked: true, checkDeleted: true }));
    const hasPostStamp = it => isPlain(it) && (finiteNum(it.storyMin) != null || (finiteNum(it.day) != null && finiteNum(it.day) >= 1) || finiteNum(it.at) != null);
    const efRaw = ((extraFeeds && hasOwn(extraFeeds, A) && Array.isArray(extraFeeds[A])) ? extraFeeds[A] : []).filter(okRawPost);
    const tfRaw = ((th && th.feeds && hasOwn(th.feeds, A) && Array.isArray(th.feeds[A])) ? th.feeds[A] : []).filter(okRawPost);
    const hasPushed = !!(
        (extraFeeds && hasOwn(extraFeeds, A) && Array.isArray(extraFeeds[A]) && extraFeeds[A].length)
        || (th && th.feeds && hasOwn(th.feeds, A) && Array.isArray(th.feeds[A]) && th.feeds[A].length)
    );
    const tfStamped = tfRaw.filter(hasPostStamp);
    const tfUnstamped = tfRaw.filter(it => !hasPostStamp(it));
    const normPost = it => {
        if (!okRawPost(it)) return null;
        const rawId = isPlain(it) ? stableItemId('social', it) : '';
        const o = asObj(it, ['by', 'text']);
        const isAnon = isAnonRow(o);
        let by;
        if (isAnon) {
            by = scalarStr(o.by).trim() || scalarStr(o.who).trim() || 'anon';
        } else {
            by = slugId(scalarStr(o.by) || scalarStr(o.who) || owner.id) || owner.id;
            if (by !== owner.id) {
                const ac = getCharPublic(by);
                if (!ac.virtual && isHiddenPerson(ac)) return null;
            }
        }
        const id = rawId || stableItemId('social', o);
        const rawImg = typeof o.img === 'string' ? o.img.trim() : '';
        const img = (rawImg && !isBadKey(rawImg) && !isNeverFor(rawImg, owner.id)) ? rawImg : '';
        const isCb = o.callback === true && !!img;
        const rawTb = (isCb && typeof o.throwback === 'string') ? o.throwback.trim() : '';
        const throwback = (rawTb && !hasSpoiler(rawTb)) ? rawTb.slice(0, 48).trim() : '';
        const text = scalarStr(o.text);
        return { ...safeCopy(o), by, _anon: isAnon, _id: id, img, text, callback: isCb, throwback };
    };
    const resolveCbSrc = (img, ownerArg) => {
        if (!img) return '';
        if (typeof callbackUrls === 'function') {
            const list = callbackUrls(img, ownerArg);
            if (!Array.isArray(list)) return '';
            for (const u of list) {
                const su = safeImgSrc(u);
                if (su) return su;
            }
            return '';
        }
        return typeof photoUrl === 'function' ? safeImgSrc(photoUrl(img, ownerArg)) : '';
    };
    const cbMediaStyle = (p, ownerArg, cbSrc) => {
        if (!cbSrc) return imgStyle('', p._id, '');
        const base = imgStyle(p.img, p._id, ownerArg);
        const cu = cssBgUrl(cbSrc);
        if (cu && !base.includes(esc(cu))) return `background-image:url('${esc(cu)}'),linear-gradient(135deg,#334,#556)`;
        return base;
    };
    const orderedRaw = hasPushed
        ? [...sortFeedChronological([...efRaw, ...tfStamped]), ...tfUnstamped]
        : (Array.isArray(items) ? items : []).slice().reverse();
    const chrono = orderedRaw.map(normPost).filter(Boolean).slice(-60);
    const newest = chrono.slice().reverse();
    const isMutedPost = p => {
        if (p._anon) {
            const k = slugId(p.by);
            return !!(k && mutedSet.has(k));
        }
        return p.by !== owner.id && mutedSet.has(p.by);
    };
    const visiblePosts = newest
        .filter(p => !reportedSet.has(p._id) && !isMutedPost(p))
        .sort((a, b) => (pinnedSet.has(a._id) === pinnedSet.has(b._id) ? 0 : (pinnedSet.has(a._id) ? -1 : 1)));
    const savedPosts = newest.filter(p => !reportedSet.has(p._id) && isScopedOn(savesMap, 'social', p._id));

    const netList = (Array.isArray(story && story.networks) ? story.networks : []).filter(n => isPlain(n) && n.id);
    const secretNets = new Set(netList.filter(isSecretNetwork).map(n => n.id));
    const netNames = new Map(netList.filter(n => !secretNets.has(n.id)).map(n => [n.id, String(n.name || n.id)]));

    const people = socialPeople(owner);
    const pIdx = new Map(people.map((c, i) => [c.id, i]));
    const profGo = id => id === owner.id ? `${A}-me` : (pIdx.has(id) ? `${A}-u-${pIdx.get(id)}` : '');
    const likesOf = p => { const n = finiteNum(p.likes); return n != null ? Math.max(0, Math.floor(n)) : 12 + Math.floor(seeded('likes:' + p._id)() * 4000); };
    const likesTerm = T('social', 'likes', 'likes');
    const comsTerm = T('social', 'comments', 'comments');
    const followTerm = T('social', 'follow', 'Follow');

    const postHtml = (p, pos, paged = true) => {
        const isAnon = p._anon === true;
        const ownerArg = isAnon ? '' : p.by;
        const c = isAnon ? null : getCharPublic(p.by);
        const handle = isAnon ? (p.by || 'anon') : c.handle;
        const headAva = isAnon ? anonAvaHtml(handle, 'qt-li-ava') : ava(c, 'qt-li-ava');
        const pText = scalarStr(p.text);
        const baseLikes = likesOf(p);
        const liked = isScopedOn(likesMap, 'social', p._id);
        const saved = isScopedOn(savesMap, 'social', p._id);
        const pinned = pinnedSet.has(p._id);
        const shownLikes = baseLikes + (liked ? 1 : 0);
        const coms = (Array.isArray(p.comments) ? p.comments : [])
            .filter(x => isValidFeedRaw(x) && !(isPlain(x) && isHiddenItem(x, { checkDeleted: true })))
            .map(x => asObj(x, ['by', 'text']))
            .filter(x => { if (isAnonRow(x) || !x.by) return true; const cc = getCharPublic(scalarStr(x.by)); return cc.virtual || cc.id === owner.id || !isHiddenPerson(cc); });
        const go = (isAnon || !c || c.virtual) ? '' : profGo(c.id);
        const isOwn = !isAnon && p.by === owner.id;
        const isCbRaw = p.callback === true && !!p.img;
        const cbSrc = isCbRaw ? resolveCbSrc(p.img, ownerArg) : '';
        const isCb = isCbRaw && !!cbSrc;
        const regSrc = (!isCbRaw && p.img && typeof photoUrl === 'function') ? safeImgSrc(photoUrl(p.img, ownerArg)) : '';
        const shareImg = isCbRaw ? (cbSrc ? p.img : '') : ((p.img && (typeof photoUrl !== 'function' || regSrc)) ? p.img : '');
        const hasMediaImg = isCbRaw ? !!cbSrc : !!p.img;
        const mediaStyle = isCbRaw ? cbMediaStyle(p, ownerArg, cbSrc) : imgStyle(p.img, p._id, ownerArg);
        const sAttr = shareAttrs({ app: A, appLabel: app.label, kind: 'social', id: p._id, title: `${handle}: ${(pText || 'Post').slice(0, 80)}`, body: pText, source: app.label, img: shareImg });
        const sharedHtml = (p.shared && isPlain(p.shared))
            ? renderShareCard(p.shared, { photoUrl, isNeverFor, viewer: owner.id, ownerId: ownerArg, interactive: !!ctx.interactive })
            : '';
        const menuBtn = canMut
            ? `<button type="button" class="qs-dots qx-icbtn" data-act="social-menu" data-app="${esc(A)}" data-id="${esc(p._id)}" data-by="${esc(p.by)}" data-own="${isOwn ? 1 : 0}" data-pinned="${pinned ? 1 : 0}" data-muted="${isMutedPost(p) ? 1 : 0}" aria-label="Post options">···</button>`
            : '';
        const cbChip = (isCb && showCbBadge) ? `<span class="qt-cb-chip qs-cb-chip">↩ Throwback${p.throwback ? ` · ${esc(p.throwback)}` : ''}</span>` : '';
        const cbCap = showCbBadge ? [pText, p.throwback || ''].filter(Boolean).join(' · ') : pText;
        const cbViewLbl = showCbBadge ? 'View throwback photo' : 'View photo';
        const cbView = cbSrc ? `<button type="button" class="qs-cb-view" data-act="view" data-callback="1" data-src="${esc(cbSrc)}" data-photo-id="${esc(p.img)}" data-photo-img="${esc(p.img)}" data-cap="${esc(cbCap)}" data-raw-cap="${esc(pText)}" title="${cbViewLbl}" aria-label="${cbViewLbl}">⤢</button>` : '';
        const missChip = (!isCbRaw && p.img && typeof env.missPic === 'function') ? env.missPic(p.img, ownerArg) : '';
        const mediaDiv = missChip + `<div class="qs-media${hasMediaImg ? '' : ' is-text'}" style="position:relative;${mediaStyle}"${canMut ? ' data-act="dbl"' : ''}>${cbChip}${hasMediaImg ? '' : `<span>${esc(applyEmoji(pText, rnd))}</span>`}<div class="qs-heart">❤️</div></div>`;
        const mediaHtml = cbView ? `<div class="qs-media-wrap" style="position:relative">${mediaDiv}${cbView}</div>` : mediaDiv;
        return `<div class="qs-post${isCb ? ' is-callback' : ''}" data-post-id="${esc(p._id)}" data-fitem${paged ? pageAttr(pos, pageSize) : ''}>
          ${pinned ? '<div class="qs-pin">📌 Pinned</div>' : ''}
          <div class="qs-head"${go ? ` data-go="${esc(go)}"` : ''}>${headAva}<div class="qs-who"><b>${esc(handle)}</b><small>${esc(stampOf(p, story.clock))}</small></div>${menuBtn}</div>
          ${mediaHtml}
          ${sharedHtml ? `<div class="qs-shared">${sharedHtml}</div>` : ''}
          <div class="qs-acts">${canMut ? `<span class="${liked ? 'is-on' : ''}" data-act="like" data-app="${esc(A)}" data-id="${esc(p._id)}" data-n="${baseLikes}" role="button" aria-label="Like" aria-pressed="${liked ? 'true' : 'false'}">${liked ? '♥' : '♡'}</span>` : `<span class="${liked ? 'is-on' : ''}" aria-hidden="true">${liked ? '♥' : '♡'}</span>`}${(coms.length || canMut) ? '<span data-act="comments" role="button" aria-label="Comments">💬</span>' : ''}<span ${sAttr} role="button" aria-label="Share">↗</span>${canMut ? `<span class="qs-save${saved ? ' is-on' : ''}" data-act="social-save" data-app="${esc(A)}" data-id="${esc(p._id)}" role="button" aria-label="Save" aria-pressed="${saved ? 'true' : 'false'}">🔖</span>` : ''}</div>
          <div class="qs-likes" data-likes data-likes-label="${esc(likesTerm)}">${shownLikes.toLocaleString()} ${esc(likesTerm)}</div>
          ${hasMediaImg ? `<div class="qs-cap"><b>${esc(handle)}</b> ${esc(applyEmoji(pText, rnd))}</div>` : ''}
          ${coms.length ? `<div class="qs-more" data-act="comments">View all ${coms.length} ${esc(comsTerm)}</div>` : ''}
          ${(coms.length || canMut) ? `<div class="qs-comments">
            ${coms.map(x => `<div><b>${esc(isAnonRow(x) ? (scalarStr(x.by).trim() || 'anon') : getCharPublic(scalarStr(x.by)).handle)}</b> ${esc(applyEmoji(scalarStr(x.text), rnd))}</div>`).join('')}
            ${canMut ? `<div class="qx-row-inline qs-cform"><input class="qx-in" type="text" maxlength="800" data-soc-cinput placeholder="Add a comment…"><button type="button" class="qx-mini-btn is-accent" data-act="social-comment" data-app="${esc(A)}" data-id="${esc(p._id)}">Post</button><button type="button" class="qx-mini-btn" data-act="social-ai-reply" data-app="${esc(A)}" data-id="${esc(p._id)}" data-busy-kind="social" data-busy-id="${esc(p._id)}" title="Generate AI replies">✨ AI</button></div>` : ''}
          </div>` : ''}
        </div>`;
    };

    const tile = p => {
        const ownerArg = p._anon ? '' : p.by;
        const pText = scalarStr(p.text);
        const isCbRaw = p.callback === true && !!p.img;
        const u = isCbRaw ? resolveCbSrc(p.img, ownerArg) : (p.img ? safeImgSrc(photoUrl(p.img, ownerArg)) : '');
        const hasImg = isCbRaw ? !!u : !!p.img;
        const st = isCbRaw ? cbMediaStyle(p, ownerArg, u) : imgStyle(p.img, p._id, ownerArg);
        const cbAttr = (isCbRaw && u) ? ' data-callback="1"' : '';
        return `<div class="qs-tile${hasImg ? '' : ' is-text'}" style="${st}" ${u ? `data-act="view"${cbAttr} data-src="${esc(u)}" data-photo-id="${esc(p.img)}" data-cap="${esc(pText)}"` : ''}>${hasImg ? '' : `<span>${esc(pText.slice(0, 60))}</span>`}</div>`;
    };

    const profile = (c, id) => {
        const mine = newest.filter(p => !p._anon && p.by === c.id && !reportedSet.has(p._id));
        // Consistent follower/following counts across self and other views (seeded solely by character ID).
        const r = seeded(c.id + 'fol');
        const baseFol = 80 + Math.floor(r() * 900);
        const followingCnt = 20 + Math.floor(r() * 700);
        const isFollowing = c.id !== owner.id && isScopedOn(followsMap, 'social', c.id);
        const shownFol = baseFol + (isFollowing ? 1 : 0);
        const isMuted = c.id !== owner.id && mutedSet.has(c.id);
        const rel = c.id === owner.id ? '' : (relLabel(c.id) || (isPlain(c.networks) && isPlain(owner.networks) ? Object.keys(c.networks).filter(n => !secretNets.has(n) && hasOwn(c.networks, n) && isVisibleNetMembership(c.networks[n]) && hasOwn(owner.networks, n) && isVisibleNetMembership(owner.networks[n])).map(n => netNames.get(n) || n).join(', ') : ''));
        // Never expose private c.bio when snooping (or for any non-owner profile).
        const bio = (c.id === owner.id && !snooping) ? (c.publicBio || c.bio || '') : (c.publicBio || '');
        return `<div class="qt-screen qx qx-social" data-screen="${esc(id)}" data-app="${esc(A)}"${variant ? ` data-variant="${esc(variant)}"` : ''} style="${accent}"><div class="qt-appbar glass"><span data-go="back">‹</span><b>${esc(c.handle)}</b></div><div class="qt-pane" style="padding:0"><div class="qa">
          <div class="qs-prof"><div class="qs-prof-top">${ava(c, 'qs-prof-ava')}<div class="qs-stats"><div><b>${mine.length}</b><small>${esc(T('social', 'posts', 'posts'))}</small></div><div><b data-fol-count data-base="${baseFol}">${shownFol.toLocaleString()}</b><small>${esc(T('social', 'followers', 'followers'))}</small></div><div><b>${followingCnt.toLocaleString()}</b><small>${esc(T('social', 'following', 'following'))}</small></div></div></div>
          <div class="qs-prof-name">${esc(c.name)}</div>${rel ? `<div class="qs-prof-rel">${esc(rel)}</div>` : ''}${bio ? `<div class="qs-prof-bio">${esc(bio)}</div>` : ''}
          ${c.id !== owner.id && canMut ? `<div class="qs-prof-btns"><button type="button" class="qs-btn${isFollowing ? '' : ' is-on'}" data-act="follow" data-app="${esc(A)}" data-cid="${esc(c.id)}" data-following="${isFollowing ? 1 : 0}" data-follow-label="${esc(followTerm)}" data-following-label="Following">${esc(isFollowing ? 'Following' : followTerm)}</button><button type="button" class="qs-btn" data-act="newchat" data-cid="${esc(c.id)}">Message</button>${isMuted ? `<button type="button" class="qs-btn" data-act="social-mute" data-app="${esc(A)}" data-cid="${esc(c.id)}" data-on="0">Unmute</button>` : ''}</div>` : ''}</div>
          <div class="qs-grid">${mine.map(tile).join('') || '<div class="qt-hint" style="grid-column:1/-1">No posts yet.</div>'}</div></div></div></div>`;
    };

    // Ephemeral 24h Stories strip & viewer payload.
    const rawStories = Array.isArray(ctx.socialStories) ? ctx.socialStories : [];
    const storiesByAuthor = new Map();
    for (const st of rawStories) {
        if (!isPlain(st) || isHiddenItem(st, { checkLocked: true, checkDeleted: true })) continue;
        const stId = scalarStr(st.id).trim();
        if (!stId) continue;
        const stAnon = isAnonRow(st);
        let by, handle, mapKey;
        if (stAnon) {
            by = scalarStr(st.by).trim() || 'anon';
            const mk = slugId(by);
            if (mk && mutedSet.has(mk)) continue;
            handle = by;
            mapKey = `anon:\u0000${by}`;
        } else {
            by = slugId(scalarStr(st.by)) || 'unknown';
            if (by !== owner.id && mutedSet.has(by)) continue;
            const sc = getCharPublic(by);
            if (by !== owner.id && !sc.virtual && isHiddenPerson(sc)) continue;
            handle = sc.handle;
            mapKey = by;
        }
        const rawStImg = typeof st.img === 'string' ? st.img.trim() : '';
        const imgId = (rawStImg && !isBadKey(rawStImg) && !isNeverFor(rawStImg, owner.id)) ? rawStImg : '';
        const imgSrc = imgId ? safeImgSrc(photoUrl(imgId, stAnon ? '' : by)) : '';
        const isMyStory = !stAnon && by === owner.id;
        const vcNum = (isMyStory && !snooping) ? finiteNum(st.viewCount) : null;
        const entry = {
            id: stId, by,
            anon: stAnon,
            handle,
            text: scalarStr(st.text),
            img: imgSrc,
            bg: typeof st.bg === 'string' && st.bg ? safeCol(st.bg, '#1e293b') : '#1e293b',
            stamp: scalarStr(st.stamp) || stampOf(st, story.clock) || '',
            viewed: !!st.viewed,
            own: isMyStory && !snooping && !!ctx.interactive,
            viewCount: vcNum != null ? Math.max(0, Math.floor(vcNum)) : null,
        };
        if (!storiesByAuthor.has(mapKey)) storiesByAuthor.set(mapKey, []);
        storiesByAuthor.get(mapKey).push(entry);
    }
    const myStories = storiesByAuthor.get(owner.id) || [];
    const storyAuthors = [...storiesByAuthor.keys()].filter(id => id !== owner.id);
    const otherPeople = people.filter(c => !storiesByAuthor.has(c.id));
    const photos = canMut ? visiblePhotosFor(ctx, owner.id, isNeverFor, { publicOnly: true }) : [];

    const storiesHtml = `<div class="qs-stories">
      <div class="qs-story${myStories.length ? ' has-story' : ' is-empty'}" ${myStories.length ? `data-act="story-open" data-app="${esc(A)}" data-stories="${safeJsonAttr(myStories)}"` : (canMut ? 'data-act="story-compose-toggle"' : `data-go="${esc(A)}-me"`)}>${ava(owner, 'qt-li-ava')}${esc(T('social', 'story', 'Your story'))}</div>
      ${(canMut && myStories.length) ? '<button type="button" class="qs-story qs-story-add" data-act="story-compose-toggle"><span class="qt-li-ava">＋</span>Add</button>' : ''}
      ${storyAuthors.map(aid => { const list = storiesByAuthor.get(aid); const first = list[0]; const isA = !!(first && first.anon); const c = isA ? null : getCharPublic(aid); const h = isA ? first.handle : c.handle; const av = isA ? anonAvaHtml(h, 'qt-li-ava') : ava(c, 'qt-li-ava'); const allViewed = list.every(s => s.viewed); return `<div class="qs-story has-story${allViewed ? ' is-viewed' : ''}" data-act="story-open" data-app="${esc(A)}" data-stories="${safeJsonAttr(list)}">${av}${esc([...String(h)].slice(0, 9).join(''))}</div>`; }).join('')}
      ${otherPeople.slice(0, 12).map(c => `<div class="qs-story is-empty" data-go="${esc(profGo(c.id))}">${ava(c, 'qt-li-ava')}${esc(String(c.handle).slice(0, 9))}</div>`).join('')}
    </div>`;

    const storyComposer = canMut ? `<div class="qs-story-form qx-form" data-story-form hidden>
      <div class="qx-row-between"><b>New 24h Story</b><button type="button" class="qx-icbtn" data-act="story-compose-toggle" aria-label="Close">✕</button></div>
      <textarea class="qx-in" rows="2" maxlength="500" data-st-text placeholder="Share a quick moment…"></textarea>
      ${photos.length ? `<select class="qx-in" data-st-img>${photoOptionsHtml(photos, '', 'Optional public photo…')}</select>` : ''}
      <div class="qs-bg-row">${STORY_BGS.map((bg, i) => `<button type="button" class="qs-bg-dot${i === 0 ? ' is-on' : ''}" style="background:${bg}" data-act="story-bg" data-bg="${bg}" aria-label="Background ${i + 1}"></button>`).join('')}</div>
      <button type="button" class="qa-btn" data-act="story-post" data-app="${esc(A)}">Post story</button>
    </div>` : '';

    const body = `<div class="qa" data-snooping="${snooping ? 1 : 0}">
      <div class="qs-top"><span class="qs-brand">${esc(app.label)}</span><span class="qs-top-ic">${canMut ? `<button type="button" class="qx-icbtn" data-act="refreshfeed" data-app="${esc(A)}" data-kind="social" data-busy-kind="refreshfeed" title="Refresh feed" aria-label="Refresh feed">↻</button>` : ''}<button type="button" class="qx-icbtn" data-go="chats" title="Messages" aria-label="Messages">✉</button></span></div>
      <div class="qa-tabs qs-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-feed">${esc(T('social', 'feed', 'Feed'))}</span><span class="qa-tab" data-tab="${esc(A)}-ppl">${esc(T('social', 'people', 'People'))} · ${people.length}</span><span class="qa-tab" data-tab="${esc(A)}-saved">Saved${savedPosts.length ? ` · ${savedPosts.length}` : ''}</span><span class="qa-tab" data-go="${esc(A)}-me">Me</span></div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-feed" data-page-scope>
        ${storiesHtml}${storyComposer}
        ${renderBurnerPicker(ctx, owner, 'social')}
        ${canMut ? `<div class="qs-compose">${ava(owner, 'qt-li-ava')}<input data-compose="${esc(A)}" placeholder="What's this post about? ${ctx.picturesOn ? '(a photo is made for it)' : ''}"><button type="button" class="qs-attach" data-act="postattach" data-app="${esc(A)}" data-busy-kind="post" title="Post one of your photos with this caption, exactly as written (no AI)" aria-label="Attach photo">📎</button><button type="button" class="qt-send" data-act="post" data-app="${esc(A)}" data-busy-kind="post" aria-label="Post">➤</button></div>` : ''}
        ${visiblePosts.length ? visiblePosts.map((p, i) => postHtml(p, i, true)).join('') : hint(esc(T('social', 'empty', 'Your feed is quiet.')))}
        ${renderLoadMore(visiblePosts.length, pageSize)}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-ppl">${people.length > 6 ? search('Search people') : ''}${people.map(c => `<div class="qs-person" data-fitem data-go="${esc(profGo(c.id))}">${ava(c, 'qt-li-ava')}<div><b>${esc(c.handle)}</b><small>${esc(c.name)}${relLabel(c.id) ? ' · ' + esc(relLabel(c.id)) : ''}${mutedSet.has(c.id) ? ' · Muted' : ''}</small></div><span class="qs-btn">View</span></div>`).join('') || hint('No one yet. People in their networks, and anyone whose number they have, show up here.')}</div>
      <div class="qa-tabpane" data-pane="${esc(A)}-saved" data-page-scope>${savedPosts.length ? savedPosts.map((p, i) => postHtml(p, i, true)).join('') : hint('No saved posts yet.')}${renderLoadMore(savedPosts.length, pageSize)}</div>
    </div>`;
    const extra = profile(owner, `${A}-me`) + people.map((c, i) => profile(c, `${A}-u-${i}`)).join('');
    return wrap(body, extra);
}

/* ------------------------------------------------------------------ Forum */

export function renderForumApp(env) {
    const {
        app, th, extraFeeds, ctx, story, owner, wrap, detailScreen, search, hint, T,
        asObj, photoUrl, isNeverFor, getCharPublicKnown, seeded, forumFavsFor,
    } = env;
    const A = app.id;
    const pageSize = pageSizeOf(ctx, story);
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const votesMap = (inter && isPlain(inter.votes)) ? inter.votes : {};
    const savesMap = (inter && isPlain(inter.saves)) ? inter.saves : {};
    const canMut = !!(ctx.interactive && !isSnoopActive(ctx, env));
    const hasArcs = hasVisibleShareArcs(ctx, env.hasSpoiler);

    const filterForumComs = rawComs => (Array.isArray(rawComs) ? rawComs : []).filter(c0 => {
        if (!isValidFeedRaw(c0)) return false;
        if (isPlain(c0) && isHiddenItem(c0, { checkDeleted: true })) return false;
        return true;
    }).map((c0, k) => {
        const rawCid = isPlain(c0) ? stableItemId('fc', c0) : '';
        const c = asObj(c0, ['by', 'text']);
        if (!isAnonRow(c) && c.by) {
            const ac = getCharPublicKnown(c.by);
            if (ac && ac.id !== owner.id && isHiddenPerson(ac)) return null;
        }
        const cid = String(c.id || rawCid || stableItemId('fc', c));
        return { c, cid, k, parentId: String(c.parentId || '') };
    }).filter(Boolean);

    const pushed = [...((extraFeeds && hasOwn(extraFeeds, A) && Array.isArray(extraFeeds[A])) ? extraFeeds[A] : []), ...((th && th.feeds && hasOwn(th.feeds, A) && Array.isArray(th.feeds[A])) ? th.feeds[A] : [])];
    // Preserve `_idx` against `pushed.map(asObj).filter(p => p.title).reverse()` so phone-shell.js search `data-go` aligns.
    const posts = pushed
        .map(it => ({
            raw: it,
            rawId: isPlain(it) ? stableItemId('forum', it) : '',
            p: isValidFeedRaw(it) ? asObj(it, ['title', 'body']) : null,
        }))
        .filter(x => x.p && x.p.title)
        .slice().reverse().slice(0, FORUM_FEED_CAP)
        .map((x, i) => {
            if (isPlain(x.raw) && isHiddenItem(x.raw, { checkLocked: true, checkDeleted: true })) return null;
            const p = x.p;
            if (!isAnonRow(p) && p.by) {
                const ac = getCharPublicKnown(p.by);
                if (ac && ac.id !== owner.id && isHiddenPerson(ac)) return null;
            }
            const id = x.rawId || stableItemId('forum', p);
            const sk = scopedKey('forum', id);
            const myVote = (sk && hasOwn(votesMap, sk)) ? (Number(votesMap[sk]) === 1 ? 1 : (Number(votesMap[sk]) === -1 ? -1 : 0)) : 0;
            const vNum = finiteNum(p.votes);
            const baseVotes = vNum != null ? Math.round(vNum) : 1 + Math.floor(seeded('votes:' + id)() * 400);
            const img = (p.img && !isNeverFor(p.img, owner.id)) ? p.img : '';
            const coms = filterForumComs(p.comments);
            return { ...safeCopy(p), _idx: i, _id: id, _base: baseVotes, _vote: myVote, _saved: isScopedOn(savesMap, 'forum', id), _coms: coms, _flair: String(p.flair || '').trim(), img };
        }).filter(Boolean);

    const normBoard = s => String(s || '').trim().toLowerCase();
    const boards = [];
    const seenBoards = new Set();
    for (const b of Array.isArray(story && story.forumBoards) ? story.forumBoards : []) {
        if (!isPlain(b) || isHiddenItem(b, { checkDeleted: true })) continue;
        const nm = String(b.name || '').trim();
        const nb = nm.toLowerCase();
        if (!nb || seenBoards.has(nb)) continue;
        seenBoards.add(nb);
        boards.push({ ...safeCopy(b), name: nm });
    }
    posts.forEach(p => {
        const nm = String(p.community || '').trim();
        const nb = nm.toLowerCase();
        if (nb && !seenBoards.has(nb)) {
            seenBoards.add(nb);
            boards.push({ name: nm });
        }
    });
    const flairs = uniq(posts.map(p => p._flair).filter(Boolean)).slice(0, 10);
    const st = (ctx.appState && hasOwn(ctx.appState, A) && isPlain(ctx.appState[A])) ? ctx.appState[A] : {};
    const favs = new Set(forumFavsFor(owner, boards, st));
    const favsLow = new Set([...favs].map(normBoard).filter(Boolean));
    const who = (x, anon) => { if (anon) return x || 'anon'; const c = x && getCharPublicKnown(x); return c ? c.handle : (x || 'anon'); };
    const findBoard = b => { const nb = normBoard(b); return nb ? boards.find(x => normBoard(x.name) === nb) : null; };
    const bIcon = b => (findBoard(b) || {}).icon || '◉';
    const canonBoard = b => { const hit = findBoard(b); return hit ? hit.name : String(b || '').trim(); };

    const voteControls = p => {
        const total = p._base + p._vote;
        if (!canMut) {
            return `<span class="${p._vote === 1 ? 'is-on' : ''}" aria-hidden="true">▲</span><b>${total.toLocaleString()}</b><span class="qf-down${p._vote === -1 ? ' is-on' : ''}" aria-hidden="true">▼</span>`;
        }
        return `<span class="${p._vote === 1 ? 'is-on' : ''}" data-act="vote" data-dir="1" data-app="${esc(A)}" data-id="${esc(p._id)}" data-n="${p._base}" role="button" aria-label="Upvote" aria-pressed="${p._vote === 1 ? 'true' : 'false'}">▲</span><b>${total.toLocaleString()}</b><span class="qf-down${p._vote === -1 ? ' is-on' : ''}" data-act="vote" data-dir="-1" data-app="${esc(A)}" data-id="${esc(p._id)}" data-n="${p._base}" role="button" aria-label="Downvote" aria-pressed="${p._vote === -1 ? 'true' : 'false'}">▼</span>`;
    };

    const row = (p, pos, paged = true) => {
        const pAnon = isAnonRow(p);
        const u = p.img ? safeImgSrc(photoUrl(p.img, pAnon ? '' : p.by)) : '';
        const sAttr = shareAttrs({ app: A, appLabel: app.label, kind: 'forum', id: p._id, title: p.title, body: p.body || '', source: p.community || app.label, img: p.img });
        const comCount = Array.isArray(p._coms) ? p._coms.length : 0;
        const saveHtml = canMut
            ? `<span class="qf-fbtn${p._saved ? ' is-on' : ''}" data-act="forum-save" data-app="${esc(A)}" data-id="${esc(p._id)}" role="button" aria-pressed="${p._saved ? 'true' : 'false'}">🔖 ${p._saved ? 'Saved' : 'Save'}</span>`
            : '';
        return `<div class="qf-post" data-fitem data-tag="${esc(canonBoard(p.community))}" data-flair="${esc(p._flair)}"${paged ? pageAttr(pos, pageSize) : ''} data-go="${esc(A)}-t-${p._idx}">
          <div class="qf-vote" data-vote-box="${esc(p._id)}" data-base="${p._base}" data-vote="${p._vote}">${voteControls(p)}</div>
          <div class="qf-main"><div class="qf-meta"><span class="qf-board">${esc(bIcon(p.community))} ${esc(p.community || 'general')}</span> · ${esc(who(p.by, pAnon))}${stampOf(p, story.clock) ? ' · ' + esc(stampOf(p, story.clock)) : ''}</div><div class="qf-title">${p._flair ? `<span class="qf-flair">${esc(p._flair)}</span>` : ''}${esc(p.title)}</div>${p.body ? `<div class="qf-snip">${esc(String(p.body).slice(0, 140))}</div>` : ''}${u ? `<img class="qf-thumb" src="${esc(u)}" alt="${esc(p.title)}" data-fallback-hide="1" data-act="view" data-src="${esc(u)}" data-photo-id="${esc(p.img)}" data-cap="${esc(p.title)}">` : ''}<div class="qf-foot"><span>💬 ${comCount}</span>${saveHtml}<span class="qf-fbtn" ${sAttr}>↗ Share</span></div></div>
        </div>`;
    };

    const renderNestedComments = list => {
        if (!Array.isArray(list) || !list.length) return '';
        const byId = new Set(list.map(x => x.cid));
        const children = new Map();
        const roots = [];
        for (const item of list) {
            if (item.parentId && item.parentId !== item.cid && byId.has(item.parentId)) {
                if (!children.has(item.parentId)) children.set(item.parentId, []);
                children.get(item.parentId).push(item);
            } else {
                roots.push(item);
            }
        }
        const visited = new Set();
        const out = [];
        const walk = (item, depth) => {
            if (visited.has(item)) return;
            visited.add(item);
            const d = Math.min(4, depth);
            const c = item.c;
            const cAnon = isAnonRow(c);
            const author = who(c.by, cAnon);
            const cu = (c.img && !isNeverFor(c.img, owner.id)) ? safeImgSrc(photoUrl(c.img, cAnon ? '' : c.by)) : '';
            const cVotes = finiteNum(c.votes);
            const pts = cVotes != null ? `${Math.round(cVotes)} pts` : `${3 + ((item.k * 7) % 40)} pts`;
            out.push(`<div class="qf-com qf-depth-${d}" data-depth="${d}" data-cid="${esc(item.cid)}"><div class="qf-meta"><b>${esc(author)}</b> · ${esc(pts)}${stampOf(c, story.clock) ? ' · ' + esc(stampOf(c, story.clock)) : ''}</div><div>${esc(c.text || '')}</div>${cu ? `<img class="qf-cimg" src="${esc(cu)}" alt="" data-fallback-hide="1" data-act="view" data-src="${esc(cu)}" data-photo-id="${esc(c.img)}" data-cap="${esc(c.text || '')}">` : ''}${canMut ? `<button type="button" class="qf-reply-btn" data-act="forum-reply-to" data-parent="${esc(item.cid)}" data-who="${esc(author)}">↩ Reply</button>` : ''}</div>`);
            for (const ch of children.get(item.cid) || []) walk(ch, depth + 1);
        };
        for (const r of roots) walk(r, 0);
        for (const r of list) if (!visited.has(r)) walk(r, 0);
        return out.join('');
    };

    const home = posts.filter(p => favsLow.has(normBoard(p.community)));
    const homeList = home.length ? home : posts;
    const pop = posts.slice().sort((a, b) => (b._base + b._vote) - (a._base + a._vote));
    const saved = posts.filter(p => p._saved);
    const fHome = T('forum', 'home', 'Home'), fPop = T('forum', 'popular', 'Popular'), fBoards = T('forum', 'boards', 'Boards'), fThreads = T('forum', 'threads', 'threads'), fNew = T('forum', 'newThreads', 'New threads'), fComs = T('forum', 'comments', 'comments');
    const fBoardsLow = fBoards.toLowerCase();
    const topBtns = canMut
        ? `<div class="qx-hero-acts"><button type="button" class="qx-mini-btn" data-go="${esc(A)}-new">＋ Post</button><button type="button" class="qf-new" data-act="refreshfeed" data-app="${esc(A)}" data-kind="forum" data-busy-kind="refreshfeed">↻ ${esc(fNew)}</button></div>`
        : '';
    const flairBar = flairs.length ? `<div class="qn-facets"><select class="qx-in qx-in-sm" data-facet="flair" aria-label="Filter by flair"><option value="">All flairs</option>${flairs.map(fl => `<option value="${esc(fl)}">${esc(fl)}</option>`).join('')}</select></div>` : '';

    const body = `<div class="qa">
      <div class="qf-top"><small>${favs.size ? `Following ${favs.size} ${esc(favs.size === 1 && fBoards === 'Boards' ? 'board' : fBoardsLow)}` : `${boards.length} ${esc(fBoardsLow)}`}</small>${topBtns}</div>
      <div class="qa-tabs"><span class="qa-tab is-on" data-tab="${esc(A)}-home">${esc(fHome)}</span><span class="qa-tab" data-tab="${esc(A)}-pop">${esc(fPop)}</span><span class="qa-tab" data-tab="${esc(A)}-boards">${esc(fBoards)} · ${boards.length}</span><span class="qa-tab" data-tab="${esc(A)}-saved">Saved${saved.length ? ` · ${saved.length}` : ''}</span></div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-home" data-page-scope>
        ${favs.size ? `<div class="qf-favs">${[...favs].map(b => { const bi = boards.findIndex(x => normBoard(x.name) === normBoard(b)); return bi >= 0 ? `<span data-go="${esc(A)}-b-${bi}">${esc(bIcon(b))} ${esc(boards[bi].name)}</span>` : ''; }).join('')}</div>` : ''}
        ${homeList.length > 2 ? search(`Search ${fThreads}`) : ''}
        ${boards.length > 1 ? `<div class="qa-tabs qx-tags"><span class="qa-tab is-on" data-ftag="">All</span>${boards.slice(0, 8).map(b => `<span class="qa-tab" data-ftag="${esc(b.name)}">${esc(b.name)}</span>`).join('')}</div>` : ''}
        ${flairBar}
        ${homeList.map((p, k) => row(p, k, true)).join('') || hint(esc(`No ${fThreads} yet.` + (canMut ? ` Tap ↻ ${fNew}.` : '')))}
        ${renderLoadMore(homeList.length, pageSize)}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-pop" data-page-scope>
        ${pop.length > 2 ? search(`Search ${fThreads}`) : ''}
        ${pop.map((p, k) => row(p, k, true)).join('') || hint('Nothing popular yet.')}
        ${renderLoadMore(pop.length, pageSize)}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-boards">${boards.map((b, i) => { const isFav = favsLow.has(normBoard(b.name)); const cnt = posts.filter(p => normBoard(p.community) === normBoard(b.name)).length; return `<div class="qf-boardrow" data-go="${esc(A)}-b-${i}"><span class="qf-bic">${esc(b.icon || '◉')}</span><div><b>${esc(b.name)}</b><small>${esc(b.about || '')} · ${cnt} ${esc(fThreads)}</small></div>${canMut ? `<span class="qf-star${isFav ? ' is-on' : ''}" data-act="favboard" data-board="${esc(b.name)}" title="Follow" role="button" aria-label="Follow ${esc(b.name)}" aria-pressed="${isFav ? 'true' : 'false'}">${isFav ? '★' : '☆'}</span>` : ''}</div>`; }).join('') || hint(esc(`No ${fBoardsLow} yet.`))}</div>
      <div class="qa-tabpane" data-pane="${esc(A)}-saved" data-page-scope>${saved.map((p, k) => row(p, k, true)).join('') || hint('No saved threads yet.')}${renderLoadMore(saved.length, pageSize)}</div>
    </div>`;

    const forumBurner = activeBurnerFor(ctx, owner, 'forum');
    const postAs = forumBurner
        ? (forumBurner.handle || forumBurner.label)
        : (scalarStr(owner && owner.handle).trim() || scalarStr(owner && owner.name).trim() || 'you');
    const photos = canMut ? visiblePhotosFor(ctx, owner.id, isNeverFor, { publicOnly: true }) : [];
    const threadScreens = posts.map(p => {
        const pAnon = isAnonRow(p);
        const u = p.img ? safeImgSrc(photoUrl(p.img, pAnon ? '' : p.by)) : '';
        const comCount = Array.isArray(p._coms) ? p._coms.length : 0;
        const sBase = { app: A, appLabel: app.label, kind: 'forum', id: p._id, title: p.title, body: p.body || '', source: p.community || app.label, img: p.img };
        return detailScreen(`${A}-t-${p._idx}`, p.community || app.label, `<div class="qf-thread">
          <div class="qf-meta"><span class="qf-board">${esc(bIcon(p.community))} ${esc(p.community || 'general')}</span> · ${esc(who(p.by, pAnon))}${stampOf(p, story.clock) ? ' · ' + esc(stampOf(p, story.clock)) : ''}</div>
          <h3>${p._flair ? `<span class="qf-flair">${esc(p._flair)}</span>` : ''}${esc(p.title)}</h3>
          ${u ? `<img class="qf-img" src="${esc(u)}" alt="${esc(p.title)}" data-fallback-hide="1" data-act="view" data-src="${esc(u)}" data-photo-id="${esc(p.img)}" data-cap="${esc(p.title)}">` : ''}
          <div class="qa-body">${esc(p.body || '')}</div>
          <div class="qf-acts" data-vote-box="${esc(p._id)}" data-base="${p._base}" data-vote="${p._vote}">
            ${voteControls(p)}
            <span>💬 ${comCount} ${esc(fComs)}</span>
            ${canMut ? `<span class="${p._saved ? 'is-on' : ''}" data-act="forum-save" data-app="${esc(A)}" data-id="${esc(p._id)}" role="button" aria-pressed="${p._saved ? 'true' : 'false'}">🔖 ${p._saved ? 'Saved' : 'Save'}</span>` : ''}
            <span ${shareAttrs(sBase)}>↗ Share</span>
            ${(ctx.interactive && hasArcs) ? `<span ${shareAttrs({ ...sBase, target: 'clue' })}>📌 Clue</span>` : ''}
          </div>
          ${canMut ? `<div class="qx-form qf-rform" data-forum-rform data-app="${esc(A)}" data-id="${esc(p._id)}">
            ${renderBurnerPicker(ctx, owner, 'forum')}
            <div class="qf-rparent" data-reply-parent-bar hidden>Replying to <b data-reply-parent-who></b> <button type="button" class="qx-icbtn" data-act="forum-reply-cancel" aria-label="Cancel reply">✕</button></div>
            <input type="hidden" data-fr="parentId" value="">
            <textarea class="qx-in" rows="2" maxlength="2000" data-fr="text" placeholder="Write a reply…"></textarea>
            <input class="qx-in" type="text" maxlength="40" data-fr="anonHandle" placeholder="Optional throwaway handle (blank = ${esc(postAs)})">
            <div class="qx-btnrow"><button type="button" class="qx-mini-btn is-accent" data-act="forum-reply">Reply</button><button type="button" class="qx-mini-btn" data-act="forum-ai-reply" data-app="${esc(A)}" data-id="${esc(p._id)}" data-busy-kind="forum" data-busy-id="${esc(p._id)}">✨ AI replies</button></div>
          </div>` : ''}
          <div class="qf-comments">${renderNestedComments(p._coms) || hint(esc(`No ${fComs} yet.`))}</div>
        </div>`);
    }).join('');

    const boardScreens = boards.map((b, bi) => {
        const bp = posts.filter(p => normBoard(p.community) === normBoard(b.name));
        const isFav = favsLow.has(normBoard(b.name));
        return detailScreen(`${A}-b-${bi}`, b.name, `<div data-page-scope><div class="qf-bhead"><span class="qf-bic">${esc(b.icon || '◉')}</span><div><b>${esc(b.name)}</b><small>${esc(b.about || '')}</small></div>${canMut ? `<span class="qf-star${isFav ? ' is-on' : ''}" data-act="favboard" data-board="${esc(b.name)}" role="button" aria-label="Follow ${esc(b.name)}" aria-pressed="${isFav ? 'true' : 'false'}">${isFav ? '★' : '☆'}</span>` : ''}</div>${bp.map((p, k) => row(p, k, true)).join('') || hint(esc(`No ${fThreads} here yet.`))}${renderLoadMore(bp.length, pageSize)}</div>`);
    }).join('');

    const newScreen = canMut ? detailScreen(`${A}-new`, 'New thread', `<div class="qx-form" data-forum-nform data-app="${esc(A)}">
      ${renderBurnerPicker(ctx, owner, 'forum')}
      <label class="qx-lbl">Board<input class="qx-in" type="text" maxlength="48" data-fn="community" value="${esc((boards[0] && boards[0].name) || 'general')}" placeholder="general"></label>
      ${boards.length ? `<div class="qb-chiprow qf-bchips">${boards.slice(0, 10).map(b => `<button type="button" class="qx-chip" data-act="forum-pick-board" data-board="${esc(b.name)}">${esc(b.icon || '◉')} ${esc(b.name)}</button>`).join('')}</div>` : ''}
      <label class="qx-lbl">Title<input class="qx-in" type="text" maxlength="160" data-fn="title" placeholder="Thread title"></label>
      <label class="qx-lbl">Flair (optional)<input class="qx-in" type="text" maxlength="28" data-fn="flair" placeholder="Discussion, Rumor, Help…"></label>
      <label class="qx-lbl">Body<textarea class="qx-in" rows="5" maxlength="4000" data-fn="body" placeholder="Write your post…"></textarea></label>
      ${photos.length ? `<label class="qx-lbl">Public photo (optional)<select class="qx-in" data-fn="img">${photoOptionsHtml(photos)}</select></label>` : ''}
      <label class="qx-lbl">Anonymous / throwaway handle (optional)<input class="qx-in" type="text" maxlength="40" data-fn="anonHandle" placeholder="Leave blank to post as ${esc(postAs)}"></label>
      <button type="button" class="qa-btn" data-act="forum-new-submit">Publish thread</button>
    </div>`) : '';

    return wrap(body, threadScreens + boardScreens + newScreen);
}

/* ------------------------------------------------------------------ Jobs */

const JOB_LABELS = Object.freeze({
    saved: 'Saved', applied: 'Applied', accepted: 'Accepted',
    in_progress: 'In progress', done: 'Done', paid: 'Paid',
});

const STYLED_JOB_RANKS = new Set(['S', 'A', 'B', 'C', 'D', 'E', 'X']);

export function renderJobsApp(env) {
    const { app, ctx, story, theme, items, fresh, wrap, detailScreen, search, hint, T, asObj } = env;
    const A = app.id;
    const pageSize = pageSizeOf(ctx, story);
    const snoopActive = isSnoopActive(ctx, env);
    const canMut = !!(ctx.interactive && !snoopActive);
    const currency = (theme && theme.currency) || '$';
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const jobMap = (inter && isPlain(inter.jobs)) ? inter.jobs : {};
    const icon = String(app.icon || '').trim() || '💼';

    const qs = (Array.isArray(items) ? items : []).map((it, i) => {
        if (!isValidFeedRaw(it)) return null;
        if (isPlain(it) && isHiddenItem(it, { checkLocked: true, checkDeleted: true })) return null;
        const rawId = isPlain(it) ? stableItemId('job', it) : '';
        const o = asObj(it, ['title', 'body']);
        const id = rawId || stableItemId('job', o);
        let rank = String(o.rank || '').trim();
        if (!rank) {
            const m = /\b([SABCDE])-rank\b/i.exec(String(o.title || ''));
            rank = m ? m[1].toUpperCase() : '';
        }
        const rankCh = rank ? rank.charAt(0).toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
        const rankCls = rankCh ? (STYLED_JOB_RANKS.has(rankCh) ? rankCh : 'X') : '';
        const tracked = hasOwn(jobMap, id) && isPlain(jobMap[id]) ? jobMap[id] : null;
        const rawPay = (o.payout != null && o.payout !== '')
            ? o.payout
            : ((o.reward != null && o.reward !== '') ? o.reward : (tracked && tracked.payout != null ? tracked.payout : ''));
        const deadline = String(o.deadline || o.due || (tracked && tracked.deadline) || '');
        return {
            ...safeCopy(o),
            _idx: i, _id: id, _rank: rankCh, _rankCls: rankCls, _tracked: tracked,
            _status: tracked ? tracked.status : '',
            _rawPay: rawPay,
            _pay: formatCurrency(rawPay, currency),
            _deadline: deadline,
            _stamp: stampOf(o, story.clock),
            _new: i < fresh,
        };
    }).filter(Boolean);

    const seenIds = new Set(qs.map(q => q._id));
    const orphanTracked = Object.values(jobMap).filter(j => isPlain(j) && j.id && !seenIds.has(j.id) && !isHiddenItem(j, { checkDeleted: true }));
    const allTracked = [
        ...qs.filter(q => q._status).map(q => ({ id: q._id, title: q.title || q._id, status: q._status, pay: q._pay, deadline: q._deadline, go: `${A}-${q._idx}`, orphan: false })),
        ...orphanTracked.map((j, oi) => ({ id: j.id, title: j.title || j.id, status: j.status, pay: formatCurrency(j.payout, currency), deadline: j.deadline || '', go: `${A}-d-${oi}`, orphan: true })),
    ];

    const rankBadge = (r, cls = r) => r ? `<div class="qa-rank qa-rank-${esc(cls)}">${esc(r)}</div>` : `<div class="qj-ic">${esc(icon)}</div>`;
    const statusChip = st => (st && hasOwn(JOB_LABELS, st)) ? `<span class="qa-chip qj-st qj-st-${esc(st)}">${esc(JOB_LABELS[st])}</span>` : '';

    const cardHtml = (q, pos) => `<div class="qa-item qj-card${q._rankCls ? ` qj-${esc(q._rankCls)}` : ''}" data-fitem data-status="${esc(q._status)}"${pageAttr(pos, pageSize)} data-go="${esc(A)}-${q._idx}">
      ${rankBadge(q._rank, q._rankCls)}
      <div class="qa-main"><div class="qa-title">${q._new ? '<span class="qa-chip is-new">new</span>' : ''}${statusChip(q._status)}${esc(q.title || '')}</div>
      <div class="qj-meta">${q.where ? `<span>📍 ${esc(q.where)}</span>` : ''}${q._pay ? `<span class="qj-pay">${esc(q._pay)}</span>` : ''}${q._deadline ? `<span>⏰ ${esc(q._deadline)}</span>` : ''}${q._stamp ? `<span>${esc(q._stamp)}</span>` : ''}</div>
      ${q.body ? `<div class="qa-snip">${esc(q.body)}</div>` : ''}</div></div>`;

    const body = `<div class="qa">
      <div class="qa-hero qx-hero-row"><div><h2>${esc(app.label)}</h2><small>${qs.length} ${esc(T('jobs', 'postings', 'open postings'))}</small></div>${canMut ? `<button type="button" class="qx-icbtn" data-act="refreshfeed" data-app="${esc(A)}" data-kind="jobs" data-busy-kind="refreshfeed" title="Refresh postings" aria-label="Refresh postings">↻</button>` : ''}</div>
      <div class="qa-tabs">
        <span class="qa-tab is-on" data-tab="${esc(A)}-open">${esc(T('jobs', 'open', 'Open'))}</span>
        <span class="qa-tab" data-tab="${esc(A)}-mine">${esc(T('jobs', 'accepted', 'Accepted'))}${allTracked.length ? ` · ${allTracked.length}` : ''}</span>
      </div>
      <div class="qa-tabpane is-on" data-pane="${esc(A)}-open" data-page-scope>
        ${qs.length > 2 ? search('Search postings') : ''}
        <div class="qa-list">${qs.length ? qs.map(cardHtml).join('') : hint(esc(T('jobs', 'empty', 'No postings.')))}</div>
        ${renderLoadMore(qs.length, pageSize)}
      </div>
      <div class="qa-tabpane" data-pane="${esc(A)}-mine">
        <div class="qa-tabs qj-stabs"><span class="qa-tab is-on" data-ftag="">All</span>${JOB_STATUSES.map(st => `<span class="qa-tab" data-ftag="${esc(st)}">${esc(JOB_LABELS[st])}</span>`).join('')}</div>
        <div class="qa-list" data-accepted>${allTracked.length ? allTracked.map(t => `<div class="qa-item qj-card" data-fitem data-tag="${esc(t.status)}"${t.orphan ? ' data-orphan="1"' : ''}${t.go ? ` data-go="${esc(t.go)}"` : ''}><div class="qa-main"><div class="qa-title">${statusChip(t.status)}${esc(t.title)}</div><div class="qj-meta">${t.pay ? `<span class="qj-pay">${esc(t.pay)}</span>` : ''}${t.deadline ? `<span>⏰ ${esc(t.deadline)}</span>` : ''}</div></div>${(canMut && t.orphan) ? `<button type="button" class="qx-mini-btn is-danger" data-act="job-status" data-op="remove" data-app="${esc(A)}" data-id="${esc(t.id)}">Remove</button>` : ''}</div>`).join('') : hint('Nothing tracked yet.')}</div>
      </div>
    </div>`;

    const statusFlowHtml = (id, title, status, deadline, rawPay) => {
        const curIdx = JOB_STATUSES.indexOf(status);
        const common = `data-app="${esc(A)}" data-id="${esc(id)}" data-title="${esc(title)}" data-deadline="${esc(deadline)}" data-payout="${esc(rawPay == null ? '' : String(rawPay))}"`;
        return `<div class="qj-flow"><div class="qx-sublbl">Status</div><div class="qj-steps">${JOB_STATUSES.map((st, si) => `<button type="button" class="qx-chip${status === st ? ' is-on' : (curIdx > si ? ' is-past' : '')}" data-act="job-status" data-status="${esc(st)}" ${common}>${esc(JOB_LABELS[st])}</button>`).join('')}</div>${status ? `<button type="button" class="qx-mini-btn is-danger" data-act="job-status" data-op="remove" ${common}>Remove from tracked</button>` : ''}</div>`;
    };

    const extra = qs.map(q => {
        const sAttr = shareAttrs({ app: A, appLabel: app.label, kind: 'jobs', id: q._id, title: q.title || '', body: q.body || '', snippet: [q._pay, q._deadline && `Due ${q._deadline}`, q.where].filter(Boolean).join(' · '), source: app.label });
        const flow = canMut
            ? statusFlowHtml(q._id, q.title || '', q._status, q._deadline, q._rawPay)
            : (snoopActive ? '' : `<button type="button" class="qa-btn" data-act="accept" data-text="${esc(q.title || '')}">${esc(T('jobs', 'accept', 'Accept posting'))}</button>`);
        return detailScreen(`${A}-${q._idx}`, app.label, `<div class="qa-detail">
          <div class="qj-dhead">${rankBadge(q._rank, q._rankCls)}<h3>${esc(q.title || '')}</h3></div>
          <div class="qa-sub">${esc([q.where && `📍 ${q.where}`, q._pay, q._deadline && `⏰ Due ${q._deadline}`, q._stamp].filter(Boolean).join(' · '))}</div>
          ${q._status ? `<div class="qj-cur">${statusChip(q._status)}</div>` : ''}
          <div class="qa-body">${esc(q.body || 'Full details are shared with applicants. Apply to get in touch with the poster.')}</div>
          ${flow}
          <div class="qx-btnrow"><button type="button" class="qa-btn is-ghost" ${sAttr}>↗ Share</button></div>
        </div>`);
    }).join('');
    const orphanExtra = orphanTracked.map((j, oi) => {
        const title = String(j.title || j.id);
        const pay = formatCurrency(j.payout, currency);
        const dl = String(j.deadline || '');
        const flow = canMut ? statusFlowHtml(j.id, title, j.status || '', dl, j.payout) : '';
        return detailScreen(`${A}-d-${oi}`, app.label, `<div class="qa-detail">
          <div class="qj-dhead">${rankBadge('')}<h3>${esc(title)}</h3></div>
          <div class="qa-sub">${esc([pay, dl && `⏰ Due ${dl}`, 'Archived posting'].filter(Boolean).join(' · '))}</div>
          ${j.status ? `<div class="qj-cur">${statusChip(j.status)}</div>` : ''}
          <div class="qa-body">${esc(j.note || 'This posting is no longer listed on the open board.')}</div>
          ${flow}
        </div>`);
    }).join('');
    return wrap(body, extra + orphanExtra);
}

/* ------------------------------------------------------------------ Browser */

export function renderBrowserApp(env) {
    const { app, ctx, story, theme, items, wrap, detailScreen, T, asObj } = env;
    const A = app.id;
    const pageSize = pageSizeOf(ctx, story);
    const canMut = !!(ctx.interactive && !isSnoopActive(ctx, env));
    const cleanTldRaw = String((theme && theme.tld) || 'com').trim().replace(/^\.+/, '').toLowerCase();
    const tld = (/^[a-z0-9](?:[a-z0-9.-]{0,22}[a-z0-9])?$/.test(cleanTldRaw) && !cleanTldRaw.includes('..')) ? `.${cleanTldRaw}` : '.com';
    const inter = isPlain(ctx.interactions) ? ctx.interactions : null;
    const br = (inter && isPlain(inter.browser)) ? inter.browser : { bookmarks: [], tabs: [], history: [], incognito: false };
    const incog = !!br.incognito;
    const bookmarks = (Array.isArray(br.bookmarks) ? br.bookmarks : []).filter(isPlain).slice().reverse().slice(0, 100);
    const tabs = (Array.isArray(br.tabs) ? br.tabs : []).filter(isPlain);
    const hist = (Array.isArray(br.history) ? br.history : []).filter(isPlain).slice().reverse().slice(0, 100);
    const ss = (Array.isArray(items) ? items : []).map((it, i) => {
        if (!isValidFeedRaw(it)) return null;
        if (isPlain(it) && isHiddenItem(it, { checkLocked: true, checkDeleted: true })) return null;
        return { ...safeCopy(asObj(it, ['q', 'answer'])), _idx: i };
    }).filter(Boolean);
    const fallbackUrl = title => safeDisplayUrl(`https://www.${slugId(title || 'result').slice(0, 18) || 'page'}${tld}`);

    const searchBox = (val = '') => `<div class="qa-search">🔎<input data-search="${esc(A)}" value="${esc(val)}" placeholder="${esc(T('browser', 'placeholder', 'Search or type URL'))}"><button type="button" class="qx-mini-btn" data-act="br-search" data-app="${esc(A)}" data-busy-kind="search">Go</button></div>${canMut ? `<div class="qbr-sacts"><button type="button" class="qx-mini-btn" data-act="br-search-ai" data-app="${esc(A)}" data-busy-kind="search">✨ Search with AI</button></div>` : ''}`;

    const resultHtml = r => {
        const url = safeDisplayUrl(r.url || '') || fallbackUrl(r.title);
        return `<div class="qb-result" data-act="br-open" data-app="${esc(A)}" data-id="${esc(r.id || '')}" data-ref-id="${esc(r.refId || '')}" data-kind="${esc(r.kind || 'web')}" data-url="${esc(url)}" data-title="${esc(r.title || '')}" data-snippet="${esc(r.snippet || '')}" data-source="${esc(r.source || '')}"><small>${esc(url)}</small><b>${esc(r.title || '')}</b><div>${esc(r.snippet || '')}</div></div>`;
    };

    const tabStrip = ctx.interactive ? `<div class="qbr-bar">
      <div class="qbr-tabs" data-br-tabs>${tabs.map(t => `<div class="qbr-tab${t.active ? ' is-on' : ''}" data-act="br-tab-select" data-app="${esc(A)}" data-id="${esc(t.id)}" data-q="${esc(t.query || '')}" data-url="${esc(safeDisplayUrl(t.url || ''))}" data-title="${esc(t.title || 'Tab')}" data-kind="${esc(t.kind || '')}" data-ref-id="${esc(t.refId || '')}"><span>${esc(String(t.title || 'New tab').slice(0, 14))}</span>${canMut ? `<button type="button" class="qx-icbtn" data-act="br-tab-close" data-app="${esc(A)}" data-id="${esc(t.id)}" aria-label="Close tab">×</button>` : ''}</div>`).join('')}${canMut ? `<button type="button" class="qx-mini-btn" data-act="br-tab-open" data-app="${esc(A)}" title="New tab" aria-label="New tab">＋</button>` : ''}</div>
      ${canMut ? `<button type="button" class="qx-chip qbr-incog-btn${incog ? ' is-on' : ''}" data-act="br-incognito" data-app="${esc(A)}" data-on="${incog ? 1 : 0}" title="Toggle incognito" aria-pressed="${incog ? 'true' : 'false'}">🕶 ${incog ? 'Incognito' : 'Private'}</button>` : ''}
    </div>` : '';

    const body = `<div class="qa qbr-root${incog ? ' is-incognito' : ''}" data-br-root data-incognito="${incog ? 1 : 0}">
      ${tabStrip}
      ${incog ? '<div class="qbr-incog-badge" data-br-incog-badge>🕶 Incognito — searches and pages are not saved to history.</div>' : '<div class="qbr-incog-badge" data-br-incog-badge hidden>🕶 Incognito — searches and pages are not saved to history.</div>'}
      <div class="qbr-logo">${esc(app.icon || '🌐')} <b>${esc(app.label)}</b><small>${esc(tld)}</small></div>
      ${searchBox('')}
      <div data-results="${esc(A)}"></div>
      ${bookmarks.length ? `<small class="qt-sub qbr-sh">Bookmarks</small><div data-page-scope><div class="qbr-bms">${bookmarks.map((b, i) => `<div class="qbr-bm"${pageAttr(i, pageSize)} data-act="br-open" data-app="${esc(A)}" data-ref-id="${esc(b.refId || '')}" data-kind="${esc(b.kind || 'web')}" data-url="${esc(safeDisplayUrl(b.url || ''))}" data-title="${esc(b.title || b.url || '')}" data-snippet="${esc(b.snippet || '')}"><span>★ ${esc(b.title || b.url)}</span>${canMut ? `<button type="button" class="qx-icbtn" data-act="br-unbookmark" data-app="${esc(A)}" data-id="${esc(b.id)}" data-url="${esc(safeDisplayUrl(b.url || ''))}" aria-label="Remove bookmark">×</button>` : ''}</div>`).join('')}</div>${renderLoadMore(bookmarks.length, pageSize)}</div>` : ''}
      ${ss.length ? `<div class="qbr-tiles">${ss.slice(0, 8).map(x => `<div class="qbr-tile" data-go="${esc(A)}-${x._idx}"><span>${esc(String(x.q || '?').trim().charAt(0).toUpperCase())}</span><small>${esc(String(x.q || '').slice(0, 14))}</small></div>`).join('')}</div>` : ''}
      <div class="qx-row-between qbr-sh"><small class="qt-sub">${esc(T('browser', 'recent', 'Recent searches'))}</small>${(canMut && (ss.length || hist.length)) ? `<button type="button" class="qx-mini-btn" data-act="br-clear-history" data-app="${esc(A)}">Clear history</button>` : ''}</div>
      ${(() => {
          const entries = [
              ...ss.map(s => pos => `<span${pageAttr(pos, pageSize)} data-go="${esc(A)}-${s._idx}">🕘 ${esc(s.q || '')}</span>`),
              ...hist.map(h => {
                  const hu = h.url ? safeDisplayUrl(h.url) : '';
                  if (hu) return pos => `<span${pageAttr(pos, pageSize)} data-act="br-open" data-app="${esc(A)}" data-url="${esc(hu)}" data-title="${esc(h.title || hu)}" data-kind="${esc(h.kind || '')}" data-ref-id="${esc(h.refId || '')}">📄 ${esc(h.title || hu)}</span>`;
                  if (h.q) return pos => `<span${pageAttr(pos, pageSize)} data-act="br-rerun" data-app="${esc(A)}" data-q="${esc(h.q)}">🕘 ${esc(h.q)}</span>`;
                  return null;
              }).filter(Boolean),
          ];
          return `<div data-page-scope><div class="qb-chiprow" data-br-history>${entries.map((fn, pos) => fn(pos)).join('') || '<span>No history</span>'}</div>${renderLoadMore(entries.length, pageSize)}</div>`;
      })()}
    </div>`;

    const details = ss.map(s => {
        const rawRes = Array.isArray(s.results) ? s.results.filter(r => isValidFeedRaw(r) && !(isPlain(r) && isHiddenItem(r, { checkDeleted: true }))) : [];
        const hasRes = rawRes.length > 0;
        const res = (hasRes ? rawRes : [{ title: s.q, snippet: s.answer || 'No cached result.' }]).map(r => asObj(r, ['title', 'snippet']));
        return detailScreen(`${A}-${s._idx}`, s.q || 'Search', `${searchBox(s.q || '')}<div data-results="${esc(A)}">${s.answer && hasRes ? `<div class="qb-result is-answer"><div>${esc(s.answer)}</div></div>` : ''}${res.map(resultHtml).join('')}</div>`);
    }).join('');

    const reader = detailScreen(`${A}-reader`, app.label, `<div class="qa-detail qbr-reader" data-br-reader data-app="${esc(A)}" data-app-label="${esc(app.label)}">
      <div class="qbr-rurl" data-br-rurl></div>
      <div class="qa-sub" data-br-rmeta></div>
      <h3 data-br-rtitle></h3>
      <div class="qa-body" data-br-rbody></div>
      <div class="qx-btnrow">
        ${canMut ? `<button type="button" class="qa-btn is-ghost" data-act="br-bookmark" data-app="${esc(A)}">★ Bookmark</button><button type="button" class="qa-btn is-ghost" data-act="br-ai-read" data-app="${esc(A)}" data-busy-kind="search" data-busy-id="reader">✨ Expand with AI</button><button type="button" class="qa-btn is-ghost" data-act="br-tab-from-reader" data-app="${esc(A)}">＋ Tab</button>` : ''}
        <button type="button" class="qa-btn is-ghost" data-act="br-share" data-app="${esc(A)}" data-share-label="${esc(app.label)}">↗ Share</button>
      </div>
    </div>`);

    return wrap(body, details + reader);
}
