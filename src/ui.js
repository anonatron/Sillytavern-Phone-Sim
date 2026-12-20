// Settings drawer + the Phones manager (cast, portraits, wallpapers, colors, relationships, apps, memory, library).
import { esc, slug, GROUP_VIBES } from './engine.js';
import { emptyMemory, sanitizeJsonObject } from './memory.js';
import { DEFAULT_NARRATOR_DIRECTION } from './prompts.js';
import { renderWorldTab, renderEventsTab } from './ui-plot.js';
import { renderQuestsTab, renderLoreTab } from './ui-lore.js';
import { renderImagesTab } from './ui-images.js';
import { profileSection, profileChange, profileClick, renderNetworksTab, openFillPopup } from './ui-profiles.js';
import { peopleSection, peopleChange, peopleClick, duplicatesNote, duplicatesClick } from './ui-people.js';
import { kindIcon, kindOf, paletteFrom } from './profiles.js';
import { renderRulesTab } from './ui-rules.js';
import { renderAppsTab, installedChips } from './ui-apps.js';
import { renderCopilotTab } from './ui-copilot.js';
import { enhanceAssist } from './ui-assist.js';
import { IMAGE_USES, IMAGE_BACKENDS, IMAGE_APPROVAL } from './images.js';
import { STYLE_DIALS } from './style.js';
import { watcherPanel, watcherClick, watcherChange, relHistorySection } from './ui-watcher.js';
import { canonPanel, canonClick, canonChange } from './ui-canon.js';
import { npcPanel, npcClick, npcChange } from './ui-npcs.js';
import { renderWebTab, psychSection, psychChange, psychClick } from './ui-web.js';
import { pinDiff } from './watcher.js';
import { scrubAliases } from './names.js';
import { mountBudgetStrip, renderCostCenterTab, estBadge, estTitle } from './ui-budget.js';

const ctx = () => SillyTavern.getContext();
let API = null;

const REL_TYPES = ['close', 'friend', 'family', 'partner', 'crush', 'ex', 'work', 'rival', 'teacher', 'enemy'];
const FX = ['RAIN', 'SNOW', 'TEARS', 'BROKEN', 'HACK', 'GLITCH', 'EMO', 'FIGHT', 'LOWBATT', 'NOSIGNAL'];

function settingsHtml(s) {
    const rst = k => `<span class="phx-reset" data-reset="${k}" title="Reset to default">↺</span>`;
    const opt = (v, cur, label) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
    return `
<div class="phx-settings inline-drawer">
  <div class="inline-drawer-toggle inline-drawer-header"><b>📱 Phone Sim</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
  <div class="inline-drawer-content">
    <div class="phx-scope">
      <span>Changes apply to</span>
      <label><input type="radio" name="phx-scope" value="global" checked> All chats</label>
      <label><input type="radio" name="phx-scope" value="chat"> This chat only</label>
      <small data-ovcount></small>
      <button class="menu_button phx-mini" data-ui="ovclear" title="Use the all-chats value for everything in this chat">↺ Clear this chat's overrides</button>
    </div>
    <small class="phx-scope-note">Settings marked <span class="phx-ovdot">●</span> are set for this chat only (stored with the chat's phone memory). Click the dot to go back to the all-chats value.</small>
    <label class="checkbox_label"><input type="checkbox" data-s="enabled" ${s.enabled ? 'checked' : ''}> Enable Phone Sim</label>
    <div class="phx-row">
      <button class="menu_button" data-ui="open">📱 Open phone</button>
      <button class="menu_button" data-ui="manage">⚙ Phones & cast</button>
      <button class="menu_button" data-ui="scan" data-est-title="scan" title="${esc(estTitle(API, 'scan'))}">🔍 Detect cast</button>
    </div>

    <h4>💰 Cost Center</h4>
    <div id="phx-budget"></div>

    <h4>🎭 Narrative style</h4>
    <small>How your story is told. The narrator gets a short guide built from these, and the phone's defaults follow them. You can still change any setting by hand.</small>
    <div class="phx-grid2 phx-style">${Object.entries(STYLE_DIALS).map(([k, d]) => `<label>${d.label} <select class="text_pole" data-s="style.${k}">${d.options.map(([v, l]) => opt(v, (s.style || {})[k], l)).join('')}</select><small class="phx-dim" data-stdesc="${k}"></small></label>`).join('')}</div>
    <div class="phx-note" data-styletier></div>
    <label class="checkbox_label"><input type="checkbox" data-s="style.inject" ${(s.style || {}).inject !== false ? 'checked' : ''}> Send the style guide to the narrator</label>
    <div class="phx-grid2">
      <label>Active POV <small>(this chat; separate from the pop-out phone)</small><select class="text_pole" data-ui="activePov"><option value="">(auto)</option></select></label>
      <label>Psychology &amp; beliefs <select class="text_pole" data-s="web.psychology">${opt('auto', (s.web || {}).psychology || 'auto', 'Auto (follows style)')}${opt('on', (s.web || {}).psychology || 'auto', 'Always on')}${opt('off', (s.web || {}).psychology || 'auto', 'Off')}</select></label>
    </div>
    <label class="checkbox_label"><input type="checkbox" data-ui="povLocked"> Lock active POV (ignore POV markers in new replies)</label>
    <label class="checkbox_label" title="Withhold other characters' private texts, inner worlds, narrator-only lore and hidden continuity when no POV is set or outside the active POV."><input type="checkbox" data-s="style.strictPov" ${(s.style || {}).strictPov ? 'checked' : ''}> Strict POV firewall (no head-hopping or off-POV leaks)</label>
    <label class="checkbox_label" title="Off (recommended): prompts receive only compiled non-spoiler safe briefs, never raw secrets, mystery truths, or locked-thread premises."><input type="checkbox" data-s="web.rawSecrets" ${(s.web || {}).rawSecrets ? 'checked' : ''}> Send raw secrets &amp; mystery truths to prompts (higher leak risk)</label>
    <label class="checkbox_label" title="On: tells the AI the exact secret real name to avoid (helpful if a card or lorebook already writes it). Off: keeps the real name out of prompts."><input type="checkbox" data-s="names.tellReal" ${(s.names || {}).tellReal === true ? 'checked' : ''}> Tell AIs exact secret real names to avoid</label>
    <label class="checkbox_label"><input type="checkbox" data-s="names.leakToast" ${(s.names || {}).leakToast !== false ? 'checked' : ''}> Warn with a toast if a secret name or mystery identity slips</label>
    <label>Locked plot lines <small>(this chat only; one per line. Use <code>label :: hidden premise</code> to keep the premise out of prompts. For 1-click locks, arc promotion &amp; multi-party threads, open <b>Phones &amp; cast → 🧩 Plot Arcs → Threads &amp; Locks</b>.)</small><textarea class="text_pole" rows="3" data-ui="locked" placeholder="e.g. The anonymous letters :: sent by the harbourmaster"></textarea></label>
    <h4>Phone AI (separate call)</h4>
    <label class="checkbox_label"><input type="checkbox" data-s="ai.enabled" ${s.ai.enabled ? 'checked' : ''}> Use the phone AI</label>
    <label class="checkbox_label"><input type="checkbox" data-s="ai.auto" ${s.ai.auto ? 'checked' : ''}> Run it automatically on new &lt;phone&gt; tags</label>
    <label class="checkbox_label" title="Pauses background automations, watcher, feeds, memories, outreach, and off-screen AI calls. Automatic &lt;phone&gt; tag expansion stays controlled by the toggle above, and manual clicks still run."><input type="checkbox" data-s="ai.pauseBackground" ${s.ai.pauseBackground ? 'checked' : ''}> Pause all background AI</label>
    <label>API for phone calls
      <select class="text_pole" data-s="ai.source">${opt('main', s.ai.source, 'Same as chat (current API)')}${opt('profile', s.ai.source, 'Connection profile')}${opt('custom', s.ai.source, 'Custom OpenAI-compatible endpoint')}</select></label>
    <div class="phx-src phx-src-profile"><label>Connection profile <select class="text_pole" id="phx_profile"></select></label>
      <label class="checkbox_label"><input type="checkbox" data-s="ai.usePreset" ${s.ai.usePreset ? 'checked' : ''}> Use the profile's sampler preset</label></div>
    <div class="phx-src phx-src-custom">
      <label>Endpoint URL <input class="text_pole" data-s="ai.customUrl" placeholder="https://openrouter.ai/api/v1" value="${esc(s.ai.customUrl)}"></label>
      <label>Model <input class="text_pole" data-s="ai.customModel" placeholder="e.g. anthropic/claude-sonnet-4.5" value="${esc(s.ai.customModel)}"></label>
      <label>API key <input class="text_pole" type="password" data-s="ai.customKey" value="${esc(s.ai.customKey)}"></label>
      <small>The key is stored in your SillyTavern settings file (plain text). Requests go through your ST server, so any OpenAI-compatible service works.</small></div>
    <div class="phx-grid2">
      <label>Expansion <select class="text_pole" data-s="ai.expansion">${opt('faithful', s.ai.expansion, 'Faithful (only the narrator\'s texts)')}${opt('light', s.ai.expansion, 'Light (small realistic touches)')}${opt('rich', s.ai.expansion, 'Rich (extra texts, calls, app content)')}</select></label>
      <label>Story messages sent <input class="text_pole" type="number" min="0" max="40" data-s="ai.contextMessages" value="${s.ai.contextMessages}"></label>
      <label>Max reply tokens <input class="text_pole" type="number" min="300" max="200000" step="100" data-s="ai.maxTokens" value="${s.ai.maxTokens}"></label>
      <label title="Building or editing an app with AI. Bigger apps need more. Set it as high as your API allows. Every other kind of call has its own limit in Phones & cast → 💰 Cost Center.">Max tokens for building apps <input class="text_pole" type="number" min="1000" max="200000" step="1000" data-s="ai.appTokens" value="${s.ai.appTokens}"></label>
      <label>Temperature (custom) <input class="text_pole" type="number" min="0" max="2" step="0.05" data-s="ai.temperature" value="${s.ai.temperature}"></label>
    </div>
    <label class="checkbox_label"><input type="checkbox" data-s="ai.replies" ${s.ai.replies ? 'checked' : ''}> Contacts answer when you text from the phone</label>
    <label class="checkbox_label"><input type="checkbox" data-s="ai.calls" ${s.ai.calls ? 'checked' : ''}> Contacts can pick up when you call</label>
    <label class="checkbox_label"><input type="checkbox" data-s="ai.search" ${s.ai.search ? 'checked' : ''}> Browser searches return in-story results</label>

    <h4>Narrator</h4>
    <label class="checkbox_label"><input type="checkbox" data-s="narrator.inject" ${s.narrator.inject ? 'checked' : ''}> Teach the narrator the &lt;phone&gt; tag</label>
    <label class="checkbox_label"><input type="checkbox" data-s="narrator.recap" ${s.narrator.recap ? 'checked' : ''}> Remind the narrator of recent texts + continuity notes</label>
    <label class="checkbox_label"><input type="checkbox" data-s="narrator.legacyTags" ${s.narrator.legacyTags ? 'checked' : ''}> Also render v3 <code>[[PHONE:…]]</code> / <code>[[INTERNAL:…]]</code> code blocks</label>
    <label class="checkbox_label" title="Splits stable rules, world/dynamics, and immediate phone updates across three depths so deeper prompts stay cache-friendly and less intrusive."><input type="checkbox" data-s="narrator.tiered" ${s.narrator.tiered !== false ? 'checked' : ''}> Tiered injection depths (static / world / immediate)</label>
    <div class="phx-grid2">
      <label>Immediate depth <input class="text_pole" type="number" min="0" max="20" data-s="narrator.depth" value="${esc(s.narrator.depth)}"></label>
      <label>Recap lines <input class="text_pole" type="number" min="0" max="40" data-s="narrator.recapLines" value="${esc(s.narrator.recapLines)}"></label>
      <label>World / dynamics depth <input class="text_pole" type="number" min="0" max="30" data-s="narrator.worldDepth" value="${esc(s.narrator.worldDepth ?? 4)}"></label>
      <label>Static rules depth <input class="text_pole" type="number" min="0" max="40" data-s="narrator.staticDepth" value="${esc(s.narrator.staticDepth ?? 6)}"></label>
    </div>
    <label class="checkbox_label" title="Every N story replies, the narrator sees the latest lines of a group chat that someone in the scene belongs to, so they can check it, reply or react on screen"><input type="checkbox" data-s="narrator.groupBeat" ${s.narrator.groupBeat ? 'checked' : ''}> Group chat beats in the scene</label>
    <div class="phx-grid2">
      <label>Every N replies <input class="text_pole" type="number" min="1" max="50" data-s="narrator.groupBeatEvery" value="${s.narrator.groupBeatEvery}"></label>
      <label>Lines shown <input class="text_pole" type="number" min="2" max="15" data-s="narrator.groupBeatLines" value="${s.narrator.groupBeatLines}"></label>
    </div>
    <label>Narrator direction <textarea class="text_pole" rows="7" data-s="narrator.direction">${esc(s.narrator.direction)}</textarea></label>
    <button class="menu_button" data-ui="resetdir">Reset direction</button>

    <h4>Story &amp; context</h4>
    <small>What counts as a story event, how phone activity is handed to the narrator, and how the scene is read. <b>↺</b> restores the shipped default.</small>
    <label class="checkbox_label"><input type="checkbox" data-s="story.countTexts" ${s.story.countTexts ? 'checked' : ''}> Texts and calls I make count as story ${rst('story.countTexts')}</label>
    <label class="checkbox_label"><input type="checkbox" data-s="story.countMinor" ${s.story.countMinor ? 'checked' : ''}> Likes, shares, searches always count (otherwise only with 🎭 Act as character) ${rst('story.countMinor')}</label>
    <label class="checkbox_label"><input type="checkbox" data-s="story.queue" ${s.story.queue ? 'checked' : ''}> Hand phone activity to the narrator (Story Queue) ${rst('story.queue')}</label>
    <label class="checkbox_label"><input type="checkbox" data-s="story.holdOffScene" ${s.story.holdOffScene ? 'checked' : ''}> Hold off-scene queue items until a participant is present ${rst('story.holdOffScene')}</label>
    <label class="checkbox_label"><input type="checkbox" data-s="story.desStrict" ${s.story.desStrict ? 'checked' : ''}> Strict DES presence (only DES-listed + pinned + POV count as present) ${rst('story.desStrict')}</label>
    <div class="phx-grid2">
      <label>Hand-off style ${rst('story.queueStyle')}<select class="text_pole" data-s="story.queueStyle">${opt('compact', s.story.queueStyle, 'Compact notes (no extra call)')}${opt('woven', s.story.queueStyle, 'Woven prose (one small phone AI call)')}</select></label>
      <label>Hand-off budget (items per turn) ${rst('story.queueBudget')}<input class="text_pole" type="number" min="0" max="30" data-s="story.queueBudget" value="${esc(s.story.queueBudget)}"></label>
      <label>Scene window (messages read) ${rst('story.sceneWindow')}<input class="text_pole" type="number" min="1" max="30" data-s="story.sceneWindow" value="${s.story.sceneWindow}"></label>
      <label>Characters ranked into context ${rst('story.sceneTopK')}<input class="text_pole" type="number" min="1" max="15" data-s="story.sceneTopK" value="${s.story.sceneTopK}"></label>
      <label>Recap covers ${rst('story.recapScope')}<select class="text_pole" data-s="story.recapScope">${opt('scene', s.story.recapScope, 'Chats of characters in the scene')}${opt('all', s.story.recapScope, 'All recent chats')}</select></label>
    </div>
    <label class="checkbox_label"><input type="checkbox" data-s="story.badge" ${s.story.badge ? 'checked' : ''}> Show the 📱 queue badge next to the Send button ${rst('story.badge')}</label>

    <h4>🌤 Weather &amp; story date</h4>
    <div class="phx-grid2">
      <label class="checkbox_label"><input type="checkbox" data-s="weather.enabled"> Weather app on every phone</label>
      <label class="checkbox_label"><input type="checkbox" data-s="weather.inject"> Tell the narrator today's weather and the next days</label>
      <label>Update every <span class="phx-row"><input class="text_pole" type="number" min="1" max="50" data-s="weather.every" style="width:70px"> turns</span></label>
      <label>Days ahead in the narrator note <input class="text_pole" type="number" min="0" max="6" data-s="weather.ahead"></label>
      <label>Units <select class="text_pole" data-s="weather.units"><option value="C">°C</option><option value="F">°F</option></select></label>
      <label>Climate <select class="text_pole" data-s="weather.climate"><option value="auto">Guess from the location</option><option value="temperate">Temperate</option><option value="coastal">Coastal / mild</option><option value="continental">Continental (cold winters)</option><option value="desert">Desert</option><option value="tropical">Tropical</option><option value="subarctic">Subarctic</option></select></label>
      <label>Hemisphere <small>(for season triggers)</small><select class="text_pole" data-s="weather.hemisphere"><option value="north">Northern</option><option value="south">Southern</option></select></label>
      <label class="checkbox_label phx-span2"><input type="checkbox" data-s="weather.askStart"> Ask for the story's start date (MM-DD, 24 h time, weekday) when a chat has none</label>
    </div>
    <small>No AI call: today follows the DES tracker when it has weather, and the forecast shifts gradually with the season. Rain, storms, snow, sleet and hail never last two days in a row. Set the start date from the phone's Settings app (📅 Story start date).</small>
    <h4>⚡ Automations</h4>
    <small>Everything that happens on the phones by itself: events, rules, app activity and outreach, with when each one runs and whether it's ready. Switch them on or off here; edit them in <b>Phones & cast → ⚡ Automations</b>.</small>
    <div id="phx-autos"></div>
    <div class="phx-row"><button class="menu_button" data-ui="autoedit">⚡ Open the Automations editor</button></div>
    <label class="checkbox_label"><input type="checkbox" data-s="automations.combine"> Automations due on the same message share one call</label>
    <label class="checkbox_label" title="Runs off-screen life, character memories, and shared feeds after the narrator reply arrives instead of blocking before send."><input type="checkbox" data-s="automations.afterReply"> Run heavy background jobs after the reply</label>
    <label>Max tokens for a shared call <small>(0 = their total)</small><input class="text_pole" type="number" min="0" max="200000" step="100" data-s="automations.combinedMax"></label>
    <details class="phx-adv"><summary>Advanced: limits and defaults</summary>
    <b>Events</b>
        <label class="checkbox_label"><input type="checkbox" data-s="events.enabled" ${s.events.enabled ? 'checked' : ''}> Let events fire before my turns ${rst('events.enabled')}</label>
    <div class="phx-grid2">
      <label>Events per turn (max) ${rst('events.perTurn')}<input class="text_pole" type="number" min="1" max="5" data-s="events.perTurn" value="${s.events.perTurn}"></label>
      <label>Events per story day (max, 0 = no cap) ${rst('events.perDay')}<input class="text_pole" type="number" min="0" max="20" data-s="events.perDay" value="${s.events.perDay}"></label>
      <label>New events: token limit ${rst('events.tokens')}<input class="text_pole" type="number" min="200" max="200000" step="100" data-s="events.tokens" value="${s.events.tokens}"></label>
      <label>New events: mode ${rst('events.mode')}<select class="text_pole" data-s="events.mode">${opt('approve', s.events.mode, 'Activate with approval')}${opt('surprise', s.events.mode, 'Surprise me')}${opt('suggest', s.events.mode, 'Suggest only')}</select></label>
      <label>New events: chance % ${rst('events.chance')}<input class="text_pole" type="number" min="1" max="100" data-s="events.chance" value="${s.events.chance}"></label>
      <label>New events: +% per miss ${rst('events.chanceStep')}<input class="text_pole" type="number" min="0" max="100" data-s="events.chanceStep" value="${s.events.chanceStep}"></label>
    </div>

    <b>📤 Outreach and contacts</b>
    <small>Profiles with <b>Outreach</b> switched on (Phones & cast → a profile) text, email, post or send newsletters on their own, by their own chance, limits and quiet hours.</small>
    <label class="checkbox_label"><input type="checkbox" data-s="outreach.enabled" ${s.outreach.enabled ? 'checked' : ''}> Let profiles reach out before my turns ${rst('outreach.enabled')}</label>
    <div class="phx-grid2">
      <label>Outreach per turn (max) ${rst('outreach.perTurn')}<input class="text_pole" type="number" min="1" max="5" data-s="outreach.perTurn" value="${s.outreach.perTurn}"></label>
      <label>Token limit per outreach ${rst('outreach.tokens')}<input class="text_pole" type="number" min="200" max="4000" step="100" data-s="outreach.tokens" value="${s.outreach.tokens}"></label>
      <label>Ask first? ${rst('outreach.mode')}<select class="text_pole" data-s="outreach.mode">${opt('surprise', s.outreach.mode, 'No, send silently')}${opt('approve', s.outreach.mode, 'Yes, ask before each one')}</select></label>
      <label>Contact generator: default count ${rst('outreach.contactsCount')}<input class="text_pole" type="number" min="1" max="15" data-s="outreach.contactsCount" value="${s.outreach.contactsCount}"></label>
      <label>AI fill: story messages to read ${rst('outreach.fillMessages')}<input class="text_pole" type="number" min="0" max="200" data-s="outreach.fillMessages" value="${s.outreach.fillMessages}"></label>
    </div>

    <b>⚡ Rules</b>
    <label class="checkbox_label"><input type="checkbox" data-s="rules.enabled" ${s.rules.enabled ? 'checked' : ''}> Let rules run before my turns ${rst('rules.enabled')}</label>
    <div class="phx-grid2">
      <label>Rules per turn (max) ${rst('rules.perTurn')}<input class="text_pole" type="number" min="1" max="5" data-s="rules.perTurn" value="${s.rules.perTurn}"></label>
      <label>Token limit per rule ${rst('rules.tokens')}<input class="text_pole" type="number" min="200" max="4000" step="100" data-s="rules.tokens" value="${s.rules.tokens}"></label>
      <label>Ask first? ${rst('rules.mode')}<select class="text_pole" data-s="rules.mode">${opt('surprise', s.rules.mode, 'No, run silently')}${opt('approve', s.rules.mode, 'Yes, ask before each one')}</select></label>
    </div>

    </details>

    <h4>📰 Shared feeds</h4>
    <small>Apps every phone shares. Each runs on its own schedule with its own token limit, writes everyday world-building, and never reveals plot unless an event made it public. Social and Jobs keep each phone's own items too.</small>
    ${[['news', '📰 News'], ['forum', '🗨️ Forum'], ['social', '📸 Social'], ['calendar', '🗓️ Calendar'], ['jobs', '💼 Jobs']].map(([k, l]) => { const ek = k === 'news' || k === 'forum' ? k : 'feed:' + k; return `<div class="phx-cadrow phx-feedrow"><div class="phx-row"><b style="flex:1">${l}</b>${estBadge(API, ek, { liveKey: ek })}<button class="menu_button phx-mini" data-feedrun="${k}" data-est-title="${ek}" title="${esc(estTitle(API, ek) || 'Run now')}">▶ Run now</button></div>
      <div class="phx-grid2"><label>When <select class="text_pole" data-s="feeds.schedule.${k}.mode"><option value="off">Off</option><option value="day">Once per story day</option><option value="every">Every N messages</option></select></label>
      <label>Every N messages <input class="text_pole" type="number" min="1" max="200" data-s="feeds.schedule.${k}.every"></label>
      <label>Max tokens <input class="text_pole" type="number" min="200" max="200000" step="100" data-s="feeds.schedule.${k}.tokens"></label>
      <label>Focus <small>(optional)</small><input class="text_pole" data-s="feeds.schedule.${k}.focus" placeholder="e.g. the upcoming festival"></label></div></div>`; }).join('')}

    <h4>🧠 Character memories</h4>
    <small>Every N messages, characters with Memories switched on (on their profile, with their own token limit) get lorebook entries for what they remember of the scenes they were in: one per detail, in their own biased view, only what they perceived. Everyone in the scene is done in one call. Entries go into this chat's lorebook (the one Memory Books uses); titles look like "2026-04-12 21:30: Sam remembers the rooftop argument".</small>
    <label class="checkbox_label"><input type="checkbox" data-s="memories.enabled" ${s.memories.enabled ? 'checked' : ''}> Write character memories ${rst('memories.enabled')}</label>
    <div class="phx-grid2">
      <label>Every N messages <input class="text_pole" type="number" min="1" max="200" data-s="memories.every"></label>
      <label>Look back at most (messages) <input class="text_pole" type="number" min="2" max="60" data-s="memories.maxMessages"></label>
      <label class="checkbox_label"><input type="checkbox" data-s="memories.approve"> Ask me first (they wait in Phones & cast → 🧠 Memory)</label>
      <label class="checkbox_label" title="Runs one separate call per character so each gets their own inner world and phone view without cross-leaking (uses more tokens)."><input type="checkbox" data-s="memories.perChar" ${s.memories.perChar ? 'checked' : ''}> One isolated call per character (prevents cross-leak)</label>
    </div>
    <div class="phx-row"><button class="menu_button phx-mini" data-ui="memrun" data-est-title="memories" title="${esc(estTitle(API, 'memories'))}">▶ Write memories now</button>${estBadge(API, 'memories', { liveKey: 'memories' })}<small data-memwho class="phx-dim"></small></div>

    <h4>🌒 Off-screen life</h4>
    <small>Two separate systems keep absent core characters moving. Untick “Include in off-screen life” on a character's profile to leave them out of both.</small>
    <div class="phx-arc-subbox">
      <b>📱 Live off-screen phone activity</b>
      <small>Every N messages, characters away from the scene (and optionally their networks) send isolated texts, group replies, and posts from their own motivations. They only know what they saw, were told, or read in public news.</small>
      <label class="checkbox_label"><input type="checkbox" data-s="offscreenLife.enabled" ${s.offscreenLife.enabled ? 'checked' : ''}> Enable live off-screen phone activity ${rst('offscreenLife.enabled')}</label>
      <div class="phx-grid2">
        <label>Every N messages <input class="text_pole" type="number" min="1" max="200" data-s="offscreenLife.every"></label>
        <label>People per run <input class="text_pole" type="number" min="1" max="6" data-s="offscreenLife.maxPeople"></label>
        <label>Away at least (messages) <input class="text_pole" type="number" min="1" max="200" data-s="offscreenLife.minAbsent"></label>
        <label>Max tokens <input class="text_pole" type="number" min="300" max="20000" step="100" data-s="offscreenLife.tokens"></label>
        <label class="checkbox_label"><input type="checkbox" data-s="offscreenLife.networks"> Their networks join in (NPCs and entities around them)</label>
        <label class="checkbox_label"><input type="checkbox" data-s="offscreenLife.images"> Allow a picture</label>
      </div>
      <div class="phx-row"><button class="menu_button phx-mini" data-ui="offrun" data-est-title="offscreen-life" title="${esc(estTitle(API, 'offscreen-life'))}">▶ Run live off-screen phones now</button>${estBadge(API, 'offscreen-life', { liveKey: 'offscreen-life' })}<small data-offwho class="phx-dim"></small></div>
    </div>
    ${(() => { const ns = API && API.npcSettings ? API.npcSettings() : Object.assign({ offscreen: 'auto', offscreenMax: 3 }, s.npcs || {}); return `<div class="phx-arc-subbox">
      <b>📝 Daily off-screen summary</b>
      <small>Once per story day, writes 1 short continuity line per absent core character (no phone screens or texts). Automatically skips anyone already covered that day by live off-screen phone activity.</small>
      <div class="phx-grid2">
        <label>Mode <select class="text_pole" data-s="npcs.offscreen">${opt('auto', ns.offscreen, 'Auto (with Immersive style)')}${opt('on', ns.offscreen, 'On')}${opt('off', ns.offscreen, 'Off')}</select></label>
        <label>Max people per day <input class="text_pole" type="number" min="0" max="12" data-s="npcs.offscreenMax" value="${esc(ns.offscreenMax)}"></label>
      </div>
      <div class="phx-row"><button class="menu_button phx-mini" data-ui="offdayrun" data-est-title="offscreen" title="${esc(estTitle(API, 'offscreen'))}">▶ Run daily summary now</button>${estBadge(API, 'offscreen', { liveKey: 'offscreen' })}<small data-offdaywho class="phx-dim"></small></div>
    </div>`; })()}

    <h4>🔌 Integrations</h4>
    <small>Status for this chat is in <b>Phones & cast → 🧭 Co-pilot</b>.</small>
    <label class="checkbox_label"><input type="checkbox" data-s="integrations.bunnymo.enabled" ${s.integrations.bunnymo.enabled ? 'checked' : ''}> 🐰 BunnyMo / CarrotKernel: read &lt;BunnymoTags&gt; from the chat and active lorebooks ${rst('integrations.bunnymo.enabled')}</label>
    <div class="phx-grid2">
      <label class="checkbox_label"><input type="checkbox" data-s="integrations.bunnymo.autoAttach" ${s.integrations.bunnymo.autoAttach ? 'checked' : ''}> Attach tags to matching profiles automatically</label>
      <label class="checkbox_label"><input type="checkbox" data-s="integrations.bunnymo.useInPrompts" ${s.integrations.bunnymo.useInPrompts ? 'checked' : ''}> Give the tags to the phone AI (texting voice, outreach, fills)</label>
      <label class="checkbox_label"><input type="checkbox" data-s="integrations.bunnymo.writeForNew" ${s.integrations.bunnymo.writeForNew ? 'checked' : ''}> Write tags for generated contacts</label>
    </div>
    <label>🔭 TunnelVision: skip lorebook keywords (the main model browses Phone Sim's well-titled entries itself) ${rst('integrations.tunnel.mode')}<select class="text_pole" data-s="integrations.tunnel.mode">${opt('auto', s.integrations.tunnel.mode, 'Automatically when TunnelVision is installed')}${opt('on', s.integrations.tunnel.mode, 'Always')}${opt('off', s.integrations.tunnel.mode, 'Never (always write keywords)')}</select></label>
    <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.enabled" ${s.integrations.des.enabled ? 'checked' : ''}> 💀 Doom's Enhancement Suite: read its scene tracker ${rst('integrations.des.enabled')}</label>
    <div class="phx-grid2">
      <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.clock" ${s.integrations.des.clock ? 'checked' : ''}> Its time and date drive the story clock</label>
      <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.scene" ${s.integrations.des.scene ? 'checked' : ''}> Characters it lists as present count as in the scene</label>
      <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.weather" ${s.integrations.des.weather ? 'checked' : ''}> Its weather feeds events, rules and picture variants</label>
      <label class="checkbox_label"><input type="checkbox" data-s="integrations.des.location" ${s.integrations.des.location ? 'checked' : ''}> Its location feeds events and rules</label>
    </div>
    <small>Its saved portraits are used as avatar fallbacks. Phone quests are never copied into its quest list: they're reader-only, and its list is shown to the narrator.</small>

    <h4>🎨 Pictures <small>(off by default)</small></h4>
    <small>Generates the photos people send, social-post and news pictures, and (on request) portraits and wallpapers. Uses SillyTavern's Image Generation extension (set it up under Extensions → Image Generation) or an OpenAI-compatible image endpoint. Pictures and their prompts are listed in <b>Phones & cast → 🎨 Pictures</b>.</small>
    <label class="checkbox_label"><input type="checkbox" data-s="images.enabled" ${s.images.enabled ? 'checked' : ''}> Generate pictures ${rst('images.enabled')}</label>
    <div class="phx-grid2">
      <label>Generator ${rst('images.backend')}<select class="text_pole" data-s="images.backend">${IMAGE_BACKENDS.map(([v, l]) => opt(v, s.images.backend, l)).join('')}</select></label>
      <label>Before generating ${rst('images.approval')}<select class="text_pole" data-s="images.approval">${IMAGE_APPROVAL.map(([v, l]) => opt(v, s.images.approval, l)).join('')}</select></label>
      <label>Image endpoint URL (custom) <input class="text_pole" data-s="images.customUrl" placeholder="https://api.openai.com/v1" value="${esc(s.images.customUrl)}"></label>
      <label>Image model (custom) <input class="text_pole" data-s="images.customModel" placeholder="e.g. gpt-image-1" value="${esc(s.images.customModel)}"></label>
      <label>Image API key (custom) <input class="text_pole" type="password" data-s="images.customKey" value="${esc(s.images.customKey)}"></label>
      <label>Size (custom) ${rst('images.size')}<input class="text_pole" data-s="images.size" value="${esc(s.images.size)}"></label>
      <label>Pictures per turn (max) ${rst('images.perTurn')}<input class="text_pole" type="number" min="0" max="10" data-s="images.perTurn" value="${s.images.perTurn}"></label>
      <label>Pictures per story day (max, 0 = no cap) ${rst('images.perDay')}<input class="text_pole" type="number" min="0" max="50" data-s="images.perDay" value="${s.images.perDay}"></label>
      <label>Prompts written by ${rst('images.promptMode')}<select class="text_pole" data-s="images.promptMode">${opt('ai', s.images.promptMode, 'The phone AI (uses looks + story)')}${opt('template', s.images.promptMode, 'A template (style + photo id + look)')}</select></label>
    </div>
    <label>Style (added to every prompt) ${rst('images.style')}<input class="text_pole" data-s="images.style" value="${esc(s.images.style)}"></label>
    <label>Negative prompt ${rst('images.negative')}<input class="text_pole" data-s="images.negative" value="${esc(s.images.negative)}"></label>
    <span class="phx-chips">${IMAGE_USES.map(([v, l]) => `<label class="checkbox_label"><input type="checkbox" data-s="images.uses.${v}" ${s.images.uses[v] ? 'checked' : ''}>${esc(l)}</label>`).join('')}</span>
    <label class="checkbox_label"><input type="checkbox" data-s="images.queue" ${s.images.queue ? 'checked' : ''}> Also add each new photo to the Story Queue ${rst('images.queue')}</label>

    <h4>👁 Read pictures (for naming)</h4>
    <small>Off: pictures are named only from your words or file names that already describe them. On: ✨ Name with AI sends a small copy of each picture to an image-capable model so the name matches what is in it. Costs more per picture.</small>
    <label class="checkbox_label"><input type="checkbox" data-s="vision.enabled" ${s.vision.enabled ? 'checked' : ''}> Images in AI calls (read pictures to name them)</label>
    <div class="phx-grid2">
      <label>Picture reader <select class="text_pole" data-s="vision.source">${opt('custom', s.vision.source, 'Custom OpenAI-compatible endpoint')}${opt('profile', s.vision.source, 'Connection profile')}${opt('st', s.vision.source, 'SillyTavern Image Captioning (Multimodal)')}</select></label>
      <div class="phx-vsrc phx-vsrc-profile"><label>Connection profile <select id="phx_vprofile" class="text_pole"></select></label></div>
      <label class="phx-vsrc phx-vsrc-custom">Endpoint URL <input class="text_pole" data-s="vision.customUrl" placeholder="${esc(s.ai.customUrl || 'https://api.openai.com/v1')} (blank = phone AI's)" value="${esc(s.vision.customUrl)}"></label>
      <label class="phx-vsrc phx-vsrc-custom">Model <input class="text_pole" data-s="vision.customModel" placeholder="e.g. gpt-4o-mini" value="${esc(s.vision.customModel)}"></label>
      <label class="phx-vsrc phx-vsrc-custom">API key <input class="text_pole" type="password" data-s="vision.customKey" value="${esc(s.vision.customKey)}"></label>
    </div>
    <div class="phx-row"><span class="phx-vstat"></span><button class="menu_button" data-ui="vtest">Test</button></div>

    <h4>Display</h4>
    <label>Date stamps between messages ${rst('dateStamps')}<select class="text_pole" data-s="dateStamps">${opt('both', s.dateStamps, 'Story day and date (Day 3 · Fri, Mar 6)')}${opt('day', s.dateStamps, 'Story day only (Day 3)')}${opt('date', s.dateStamps, 'Date only (when the story gives one)')}${opt('off', s.dateStamps, 'Off')}</select></label>
    <label class="checkbox_label" title="Off: characters the AI finds in the story are marked new until you keep them (Pictures or Characters tab)"><input type="checkbox" data-s="autoAcceptCast" ${s.autoAcceptCast ? 'checked' : ''}> Add newly found characters without asking</label>
    <label class="checkbox_label" title="The phone AI sees a short list of your existing photos and uses one when someone shares a picture"><input type="checkbox" data-s="photos.offerToAI" ${s.photos.offerToAI ? 'checked' : ''}> Offer my existing photos to the phone AI</label>
    <div class="phx-grid2"><label title="1 = original size">Phone text size <input class="text_pole" type="number" min="0.8" max="1.8" step="0.05" data-s="phoneLook.textSize" value="${esc((s.phoneLook || {}).textSize ?? 1.15)}"></label>
    <label title="0 = clear glass, 0.9 = nearly solid">Bubble frost (0 to 0.9) <input class="text_pole" type="number" min="0" max="0.9" step="0.05" data-s="phoneLook.frost" value="${esc((s.phoneLook || {}).frost ?? 0.55)}"></label></div>
    <label class="checkbox_label"><input type="checkbox" data-s="fx" ${s.fx ? 'checked' : ''}> Screen effects (rain, cracks, glitch, overlays, buzz) — also the FX switch on the phone</label>
    <label class="checkbox_label"><input type="checkbox" data-s="inline" ${s.inline ? 'checked' : ''}> Show phones inside chat messages</label>
    <label class="checkbox_label"><input type="checkbox" data-s="showChip" ${s.showChip ? 'checked' : ''}> Show the 📱 card above each phone</label>
    <label class="checkbox_label"><input type="checkbox" data-s="autoPopout" ${s.autoPopout ? 'checked' : ''}> Pop the phone out on new phone events</label>
    <label class="checkbox_label"><input type="checkbox" data-s="liveReveal" ${s.liveReveal ? 'checked' : ''}> Live delivery (newest texts arrive one by one)</label>
    <label class="checkbox_label"><input type="checkbox" data-s="autoWeather" ${s.autoWeather ? 'checked' : ''}> Rain/snow in the narration shows on the screen</label>
    <label class="checkbox_label"><input type="checkbox" data-s="autoHackFx" ${s.autoHackFx ? 'checked' : ''}> 'unknown' senders add the hacked effect</label>
    <div class="phx-grid2">
      <label>Inline phones in last N messages <input class="text_pole" type="number" min="1" max="20" data-s="inlineLast" value="${s.inlineLast}"></label>
      <label>Texts visible before "Show earlier" <input class="text_pole" type="number" min="2" max="30" data-s="phoneLinesVisible" value="${s.phoneLinesVisible}"></label>
      <label>Background chats in Messages <input class="text_pole" type="number" min="0" max="8" data-s="flavorChats" value="${s.flavorChats}"></label>
      <label>Older chats on each phone <select class="text_pole" data-s="fillerMode">${[['ai', '✨ Written per character by the phone AI (one call per phone)'], ['canned', 'Quick generic lines (no AI)'], ['off', 'None']].map(([v, l]) => `<option value="${v}" ${(s.fillerMode || 'ai') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Default phone (POV) <input class="text_pole" data-s="defaultPov" placeholder="auto" value="${esc(s.defaultPov)}"></label>
    </div>

    <h4>Custom actions</h4>
    <small>Buttons under the pop-out phone. One per line: <code>label | what should happen</code>. <code>{{pov}}</code> = whose phone is open.</small>
    <textarea class="text_pole" rows="6" data-ui="actions">${esc((s.actions || []).map(a => a.label + ' | ' + a.prompt).join('\n'))}</textarea>

    <h4>Images</h4>
    <small>Blank base = this SillyTavern's <code>user/images/</code>. Layout: one folder per chat, <code>PhoneSim_chat_&lt;chat id&gt;/</code>, plus <code>PhoneSim_library/</code> for what every chat shares. File names start with the owner: <code>&lt;id&gt;__profile__avatar.png</code>, <code>&lt;id&gt;__SELFIE__gym-mirror.jpg</code>, <code>_shared__meme__….gif</code>. The paths below are only the last fallback. <code>{id}</code> = character or item id, <code>{owner}</code> = whose photo it is. Without a phone portrait, the matching SillyTavern card or persona avatar is used; without a wallpaper, the current chat background. Portraits/wallpapers set per character in "Phones & cast" win over all of these.</small>
    <button class="menu_button" data-ui="resetpaths">↺ Reset paths to the standard layout</button>
    <label>Image base URL <input class="text_pole" data-s="imgBase" placeholder="(auto)" value="${esc(s.imgBase)}"></label>
    ${Object.entries(s.paths).map(([k, v]) => `<label>${esc(k)} <input class="text_pole" data-path="${esc(k)}" value="${esc(v)}"></label>`).join('')}
  </div>
</div>`;
}

function setPath(obj, path, val) { const ks = path.split('.'); let o = obj; ks.slice(0, -1).forEach(k => { o = o[k]; }); o[ks[ks.length - 1]] = val; }
function getPath(obj, path) { return path.split('.').reduce((o, k) => o && o[k], obj); }

/** Show which settings are overridden for this chat. */
function markOverrides(wrap) {
    if (!API) return;
    wrap.querySelectorAll('[data-s]').forEach(el => {
        const key = el.dataset.s; const host = el.closest('label') || el.parentNode;
        let dot = host.querySelector(`:scope > .phx-ovdot[data-ovclear="${key}"]`);
        const on = API.isOverridden(key);
        if (on && !dot) { dot = document.createElement('span'); dot.className = 'phx-ovdot'; dot.dataset.ovclear = key; dot.title = 'Set for this chat only. Click to use the all-chats value.'; dot.textContent = '●'; host.insertBefore(dot, host.firstChild); }
        if (!on && dot) dot.remove();
    });
    const n = API.overrideCount(); const c = wrap.querySelector('[data-ovcount]'); if (c) c.textContent = n ? `${n} set for this chat` : '';
    const sc = wrap.querySelector(`input[name="phx-scope"][value="${API.state.settingsScope || 'global'}"]`); if (sc) sc.checked = true;
    wrap.classList.toggle('is-chatscope', API.state.settingsScope === 'chat');
}
/** Re-read every drawer input from settings (after the phone's Settings app changed something). */
/** v4.35: every h4 section of the drawer folds; open/closed is remembered. */
function collapseSections(root) {
    const box = root.querySelector('.inline-drawer-content'); if (!box) return;
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('phx-drawer-open') || '{}'); } catch (e) { /* */ }
    let cur = null;
    for (const el of [...box.children]) {
        if (el.tagName === 'H4') {
            const d = document.createElement('details'); d.className = 'phx-dsec'; const key = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40); d.dataset.key = key;
            d.open = key in saved ? !!saved[key] : /Budget|Cost Center|Automations/.test(key);
            const sm = document.createElement('summary'); sm.innerHTML = el.innerHTML; d.appendChild(sm); el.replaceWith(d); cur = d; continue;
        }
        if (cur) cur.appendChild(el);
    }
    box.addEventListener('toggle', e => { const d = e.target; if (!d.classList || !d.classList.contains('phx-dsec')) return; saved[d.dataset.key] = d.open; try { localStorage.setItem('phx-drawer-open', JSON.stringify(saved)); } catch (x) { /* */ } }, true);
}
/** v4.35: one overview of every automation, with on/off switches. */
function autosHtml(api) {
    let rows = []; try { rows = api.automationRows(); } catch (e) { return '<small>Open a chat to see its automations.</small>'; }
    if (!rows.length) return '<small>No automations in this chat yet. Open the editor to add one, start from a template, or ask the AI for ideas.</small>';
    const kinds = { event: '📣 Event', rule: '⚡ Rule', cadence: '🔁 App activity', outreach: '📤 Outreach', offlife: '🌒 Live phones', offday: '📝 Daily summary' };
    return `<table class="phx-dash phx-autotab"><tr><th></th><th>Automation</th><th>Runs when</th><th>Now</th><th>Max tok</th></tr>${rows.map(r => `<tr class="${r.on ? '' : 'is-off'}"><td><input type="checkbox" data-auton="${esc(r.kind + '|' + r.id)}" ${r.on ? 'checked' : ''}></td>
      <td><a href="#" data-autoopen="${esc(r.kind + '|' + r.id)}">${esc(r.icon)} ${esc(r.name)}</a><br><small class="phx-dim">${esc(kinds[r.kind] || r.kind)}${r.runs ? ` · ran ${r.runs}×` : ''}</small></td>
      <td><small>${esc(r.when)}</small></td><td><small>${esc(r.on ? r.status : 'off')}</small></td><td><small>${esc(r.tokens)}</small></td></tr>`).join('')}</table>
      <div class="phx-row"><button class="menu_button phx-mini" data-ui="autorefresh">↻ Refresh</button></div>`;
}
export function syncSettingsUi() {
    const wrap = document.getElementById('phx-settings-root'); if (!wrap || !API) return; const s = API.S();
    wrap.querySelectorAll('[data-s]').forEach(el => { const v = getPath(s, el.dataset.s); if (el.type === 'checkbox') el.checked = !!v; else if (document.activeElement !== el) el.value = v ?? ''; });
    wrap.querySelectorAll('[data-est]').forEach(el => { try { const e = API.estimateCall(el.dataset.est); if (e) { el.textContent = e.badge; el.title = estTitle(API, el.dataset.est); } } catch (x) { /* */ } });
    wrap.querySelectorAll('[data-est-title]').forEach(el => { const tip = estTitle(API, el.dataset.estTitle); if (tip) el.title = tip; });
    markOverrides(wrap); styleNote(wrap);
}
export async function initSettingsUi(api) {
    API = api;
    const s = api.S();
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    const wrap = document.createElement('div'); wrap.id = 'phx-settings-root'; wrap.innerHTML = settingsHtml(s); host.appendChild(wrap);
    collapseSections(wrap); syncSettingsUi();
    const autosDraw = () => { const el = wrap.querySelector('#phx-autos'); if (el) el.innerHTML = autosHtml(api); };
    API.redrawAutos = autosDraw; autosDraw();
    wrap.addEventListener('change', e => {
        const t = e.target;
        if (t.dataset.auton) { api.setAutomationOn(t.dataset.auton, t.checked); autosDraw(); syncSettingsUi(); return; }
        if (/^feeds\.schedule\./.test(t.dataset.s || '')) setTimeout(() => { const sc = s.feeds.schedule; s.feeds.newsDaily = sc.news.mode === 'day'; s.feeds.forumDaily = sc.forum.mode === 'day'; api.saveSettings(); api.rebuildEngine(); api.refreshPopout(); }, 0);
    });
    wrap.addEventListener('click', e => {
        const f = e.target.closest('[data-feedrun]'); if (f) { e.preventDefault(); api.runSharedFeed(f.dataset.feedrun, { manual: true }).then(() => API.redrawBudget && API.redrawBudget()); return; }
        const ae = e.target.closest('[data-autoopen]'); if (ae) { e.preventDefault(); const [k, id] = ae.dataset.autoopen.split('|'); if (k === 'offlife' || k === 'offday') { const h = [...wrap.querySelectorAll('summary, h4')].find(x => /Off-screen life/.test(x.textContent)); if (h) { const d = h.closest('details'); if (d) d.open = true; h.scrollIntoView({ behavior: 'smooth' }); } return; } if (k === 'outreach') openManager(id); else openManager(null, { tab: 'events', event: k === 'event' ? id : k === 'rule' ? 'rule:' + id : '__cadence' }); return; }
        if (e.target.closest('[data-ui="autoedit"]')) { openManager(null, { tab: 'events' }); }
        if (e.target.closest('#phx-autos [data-ui="autorefresh"]')) autosDraw();
        if (e.target.closest('[data-ui="memrun"]')) { e.preventDefault(); api.runMemories({ force: true, manual: true }).then(n => { const w = wrap.querySelector('[data-memwho]'); if (w) w.textContent = n ? `${n} memor${n === 1 ? 'y' : 'ies'} ${api.S().memories.approve ? 'waiting for approval' : 'written'}.` : 'Nothing new to remember (switch Memories on for someone in the scene first).'; API.redrawBudget && API.redrawBudget(); }); }
        if (e.target.closest('[data-ui="offrun"]')) { e.preventDefault(); api.runOffscreenLife({ force: true, manual: true }).then(n => { const w = wrap.querySelector('[data-offwho]'); if (w) w.textContent = n ? `Ran for ${n}.` : 'Nobody is off-screen long enough yet.'; API.redrawBudget && API.redrawBudget(); }); }
        if (e.target.closest('[data-ui="offdayrun"]')) {
            e.preventDefault();
            const w = wrap.querySelector('[data-offdaywho]');
            const m0 = api.state.memory && api.state.memory.mem;
            const curDay = Number((m0 && m0.clock && m0.clock.day) || 1);
            if (!m0) { if (w) w.textContent = 'Open a chat first.'; return; }
            if (curDay <= 1) { if (w) w.textContent = 'Starts on Day 2 (summarizes the previous story day).'; return; }
            const epoch = api.state.chatEpoch;
            const st = {};
            if (w) w.textContent = 'Running…';
            api.offscreenDay(curDay, { manual: true, _status: st }).then(n => {
                if (api.state.chatEpoch !== epoch) return;
                if (w) {
                    if (st.busy) w.textContent = 'Daily summary is already running.';
                    else if (n) w.textContent = `Summarized Day ${curDay - 1} for ${n}${st.error ? ` (some failed: ${st.error})` : ''}.`;
                    else if (st.budget) w.textContent = 'Blocked by token budget.';
                    else if (st.error) w.textContent = `Failed: ${st.error}`;
                    else w.textContent = `Nobody left to summarize for Day ${curDay - 1}.`;
                }
                API.redrawBudget && API.redrawBudget();
            });
        }
    });
    const showSrc = () => { wrap.querySelectorAll('.phx-src').forEach(el => { el.style.display = el.classList.contains('phx-src-' + s.ai.source) ? '' : 'none'; }); wrap.querySelectorAll('.phx-vsrc').forEach(el => { el.style.display = el.classList.contains('phx-vsrc-' + s.vision.source) ? '' : 'none'; }); const st = wrap.querySelector('.phx-vstat'); if (st) { const v = api.visionStatus(s); st.textContent = v.text; st.style.color = v.ok === true ? '#4ade80' : v.ok === false ? '#f87171' : ''; } };
    showSrc(); styleNote(wrap);
    const budgetDraw = mountBudgetStrip(wrap.querySelector('#phx-budget'), api, { onOpen: sub => openManager(null, { tab: 'costs', costSub: sub }) }); API.redrawBudget = () => { try { budgetDraw && budgetDraw(); autosDraw(); } catch (x) { /* */ } };
    wrap.addEventListener('change', () => setTimeout(() => API.redrawBudget && API.redrawBudget(), 50));
    wrap.addEventListener('input', e => {
        const t = e.target;
        if (t.name === 'phx-scope') { api.state.settingsScope = t.value; markOverrides(wrap); return; }
        if (t.dataset.s) {
            const cur = getPath(s, t.dataset.s);
            const v = t.type === 'checkbox' ? t.checked : (typeof cur === 'number' ? Number(t.value) : t.value);
            setPath(s, t.dataset.s, v); api.saveSettings(); markOverrides(wrap);
            if (t.dataset.s === 'ai.source' || /^vision\./.test(t.dataset.s)) showSrc();
            if (/^style\./.test(t.dataset.s)) styleNote(wrap);
            if (/^(narrator|enabled|story|style|web|names)/.test(t.dataset.s)) { api.updateInjection(); api.refreshQueueUi && api.refreshQueueUi(); }
            if (t.dataset.s === 'fx') { api.decorateAll(); api.refreshPopout(); }
            if (/^weather\./.test(t.dataset.s)) { if (['weather.climate', 'weather.enabled'].includes(t.dataset.s)) { const m0 = api.state.memory.mem; if (m0 && m0.weather) { m0.weather.days = {}; m0.weather.climate = null; } } api.runWeather(true); api.rebuildEngine(); api.updateInjection(); api.refreshPopout(); }
            if (/^phoneLook\./.test(t.dataset.s)) { api.rebuildEngine(); api.decorateAll(); api.refreshPopout(); }
            if (/^(phoneLinesVisible|liveReveal|autoWeather|autoHackFx|flavorChats|fillerMode|imgBase|inline|showChip|inlineLast|enabled|narrator.legacyTags)$/.test(t.dataset.s)) { api.rebuildEngine(); api.decorateAll(); api.refreshPopout(); }
        }
        if (t.dataset.path) { s.paths[t.dataset.path] = t.value; api.saveSettings(); api.rebuildEngine(); }
        if (t.dataset.ui === 'activePov') { const M = api.state.memory; if (M.mem) { M.mem.currentPov = t.value; M.mem.povFromMesId = null; M.save(); api.updateInjection(); } return; }
        if (t.dataset.ui === 'povLocked') { const M = api.state.memory; if (M.mem) { M.mem.povLocked = !!t.checked; M.save(); api.updateInjection(); } return; }
        if (t.dataset.ui === 'locked') {
            const M = api.state.memory;
            if (M.mem) {
                M.mem.lockedThreads = mergeLockedLines(M.mem.lockedThreads, t.value);
                M.save(); api.updateInjection();
            }
            return;
        }
        if (t.dataset.ui === 'actions') {
            s.actions = t.value.split('\n').map(l => l.split('|')).filter(p => p.length >= 2 && p[0].trim()).map(p => ({ label: p[0].trim(), prompt: p.slice(1).join('|').trim() }));
            api.saveSettings(); api.refreshPopout();
        }
    });
    wrap.addEventListener('change', e => { if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
    wrap.addEventListener('click', e => {
        const ov = e.target.closest('[data-ovclear]');
        if (ov) { e.preventDefault(); e.stopPropagation(); api.ovClear(ov.dataset.ovclear.split('.')); syncSettingsUi(); api.rebuildEngine(); api.updateInjection(); api.refreshPopout(); api.decorateAll(); if (api.redrawBudget) api.redrawBudget(); return; }
        const r = e.target.closest('[data-reset]');
        if (r) {
            e.preventDefault(); const k = r.dataset.reset; const v = getPath(api.DEFAULTS, k); setPath(s, k, JSON.parse(JSON.stringify(v))); api.saveSettings();
            const el = wrap.querySelector(`[data-s="${k}"]`); if (el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; }
            api.updateInjection(); api.refreshPopout(); toastr.info('Restored the default.', 'Phone Sim'); return;
        }
        const b = e.target.closest('[data-ui]'); if (!b || b.tagName === 'TEXTAREA') return;
        if (b.dataset.ui === 'stylerec') {
            const i = api.styleInfo(); i.changes.forEach(c => setPath(s, c.path, c.to)); api.saveSettings(); markOverrides(wrap); syncSettingsUi(); api.updateInjection(); api.rebuildEngine(); styleNote(wrap);
            toastr.success(`${i.changes.length} setting${i.changes.length === 1 ? '' : 's'} set for this style.`, 'Phone Sim'); return;
        }
        if (b.dataset.ui === 'resetpaths') { s.paths = JSON.parse(JSON.stringify(api.DEFAULTS.paths)); api.saveSettings(); api.rebuildEngine(); api.decorateAll(); api.refreshPopout(); wrap.querySelectorAll('[data-path]').forEach(el => { el.value = s.paths[el.dataset.path] || ''; }); toastr.info('Image paths reset.', 'Phone Sim'); }
        if (b.dataset.ui === 'ovclear') { api.ovClear([]); syncSettingsUi(); api.rebuildEngine(); api.updateInjection(); api.refreshPopout(); api.decorateAll(); if (api.redrawBudget) api.redrawBudget(); toastr.info('This chat uses the all-chats settings again.', 'Phone Sim'); return; }
        if (b.dataset.ui === 'vtest') { const st = wrap.querySelector('.phx-vstat'); if (st) st.textContent = 'Testing…'; api.testVision(s).then(() => { api.saveSettings(); showSrc(); }); return; }
        if (b.dataset.ui === 'open') api.openPopout();
        if (b.dataset.ui === 'manage') openManager();
        if (b.dataset.ui === 'scan') api.scanCast();
        if (b.dataset.ui === 'resetdir') { s.narrator.direction = DEFAULT_NARRATOR_DIRECTION; wrap.querySelector('[data-s="narrator.direction"]').value = s.narrator.direction; api.saveSettings(); api.updateInjection(); }
    });
    try {
        ctx().ConnectionManagerRequestService.handleDropdown('#phx_profile', s.ai.profileId, p => { s.ai.profileId = p ? p.id : ''; api.saveSettings(); });
        ctx().ConnectionManagerRequestService.handleDropdown('#phx_vprofile', s.vision.profileId, p => { s.vision.profileId = p ? p.id : ''; api.saveSettings(); showSrc(); });
    } catch (e) { const sel = wrap.querySelector('#phx_profile'); if (sel) sel.outerHTML = '<small>Connection Manager is not available in this SillyTavern.</small>'; }
}

/* ------------------------------------------------------------------ Phones manager */
const kvToText = o => Object.entries(o || {}).map(([k, v]) => `${k} = ${v}`).join('\n');
const textToKv = t => Object.fromEntries(String(t || '').split('\n').map(l => l.split('=')).filter(p => p.length >= 2 && p[0].trim()).map(p => [slug(p[0]), p.slice(1).join('=').trim()]));
const hexOf = c => { const m = String(c || '').match(/#([0-9a-f]{6})/i); if (m) return '#' + m[1]; const r = String(c || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return r ? '#' + [r[1], r[2], r[3]].map(n => (+n).toString(16).padStart(2, '0')).join('') : '#5aa9ff'; };
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

export async function openManager(focusId, opts = {}) {
    const api = API; const M = api.state.memory;
    if (!M.mem) {
        if (opts.tab === 'costs') {
            api.state.settingsScope = 'global';
            const box = document.createElement('div'); box.className = 'phx-manager';
            const note = document.createElement('div'); note.className = 'phx-note';
            note.textContent = 'No chat is open — editing global Cost Center settings.';
            const host = document.createElement('div');
            box.appendChild(note); box.appendChild(host);
            renderCostCenterTab(host, api, { costSub: opts.costSub || 'overview' });
            await ctx().callGenericPopup(box, ctx().POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true, okButton: 'Done' });
            syncSettingsUi();
            return;
        }
        toastr.info('Open a chat first.', 'Phone Sim'); return;
    }
    const root = document.createElement('div'); root.className = 'phx-manager';
    let tab = opts.tab === 'rules' ? 'events' : opts.tab || 'cast', sel = focusId || Object.keys(M.mem.cast)[0] || null;
    let gsel = null, gdraft = null; let dragId = null; let kindFilter = '';
    const plotUi = {
        focusEvent: opts.event, costSub: opts.costSub, arcSub: opts.arcSub,
        openProfile: id => { tab = 'cast'; sel = id; draw(); },
        openTab: (t, sub) => {
            tab = t;
            if (sub) {
                if (t === 'costs') plotUi.costSub = sub;
                else if (t === 'events') plotUi.focusEvent = sub;
                else if (t === 'quests') plotUi.arcSub = sub;
            }
            draw();
        },
    };
    const lib = () => api.library();
    const draw = () => {
        if (tab === 'groups' && gdraft && root.querySelector('[data-g]')) readDraft();
        const e = api.E(); const m = M.mem;
        const castIds = Object.keys(m.cast).sort((a, b) => (m.cast[a].name || a).localeCompare(m.cast[b].name || b));
        const tabs = `<div class="phx-mtabs">${[['cast', '👤 Characters & phones'], ['web', '🔗 Web'], ['networks', '🕸 Networks'], ['groups', '👥 Group chats'], ['apps', '📲 Apps'], ['copilot', '🧭 Co-pilot'], ['costs', '💰 Cost Center'], ['world', '🌍 World'], ['events', '⚡ Automations'], ['quests', '🧩 Plot Arcs'], ['lore', '🗂 Lorebooks'], ['images', '🎨 Pictures'], ['memory', '🧠 Memory'], ['library', '📚 Library']].map(([k, l]) => `<button class="menu_button ${tab === k ? 'is-on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>`;
        let body = '';
        if (tab === 'cast') {
            const c = sel && m.cast[sel]; const full = sel ? e.charById(sel) : null; const ph = sel ? M.phone(sel) : null;
            const libOnly = (lib().characters || []).filter(x => !m.cast[x.id] && !e.SYSTEM_IDS.has(x.id));
            body = `${watcherPanel(M, api)}${canonPanel(M, api)}${npcPanel(M, api)}<div class="phx-cast">
        <div class="phx-cast-list">${staleIdsNote(api)}${duplicatesNote(M, api)}
          ${(() => { const pend = api.pendingCast(); return pend.length ? `<div class="phx-note">🆕 ${pend.length} new character${pend.length === 1 ? '' : 's'} found: ${esc(pend.slice(0, 4).map(c => c.name || c.id).join(', '))}${pend.length > 4 ? '…' : ''}<div class="phx-row"><button class="menu_button phx-mini" data-act="keepnew">✓ Keep all</button><button class="menu_button phx-mini" data-tab="images">Review</button></div></div>` : ''; })()}
          <select class="text_pole" data-kindfilter>${[['', 'Everyone'], ['character', '👤 Characters'], ['npc', '🧍 NPCs'], ['entity', '🏢 Entities'], ['mystery', '🎭 Mysteries']].map(([k, l]) => `<option value="${k}" ${kindFilter === k ? 'selected' : ''}>${l} (${k ? castIds.filter(id => kindOf(m.cast[id]) === k).length : castIds.length})</option>`).join('')}</select>
          ${castIds.filter(id => !kindFilter || kindOf(m.cast[id]) === kindFilter).map(id => { const x = e.charById(id); return `<div class="phx-cast-item ${id === sel ? 'is-on' : ''}" data-sel="${esc(id)}"><img src="${esc(e.avatarUrl(x))}" onerror="this.style.visibility='hidden'"><span>${esc(x.name)}${m.cast[id].pending ? '<span class="phx-pendbadge" title="Found by the story; waiting for your OK">new</span>' : ''}<small>${kindIcon(m.cast[id])} ${m.cast[id].hasPhone === false ? 'no phone' : esc(x.handle)}${m.cast[id].outreach && m.cast[id].outreach.enabled ? ' · 📤' : ''}</small></span></div>`; }).join('') || '<small>No characters yet. They appear here as the story introduces them, or use Detect.</small>'}
          <div class="phx-row"><input class="text_pole" data-new placeholder="Add character (name)"><button class="menu_button" data-act="add">＋</button></div>
          ${libOnly.length ? `<select class="text_pole" data-addlib><option value="">＋ from library…</option>${libOnly.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
          <button class="menu_button" data-act="scan" title="${esc(estTitle(api, 'scan'))}">🔍 Detect from story</button>${estBadge(api, 'scan')}
          <button class="menu_button" data-act="gencontacts" title="${esc(estTitle(api, 'profiles'))}">🎲 Generate contacts</button>
          ${api.S().integrations.bunnymo.enabled ? '<button class="menu_button" data-act="bunny">🐰 Find BunnyMo tags</button>' : ''}
        </div>
        <div class="phx-cast-edit">${c ? `
          ${c.pending ? `<div class="phx-note">🆕 Found in the story. Keep ${esc(full.name)} in the cast? <button class="menu_button phx-mini" data-act="keepone">✓ Keep</button><button class="menu_button phx-mini" data-act="dismissone">✕ Dismiss</button></div>` : ''}
          <div class="phx-row"><img class="phx-big-ava" src="${esc(e.avatarUrl(full))}" onerror="this.style.visibility='hidden'"><div style="flex:1">
            <label>Name <input class="text_pole" data-f="name" value="${esc(c.name || full.name)}"></label>
            <label>Chat handle <input class="text_pole" data-f="handle" value="${esc(c.handle || full.handle)}"></label></div></div>
          <div class="phx-row phx-idrow"><small class="phx-dim" title="The id is what Phone Sim uses inside: file names (${esc(sel)}__…), chat keys and the lists the AIs read. It should match the name you use now.">Id: <code>${esc(sel)}</code></small><input class="text_pole" data-rekeyid value="${esc(sel)}" style="max-width:12em"><button class="menu_button phx-mini" data-act="rekey">Change id</button>${(api.staleIds().find(x => x.id === sel) ? ` <small class="phx-warn">⚠ left over from an earlier name</small>` : '')}</div>
          <label class="checkbox_label"><input type="checkbox" data-f="hasPhone" ${c.hasPhone !== false ? 'checked' : ''}> Has a phone profile (shows up as a phone you can open)</label>
          ${profileSection(Object.assign({ id: sel }, c), m, api)}
          <div class="phx-grid2">
            <label>Other names (comma) <input class="text_pole" data-f="aliases" value="${esc((c.aliases || []).join(', '))}"></label>
            <label>Icon emoji <input class="text_pole" data-f="emoji" value="${esc(c.emoji || '')}"></label>
            <label>Portrait <span class="phx-row"><input class="text_pole" data-f="avatar" value="${esc(c.avatar || '')}" placeholder="${esc(api.S().paths.avatar.replace('{id}', sel))}"><button class="menu_button" data-up="avatar">⬆</button></span></label>
            <label>Secure work portal <input class="text_pole" data-f="work" value="${esc(c.work || full.work || '')}"></label>
            <label>Wallpaper (day) <span class="phx-row"><input class="text_pole" data-f="bgDay" value="${esc(c.bgDay || '')}" placeholder="${esc(api.S().paths.bgDay.replace('{id}', sel))}"><button class="menu_button" data-up="bgDay">⬆</button></span></label>
            <label>Wallpaper (night) <span class="phx-row"><input class="text_pole" data-f="bgNight" value="${esc(c.bgNight || '')}" placeholder="${esc(api.S().paths.bgNight.replace('{id}', sel))}"><button class="menu_button" data-up="bgNight">⬆</button></span></label>
            <label class="checkbox_label phx-span2"><input type="checkbox" data-upall> ⬆ uploads go to the library for every chat (otherwise this chat only)</label>
            <small class="phx-span2">Pictures: this chat <code>${esc(api.imageFolder(sel, 'chat'))}/${esc(sel)}__…</code> · library (every chat) <code>PhoneSim_library/${esc(sel)}__…</code>. Variants: add <code>__night</code>, <code>__rain</code>, an app id (<code>profile__avatar__social</code>), an event id or a quest stage to a file name to use it only then.</small>
            <label>Their bubbles (others) <input type="color" data-col="l" value="${hexOf(full.palette.leftBorder)}"></label>
            <label>Own bubbles <input type="color" data-col="r" value="${hexOf(full.palette.rightBorder)}"></label>
          </div>
          ${secretSection(Object.assign({ id: sel }, c), m, api)}
          <div class="phx-grid2">
            <label>Screen effects on this phone <select class="text_pole" data-f="fxMode">${['', 'on', 'off'].map(v => `<option value="${v}" ${(c.fxMode || '') === v ? 'selected' : ''}>${v === '' ? 'Use the global switch' : v === 'on' ? 'Always on' : 'Always off'}</option>`).join('')}</select></label>
            <label>Texts/calls from this phone count as story <select class="text_pole" data-f="countTexts">${['', 'yes', 'no'].map(v => `<option value="${v}" ${(c.countTexts || '') === v ? 'selected' : ''}>${v === '' ? 'Use the global setting' : v === 'yes' ? 'Yes' : 'No'}</option>`).join('')}</select></label>
          </div>
          <label>How they text (voice, emoji/kaomoji habits) <textarea class="text_pole" rows="2" data-f="texting">${esc(c.texting || '')}</textarea></label>
          <label>Who they are (private, used by the phone AI) <textarea class="text_pole" rows="2" data-f="bio">${esc(c.bio || '')}</textarea></label>
          <label>Public bio <small>(shown on others' contact cards, social profiles, and public feeds; leave blank to hide)</small><textarea class="text_pole" rows="2" data-f="publicBio">${esc(c.publicBio || '')}</textarea></label>
          <div class="phx-grid2"><label>Role <small>(short: barista, rival's manager…)</small><input class="text_pole" data-f="role" value="${esc(c.role || '')}"></label>
            <label>Hangs out at <small>(places, comma)</small><input class="text_pole" data-f="places" value="${esc(c.places || '')}" placeholder="the café on 5th, the gym"></label></div>
          <label>Lives in <small>(city or area, for local news)</small><input class="text_pole" data-f="area" value="${esc(c.area || '')}"></label>
          <label>🐰 BunnyMo tags <small>(found in the chat or lorebooks, or your own)</small><textarea class="text_pole" rows="2" data-f="tags" placeholder="<SPECIES:Human>, <DERE:Kuudere>, …">${esc(c.tags || '')}</textarea></label>
          <label>Look, for pictures (hair, eyes, build, usual clothes) <textarea class="text_pole" rows="2" data-f="look" placeholder="Blank = the phone AI fills it from the story when pictures are on">${esc(c.look || '')}</textarea></label>
          ${api.S().images.enabled ? `<div class="phx-row"><button class="menu_button" data-act="genportrait">🎨 Generate portrait</button><button class="menu_button" data-act="genwall">🎨 Generate wallpaper</button></div>` : ''}
          <div class="phx-grid2">
          </div>
          ${peopleSection(Object.assign({ id: sel }, c, { name: c.name || full.name }), m, api)}
          ${relHistorySection(Object.assign({ id: sel }, c, { name: c.name || full.name }), M, api)}
          ${psychSection(c, m, api, api.styleInfo ? api.psychologyOn() : false)}
          <div>
          </div>
          <label>Always-on screen effects <span class="phx-chips">${[...FX, ...Object.keys(lib().overlayFiles || {})].filter((v, i, a) => a.indexOf(v) === i).map(f => `<label><input type="checkbox" data-fx="${esc(f)}" ${(c.overlays || []).includes(f) ? 'checked' : ''}>${esc(f)}</label>`).join('')}</span></label>
          <h4>Apps on ${esc(full.name)}'s phone</h4>
          ${c.hasPhone !== false && kindOf(c) !== 'entity' ? installedChips(api, sel) : '<small>Entities have no phone, so no apps.</small>'}
          <div class="phx-apps">${(ph.apps || []).map((a, i) => `<div class="phx-app-row"><span class="phx-app-ic" style="background:${esc(a.color)}">${esc(a.icon)}</span><b>${esc(a.label)}</b><small>${esc(a.about || (a.html ? 'AI app' : a.type || ''))}</small>
              <button class="menu_button" data-app-edit="${i}">Edit</button><button class="menu_button" data-app-del="${i}">🗑</button></div>`).join('') || '<small>Only the standard apps so far.</small>'}</div>
          <div class="phx-row"><input class="text_pole" data-appreq placeholder="Describe an app (blank = AI picks one from their personality)"><button class="menu_button" data-act="buildapp" title="${esc(estTitle(api, 'apps', { multiCallNote: 'up to 4 calls (1 + up to 3 continuations)' }))}">✨ Build app</button></div>
          <div>${estBadge(api, 'apps', { showMulti: true, multiCallNote: 'up to 4 calls' })}</div>
          <div class="phx-row"><button class="menu_button" data-act="refreshapps" title="${esc(estTitle(api, 'appfill'))}">🔄 Refresh app content</button>${estBadge(api, 'appfill')}<button class="menu_button" data-act="openphone">📱 Open this phone</button></div>
          <div class="phx-row"><button class="menu_button" data-act="profrules">⚡ New rule for ${esc(full.name)} <small>(${(m.rules || []).filter(r => r.scope && r.scope.kind === 'profile' && r.scope.id === sel).length} so far)</small></button></div>
          <div class="phx-row"><button class="menu_button" data-act="charlore">🗂 Lorebook settings for ${esc(full.name)}</button></div>
          ${c.hasPhone !== false && kindOf(c) !== 'entity' ? (() => { const chats = api.phoneChats(sel); return `<details class="phx-sec"><summary><b>💬 Chats on ${esc(full.name)}'s phone</b> <small>${chats.length}</small></summary>
            ${chats.map(ch => `<div class="phx-chatrow"><span style="flex:1"><b>${esc(ch.title)}</b><br><small>${ch.count} message${ch.count === 1 ? '' : 's'}${ch.stamp ? ' · last ' + esc(ch.stamp) : ''}${ch.last ? ' · “' + esc(String(ch.last.text).slice(0, 50)) + '”' : ''}</small></span><button class="menu_button" data-delchat="${esc(ch.ckey)}" title="Only this phone; others keep their copy">🗑 This phone</button><button class="menu_button phx-red" data-delchatall="${esc(ch.ckey)}" title="Every member's phone">🗑 Everyone</button></div>`).join('') || '<small>No chats yet.</small>'}
            ${Object.keys(((M.mem.hiddenChats || {})[sel]) || {}).length ? `<div class="phx-row"><small style="flex:1">${Object.keys(M.mem.hiddenChats[sel]).length} deleted chat(s) are hidden on this phone.</small><button class="menu_button" data-act="restorechats">↺ Bring them back</button></div>` : ''}
            <small>Deleting never changes your story messages. On the phone itself, long-press (or right-click) a chat in Messages for the same options.</small></details>`; })() : ''}
          <details class="phx-danger"><summary>Reset or delete ${esc(full.name)}'s phone</summary>
            <small>Your story messages are never changed. Narrator-made phone screens are only hidden from the phones.</small>
            <div class="phx-row"><button class="menu_button" data-reset="history">Clear texts & calls</button><button class="menu_button" data-reset="apps">Clear apps & app content</button><button class="menu_button" data-reset="all">Clear everything but the profile</button></div>
            <div class="phx-row"><button class="menu_button phx-red" data-act="delete">Delete ${esc(full.name)} from this chat</button><label class="checkbox_label"><input type="checkbox" data-blockrejoin> Don't add them back automatically</label></div>
          </details>
          <small>Saved to this chat's phone memory. Characters you edit here are locked: the phone AI only fills fields you left blank.</small>
        ` : '<small>Pick a character.</small>'}</div></div>`;
        } else if (tab === 'groups') {
            const all = api.buildStory().groups || [];
            if (!gsel && opts.group) gsel = opts.group;
            if (!gdraft || gdraft._for !== gsel) {
                const g = all.find(x => String(x.name).toLowerCase() === String(gsel || '').toLowerCase());
                gdraft = g ? Object.assign({ vibe: '', desc: '', rules: '', icon: '', muted: false, descLocked: false }, JSON.parse(JSON.stringify(g)), { _for: gsel, _old: g.name }) : (gsel === '__new' ? { _for: '__new', name: '', members: [], vibe: 'friends', desc: '', rules: '' } : null);
            }
            const sceneIds = api.scene().ranked.map(x => x.id);
            const everyone = e.CHARACTERS.filter(c => !e.SYSTEM_IDS.has(c.id)).sort((a, b) => { const ia = sceneIds.indexOf(a.id), ib = sceneIds.indexOf(b.id); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || (m.cast[b.id] ? 1 : 0) - (m.cast[a.id] ? 1 : 0) || a.name.localeCompare(b.name); });
            const own = new Set(m.groups.map(g => String(g.name).toLowerCase()));
            const chip = id => { const x = e.charById(id); return `<span class="phx-mchip" draggable="true" data-mid="${esc(id)}"><img src="${esc(e.avatarUrl(x))}" onerror="this.style.display='none'">${esc(x.name)}<small>${esc(id)}</small><b data-mrm="${esc(id)}" title="Remove">✕</b></span>`; };
            const d = gdraft;
            body = `<div class="phx-cast">
        <div class="phx-cast-list">
          <button class="menu_button" data-gnew>＋ New group chat</button>
          ${all.map(g => `<div class="phx-cast-item ${d && d._old === g.name ? 'is-on' : ''}" data-gsel="${esc(g.name)}"><span class="phx-gico">${esc(g.icon || '👥')}</span><span>${esc(g.name)}<small>${esc([(GROUP_VIBES.find(v => v[0] === g.vibe) || [, ''])[1], (g.members || []).length + ' members', own.has(String(g.name).toLowerCase()) ? '' : 'library'].filter(Boolean).join(' · '))}</small></span></div>`).join('') || '<small>No group chats yet.</small>'}
        </div>
        <div class="phx-cast-edit">${d ? `
          <label>Group name <input class="text_pole" data-g="name" value="${esc(d.name)}" placeholder="e.g. Roomies 🏠"></label>
          <label>Members <small>(drag to reorder · two members is fine)</small></label>
          <div class="phx-mchips" data-mchips>${(d.members || []).map(chip).join('') || '<small>No members yet.</small>'}</div>
          <div class="phx-row"><input class="text_pole" list="phx-allchars" data-madd placeholder="Type a name or id, or a new name…"><button class="menu_button" data-act="madd">Add</button></div>
          <datalist id="phx-allchars">${everyone.map(c => `<option value="${esc(c.name)} (${esc(c.id)})">${sceneIds.includes(c.id) ? 'in scene' : m.cast[c.id] ? 'in this chat' : 'library'}</option>`).join('')}</datalist>
          ${sceneIds.filter(id => !(d.members || []).includes(id)).length ? `<div class="phx-row"><small>In this scene:</small>${sceneIds.filter(id => !(d.members || []).includes(id)).slice(0, 6).map(id => `<button class="menu_button phx-mini" data-mquick="${esc(id)}">＋ ${esc(e.charById(id).name)}</button>`).join('')}</div>` : ''}
          ${(m.networks || []).length ? `<label>Networks <small>(tick a network to add all its members at once; untick people one by one above or on their profile)</small></label>
          <div class="phx-chips">${(m.networks || []).map(n => { const on = d._old && M.netsOfGroup(d._old).some(x => x.id === n.id); return `<label><input type="checkbox" data-glink="${esc(n.id)}" ${on ? 'checked' : ''} ${own.has(String(d._old || '').toLowerCase()) ? '' : 'disabled title="Save the group first"'}>🕸 ${esc(n.name)}</label>`; }).join('')}</div>` : ''}
          <div class="phx-grid2">
            <label>Vibe <select class="text_pole" data-g="vibe">${GROUP_VIBES.map(([v, l]) => `<option value="${v}" ${d.vibe === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label>Icon <input class="text_pole" data-g="icon" value="${esc(d.icon || '')}" placeholder="👥"></label>
          </div>
          <label>Description <small>(purpose, in-jokes, tone. Leave blank and the phone AI writes one on the next phone call.)</small><textarea class="text_pole" rows="3" data-g="desc">${esc(d.desc || '')}</textarea></label>
          <label class="checkbox_label"><input type="checkbox" data-g="descLocked" ${d.descLocked ? 'checked' : ''}> Lock the description (the AI won't change it)</label>
          <label>House rules <small>(optional, e.g. "everyone types lowercase", "the coach only posts announcements")</small><textarea class="text_pole" rows="2" data-g="rules">${esc(d.rules || '')}</textarea></label>
          <label class="checkbox_label"><input type="checkbox" data-g="muted" ${d.muted ? 'checked' : ''}> Muted (fewer background messages)</label>
          <div class="phx-row"><button class="menu_button" data-act="gsave">💾 Save group</button>${own.has(String(d._old || '').toLowerCase()) ? '<button class="menu_button phx-red" data-act="gdel">Delete group</button>' : ''}</div>
          <small>${d._old && !own.has(String(d._old).toLowerCase()) ? 'This group comes from the library. Saving makes a copy for this chat.' : 'Saved to this chat\'s phone memory.'}</small>
        ` : '<small>Pick a group or make a new one.</small>'}</div></div>`;
        } else if (['web', 'networks', 'rules', 'apps', 'copilot', 'costs', 'world', 'events', 'quests', 'lore', 'images'].includes(tab)) {
            body = '<div data-plot-host></div>';
        } else if (tab === 'memory') {
            const recs = api.validRecords(); const sums = api.threadSummaries();
            body = `<div class="phx-grid2"><div><b>${recs.length}</b> phone screens · <b>${sums.length}</b> chats · <b>${sums.reduce((a, x) => a + x.lines.length, 0)}</b> texts · <b>${Object.keys(m.cast).length}</b> characters</div><div><small>File: user/files/${esc(M.file)}</small></div></div>
        <div class="phx-row"><span>📊 ${esc(api.usageText().text)}</span><button class="menu_button phx-mini" data-tab="costs">💰 Open Cost Center</button></div>
        <label>Continuity notes (the phone AI and narrator see these) <textarea class="text_pole" rows="6" data-notes>${esc(m.notes.join('\n'))}</textarea></label>
        <label>Story Queue (waiting for the narrator) <small>Check/uncheck these in the tray under the pop-out phone.</small></label>
        <pre class="phx-pre">${esc((m.queue || []).filter(q => q.status === 'new').map(q => (q.checked ? '☑ ' : '☐ ') + q.text).join('\n') || '(empty)')}</pre>
        <h4>Chats</h4><div class="phx-chatlist">${sums.slice().reverse().map(su => `<details><summary>${esc(su.title)} <small>(${esc(su.members.join(', '))}) · ${su.lines.length} texts</small></summary><pre class="phx-pre">${esc(su.lines.map(l => `[${l.sid}] ${l.time} ${l.text}`).join('\n'))}</pre></details>`).join('')}</div>
        ${(() => { const inbox = api.memoryInbox(); const log = api.memoryLog(); const by = {}; inbox.forEach(x => (by[x.who] = by[x.who] || []).push(x));
          return `<h4>🧠 Character memories ${inbox.length ? `<small>${inbox.length} waiting for approval</small>` : ''}</h4>${Object.keys(by).length ? Object.entries(by).map(([who, list]) => `<details open class="phx-memgrp"><summary><b>${esc((m.cast[who] || {}).name || who)}</b> <small>${list.length}</small> <button class="menu_button phx-mini" data-memall="${esc(who)}">✔ Approve all</button></summary>${list.map(x => `<div class="phx-memitem" data-memid="${esc(x.id)}"><b>${esc(x.entry.comment)}</b><textarea class="text_pole" rows="2" data-memtext>${esc(x.entry.content)}</textarea><small class="phx-dim">Keys: ${esc(x.entry.key.join(', '))} · AND ANY: ${esc(x.entry.keysecondary.join(', '))}</small><div class="phx-row"><button class="menu_button phx-mini" data-memact="ok">✔ Add to lorebook</button><button class="menu_button phx-mini" data-memact="drop">✕ Discard</button></div></div>`).join('')}</details>`).join('') : `<small>${api.S().memories.approve ? 'No memories waiting.' : 'Memories go straight into the lorebook. Tick “Ask me first” in the Extensions panel to review them here.'}${log.length ? ` ${log.length} written in this chat so far.` : ''}</small>`}`; })()}
        <div class="phx-row"><button class="menu_button" data-act="export">⬇ Export memory</button><label class="menu_button">⬆ Import<input type="file" accept=".json" data-import hidden></label><button class="menu_button" data-act="prune">🧹 Drop screens from deleted messages</button><button class="menu_button redWarningBG" data-act="wipe">Wipe this chat's phone memory</button></div>`;
        } else if (tab === 'library') {
            const s = api.S();
            body = `<small>The library is your story-wide character sheet. When the story mentions someone from the library, they join this chat's phones with all their details (portrait paths, colors, nicknames, groups). Everyone else is detected by the AI.</small>
        <label>Library <select class="text_pole" data-lib>${[['default', 'Default (fresh: the AI detects everyone)'], ['custom', 'Custom (edit or import below)']].map(([v, l]) => `<option value="${v}" ${(s.library === 'custom' ? 'custom' : 'default') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Custom library JSON (characters, groups, teams, apps, emojiBank, emojiTriggers, reactions, flavor, world…)<textarea class="text_pole phx-mono" rows="16" data-libjson>${esc(JSON.stringify(s.customLibrary || api.DEFAULT_LIBRARY, null, 1))}</textarea></label>
        <div class="phx-row"><button class="menu_button" data-act="savelib">Save as custom library</button><button class="menu_button" data-act="castToLib">Copy this chat's cast into the custom library</button><label class="menu_button">⬆ Import library file<input type="file" accept=".json" data-libfile hidden></label><button class="menu_button" data-act="exportlib">⬇ Export library</button></div>`;
        }
        root.innerHTML = tabs + `<div class="phx-mbody">${body}</div>`;
        const ph = root.querySelector('[data-plot-host]');
        if (ph) ({ web: renderWebTab, networks: renderNetworksTab, rules: renderRulesTab, apps: renderAppsTab, copilot: renderCopilotTab, costs: renderCostCenterTab, world: renderWorldTab, events: renderEventsTab, quests: renderQuestsTab, lore: renderLoreTab, images: renderImagesTab })[tab](ph, api, plotUi);
    };
    const save = () => { M.save(); api.rebuildEngine(); api.refreshPopout(); api.decorateAll(); };
    const readDraft = () => { if (!gdraft) return; root.querySelectorAll('[data-g]').forEach(x => { gdraft[x.dataset.g] = x.type === 'checkbox' ? x.checked : x.value.trim(); }); };
    const addMember = raw => {
        const v = String(raw || '').trim(); if (!v || !gdraft) return;
        readDraft();
        const e = api.E(); const m = v.match(/\(([^)]+)\)\s*$/);
        let id = m ? slug(m[1]) : null;
        if (!id) { const known = e.getCharKnown(v); id = known ? known.id : null; }
        if (!id) { const c = M.upsertChar({ id: slug(v), name: v, handle: v, hasPhone: true }, 'user'); if (c) { c.locked = true; id = c.id; M.save(); api.rebuildEngine(); } }
        if (id && !gdraft.members.includes(id)) gdraft.members.push(id);
        draw(); setTimeout(() => root.querySelector('[data-madd]')?.focus(), 0);
    };
    root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-madd]')) { e.preventDefault(); addMember(e.target.value); } });
    root.addEventListener('dragstart', e => { const c = e.target.closest('[data-mid]'); if (c) { dragId = c.dataset.mid; e.dataTransfer.effectAllowed = 'move'; } });
    root.addEventListener('dragover', e => { if (dragId && e.target.closest('[data-mchips]')) e.preventDefault(); });
    root.addEventListener('drop', e => {
        if (!dragId || !gdraft) return; e.preventDefault();
        const over = e.target.closest('[data-mid]'); readDraft();
        const arr = gdraft.members.filter(x => x !== dragId); const i = over ? arr.indexOf(over.dataset.mid) : arr.length;
        arr.splice(i < 0 ? arr.length : i, 0, dragId); gdraft.members = arr; dragId = null; draw();
    });
    root.addEventListener('click', async e => {
        const t = e.target;
        if (t.closest('[data-plot-host]')) return;
        const tb = t.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; draw(); return; }
        const ma = t.closest('[data-memact]'); if (ma) { const it = ma.closest('[data-memid]'); await api.memoryAction(it.dataset.memid, 'edit', it.querySelector('[data-memtext]').value); try { await api.memoryAction(it.dataset.memid, ma.dataset.memact); } catch (err) { toastr.error(String(err.message || err), 'Phone Sim'); } draw(); return; }
        const mall = t.closest('[data-memall]'); if (mall) { e.preventDefault(); for (const it of [...root.querySelectorAll('.phx-memgrp')].find(g => g.contains(mall)).querySelectorAll('[data-memid]')) { await api.memoryAction(it.dataset.memid, 'edit', it.querySelector('[data-memtext]').value); try { await api.memoryAction(it.dataset.memid, 'ok'); } catch (err) { toastr.error(String(err.message || err), 'Phone Sim'); break; } } draw(); return; }
        const si = t.closest('[data-sel]'); if (si) { sel = si.dataset.sel; draw(); return; }
        if (await watcherClick(t, M, api)) { draw(); return; }
        if (await canonClick(t, M, api)) { draw(); return; }
        if (npcClick(t, api)) { draw(); return; }
        const dup = await duplicatesClick(t, M, api); if (dup) { if (dup.sel) sel = dup.sel; save(); draw(); return; }
        { const pb = t.closest('[data-psybrief]'); if (pb && sel && M.mem.cast[sel]) { try { const b = await api.compileSecretBrief(sel, { target: 'persona' }); if (b) { toastr.success('Safe secret brief compiled.', 'Phone Sim'); draw(); } } catch (err) { toastr.error(String(err.message || err), 'Phone Sim'); } return; } }
        { const pf = t.closest('[data-psyfill]'); if (pf && sel && M.mem.cast[sel]) { await openFillPopup(sel, api, { fields: pf.dataset.psyfill.split(',') }); draw(); return; } }
        if (sel && M.mem.cast[sel]) { const pz = psychClick(t, M.mem.cast[sel], root); if (pz) { M.mem.cast[sel].locked = true; save(); draw(); return; } }
        if (sel && M.mem.cast[sel]) { const pc0 = M.mem.cast[sel]; const snap0 = JSON.parse(JSON.stringify(pc0)); const pk = await peopleClick(t, pc0, M, api); if (pk) { pc0.locked = true; pinDiff(pc0, snap0); save(); if (pk === 'redraw') draw(); return; } }
        const up = t.closest('[data-up]');
        if (up) {
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
            inp.onchange = async () => { try { const all = !!root.querySelector('[data-upall]')?.checked; await api.uploadPicture(inp.files[0], { owner: sel, name: { avatar: 'profile__avatar', bgDay: 'profile__wallpaper-day', bgNight: 'profile__wallpaper-night' }[up.dataset.up] || 'profile__' + up.dataset.up, scope: all ? 'library' : 'chat', replace: true }); delete M.mem.cast[sel][up.dataset.up]; M.mem.cast[sel].locked = true; await api.state.store.refresh(); save(); draw(); toastr.success(all ? 'Saved to the library (every chat).' : 'Saved for this chat.', 'Phone Sim'); } catch (err) { toastr.error(String(err.message || err)); } };
            inp.click(); return;
        }
        const ed = t.closest('[data-app-edit]');
        if (ed) {
            const ph = M.phone(sel); const a = ph.apps[+ed.dataset.appEdit];
            const ta = document.createElement('div'); ta.innerHTML = `<label>Label <input class="text_pole" data-k="label" value="${esc(a.label)}"></label><label>Icon <input class="text_pole" data-k="icon" value="${esc(a.icon)}"></label><label>Color <input class="text_pole" data-k="color" value="${esc(a.color)}"></label><label>HTML<textarea class="text_pole phx-mono" rows="10" data-k="html">${esc(a.html || '')}</textarea></label><label>CSS<textarea class="text_pole phx-mono" rows="6" data-k="css">${esc(a.css || '')}</textarea></label><label>JS<textarea class="text_pole phx-mono" rows="6" data-k="js">${esc(a.js || '')}</textarea></label>`;
            const ok = await ctx().callGenericPopup(ta, ctx().POPUP_TYPE.CONFIRM, '', { wide: true, large: true, okButton: 'Save', cancelButton: 'Cancel' });
            if (ok) { ta.querySelectorAll('[data-k]').forEach(x => { a[x.dataset.k] = x.value; }); save(); draw(); }
            return;
        }
        const del = t.closest('[data-app-del]'); if (del) { const ph = M.phone(sel); ph.apps.splice(+del.dataset.appDel, 1); save(); draw(); return; }
        const gs = t.closest('[data-gsel]'); if (gs) { gsel = gs.dataset.gsel; gdraft = null; draw(); return; }
        if (t.closest('[data-gnew]')) { gsel = '__new'; gdraft = null; draw(); return; }
        const mrm = t.closest('[data-mrm]'); if (mrm && gdraft) { gdraft.members = gdraft.members.filter(x => x !== mrm.dataset.mrm); draw(); return; }
        const mq = t.closest('[data-mquick]'); if (mq && gdraft) { gdraft.members.push(mq.dataset.mquick); draw(); return; }
        const dc = t.closest('[data-delchat],[data-delchatall]');
        if (dc && sel) {
            const all = dc.dataset.delchatall !== undefined; const ck = all ? dc.dataset.delchatall : dc.dataset.delchat; const ch = api.phoneChats(sel).find(x => x.ckey === ck);
            if (await ctx().callGenericPopup(all ? `Delete “${esc(ch ? ch.title : ck)}” from every phone in it? Texts made on the phones are removed; narrator-written ones are only hidden.` : `Delete “${esc(ch ? ch.title : ck)}” from ${esc(api.E().charById(sel).name)}'s phone? Others keep their copy.`, ctx().POPUP_TYPE.CONFIRM)) { api.deleteChat(sel, ck, all); draw(); }
            return;
        }
        const rs = t.closest('[data-reset]');
        if (rs && sel) {
            const what = { history: 'texts and calls', apps: 'apps and app content', all: 'everything except the profile' }[rs.dataset.reset];
            if (await ctx().callGenericPopup(`Clear ${esc(what || 'data')} on ${esc(api.E().charById(sel).name)}'s phone in this chat?`, ctx().POPUP_TYPE.CONFIRM)) { M.resetChar(sel, rs.dataset.reset); save(); api.updateInjection(); draw(); toastr.success('Done.', 'Phone Sim'); }
            return;
        }
        const act = t.closest('[data-act]'); if (!act) return;
        const a = act.dataset.act;
        if (await profileClick(a, root, sel, M, api, () => { save(); draw(); })) return;
        if (a === 'delete' && sel) {
            const block = !!root.querySelector('[data-blockrejoin]')?.checked; const nm = api.E().charById(sel).name;
            if (await ctx().callGenericPopup(`Delete ${esc(nm)} and their phone from this chat? ${block ? 'They will not be added back automatically.' : 'They can join again if the story brings them back.'}`, ctx().POPUP_TYPE.CONFIRM)) { M.deleteChar(sel, block); sel = Object.keys(M.mem.cast)[0] || null; save(); api.updateInjection(); draw(); }
            return;
        }
        if ((a === 'genportrait' || a === 'genwall') && sel) { api.generateCharImage(sel, a === 'genportrait' ? 'portraits' : 'wallpapers').then(() => draw()); return; }
        if (a === 'usagereset') { api.resetUsage(); draw(); return; }
        if (a === 'restorechats' && sel) { api.restoreChats(sel); draw(); return; }
        if (a === 'keepnew') { api.acceptCast(api.pendingCast().map(c => c.id)); draw(); return; }
        if (a === 'rekey' && sel) {
            const want = (root.querySelector('[data-rekeyid]') || {}).value || ''; if (!want.trim() || slug(want) === sel) return;
            if (!(await ctx().callGenericPopup(`<h3>Change ${esc(sel)} → ${esc(slug(want))}?</h3><p>Every reference in this chat's phone memory moves to the new id: chats, contacts, relationships, the web, groups, apps and picture owners. Old phone records and picture files under the old id still find this person, but the old id is no longer one of their names, so it can't pull in someone else's pictures or confuse the AIs.</p>`, ctx().POPUP_TYPE.CONFIRM))) return;
            const nid = await api.renameCharacterId(sel, want); if (nid) { sel = nid; toastr.success('Id changed to ' + nid + '.', 'Phone Sim'); } draw(); return;
        }
        if (a === 'rekeyall') {
            const list = api.staleIds(); if (!list.length) return;
            if (!(await ctx().callGenericPopup(`<h3>Update ${list.length} ids to match the names?</h3><p>${list.map(x => `<code>${esc(x.id)}</code> → <code>${esc(x.suggest)}</code> (${esc(x.name)})`).join('<br>')}</p><p>All references in this chat move with them. Old records and picture files still find each person.</p>`, ctx().POPUP_TYPE.CONFIRM))) return;
            for (const x of list) { const nid = await api.renameCharacterId(x.id, x.suggest); if (sel === x.id) sel = nid; }
            toastr.success(`${list.length} ids updated.`, 'Phone Sim'); draw(); return;
        }
        if (a === 'keepone' && sel) { api.acceptCast([sel]); draw(); return; }
        if (a === 'dismissone' && sel) { api.dismissCast([sel]); sel = null; draw(); return; }
        if (a === 'bunny') { const n = await api.attachBunnyTags(); toastr.info(n ? `Tags attached to ${n} profile${n > 1 ? 's' : ''}.` : 'No new BunnyMo tags found for these profiles.', 'Phone Sim'); draw(); return; }
        if (a === 'profrules' && sel) { plotUi.ruleScope = { kind: 'profile', id: sel }; tab = 'events'; draw(); return; }
        if (a === 'charlore' && sel) { plotUi.loreSrc = 'char:' + sel; tab = 'lore'; draw(); return; }
        if (a === 'madd' && gdraft) { addMember(root.querySelector('[data-madd]').value); return; }
        if (a === 'gsave' && gdraft) {
            readDraft();
            if (!gdraft.name) { toastr.warning('Give the group a name.', 'Phone Sim'); return; }
            if ((gdraft.members || []).length < 2) { toastr.warning('A group needs at least two members.', 'Phone Sim'); return; }
            const v = M.setGroup(gdraft, gdraft._old); gsel = v.name; gdraft = null; save(); draw(); toastr.success('Group saved.', 'Phone Sim'); return;
        }
        if (a === 'gdel' && gdraft) { if (await ctx().callGenericPopup(`Delete the group "${esc(gdraft._old)}" from this chat? Its messages stay in the story.`, ctx().POPUP_TYPE.CONFIRM)) { M.removeGroup(gdraft._old); gsel = null; gdraft = null; save(); draw(); } return; }
        if (a === 'add') { const n = root.querySelector('[data-new]').value.trim(); if (!n) return; const id = slug(n); if (!id) { toastr.warning('Include at least one letter or number in the name.', 'Phone Sim'); return; } const c = M.upsertChar({ id, name: n, handle: n, hasPhone: true }, 'user'); if (!c) return; c.locked = true; sel = c.id; save(); syncSettingsUi(); draw(); }
        if (a === 'scan') { await api.scanCast(); draw(); }
        if (a === 'buildapp') { await api.buildAppFor(sel, root.querySelector('[data-appreq]').value); draw(); }
        if (a === 'refreshapps') await api.refreshAppContent(sel);
        if (a === 'openphone') api.openPopout({ pov: sel });
        if (a === 'remove') { delete M.mem.cast[sel]; sel = Object.keys(M.mem.cast)[0] || null; save(); syncSettingsUi(); draw(); }
        if (a === 'export') { const copy = JSON.parse(JSON.stringify(M.mem)); const stripKeys = o => { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { if (k === 'customKey' || k === 'apiKey' || k === 'customUrl') delete o[k]; else stripKeys(o[k]); } }; stripKeys(copy.settingsOverride); const blob = new Blob([JSON.stringify(copy, null, 1)], { type: 'application/json' }); const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = M.file; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
        if (a === 'prune') { const keep = new Set(api.validRecords().map(r => r.key)); const drop = Object.keys(M.mem.blocks || {}).filter(k => !keep.has(k)); if (!drop.length) { toastr.info('No old screens to drop.', 'Phone Sim'); return; } if (!(await ctx().callGenericPopup(`Drop ${drop.length} phone screen${drop.length === 1 ? '' : 's'} from deleted or swiped-away messages? This cannot be undone.`, ctx().POPUP_TYPE.CONFIRM))) return; drop.forEach(k => delete M.mem.blocks[k]); save(); draw(); toastr.info(`${drop.length} old screens dropped.`, 'Phone Sim'); }
        if (a === 'wipe') { const ok = await ctx().callGenericPopup('Wipe all phone memory for this chat? Texts, characters, apps, events, rules, quests and notes in it are deleted. Your chat messages stay.', ctx().POPUP_TYPE.CONFIRM); if (ok) { const fresh = emptyMemory(M.mem.chatId); Object.keys(M.mem).forEach(k => delete M.mem[k]); Object.assign(M.mem, fresh); api.state.sceneCache = null; api.state.promptLog = []; api.state.spend = null; api.state.pendingAfterReply = false; if (api.state.pop) api.state.pop.pov = ''; sel = null; save(); syncSettingsUi(); api.updateInjection(); if (api.redrawBudget) api.redrawBudget(); draw(); } }
        if (a === 'savelib') { try { api.S().customLibrary = JSON.parse(root.querySelector('[data-libjson]').value); api.S().library = 'custom'; api.saveSettings(); save(); draw(); toastr.success('Custom library saved.', 'Phone Sim'); } catch (err) { toastr.error('That JSON has an error: ' + err.message); } }
        if (a === 'exportlib') { const j = api.library(); const b = new Blob([JSON.stringify(j, null, 1)], { type: 'application/json' }); const u = URL.createObjectURL(b); const l = document.createElement('a'); l.href = u; l.download = `phonesim-library-${(j.id || 'custom')}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); return; }
        if (a === 'castToLib') {
            const s = api.S(); const L = s.customLibrary || JSON.parse(JSON.stringify(api.library())); L.characters = L.characters || [];
            Object.values(M.mem.cast).forEach(c => { const i = L.characters.findIndex(x => x.id === c.id); const copy = JSON.parse(JSON.stringify(c)); delete copy.locked; delete copy.firstSeen; delete copy.source; if (i >= 0) L.characters[i] = Object.assign(L.characters[i], copy); else L.characters.push(copy); });
            (M.mem.groups || []).forEach(g => { if (!(L.groups || []).some(x => x.name === g.name)) (L.groups = L.groups || []).push(g); });
            s.customLibrary = L; s.library = 'custom'; api.saveSettings(); save(); draw(); toastr.success('Copied into your custom library.', 'Phone Sim');
        }
    });
    root.addEventListener('change', async e => {
        const t = e.target;
        if (t.closest('[data-plot-host]')) return; const c = sel && M.mem.cast[sel];
        if (t.dataset.addlib !== undefined && t.value) { const x = (api.library().characters || []).find(k => k.id === t.value); if (x) { M.upsertChar(Object.assign({}, x, { hasPhone: true }), 'library'); sel = x.id; save(); draw(); } return; }
        if (t.dataset.import !== undefined) { try { const j = JSON.parse(await t.files[0].text()); if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('Expected a JSON object.'); sanitizeJsonObject(j); const stripKeys = o => { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { if (k === 'customKey' || k === 'apiKey' || k === 'customUrl') delete o[k]; else stripKeys(o[k]); } }; stripKeys(j.settingsOverride); const id = M.mem.chatId; const prevId = j.chatId; Object.assign(M.mem, j); M.mem.chatId = id; if (prevId && prevId !== id) M.mem.ancestorChatIds = [...new Set([...(Array.isArray(M.mem.ancestorChatIds) ? M.mem.ancestorChatIds : []), prevId])]; api.state.sceneCache = null; save(); syncSettingsUi(); api.updateInjection(); draw(); toastr.success('Memory imported.', 'Phone Sim'); } catch (err) { toastr.error(String(err.message || err)); } return; }
        if (t.dataset.libfile !== undefined && t.files && t.files[0]) { t.files[0].text().then(txt => { try { const j = JSON.parse(txt); if (!Array.isArray(j.characters)) throw new Error('no characters list'); api.S().customLibrary = j; api.S().library = 'custom'; api.saveSettings(); save(); draw(); toastr.success(`Imported “${j.name || 'library'}” as your custom library.`, 'Phone Sim'); } catch (err) { toastr.error('Not a Phone Sim library file: ' + err.message); } }); return; }
        if (t.dataset.lib !== undefined) { api.S().library = t.value; api.saveSettings(); save(); draw(); return; }
        if (t.dataset.notes !== undefined) { M.mem.notes = t.value.split('\n').map(x => x.trim()).filter(Boolean); save(); api.updateInjection(); return; }
        if (t.dataset.glink !== undefined && gdraft) {
            readDraft(); const v = M.setGroup(gdraft, gdraft._old); M.linkGroup(t.dataset.glink, v.name, t.checked);
            gsel = v.name; gdraft = null; save(); draw(); toastr.success(t.checked ? 'Network linked: its members are in the group now.' : 'Network unlinked. Members stay until you remove them.', 'Phone Sim'); return;
        }
        if (t.dataset.g !== undefined || t.dataset.madd !== undefined || t.dataset.blockrejoin !== undefined) return;
        if (t.dataset.kindfilter !== undefined) { kindFilter = t.value; draw(); return; }
        if (watcherChange(t, api)) { draw(); return; }
        if (canonChange(t, api)) { draw(); return; }
        if (npcChange(t, api)) { draw(); return; }
        if (t.dataset.inst !== undefined && sel) { api.setAppInstalled(t.dataset.inst, sel, t.checked); draw(); return; }
        if (!c) return;
        const snap = JSON.parse(JSON.stringify(c)); const pinNow = () => pinDiff(c, snap); // what you set by hand, the watcher asks about
        const pz = psychChange(t, c); if (pz) { c.locked = true; save(); api.updateInjection(); if (pz === 'redraw') draw(); return; }
        const pc = profileChange(t, c, M, api); if (pc) { c.locked = true; pinNow(); save(); api.updateInjection(); if (pc === 'redraw') draw(); return; }
        const pe = await peopleChange(t, c, M, api); if (pe) { c.locked = true; pinNow(); save(); api.rebuildEngine(); api.refreshPopout(); if (pe === 'redraw') draw(); return; }
        if (t.dataset.sec === 'tellReal') { const st = api.S(); st.names = Object.assign({}, st.names, { tellReal: t.checked }); api.saveSettings(); syncSettingsUi(); api.updateInjection(); return; }
        if (t.dataset.sec) { const sc = c.secret = Object.assign({ names: [], knownBy: [] }, c.secret || {}); const k = t.dataset.sec;
            if (!Array.isArray(sc.names)) sc.names = String(sc.names || '').split(',').map(x => x.trim()).filter(Boolean);
            if (k === 'names') { sc.names = t.value.split(',').map(x => x.trim()).filter(Boolean); scrubAliases(c); }
            else if (k === 'knownBy') { const set = new Set(sc.knownBy); t.checked ? set.add(t.value) : set.delete(t.value); sc.knownBy = [...set]; }
            else sc[k] = t.checked;
            if (!sc.names.length && !sc.knownBy.length) delete c.secret;
            c.locked = true; save(); api.rebuildEngine(); api.updateInjection(); api.refreshPopout(); if (k === 'names' || k === 'revealed') draw(); return; }
        if (t.dataset.f) { const f = t.dataset.f; c[f] = t.type === 'checkbox' ? t.checked : f === 'aliases' ? t.value.split(',').map(x => x.trim()).filter(Boolean) : t.value; if (f === 'aliases') scrubAliases(c); }
        if (t.dataset.kv) c[t.dataset.kv] = textToKv(t.value);
        if (t.dataset.col) { const l = root.querySelector('[data-col="l"]').value, r = root.querySelector('[data-col="r"]').value; c.colors = paletteFrom(l, r); }
        if (t.dataset.fx) c.overlays = [...root.querySelectorAll('[data-fx]:checked')].map(x => x.dataset.fx);
        c.locked = true; pinNow(); save();
        if (['name', 'avatar', 'hasPhone', 'handle'].includes(t.dataset.f)) draw();
    });
    let aiT = null; const mo = new MutationObserver(() => { clearTimeout(aiT); aiT = setTimeout(() => enhanceAssist(root, api), 60); });
    mo.observe(root, { childList: true, subtree: true });
    draw();
    await ctx().callGenericPopup(root, ctx().POPUP_TYPE.TEXT, '', { wide: true, large: true, allowVerticalScrolling: true, okButton: 'Done' });
    mo.disconnect();
    syncSettingsUi();
}

export const formatLockedLine = x => (typeof x === 'string' ? x : (x && x.premise ? `${x.label || x.name || x.text || ''} :: ${x.premise}` : (x && (x.label || x.name || x.text)) || '')).trim();
export function mergeLockedLines(prevList, rawText) {
    const all = Array.isArray(prevList) ? prevList : [];
    const unlocked = all.filter(x => x && typeof x === 'object' && x.locked === false);
    const active = all.filter(x => !(x && typeof x === 'object' && x.locked === false));
    const lines = String(rawText || '').split('\n').map(x => x.trim()).filter(Boolean);
    const claimed = new Set();
    const byLine = new Map();
    active.forEach((x, idx) => {
        const k = formatLockedLine(x);
        if (!k) return;
        if (!byLine.has(k)) byLine.set(k, []);
        byLine.get(k).push(idx);
    });
    const out = new Array(lines.length).fill(null);
    // Pass 1: preserve untouched lines verbatim (keeps `::` in labels, `brief`, and duplicates)
    lines.forEach((line, i) => {
        const q = byLine.get(line);
        if (q && q.length) { const idx = q.shift(); claimed.add(idx); out[i] = active[idx]; }
    });
    const byLabel = new Map();
    active.forEach((x, idx) => {
        if (claimed.has(idx) || !x || typeof x !== 'object') return;
        const lbl = String(x.label || x.name || x.text || '').trim().toLowerCase();
        if (!lbl) return;
        if (!byLabel.has(lbl)) byLabel.set(lbl, []);
        byLabel.get(lbl).push(idx);
    });
    // Pass 2: match edited lines by label, or by same-index when line count is unchanged
    lines.forEach((line, i) => {
        if (out[i] != null) return;
        const sep = line.indexOf('::');
        const lbl = (sep >= 0 ? line.slice(0, sep) : line).trim();
        let idx = null;
        const q = byLabel.get(lbl.toLowerCase());
        while (q && q.length) { const cand = q.shift(); if (!claimed.has(cand)) { idx = cand; break; } }
        if (idx == null && lines.length === active.length && !claimed.has(i) && active[i] && typeof active[i] === 'object') idx = i;
        if (idx == null) { out[i] = line; return; }
        claimed.add(idx);
        const next = Object.assign({}, active[idx], { label: lbl });
        if (sep >= 0) next.premise = line.slice(sep + 2).trim(); else delete next.premise;
        out[i] = next;
    });
    return [...out, ...unlocked];
}

/** Tier and recommended-settings note under the style dials, plus each dial's one-line meaning. */
function styleNote(wrap) {
    if (!API) return; const i = API.styleInfo(); const el = wrap.querySelector('[data-styletier]'); if (!el) return;
    Object.entries(STYLE_DIALS).forEach(([k, d]) => { const o = d.options.find(x => x[0] === i.style[k]); const sm = wrap.querySelector(`[data-stdesc="${k}"]`); if (sm) sm.textContent = o ? o[2] : ''; });
    el.innerHTML = `<b>Cost tier: ${esc(i.tierLabel)}</b>` + (i.changes.length ? `<br><small>Recommended for this style: ${i.changes.map(c => `${esc(c.label)} ${esc(String(c.from))} → <b>${esc(String(c.to))}</b>`).join(' · ')}</small><div class="phx-row"><button class="menu_button" data-ui="stylerec">Use the recommended settings (${i.changes.length})</button></div>` : '<br><small>Your settings already match this style.</small>');
    const M = API.state.memory; const m = M && M.mem;
    const ta = wrap.querySelector('[data-ui="locked"]');
    if (ta && document.activeElement !== ta) ta.value = ((m && m.lockedThreads) || []).filter(x => !(x && typeof x === 'object' && x.locked === false)).map(formatLockedLine).filter(Boolean).join('\n');
    const povSel = wrap.querySelector('[data-ui="activePov"]');
    if (povSel && document.activeElement !== povSel) {
        const cur = (m && m.currentPov) || '';
        const ppl = Object.values((m && m.cast) || {}).filter(x => x && x.id && !x.pending && x.kind !== 'entity' && x.kind !== 'mystery');
        povSel.textContent = '';
        const autoOpt = document.createElement('option'); autoOpt.value = ''; autoOpt.textContent = '(auto)'; povSel.appendChild(autoOpt);
        for (const x of ppl) { const o = document.createElement('option'); o.value = x.id; o.textContent = x.name || x.id; if (x.id === cur) o.selected = true; povSel.appendChild(o); }
        povSel.value = ppl.some(x => x.id === cur) ? cur : '';
    }
    const lockChk = wrap.querySelector('[data-ui="povLocked"]');
    if (lockChk) lockChk.checked = !!(m && m.povLocked);
}

/** Secret real name: the profile name is what everyone knows them as; the real name is matched but never written. */
function secretSection(c, m, api) {
    const sc = c.secret || {}; const names = (Array.isArray(sc.names) ? sc.names : String(sc.names || '').split(',').map(x => x.trim()).filter(Boolean)).join(', '); const kb = new Set(sc.knownBy || []);
    const others = Object.values(m.cast || {}).filter(o => o.id !== c.id && o.kind !== 'entity');
    return `<details class="phx-secret" ${names ? 'open' : ''}><summary>🕶 Secret real name${names ? (sc.revealed ? ' · revealed' : ' · hidden') : ''}</summary>
      <small class="phx-dim">Use this when ${esc(c.name || c.id)} goes by a name that hides who they really are. Everyone sees and says “${esc(c.name || c.id)}”. The real name below still finds this person in the story, tags and picture file names, but it is never listed for the AIs, and both the narrator and the phone are told never to write it or hint at it.</small>
      <label>Real name(s) <small>(comma, e.g. full name and first name)</small><input class="text_pole" data-sec="names" value="${esc(names)}" placeholder="their real full name, first name"></label>
      ${names ? `<div class="phx-dim">Who knows it in the story:</div>
      <div class="phx-row" style="flex-wrap:wrap">${others.map(o => `<label class="checkbox_label"><input type="checkbox" data-sec="knownBy" value="${esc(o.id)}" ${kb.has(o.id) ? 'checked' : ''}> ${esc(o.name || o.id)}</label>`).join('') || '<small>No one else in the cast yet.</small>'}</div>
      <label class="checkbox_label"><input type="checkbox" data-sec="knowersMayUse" ${sc.knowersMayUse ? 'checked' : ''}> People who know may use it, only when alone with ${esc(c.name || c.id)}</label>
      <label class="checkbox_label" title="On: the AIs are told the exact name to avoid, which helps when a lorebook or the card uses it. Off: they are only told to use the known name."><input type="checkbox" data-sec="tellReal" ${(api.S().names || {}).tellReal === true ? 'checked' : ''}> Tell the AIs which name to avoid (all characters)</label>
      <label class="checkbox_label"><input type="checkbox" data-sec="revealed" ${sc.revealed ? 'checked' : ''}> Revealed: the secret is out, treat these as normal other names</label>` : ''}
    </details>`;
}

/** People whose id is left over from an earlier name. */
function staleIdsNote(api) {
    const list = api.staleIds(); if (!list.length) return '';
    return `<div class="phx-note">⚠ ${list.length === 1 ? 'One person still uses' : list.length + ' people still use'} an id from an earlier name: ${list.map(x => `<code>${esc(x.id)}</code> (now ${esc(x.name)})`).join(', ')}. <button class="menu_button phx-mini" data-act="rekeyall">Update ids</button></div>`;
}
