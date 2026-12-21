// v4.12: ✨ Suggest and ⚡ Generate next to every free-text field in the Phones manager.
import { esc } from './engine.js';

const ctx = () => SillyTavern.getContext();
const SKIP = '.phx-mono,[data-libjson],[data-adata],[data-st-notes],[data-s="narrator.direction"],[data-ui="actions"],[data-acode],[data-aedit],[data-abp-state],[data-abp],[data-an="request"],[data-wd],[data-wd-note],[data-aimport],[data-import],[data-qs-note],[data-qf="premise"],[data-pm="virtualPath"],[data-pm="tags"],[data-pm="appId"],[data-pm-ov="flag"],[data-ptg-f="words"],[data-ptg-f="flag"],[data-pm-redacted="1"],[data-mf-redacted="1"],[data-nf-redacted="1"]';
const labelOf = el => { const fld = el.closest('.phx-fld'); const l = el.closest('label') || (fld && fld.querySelector('.phx-fld-head label')); const t = l ? [...l.childNodes].filter(n => n.nodeType === 3 || (n.tagName === 'SMALL')).map(n => n.textContent).join(' ').trim() : ''; return t || el.placeholder || el.dataset.f || 'text'; };
const PRIVATE_FIELD = 'input[type="password"],[data-s$="customUrl"],[data-cc-set$="customUrl"],[data-my],[data-sec],[data-psy="secrets"],[data-qf="premise"],[data-ltpremise],[data-qs-note],[data-qf="revealBrief"],[data-pm="narrativeNote"],[data-pm-ov="knows"],[data-pm-ov="beat"],[data-pm-ov="flag"],[data-ptg-f="words"],[data-ptg-f="flag"],[data-pm-redacted="1"],[data-mf-redacted="1"],[data-nf-redacted="1"]';
const FORM_SKIP = '[data-acode],[data-adata]';
function inClosedSpoiler(x) {
    let d = x.closest('details');
    while (d) {
        if (d.classList.contains('phx-secret')) return true;
        if (!d.open) { const sm = d.querySelector(':scope > summary'); if (d.classList.contains('phx-spoiler') || (sm && /spoiler|secret/i.test(sm.textContent))) return true; }
        d = d.parentElement && d.parentElement.closest('details');
    }
    return false;
}
function formText(el) {
    const box = el.closest('.phx-rule-ed, .phx-cast-edit, .phx-sec, .phx-mbody') || el.parentElement;
    return [...box.querySelectorAll('input.text_pole, textarea, select')].filter(x => x !== el && x.value && x.type !== 'file' && !x.matches(PRIVATE_FIELD) && !x.matches(FORM_SKIP) && !inClosedSpoiler(x)).slice(0, 30).map(x => `${labelOf(x)}: ${x.value}`).join('\n');
}
export function enhanceAssist(root, api) {
    root.querySelectorAll('textarea.text_pole').forEach(el => {
        if (el.matches(SKIP) || el.dataset.aienh) return; el.dataset.aienh = '1';
        const bar = document.createElement('span'); bar.className = 'phx-aibar';
        bar.innerHTML = '<button type="button" class="phx-aibtn" data-ai="suggest" title="✨ Suggest: the AI offers options to pick from">✨</button><button type="button" class="phx-aibtn" data-ai="generate" title="⚡ Generate: the AI writes it now">⚡</button>';
        el.insertAdjacentElement('afterend', bar);
        bar.addEventListener('click', async e => {
            const b = e.target.closest('[data-ai]'); if (!b) return; e.preventDefault(); e.stopPropagation();
            const label = labelOf(el); const form = formText(el); const redactLog = el.matches(PRIVATE_FIELD);
            if (b.dataset.ai === 'generate') { const v = await api.assistField({ label, value: el.value, form, mode: 'generate', redactLog }); if (v) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); } return; }
            const box = document.createElement('div'); box.className = 'phx-fill';
            box.innerHTML = `<h3>✨ ${esc(label)}</h3><label>Direction (optional) <input class="text_pole" data-dir placeholder="e.g. more formal, shorter, add a secret"></label><button class="menu_button" data-go>Get ideas</button><div data-opts></div>`;
            let opts = [];
            box.addEventListener('click', async ev => {
                if (!ev.target.closest('[data-go]')) return;
                opts = await api.assistField({ label, value: el.value, form, mode: 'suggest', direction: box.querySelector('[data-dir]').value.trim(), redactLog });
                box.querySelector('[data-opts]').innerHTML = opts.map((o, i) => `<div class="phx-fillrow"><label class="checkbox_label"><input type="checkbox" data-pick="${i}" ${i === 0 ? 'checked' : ''}> Option ${i + 1}</label><textarea class="text_pole" rows="2" data-opt="${i}">${esc(o)}</textarea></div>`).join('') + (opts.length ? '<small>Tick one to use it as is, or several to have the AI combine them.</small>' : '<small>No ideas came back.</small>');
            });
            const ok = await ctx().callGenericPopup(box, ctx().POPUP_TYPE.CONFIRM, '', { okButton: 'Use ticked', cancelButton: 'Cancel', wide: true, allowVerticalScrolling: true });
            if (!ok) return;
            const picks = [...box.querySelectorAll('[data-pick]:checked')].map(x => box.querySelector(`[data-opt="${x.dataset.pick}"]`).value.trim()).filter(Boolean);
            if (!picks.length) return;
            const v = picks.length === 1 ? picks[0] : await api.assistField({ label, value: el.value, form, mode: 'generate', picks, redactLog });
            if (v) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); }
        });
    });
}
