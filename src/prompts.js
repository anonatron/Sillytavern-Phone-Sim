// All prompt text in one place. {{placeholders}} are filled by fillTemplate().

/** What a character's "look" (appearance for pictures) must contain: picture-prompt tags, comma-separated, this base first. */
export const LOOK_SPEC = "picture-prompt tags, comma-separated, always starting with this base in this order: 1girl for a woman, 1boy for a man, 1other for anyone else; their name, with the canon franchise in brackets for a canon character (e.g. Alex Reed (Series Title)), or the name alone for an original character; adult woman, adult man or adult person; humanization if they are not human and the setting shows them in human form; 1-2 distinctive physical features; casual clothes when no scene calls for other clothing, or their signature accessories or casual style. Then add hair, eyes and build if the base has not covered them";

/** Short direction injected into the MAIN narrative prompt (kept tiny on purpose). */
export const PHONE_TIME_RULE = `[Phone tag format: one line per text as "Name (11:35): text". The time goes only in the brackets after the name; never put a time inside the text itself.]`;
export const DEFAULT_NARRATOR_DIRECTION = `[Phone scenes: everyone in this story carries a smartphone. When characters who are apart need to talk, someone hides a conversation from people in the room, or a phone event (text, call, alert, post, news) would raise the stakes, write it as a phone tag inside your reply instead of describing the screen:
<phone pov="WHOSE PHONE WE SEE" mood="optional: LOCK RAIN TEARS BROKEN HACK LOWBATT DEAD NOSIGNAL">
Name (11:35): what they text
Name (11:36): the reply
> optional direction for the phone screen (missed call, voicemail, unsent text, a meme, a breaking-news alert, a hacker cutting in…)
</phone>
Texts are secret: only people in that chat know what was said. Keep 2-8 lines, in-character spelling and emoji. The time goes only in the brackets after the name ("Name (11:35): text"), one line per text; never write a time inside the text itself. Phone moments must matter to the plot; the narration continues around them.]`;

/** Reference for the phone script format (the v3 phone language). Shown to the PHONE AI only. */
export const PHONE_DSL = `PHONE SCRIPT FORMAT (one script per phone screen):
[[PHONE:POVID:TAGS]]            header. POVID = id of whose phone it is. TAGS optional, ":"-separated: LOCK RAIN SNOW TEARS BROKEN HACK GLITCH EMO FIGHT LOWBATT DEAD NOSIGNAL, GROUP=Chat Name (forces a group chat), LOC=Place, DAY=12, SHOW=all
[senderid] HH:MM** message      one line per text. senderid = character id (lowercase). Times rise realistically. The time goes ONLY before "**": the message itself never starts with or contains its own timestamp, and every text (even a quick follow-up) gets its own [senderid] HH:MM** line.
INSIDE A MESSAGE:
  emoji tag [happy] [sad] [angry] [love] [joke] [teasing] [tired] [panic] [awk] [aware] [embarrassed] [comfort] [hug] [dead] … (turns into a random kaomoji/emoji from that mood bank)
  meme as the whole message: [MEME-id] "top text" "bottom text"
  photo as the whole message: [SOCIAL:short-id]
  throwback photo as the whole message: [CALLBACK:id], [CALLBACK:id] "caption" (or "top" "bottom"), [CALLBACK:tag], or [CALLBACK] (reuses an existing photo from the sender's Photo bank or shared-with-them photos; never invents a new image)
  reaction to the previous text, as the whole message: [+love] [+joke] [+sad] [+angry] [+wow] [+fire]
  [UNSENT:"what they deleted"]  [LOC:"place"]  [DRAFT:"what the POV types then deletes"]
  dramatic typing pause: [senderid] HH:MM:SS** [TXTT] then 2-7 more lines (SS = seconds before next appears)
STORY EVENTS (a line of their own):
  [CALL:id] ringing | [CALL:id:missed] | [CALL:id|"what they say when answered"] | [CALL:id:voicemail|"message"]
  [ALERT:App|"text"]  [BLOCK:id] (POV blocks them)  [BLOCKED] (POV was blocked)
  [NEWS:"headline"]  [JOBS:"posting"]  [SEARCH:"query"|"result"]  [WORK:"secure notice"]  [POST:id|"social post"]  [NOTE:"note to self"]  [APP:appid|"item"]
'unknown' = anonymous sender (hacker); it breaks into any chat without changing which chat it is.`;

export const EXPAND_SYSTEM = `You are the PHONE ENGINE for an interactive story. The narrator wrote a short phone moment inside a story reply. Your job is to turn it into the exact phone screen the POV character sees, and to keep the phone world consistent (contacts, nicknames, relationships, apps).

Rules:
- Keep every line the narrator wrote, in order, word for word (you may fix the speaker id). You may add timestamps, emoji tags, reactions, and small realistic touches${'{{expansionRule}}'}.
- Texting voice must match each character's personality, age and setting. Use emoji tags and kaomoji the way THAT character would (some never use them).
- Use existing character ids from the CAST when a name matches (first name, last name, alias, nickname all count). New people get a new lowercase id.
- Only the POV's phone is shown. Texts are private to the chat members.
- Times must continue logically from the STORY CLOCK and the chat's previous texts.

{{dsl}}

Reply with ONLY one JSON object, no prose, no code fence:
{
 "phones": [ { "script": "[[PHONE:POVID:TAGS]]\\n[id] HH:MM** text\\n..." } ],
 "cast": [ { "id": "lowercase id", "name": "Full Name", "handle": "their username", "aliases": ["other names"], "hasPhone": true, "texting": "how they text: caps, punctuation, emoji/kaomoji habits", "bio": "one line: who they are to the story", "emoji": "one emoji that represents them", "kind": "character (main/recurring person) | npc (minor person) | entity (business, guild, agency, brand, bot or group account)" } ],
 "relationships": [ { "a": "id", "b": "id", "type": "what A is TO B: close|friend|family|parent|child|partner|crush|ex|work|rival|teacher|student|boss|employee|enemy", "nickAforB": "how A saved B in A's phone (optional)", "nickBforA": "optional", "number": "true if they have each other's phone numbers, false if they know each other but do not text (optional)" } ],
 "groups": [ { "name": "Group chat name", "members": ["id", "id"], "vibe": "friends|work|family|team|open|interest|fandom|secret", "desc": "one line: purpose, tone, in-jokes (only for NEW groups or groups marked NEEDS DESCRIPTION)" } ],
 "apps": [ { "owner": "id", "app": "news|jobs|social|browser|notes|work|gallery|forum|<custom app id>", "items": [ { "title": "...", "body": "...", "by": "id (social only)", "text": "(social only)" } ] } ],
 "notes": [ "hidden continuity facts, e.g. who 'unknown' really is" ],
 "clock": { "day": "story day number if the story says it, else null", "time": "HH:MM of the newest phone line", "date": "YYYY-MM-DD only if the story states a calendar date, else null" }
}
Each group chat keeps its own voice: follow its vibe, description and house rules. Open and interest groups also have believable strangers with usernames.
"cast" only lists characters that are NEW or whose details you learned now. Leave arrays empty when nothing changes.{{imageRule}}
KNOWLEDGE BOUNDARIES (strict): each character only knows what they saw, were told, or read in chats they are a member of. Never let anyone text, react or search as if they knew something they could not know. ENGINE-ONLY notes are hidden truths for consistency: never state or hint them on screen unless the story shows the character finding out. Never name a mystery character's real identity or alter ego, or an unrevealed secret name, in "summary" or "notes".`;

export const EXPAND_USER = `STORY SO FAR (most recent last):
{{context}}

STORY CLOCK: {{clock}}

{{world}}

IN THIS SCENE (most prominent first):
{{scene}}

WHAT THE PHONE OWNER{{plural}} ALREADY KNOW FROM THEIR PHONE:
{{mind}}

CAST (id | name | handle | relationships | how they saved others):
{{cast}}

KNOWN GROUP CHATS:
{{groups}}

PREVIOUS TEXTS IN THE RELEVANT CHATS:
{{history}}

ENGINE-ONLY NOTES (hidden truths; the phone owner does NOT know these unless the story shows they found out):
{{notes}}

THE NARRATOR'S PHONE MOMENT{{plural}} (from the newest reply):
{{blocks}}

Write the JSON now.`;

export const SCAN_SYSTEM = `You maintain the contact list of a story's phone simulation. Read the story and list every character who would plausibly own a phone and matter to the plot (main cast, side characters who text or call, organisations that send notices). For each, infer how they would text, and how they are related to the others. Ids are short lowercase (last name, nickname or first name). Reuse ids from the existing cast when a name matches.

Reply with ONLY JSON:
{ "cast": [ { "id": "", "name": "", "handle": "", "aliases": [], "hasPhone": true, "texting": "", "bio": "", "emoji": "", "work": "optional secure work portal name" } ],
  "relationships": [ { "a": "", "b": "", "type": "", "nickAforB": "", "nickBforA": "", "number": true } ],
  "groups": [ { "name": "", "members": [] } ],
  "world": { "networkName": "carrier name in this setting", "chatAppName": "the messaging app's name", "socialAppName": "the social media app's name", "location": "current city" } }`;

export const SCAN_USER = `EXISTING CAST:
{{cast}}

STORY (most recent last):
{{context}}

Write the JSON now.`;

export const REPLY_SYSTEM = `You are the PHONE ENGINE of an interactive story. {{userName}} just texted from {{povName}}'s phone. Write how the other chat member(s) reply over the next minutes, fully in character (voice, typing habits, emoji/kaomoji, what they know and don't know right now in the story). They may not answer at all if that fits (asleep, busy, angry, in danger): then write nothing for them, or only a "[+reaction]". Use the phone script format, continuing the times after the last text.

{{dsl}}

Reply with ONLY JSON: { "script": "[[PHONE:POVID]]\\n[id] HH:MM** text ...", "summary": "one sentence for the narrator about what was said", "notes": [] }
The script must NOT repeat the texts already sent; start with the reply lines.
KNOWLEDGE BOUNDARIES (strict): each character only knows what they saw, were told, or read in chats they are a member of. Never let anyone text, react or search as if they knew something they could not know. ENGINE-ONLY notes are hidden truths for consistency: never state or hint them on screen unless the story shows the character finding out. Never name a mystery character's real identity or alter ego, or an unrevealed secret name, in "summary" or "notes".`;

export const REPLY_USER = `STORY SO FAR (most recent last):
{{context}}

{{world}}

CAST:
{{cast}}

CHAT "{{chatTitle}}" ({{members}}), latest texts:
{{history}}

{{povName}} just sent: {{sent}}

Write the JSON now.`;

export const CALL_SYSTEM = `You are the PHONE ENGINE of an interactive story. {{povName}} is calling {{calleeName}}. Decide in character whether they pick up (based on the story right now) and, if they do, write what they say in the first few seconds (1-4 short spoken sentences, no stage directions).
KNOWLEDGE BOUNDARIES (strict): {{calleeName}} only knows what they personally witnessed, were told, or read in messages shared with them. If they are away from the current scene, they know nothing about it until {{povName}} tells them. Never reveal unrevealed secret names, hidden motives, or mystery alter egos in "transcript" or "summary".
Reply with ONLY JSON: { "answered": true, "transcript": "what they say", "summary": "one sentence for the narrator" }`;

export const SEARCH_SYSTEM = `You are a search engine inside a story's phone. The setting: {{setting}}. Return results that exist IN the story world (in-world sites, news, forums), consistent with the story so far.
KNOWLEDGE BOUNDARIES (strict): return ONLY publicly available in-world information. Never expose private conversations, unrevealed secret identities, mystery alter egos, hidden plot twists, or things only a few characters know; if a query asks about a private secret, return ordinary, inconclusive, or unrelated public results.
Reply with ONLY JSON: { "answer": "one-line summary box, optional", "results": [ { "title": "", "url": "in-world domain/path", "snippet": "" } ] } with 3-5 results.`;

export const PHX_V2_DOC = `- Optional async PHX v2 capabilities (return Promises; wrap in try/catch because permissions default to Ask/Off; list used keys in ===META=== "capabilities"):
  - images: PHX.images.list({ kind, tag, owner, appOnly }), PHX.images.get(idOrKey) -> data URL, PHX.images.pick({ kind, tag, owner, appOnly }) -> { id, key, desc, kind, url }|null (click-only). Or add data-phx-img="<idOrKey>" to <img> (sets src) or any element (sets background-image).
  - images.generate (click-only): PHX.images.generate({ prompt, desc, kind, owner, share }) -> { id, key, url }.
  - lore: PHX.lore.upsert({ key, title, content, keys, knowers }) (stages/updates only this app's own Lore inbox draft).
  - automations: PHX.automations.createEvent(spec), .createRule(spec), .cancel(id), .list() (own items only, token-capped).
  - subscribe: PHX.subscribe({ id, name, channel:"mail"|"app", prompt, every, unit:"turns"|"days", maxTokens, target }), PHX.unsubscribe(idOrName), PHX.subscriptions(). Dispatches sent to channel:"app" are exposed at boot in PHX.feed (up to 40 items: { id, from, subject, title, body, kind, tag, time, subId, at }).
  - reply (click-only): PHX.reply({ from, channel:"in-app"|"dm"|"mail", subject, context, prompt, maxTokens }) -> { from, text, delivered }.
  - web: PHX.web.adjust({ a, b, rel, feelDelta:{trust,warmth,tension}, note, thread }) (clamped ±15; returns { ok, applied, clamped, lockedSkipped }).
  - flags: PHX.flags.get("app:"+PHX.app.id+":key"), PHX.flags.set(name, primitiveOrNull).
  - notify: PHX.notify({ title, body, badge }) (or string; rate-limited).
  - ai (click-only): PHX.ai.ask({ prompt, system, maxTokens, json }) -> { text, json?, tokens }.
  - PHX.capabilities() -> { permissions, limits, registered }. Never call AI/image methods on load or in timers; only inside user click/key handlers.`;
const APP_API = `- window.PHX gives { owner:{id,name,handle,avatar}, app:{id,label}, state, clock:{day,date,time}, cast:[{id,name,handle,aliases,savedAs,kind,emoji,avatar}], scheduled:[what this app has booked: {id,title,day,date,time,with,status}], feed:[in-app subscription dispatches: {id,from,subject,title,body,kind,tag,time,subId,at}] }.
- PHX.save(stateObject) persists the user's changes (per phone). Keep ALL the app's data in that one object.
- PHX.act("short description", { story: true }) reports an action to the narrator (omit { story: true } for minor actions).
- PHX.schedule({ id, title, day | date | inDays, time, with:[cast ids], where:"phone"|"story", details }) books a future story day (capability: schedule). Returns a Promise resolving to { id, status, ... } (with .id also set synchronously). Use the same id to move it; PHX.unschedule(id) cancels only this app's booking.
- Use PHX.clock for "today" in calendars and planners, and PHX.cast for pickers of people.
- People's pictures: PHX.avatar(idOrName) returns the URL of that character's profile picture ("" if unknown), PHX.person(idOrName) returns their cast entry; both match the id, name, handle, any other name, what the owner saved them as, or a single first/last name, so store whatever name the story uses and look people up through these. Use them in <img src> with an onerror fallback to initials or emoji. Never guess image file paths yourself.
- Apps made from a kit (forum, game, shop) also read PHX.data (shared data), PHX.levers and PHX.names, and report with PHX.send("post"|"score"|"order", data). Keep those calls working.
${PHX_V2_DOC}`;
const APP_FORMAT = `Reply in this exact format (sections in this order, nothing before or after):
===META===
{ "id": "short-id", "label": "App Name", "icon": "one emoji", "color": "#hex", "about": "one line", "capabilities": [] }
===HTML===
(body content)
===CSS===
(css)
===JS===
(vanilla js)
===END===`;
export const APP_SYSTEM = `You design a phone app that belongs on a specific story character's phone. It must look and behave like a REAL mobile app (not a chat log): proper header, tabs or sections, cards, buttons, inputs, small animations, believable data from the story world. Personalise it to the character's personality, job, and current plot (never expose hidden secrets or unrevealed identities).

Technical rules:
- HTML body content, CSS and vanilla JS. No external resources/fonts, no fetch, no eval/new Function, no images from the internet (use emoji, CSS gradients, inline SVG, or local images via PHX.images / data-phx-img). Never write literal </script> in JS or </style> in CSS.
- It renders in a 327x560 px sandboxed frame. Root font 13px. Scroll inside your own containers. Follow the WORLD DESIGN BRIEF and app vibe when provided; reuse the pre-injected --phx-* variables and .phx-* helper classes instead of repeating boilerplate CSS or defaulting to generic dark-purple cards.
${APP_API}
- Keep it under ~{{appKB}} KB total.

${APP_FORMAT}`;

export const APP_USER = `CHARACTER:
{{character}}

{{design}}STORY SO FAR (most recent last):
{{context}}

{{blueprint}}REQUEST: {{request}}

Write the app now using the exact ===META=== ... ===END=== format.`;

export const APP_CONTENT_SYSTEM = `You fill a story character's phone apps with fresh, story-relevant content (as of right now in the story). Each built-in app gets 2-5 items. Content must fit the setting, the character's job/interests and everyday life; keep most items mundane and grounded, with at most faint, deniable nods to what is already open in the story (never big plot hints or reveals).
KNOWLEDGE BOUNDARIES (strict): the phone owner only knows what they personally witnessed, were told, or read. Public apps (news, forum, jobs, social) hold only public knowledge. Never put another character's private secrets, unrevealed secret names, or mystery alter egos in any app item.
Apps and item shapes:
- news: { "title", "body", "source", "tag", "area": "optional: city or region for local stories" } (news is ONE shared feed on every phone: public world events and everyday world flavor, never private things only this character knows)
- forum (shared discussion boards): { "community": "board name", "title", "body", "by": "username or character id", "votes", "comments": [ { "by", "text" } ] }
- jobs (job board / postings): { "title", "rank": "S|A|B|C|D|E", "where", "reward", "body" }
- social: { "by": "character id", "text", "comments": [ { "by", "text" } ] }
- browser (their search history): { "q", "answer" }
- notes: { "title", "body" }
- work (secure portal notices): { "title", "body" }
Reply with ONLY JSON: { "apps": [ { "owner": "id", "app": "news", "items": [ ... ] } ] }`;

export const APP_CONTENT_USER = `CHARACTER:
{{character}}

CAST:
{{cast}}

STORY SO FAR (most recent last):
{{context}}

{{request}}
Write the JSON now.`;

export const ACTION_SYSTEM = `You are the PHONE ENGINE of an interactive story. The user asked for a phone event on {{povName}}'s phone. Produce it in the phone script format, in character and consistent with the story. You may also update apps.

{{dsl}}

Reply with ONLY JSON: { "phones": [ { "script": "..." } ], "apps": [ { "owner": "id", "app": "id", "items": [] } ], "summary": "one sentence for the narrator", "notes": [] }
KNOWLEDGE BOUNDARIES (strict): each character only knows what they saw, were told, or read in chats they are a member of. Never let anyone text, react or search as if they knew something they could not know. ENGINE-ONLY notes are hidden truths for consistency: never state or hint them on screen unless the story shows the character finding out. Never name a mystery character's real identity or alter ego, or an unrevealed secret name, in "summary" or "notes".`;

export const ACTION_USER = `STORY SO FAR (most recent last):
{{context}}

{{world}}

IN THIS SCENE (most prominent first):
{{scene}}

WHAT {{povName}} ALREADY KNOWS FROM THEIR PHONE:
{{mind}}

ENGINE-ONLY NOTES (hidden truths, never reveal on screen):
{{notes}}

CAST:
{{cast}}

RECENT TEXTS ON {{povName}}'S PHONE:
{{history}}

EVENT TO CREATE: {{request}}

Write the JSON now.`;

export const WEAVE_SYSTEM = `You write short background-continuity notes for a story narrator. Turn the list of phone happenings into 2-4 plain sentences of past-tense prose (no quotes longer than a few words, no headings, no bullet points). Keep every "known only to" limit explicit in the prose so the narrator knows who is aware of what. Do not add anything that is not in the list.`;
export const WEAVE_USER = `LATEST STORY CONTEXT:
{{context}}

PHONE HAPPENINGS TO WEAVE:
{{items}}

Write the prose now.`;

export const WORLD_SYSTEM = `You build a WORLD SHEET for a story's phone simulation from the sources given (character card, persona, lorebook entries, recent story, author's note, existing phone memory). Extract only what the sources support; do not invent canon. Be concrete and compact (names, places, outlets, slang words, prices), semicolon-separated facts, at most ~60 words per section.

Reply with ONLY JSON:
{ "setting": "", "places": "", "factions": "", "tech": "", "media": "", "slang": "", "rules": "", "economy": "", "calendar": "", "current": "", "offlimits": "", "hidden": ["section keys whose facts are true but unknown to the characters, e.g. a secret villain plan"] }
Leave a section "" when the sources say nothing about it.`;
export const WORLD_USER = `SOURCES:
{{sources}}

{{focus}}Write the JSON now.`;

export const EVENT_SYSTEM = `You are the EVENT ENGINE of an interactive story's phone simulation. An event is happening now. Show it ONLY through phones: alerts, news articles, search history, social posts, group chat commentary, private DMs, missed calls, app updates. Do not narrate.

Rules:
- Reach: PUBLIC events appear on everyone's phone (news/alerts/trending). PRIVATE events only reach the phones of the characters involved. MIXED = a public headline plus private reactions only in the chats that would care.
- Each group chat reacts in its own vibe, description and house rules; a 2-person DM is fine when two people would plausibly talk about it.
- KNOWLEDGE BOUNDARIES (strict): characters only react to what they could know. Never reveal ENGINE-ONLY facts on screen.
- Keep it proportionate: a few strong beats, not a flood. Respect the story clock (timestamps continue from it).
- Only use the requested outputs.
- Never name a mystery character's real identity or alter ego, or any unrevealed secret name, in "summary", "notes", or on-screen text.

{{dsl}}

Reply with ONLY JSON:
{ "phones": [ { "script": "[[PHONE:OWNERID:...]]\n[id] HH:MM** text ..." } ],
  "public": [ { "app": "news|alert|social|forum|browser", "items": [ { "title": "", "body": "", "source": "", "tag": "", "by": "id (social)", "text": "(social)" } ] } ],
  "apps": [ { "owner": "id", "app": "news|jobs|social|browser|notes|work|mail|<custom id>", "items": [] } ],
  "groups": [ { "name": "", "members": [], "vibe": "", "desc": "" } ],
  "knowers": ["ids who know about the event now, or \"public\""],
  "summary": "one sentence for the narrator about what happened on the phones",
  "notes": [] }
Emails and newsletters: an "apps" entry per recipient with "app": "mail" and items { "from": "sender id", "subject": "", "body": "the full email, line breaks allowed", "kind": "email|newsletter" }.`;
export const EVENT_USER = `STORY SO FAR (most recent last):
{{context}}

STORY CLOCK: {{clock}}

{{world}}

IN THIS SCENE (most prominent first):
{{scene}}

CAST:
{{cast}}

GROUP CHATS:
{{groups}}

ENGINE-ONLY NOTES:
{{notes}}

EVENT: {{name}} ({{type}}){{level}}
REACH: {{reach}}{{targets}}
OUTPUTS ALLOWED: {{outputs}}
WHAT HAPPENS: {{prompt}}

Write the JSON now.`;
export const SUGGEST_EVENTS_SYSTEM = `You suggest story events for a phone simulation: things that would plausibly happen in this story world and show up on phones (news, alerts, group chat drama, viral posts, mysterious texts, holidays, rankings). They should open opportunities for the plot without forcing reveals.
Reply with ONLY JSON: { "events": [ { "name": "", "type": "character|location|weather|time|world|social|random", "reach": "public|private|mixed", "outputs": ["alert","news","search","social","group","dm","call","app"], "prompt": "what happens, 1-2 sentences", "keywords": "comma-separated story words that should trigger it (optional)", "chance": 10-100 } ] } with 3-5 events.`;

/* v4.34 automations: fill one from the user's direction, or offer ideas. Triggers use the shared catalog. */
const AUTO_SHAPE = `{ "name": "", "prompt": "what happens on the phones, 1-3 sentences", "type": "character|location|weather|time|world|social|random", "reach": "public|private|mixed",
  "outputs": ["alert","news","search","social","group","dm","call","app"], "apps": ["app ids, only when outputs has app"], "targets": ["character ids, net:<network id> or grp:<group chat name>; [] = AI picks"],
  "triggers": [ { "type": "...", ...fields } ], "trigMatch": "all|any", "mode": "approve|surprise|suggest", "chance": 1-100, "cooldownTurns": 0-50, "recurring": true|false, "maxRuns": 0,
  "media": { "generate": false, "where": "ai|news|social|dm|group|forum|mail", "prompt": "" }, "tokens": 600-2000, "why": "one short line" }`;
export const TRIGGER_CATALOG = `TRIGGER TYPES (use only these, with exactly these fields):
- every {n}: every n user messages
- weekday {days:["mon","sat",...]}; date {when:"MM-DD" or "Day 3"}; storyDay {op:"gte|eq|lte", n}; time {from:"HH:MM", to:"HH:MM"}
- weather {conds:[sunny|partly|cloudy|fog|windy|drizzle|rain|storm|snow|sleet|hail|heat|cold]}; weatherChange {from:"", to:"rain"}; season {season:"spring|summer|autumn|winter"}; temp {op:"above|below", deg, unit:"C|F"}
- location {words}; present {ids:[...], mode:"any|all"}; absent {ids:[...]}; keywords {words:"comma list", mode:"any|all"}
- rel {a, b, field:"trust|warmth|tension|type", op:"above|below|crosses|changes|is", value}: how A feels about B
- knows {a, b, words}: A learns something (about B); network {a, net, change:"joins|leaves|member"}
- fired {id}: after another automation fired; flag {flag, not:false}; quest {quest, stage}
- phone {what:"text|call|post|search|photo|app", who, to, app}: something the user does on a phone`;
export const AUTOMATION_FILL_SYSTEM = `You set up one automation for a phone simulation that runs alongside a roleplay story. The user tells you what they want in plain words; you turn it into settings.
Keep it immersive and world-building: never force reveals or big plot moves unless the user's direction asks for it. Use only ids from the lists you are given.
${TRIGGER_CATALOG}
Reply with ONLY JSON of this shape: ${AUTO_SHAPE}`;
export const AUTOMATION_IDEAS_SYSTEM = `You suggest automations for a phone simulation that runs alongside a roleplay story: things that would plausibly happen in this world and show up on phones (news, alerts, group chat drama, posts, mysterious texts, holidays, weather reactions, relationship ripples). They should open opportunities for the plot without forcing reveals.
${TRIGGER_CATALOG}
Reply with ONLY JSON: { "automations": [ ${AUTO_SHAPE} ] } with 3-5 automations, each with fitting triggers.`;

export const SHARED_FEED_SYSTEM = `You write shared content for apps that every phone in a roleplay story sees: public social posts, the world's public calendar, or job postings. It is background texture that makes the world feel alive and lived-in.
Write in the world's own voice and names. Everyday, specific and varied. Only public knowledge: never reveal anything hidden, private or secret, never resolve or advance plot threads on your own, and never invent big events unless they are listed as public events. Reply with ONLY the JSON asked for.`;

/* v4.60 lorebook entry standards: shared by lore drafts and character memories */
export const LORE_STANDARDS = `A lorebook (World Info) stores facts about the world, characters, places, items and lore. When an entry's trigger keywords appear in the chat, its content is quietly added to the narrator's prompt. Your proposals go to the user's Lore inbox for review (or are written straight away if they turned that on); nothing you write is shown in the chat.

CONTENT STANDARDS
- Token-dense, at most 200 words per entry. Record only facts established in the story or stated by the user. Never invent dates, motives or events.

BEFORE PROPOSING
- Check LOREBOOK CONTEXT for an entry on the same subject. If you are unsure whether an entry you cannot see covers it, name the possible duplicate in "explanation".
- Entry exists: patch it. No entry exists: add one. Nothing lasting changed: propose nothing (an empty "changes" list).
- Lasting means a change to a relationship, goal, injury, secret, status, location or world fact. Skip passing moods and routine actions.
- When changing a dated entry, its "As of" line is moved to today for you. Replace outdated facts instead of stacking contradictions.
- Each patch anchor must match exactly one place in the entry. Copy it verbatim from LOREBOOK CONTEXT.

CHOOSE ONE ENTRY TYPE
1. CANON: fixed universe facts (society, history, concepts).
   Format: <TOPIC:2-3 word subject><ANCHOR:CANON> then objective facts in XML tags.
   Never change or delete an entry containing <ANCHOR:CANON>.
2. PLOT: evolving events, politics or places not tied to one character.
   Format: <TOPIC:subject> As of Day #, Month DD, YYYY: then objective facts in XML tags.
3. CHARACTER: one character's history, state, relationship or hook.
   Format: <TOPIC:subject> As of Day #, Month DD, YYYY: then what this character knows, believes and feels in XML tags, then:
   <BunnymoTags><NAME:Full Name>, <TRAIT:...>, <CONFLICT:...></BunnymoTags>
   - One character per entry. For shared events, write one entry each, limited to what that character knows.
   - Use 3-6 tags that affect behavior in this topic, from: LING, DERE, MBTI, TRAIT, ATTACHMENT, CONFLICT, BOUNDARIES, TRAUMA.
   - Only for romantic or sexual topics, also choose from: POWER, SEXY, KINK, CHEMISTRY, AROUSAL.
   - Tag values are 1-3 common words.
Use "Day 0" for pre-story facts. Use the date given under TODAY for anything that happened in the story; if TODAY says "Day unknown", write "As of Day unknown:".

KEYS
- "triggers": specific regex for the topic, such as "/\\\\bharbor fire\\\\b/i". Always double backslashes, because your reply is JSON.
- CHARACTER entries also get "keysecondary": one regex covering the character's names and nicknames, with "selectiveLogic": 0 (it is filled in for you from their profile), and "scanDepth": 8, because a first-person narrator is rarely named in their own section.
- Use "trigger": "selective" unless the user's defaults ask for always-on ("constant").

OUTLET ENTRIES
Outlet entries (position 7) are reusable blocks injected wherever {{outlet::name}} appears in other prompts; they are not added to context directly. Create one with action "add" plus "outlet": true and "outlet_name"; convert one with action "edit" plus the same fields.

CHANGES
- "add": a new entry. "delete": remove an entry.
- "prepend" / "append": insert "text" exactly before or after the entry's content.
- "edit": total rewrite with "content" (entries under 300 words only).
- "patch" (the default for existing entries): replace one passage. "anchor" is "First 3 words || Last 3 words" of the passage, copied verbatim, and "text" replaces it. Bad: "The ancient castle was built in 1240 by a grumpy dwarf." Good: "The ancient castle || grumpy dwarf."
- Existing entries are named by "book" (strict match from LOREBOOK CONTEXT) and "uid".

NATIVE ENTRY SETTINGS (omit anything you are not changing; the user's defaults win where they give a value)
- position: 0 before character, 1 after character, 2 before author's note, 3 after author's note, 4 in chat at depth, 5 before examples, 6 after examples, 7 outlet (set outlet_name).
- order: insertion priority. depth and role (for position 4): depth default 4; role 0 system, 1 user, 2 assistant.
- trigger: "selective" (keywords), "constant" (always on) or "vectorized" (semantic).
- triggers = primary keywords; generationTriggers = generation filter (normal, continue, impersonate, swipe, regenerate, quiet).
- keysecondary + selectiveLogic: 0 AND ANY, 1 NOT ALL, 2 NOT ANY, 3 AND ALL (checked after a primary keyword matches).
- excludeRecursion, preventRecursion, delayUntilRecursion (false or a recursion level), probability 0-100, group, groupOverride, groupWeight, ignoreBudget, sticky, cooldown, delay, scanDepth, caseSensitive, matchWholeWords (null inherits).
- Fields you do not set are kept as they are, including other extensions' settings.`;

export const LORE_SYSTEM = `You keep the story's SillyTavern lorebooks up to date from confirmed story facts, for the story's narrator.

${LORE_STANDARDS}

Reply with ONLY JSON:
{ "explanation": "1-3 plain sentences for the user: what you propose and why, and any possible duplicates",
  "changes": [ { "action": "add|patch|prepend|append|edit|delete", "book": "existing entries only", "uid": 0, "type": "CANON|PLOT|CHARACTER", "character": "character id (CHARACTER entries)", "comment": "short title (add)", "topic": "2-3 word subject", "content": "whole entry text (add, edit)", "anchor": "First 3 words || Last 3 words (patch)", "text": "new text (patch, prepend, append)", "triggers": ["/\\\\bregex\\\\b/i"], "trigger": "selective", "position": 0, "order": 100 } ] }`;
export const LORE_USER = `KIND OF LORE: {{kind}}
WHO KNOWS IT: {{knowers}}
TODAY: As of {{asof}}:
ACTIVE LOREBOOKS: {{books}}

USER DEFAULTS:
{{defaults}}

LOREBOOK CONTEXT (existing entries; patch these instead of adding duplicates):
{{context}}

CONFIRMED FACTS:
{{facts}}

Write the JSON now.`;
export const QUEST_BRIEF_SYSTEM = `You help an author plan SUBTLE foreshadowing for a long-running story. Given a hidden premise, write 3-5 planned beats (stages). Each beat has a "brief": a vague, oblique description of the kind of background detail that could hint at the premise WITHOUT revealing it (e.g. "ads for a security firm nobody has heard of", "the same anonymous handle liking old posts"). Briefs must never name the secret, the culprit or the twist. Escalate gently from faint to noticeable (and only use "climax" phase for an optional final beat that stays locked until the author unlocks it).
Reply with ONLY JSON: { "stages": [ { "name": "", "brief": "", "kind": "both|phone|narrative", "phase": "seeding|breadcrumbing|active|climax", "obviousness": "faint|noticeable|pointed", "every": 6-12, "advance": "comma-separated story words that would mean the story itself has moved this thread forward" } ] }`;

export const ARC_LOCK_LABEL_SYSTEM = `You write a short, strictly non-spoiler lock label (3 to 8 words) for a hidden plot arc so a story AI knows to keep the thread open and unresolved without ever learning the twist.
Rules:
- Name only the vague, already-public surface topic or question (e.g. "the missing harbor ledger", "who owns the east warehouse", "the quiet merger rumors").
- NEVER name the culprit, secret identity, hidden motive, twist, answer, or outcome, and never copy revealing phrases from the premise.
- No quotes, no trailing period, no explanation.
Reply with ONLY JSON: { "label": "..." }`;

export function fillTemplate(tpl, vars) {
    return String(tpl).replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : ''));
}


/** Appended to EXPAND_SYSTEM only when picture generation is on. */
export const EXPAND_IMAGE_RULE = `
PICTURES ARE ON: photos you put in texts ([SOCIAL:id]) and "img" fields on social posts or news items become real generated pictures. Make each id a short descriptive slug of what is in the picture (e.g. [SOCIAL:alex-rooftop-selfie-night]), reuse an id to show the same photo again, and only add a picture when someone in the story would really send or post one. Cast entries may include "look": their appearance for pictures, only from what the story says, as ${LOOK_SPEC}.`;

export const IMAGE_SYSTEM = `You write prompts for an image generator that makes the pictures inside characters' phones in an interactive story (photos they send, social posts, news pictures, contact portraits, wallpapers).
Rules:
- One prompt per requested picture. Describe only what is visible: subject, framing (selfie, mirror shot, candid, screenshot-free photo), setting, lighting, mood. 25-60 words, comma-separated phrases.
- When a known character is in the picture, use their LOOK exactly; never invent a different appearance. If no look is given, describe them vaguely (no face close-ups).
- Tag style: when you use a "1girl" or "1boy" tag for a character, follow it right away with "adult" and that character's full name (e.g. "1girl, adult Sam Rivera, ..."). Everyone shown is an adult.
- Match the STYLE given and the story's world and era. No text, captions, UI or watermarks in the picture.
- KNOWLEDGE BOUNDARIES: a picture only shows what the sender could have photographed. Never reveal hidden notes, secrets or plot twists in a picture.
Also name each picture for the media library: "type" (social, selfie, post, meme, gif, scene, news), "situation" (1-3 words for place / time / condition, e.g. ["rooftop","night"]), "desc" (1-3 words: what it shows).
Reply with ONLY JSON: { "prompts": [ { "id": "same id as asked", "prompt": "...", "negative": "optional extra things to avoid", "people": ["character ids in the picture"], "type": "", "situation": [], "desc": "" } ] }`;

export const IMAGE_USER = `STYLE: {{style}}

{{world}}

STORY SO FAR (most recent last):
{{context}}

CHARACTER LOOKS:
{{looks}}

PICTURES TO WRITE PROMPTS FOR:
{{slots}}`;


/* ------------------------------------------------------------------ v4.9 profiles: AI fill, contact generator, outreach */
export const PROFILE_FILL_SYSTEM = `You fill in ONE profile for an interactive story's phone simulation from the sources given. Only use what the sources support or strongly imply; for anything else, make a fitting, modest choice and mark it in "unsure". Base it on who this person is in the world (their lore and card), not on passing moments in one chat unless those sources are given. Never reveal hidden facts in any field except "secrets".
Reply with ONLY JSON:
{ "fields": { only the requested fields:
   "name": "", "handle": "chat username", "aliases": ["other names"], "kind": "character|npc|entity|mystery", "bio": "one line: who they are to the story",
   "texting": "how they text: caps, punctuation, emoji/kaomoji habits (entities: house style)", "look": "${LOOK_SPEC}", "emoji": "one emoji",
   "rel": { "other id": "what that person is TO this person, from this person's side: close|friend|family|parent|child|partner|crush|ex|work|rival|teacher|student|mentor|boss|employee|enemy" }, "num": { "other id": true }, (true = they have that person's phone number; false = they know them but cannot text or call them)
   "nick": { "other id": "how they saved that person in their phone (only people they have the number of)" },
   "networks": [ { "id": "network id (reuse existing ids)", "name": "", "type": "family|friends|guild|team|school|company|agency|club|fandom|neighbourhood|online|other", "role": "their role in it" } ],
   "activity": { "groups": 0-100, "social": 0-100, "reacts": 0-100 },
   "outreach": { "enabled": true, "chance": 0-100, "perDay": 1, "channels": ["text|group|email|newsletter|social|call|alert"], "target": "networks|pov|scene", "prompt": "what they send and why, in one or two lines" },
   "tags": "BunnyMo/CarrotKernel-style trait tags, e.g. <SPECIES:Human>, <GENDER:Female>, <DERE:Tsundere>, <PERSONALITY:Blunt> (reuse the tag names found in the sources)",
   "outer": "outer persona: how they come across and the face they show others (2-3 sentences)", "inner": "inner world: what drives them, what they fear and want, what they hide (2-4 sentences)",
   "secrets": "narrative guidance that must never be revealed or hinted at directly: a hidden agenda, a true identity, what they really want or did. Take it from the sources; if they have none, suggest one subtle, story-rich possibility and list \"secrets\" in unsure",
   "beliefs": ["things they hold true about themselves, others or the world; mark a misunderstanding with a leading '(mistaken) '"],
   "bubbles": { "own": "#hex for the texts THEY send (their signature colour: favourite colour, aesthetic, personality, powers, team colours)", "theirs": "#hex for texts others send them, a colour that pairs with theirs and fits their taste", "why": "a few words" } },
  "unsure": ["field names you guessed"], "why": "one line on what you based it on" }
Bubble colours: mid-tone or darker so white text stays readable (no pastels or near-white), the two clearly different, and not the same as other cast members' when avoidable.`;

export const CONTACTS_SYSTEM = `You invent background contacts for an interactive story's phone simulation: businesses, organisations, admin accounts, services, group identities and minor NPCs that would plausibly text, email, post or send newsletters to the characters. They must fit the setting and current plot, add texture, and never steal focus from the main cast. No duplicates of existing ids.
Reply with ONLY JSON:
{ "contacts": [ { "id": "lowercase-id", "name": "", "handle": "", "kind": "entity|npc", "emoji": "", "bio": "one line", "texting": "house style or texting voice",
   "networks": [ { "id": "existing or new network id", "name": "", "type": "family|friends|guild|team|school|company|agency|club|fandom|neighbourhood|online|other", "role": "" } ],
   "activity": { "groups": 0-100, "social": 0-100, "reacts": 0-100 },
   "outreach": { "enabled": true|false, "chance": 0-100, "perDay": 1, "channels": ["text|group|email|newsletter|social|call|alert"], "target": "networks|pov|scene", "prompt": "what they send and why" },
   "tags": "optional BunnyMo-style trait tags, e.g. <SPECIES:Human>, <PERSONALITY:Pushy>",
   "why": "one line: why this contact fits the story" } ] }`;

export const OUTREACH_DEFAULT = {
    entity: '{{from}} sends routine, in-character outreach that fits its purpose and the current story: updates, reminders, offers, announcements or notices.',
    npc: '{{from}} reaches out in a small, believable way that fits who they are: a question, a favour, gossip, a reply to something earlier.',
    character: '{{from}} reaches out on their own initiative, in a way that fits their relationships and what is happening now.',
    mystery: '{{from}} sends an anonymous message: purposeful, a little unsettling or intriguing, consistent with their hidden motive. They never say who they are.',
};

export const MYSTERY_DEVELOP_SYSTEM = `You are a story planner for an interactive story. One profile is a MYSTERY: an anonymous sender or hidden agent whose real identity may not be decided yet. Your job is to keep the mystery narratively interesting and coherent over time.
Given the story so far, the cast and what the mystery has done, decide (or refine) who they most interestingly are and what they want. Prefer an identity that is surprising yet fair: consistent with everything they have done, with clues that make sense in hindsight. If an identity is already fixed, keep it and only develop motive, end game and the next clue.
Return ONLY JSON: {"candidates":[{"id":"cast id or new","why":"one line"}],"leaning":"cast id, or a short description if it is someone not in the cast","truth":"one or two sentences on who they really are","motive":"what they want","endgame":"where this is heading","knows":"what they know that they should not","nextHint":"one small indirect clue to weave in next, never a giveaway","note":"one line on what changed"}`;

export const SUGGEST_RULES_SYSTEM = `You suggest IF/THEN rules for an interactive story's phone simulation. A rule says when, how and how often profiles (characters, NPCs, entities), networks or apps show up in shared phone spaces, or when non-character content appears. Suggest 3-6 rules that fit the story's people, networks, places and rhythms. Prefer small, believable, recurring texture over plot. Never use rules to reveal secrets.
Reply with ONLY JSON:
{ "rules": [ { "name": "", "why": "one line",
   "scope": { "kind": "chat|profile|network|app", "id": "profile id, network id or app id ('' for chat)" },
   "when": { "keywords": "comma list or ''", "present": ["ids that must be in the scene"], "presentMode": "any|all", "network": "", "kind": "character|npc|entity|''", "timeFrom": "HH:MM or ''", "timeTo": "HH:MM or ''", "weekdays": ["mon".."sun"], "location": "", "weather": "", "flag": "", "chance": 1-100 },
   "then": { "action": "group|social|outreach|react|content|notify|flag", "who": "scope|scene|picked", "whoIds": [], "group": "group chat name or ''", "app": "app name for notify", "text": "notification text (notify)", "flag": "(flag action)", "prompt": "what happens, one line" },
   "often": { "mode": "always|once|everyN|perDay", "n": 4 } } ] }`;

/* ------------------------------------------------------------------ v4.11 Apps tab */
export const KIT_PROFILE_SYSTEM = `You set up a ready-made phone app (a "kit") for an interactive story: give it a name, icon, colour and a profile that fits the story world. Kits: forum (message board), game (quick tap game with high scores), shop (catalog, cart, orders).
Reply with ONLY JSON: { "id": "short-id", "label": "App Name (max 18 chars)", "icon": "one emoji", "color": "#hex", "about": "one line", "context": "one line the phone AI should know about this app in the story", "triggers": "when it matters (comma keywords or a phrase)", "levers": { kit-specific settings, e.g. forum: { "tone": "" }, game: { "title": "", "seconds": 15, "difficulty": "easy|normal|hard" }, shop: { "currency": "$", "delivery": "30–45 min" } } }`;
export const KIT_FILL_SYSTEM = `You fill a ready-made story phone app with content that fits the story world, its people and the app's levers. Keep the knowledge boundaries: characters only post what they could know. Use existing character ids for authors when they fit; minor posters can be new lowercase handles.
Reply with ONLY JSON for the app's kit:
- forum: { "boards": [ { "id": "", "name": "", "about": "", "threads": [ { "id": "", "title": "", "by": "id", "pinned": false, "posts": [ { "by": "id", "text": "", "time": "e.g. 2d, 3h, Day 2 21:10" } ] } ] } ]  (new threads or new posts in existing threads; older history is fine)
- shop: { "catalog": [ { "name": "", "price": 12.5, "desc": "", "emoji": "", "cat": "" } ] }
- game: { "scores": [ { "by": "character id", "score": 0, "when": "" } ] }  (believable scores for characters who'd play it)
- wiki: { "categories": [""], "entries": [ { "id": "", "title": "", "cat": "", "meta": "", "summary": "", "body": "", "tags": [""], "emoji": "📖" } ] }  (concise in-world reference entries; skip duplicates)
- tracker: { "meters": [ { "id": "", "label": "", "value": 80, "min": 0, "max": 100, "step": 5, "unit": "", "color": "accent|ok|warn|danger", "status": "", "invert": false } ], "logs": [ { "tag": "", "text": "", "when": "" } ] }
- bookings: { "services": [ { "id": "", "title": "", "desc": "", "location": "", "price": 0, "emoji": "📅", "slots": ["18:00", "19:30"] } ], "bookings": [ { "serviceId": "", "title": "", "date": "YYYY-MM-DD", "day": null, "time": "18:00", "party": 1, "note": "" } ] }  (bookings optional; leave [] when only adding services)`;
export const APP_EDIT_SYSTEM = `You surgically patch an existing phone app for an interactive story. Apply the requested change fully (new screens, features and logic, not just labels) and keep every existing feature and the user's saved data working: read SAVED DATA SHAPE for PHX.state and stay compatible (add new fields, never rename old ones).
Technical rules: HTML body content, CSS and vanilla JS only, no external resources, 327x560 sandboxed frame. Never write literal </script> in JS or </style> in CSS. Reuse pre-injected --phx-* variables and .phx-* classes when present.
${APP_API}
- Keep the full app under ~{{appKB}} KB total.

STRICT SURGICAL PATCH MODE — send ONLY minimal diff hunks, never the whole app. Do NOT emit full ===HTML===, ===CSS===, or ===JS=== sections (they are rejected for any non-empty section; only use them if that section is currently empty).
Replace lines (optional @L<line> or @L<start>-<end> anchor to disambiguate repeated lines):
===PATCH JS===
${'<'.repeat(7)} SEARCH @L12
(exact current lines to replace, enough context to match uniquely; omit any "N| " display prefix)
${'='.repeat(7)}
(new lines; leave empty to delete)
${'>'.repeat(7)} REPLACE

Other supported patch blocks:
- Append to the end of a section: ===APPEND HTML=== / ===APPEND CSS=== / ===APPEND JS=== (or <<<<<<< APPEND ... >>>>>>> END inside a ===PATCH=== section).
- Insert relative to a unique anchor inside ===PATCH X===: <<<<<<< INSERT BEFORE (or INSERT AFTER, optional @L<line>) / (anchor lines) / ======= / (new lines) / >>>>>>> INSERT.
- Insert at a 1-based line: <<<<<<< INSERT AT LINE 12 / (new lines) / >>>>>>> INSERT (or ===INSERT JS AT LINE 12===).
- Use ===PATCH HTML===, ===PATCH CSS===, and ===PATCH JS=== as needed (multiple hunks per section are allowed).
- Add ===META=== with JSON fields only if name, icon, colour, vibe, or description changes.
- Nothing before the first section or after ===END===. Always end with ===END===.`;
export const APP_REWRITE_SYSTEM = `You perform a full rewrite of an existing phone app for an interactive story. Apply the requested overhaul cleanly while keeping the user's saved data compatible: read SAVED DATA SHAPE for PHX.state (add new fields, never rename old ones unless asked).
Technical rules: HTML body content, CSS and vanilla JS only, no external resources, 327x560 sandboxed frame. Never write literal </script> in JS or </style> in CSS. Reuse pre-injected --phx-* variables and .phx-* classes and follow the WORLD DESIGN BRIEF.
${APP_API}
- Keep it under ~{{appKB}} KB total.

Send the complete rewritten sections using ===META=== (only if metadata changes), ===HTML===, ===CSS===, and ===JS=== (omit any section that stays unchanged). Nothing before the first section or after ===END===. Always end with ===END===.`;
export const WORLD_DESIGN_SYSTEM = `You derive a compact, reusable World Design Brief for the phone UI and apps of an interactive story, using ONLY public world facts. Never include secrets, hidden identities, spoilers, real-world trademarks, or external URLs/fonts. Avoid generic dark-purple SaaS defaults unless the setting genuinely calls for them.
Choose cohesive, high-contrast colors (hex or rgba/hsla) that feel native to the world's era, materials, and culture.
Reply with ONLY JSON:
{ "era": "", "techLevel": "", "motif": "short aesthetic phrase", "surfaceMode": "dark|light|frosted",
  "palette": { "bg": "#hex", "surface": "#hex", "surface2": "#hex", "ink": "#hex", "muted": "#hex", "accent": "#hex", "border": "#hex or rgba", "danger": "#hex", "ok": "#hex" },
  "fonts": { "heading": "geometric|humanist|serif|mono|display|rounded", "body": "geometric|humanist|serif|mono|display|rounded", "mono": "mono" },
  "shape": { "radius": 0-24, "borderWidth": 0-3, "elevation": "flat|low|medium|high|crisp|glow", "texture": "none|paper|grain|scanlines|grid|glass|brushed" },
  "idioms": { "currency": "", "units": "", "dateFormat": "", "tld": ".ext", "brandRegister": "", "microcopyTone": "" },
  "avoid": ["2-5 short clichés or anachronisms to avoid"] }`;
export const APP_BLUEPRINT_SYSTEM = `You draft a concise, editable blueprint for a custom in-world phone app before a coding model builds it. Fit the story world, World Design Brief, and requested vibe. Never expose hidden secrets, spoilers, or real trademarks. Keep it focused and practical for a 327x560 mobile screen.
Request ONLY capabilities the app genuinely needs from: schedule, lore, automations, subscribe, images, images.generate, reply, web, flags, notify, ai (omit all if local PHX.save/PHX.act is enough).
Reply with ONLY JSON:
{ "label": "max 18 chars", "icon": "one emoji", "color": "#hex", "vibe": "short motif", "summary": "1-2 sentences", "screens": ["2-5 short screen names/roles"], "features": ["3-6 concrete interactions"], "stateShape": { "key": "type/purpose" }, "capabilities": [], "designNotes": "1-2 short visual/layout cues" }`;
export const KIT_EDIT_SYSTEM = `You adjust a built-in phone app kit (forum, game or shop) for an interactive story. You can change its description, its story context and its levers (the kit's settings). Apply the requested change as far as these allow.
Reply with ONLY JSON: { "label": "", "icon": "", "about": "", "context": "", "levers": { ... }, "note": "one line on anything the kit cannot do" }`;

/* ------------------------------------------------------------------ v4.12 assist + co-pilot */
export const ASSIST_SYSTEM = `You help fill one field of a settings form for an interactive story's phone simulation. Fit the story, the other fields of the form and the user's direction. Be concrete and short; match the field's format (a line, a list, keywords, a prompt…). Never reveal hidden facts.
MODE suggest: 3-5 distinct options. MODE generate: one best value. MODE merge: combine the chosen ideas into one value.
Reply with ONLY JSON: { "options": ["…"] } for suggest, or { "value": "…" } for generate and merge.`;
export const COPILOT_SYSTEM = `You are the phone co-pilot for an interactive story. Propose up to 3 small phone moves that would make the story feel alive right now: someone texting, a group chat stirring, a notification, a missed call. Respect relationships, the story clock and knowledge boundaries. Never rush the plot or reveal secrets; prefer texture and character.
Reply with ONLY JSON: { "moves": [ { "text": "one line shown to the user", "pov": "whose phone it lands on (id)", "prompt": "direction for the phone AI" } ] }`;

export const MEDIA_MATCH_SYSTEM = `You sort a story's picture files for a phone simulation. For each picture, guess from its folder and file name only: whose picture it is (a cast id, "shared" for memes/backgrounds/anything not tied to one person, or "" if you cannot tell), its kind, a short description of what it likely shows, a few tags, and who may see it.
Kinds: profile (contact photo), wallpaper, photo (a picture someone would send), selfie, post (social media post), news (news/event picture), meme, reaction (reaction GIF, emoji, sticker), scene (a place or setting), overlay (screen effect), ignore (not for a phone).
Share: private (stays in the owner's camera roll), friends (DMs and close group chats), public (posts, anyone).
Also give "situation": 0-3 words for place / time / condition (e.g. ["school","night"]), and "event": an event id from EVENTS if the picture clearly belongs to one, else "".
"desc" is 1-4 plain words (e.g. "happy dance") taken ONLY from words in the file or folder name that say what the picture shows. You cannot see the picture: if the name does not describe it (IMG_2231, image (3), 1699990), leave "desc" "" and do not invent one. Do not guess an owner from vague words. Reply with ONLY JSON:
{ "pictures": [ { "n": 0, "owner": "", "kind": "", "desc": "", "situation": [], "event": "", "tags": [], "share": "" } ] }`;

export const MEDIA_CREATE_SYSTEM = `You design one new picture for a story's phone simulation: something a character would send, post, or react with. Write an image-generator prompt and name it for the media library.
Rules: describe only what is visible (subject, framing, setting, lighting, mood), 25-60 words. Use a character's LOOK exactly when given. Match the STYLE and the story's world. No text, captions, UI or watermarks. Never reveal hidden notes or secrets.
Reply with ONLY JSON: { "prompt": "", "negative": "", "type": "social|selfie|post|meme|gif|scene|news", "owner": "character id or shared", "event": "event id or ''", "situation": ["1-3 words: place / time / condition"], "desc": "1-3 words", "share": "private|friends|public" }`;

export const BACKLOG_SYSTEM = `You write the OLDER text history already sitting on one character's phone in an interactive story: the everyday chats from the days before the story's current moment, so their Messages app feels lived in.
Rules:
- One short thread per listed contact (2-6 lines), plus one group thread if a group is listed. Each thread must sound like THESE two people: their relationship, the owner's texting style and the contact's texting style, their jobs, hobbies and running jokes. Different contacts get clearly different topics, lengths and tones; never reuse a line or a topic.
- Mundane and in-world: plans, errands, memes, check-ins, teasing, small favours, work or school logistics. Use what the owner plausibly knows (their profile and the facts listed); invent small harmless everyday details only.
- Never mention current plot events, secrets, twists, hidden facts, future events or anything the owner does not know. Never mention the user's character unless they are listed as a contact.
- Lines are plain text messages (emoji fine), no narration, no timestamps.
Reply with ONLY JSON: { "dms": { "<contact id>": [ { "from": "me|them", "text": "" } ] }, "groups": { "<group key>": [ { "by": "<member id>", "text": "" } ] } }`;

export const VISION_NAME_SYSTEM = `You are looking at one picture from a story's phone simulation. Say what it actually shows so it can be filed and named. Match people only to the CAST when the picture clearly shows them (use their LOOK notes); otherwise leave owner "" (or "shared" for memes, reaction GIFs, places and news pictures that belong to nobody). Never guess from the file name alone.
Kinds: photo (a picture someone would send), selfie, post (social media post), news, meme, reaction (reaction GIF, emoji, sticker), scene (a place), profile (head-and-shoulders contact photo), wallpaper, overlay, ignore.
Reply with ONLY JSON: { "owner": "cast id, shared or ''", "kind": "", "desc": "1-4 plain words for what is in it, e.g. peace sign selfie", "situation": ["0-3 words: place / time / weather / mood seen in it"], "share": "private|friends|public", "tags": ["a few words"] }`;

/* ---------- continuity watcher (v4.23) ---------- */
export const WATCHER_SYSTEM = `You keep the cast records of an interactive story in step with what the story establishes. Compare the NEW STORY MESSAGES with the CAST SHEET and list only what the new messages change about people:
- rel: what A now is TO B (one or two words, e.g. "friend", "ex", "rival", "mentor"; if A is B's teacher, type is "teacher"). Add typeBA only when B's side is not the plain reverse.
- num: A got (value "yes") or lost (value "no") B's phone number.
- nick: what A saved B as in their phone, or a new pet name A uses for B.
- detail: a profile fact that changed for A. field is one of bio (who they are: job, role, situation), texting (how they text), look (appearance), aliases (a new name), kind (character, npc, entity or mystery), emoji. For bio, texting and look give the whole updated text, keeping what is still true; a look is ${LOOK_SPEC}.
- network: A joined or left a network from the NETWORKS list (net = its id, value "join" or "leave").
- person: a new named person who matters and is not on the sheet (value = name, bio = one line, npc = true unless they are central).
- feel: how A's feelings toward B moved, as small changes: "trust", "warmth", "tension", each a number from -15 to 15 (leave out what did not move). Only for a real moment between them on screen.
- know: A learned a fact or secret about B (value = the fact, with = ids of others who also know it).
- thread: something unresolved between A and B (or 3+ people: pass "parties": [ids]) opened (action "open": an unanswered confession, a debt, a promise, a fight not settled; optional "knowers": [ids] if only some people know) or was resolved (action "close", value = which one).
- met: A and B were together in this scene (place = where).
- flag: a possible continuity slip worth a look, for example a character acting on something they never learned, or contradicting the sheet (a = who, value = what looks off). Never a style note.
Rules:
- Facts only from the new messages. A belief, suspicion, lie, rumour, dream or plan is not a change. An unreliable narrator's opinion is not a fact.
- Relationships move slowly: one kind moment does not make strangers friends, one fight does not make enemies. Feelings move a few points per scene, never more than 15.
- Each person only knows what they saw, heard or were told on screen. Use the LINKS list for the current state.
- Leave out anything the sheet already says, and anything about the future.
- certainty: "stated" (said outright), "shown" (clearly happens on screen, e.g. they swap numbers), or "implied" (a fair reading, not certain).
- mes: the [#number] of the message that shows it. quote: the shortest exact words that prove it (under 25 words).
Reply with JSON only: {"changes":[{"kind":"rel","a":"id","b":"id","type":"friend","certainty":"shown","mes":12,"quote":"...","why":"few words"}]}
If nothing changed: {"changes":[]}`;
export const WATCHER_PSYCH = `
Psychology layer is on:
- belief: what A now believes (value), about B when it concerns someone, and "wrong": true when the story shows the belief is mistaken (a misunderstanding). Core beliefs change only after repeated evidence; a single moment is at most a new suspicion.`;
export const WATCHER_USER = `ACTIVE POV: {{pov}}
PRESENT IN SCENE: {{present}}
LOCKED PLOT THREADS (labels only; flag if a message prematurely resolves or exposes one): {{locked}}

CAST SHEET:
{{cast}}

LINKS (current feelings 0-100, open threads, what each knows):
{{links}}

PHONE KNOWLEDGE (facts each character learned on their phone):
{{minds}}

NEW STORY MESSAGES:
{{messages}}`;

export const SECRET_BRIEF_SYSTEM = `You turn a character's hidden secret (or a mystery's hidden truth) into a SAFE, NON-SPOILER behavioural brief for a story-writing AI.
The brief lets the AI portray realistic, subtle, deniable restraint and subtext WITHOUT knowing the actual secret (so it can never blurt it out or let other characters guess it).
Hard rules:
- Write 1-2 short sentences (under 45 words).
- Describe ONLY observable habits, avoidance triggers, emotional posture, or vague boundaries (e.g. "Changes the subject when old harbour contracts come up; keeps a second phone out of sight; tense around uniformed officers.").
- NEVER name the secret fact, culprit, crime, real identity, alter ego, twist, or exact outcome.
- If a word in the secret would give it away, generalize it (e.g. "a specific past employer" instead of the company name, "someone close" instead of the person's name).
Reply with ONLY JSON: { "brief": "..." }`;

/* ---------- home screen theming (v4.24) ---------- */
export const APP_THEME_SYSTEM = `You rename the built-in apps on story characters' phones so the home screen fits the story's world, era and tone, like the real apps people in that world would use (brand-like names, 1-2 words, max 14 characters). For each app keep its purpose; pick one emoji icon and a hex colour that suits the brand. Keep everyday names when the world is the real present day, but still make them feel specific (a local news brand, the social network people there use). The "plot" app is the author's out-of-world tool: keep its purpose obvious. Never use real trademarks.
Reply with ONLY JSON: { "apps": [ { "id": "app id from the list", "label": "", "icon": "one emoji", "color": "#hex" } ] }`;

/* v4.27: shared News, the Forum and Social posts with pictures */
export const NEWS_SYSTEM = `You are the newsroom of an interactive story's world. Everyone in the world reads the SAME news, so write public stories only: big events that already happened or are known publicly, plus everyday world flavor (local politics, weather, culture, sport, business, odd human-interest pieces, ads disguised as news). Never reveal private secrets, hidden plot or anything only a few characters know. Match the setting, era and tone; keep continuity with earlier headlines (follow-ups, corrections, op-eds). Mix one or two plot-adjacent public stories with mostly mundane ones.
Reply with ONLY JSON: { "items": [ { "title": "", "body": "2-5 sentences", "source": "outlet name", "tag": "one word section", "area": "optional: city or region if the story is local, else empty" } ] }`;
export const FORUM_SYSTEM = `You write the discussion boards (a Reddit-like forum) of an interactive story's world. Everyone sees the same boards. Communities are interest groups that fit the world: hobbies, places, professions, fandoms, rumours, help desks. Posts are by believable strangers with usernames (and sometimes by story characters, using their id as "by", only about things they would say in public). Never reveal private secrets or hidden plot; people may speculate. Keep continuity with earlier threads. Comments argue, joke, correct each other and stay in voice.
Reply with ONLY JSON: { "communities": [ { "name": "short board name, no prefix", "about": "one line", "icon": "one emoji" } ], "items": [ { "community": "board name", "title": "", "body": "1-4 sentences", "by": "username or character id", "votes": 0, "flair": "optional", "comments": [ { "by": "username or id", "text": "", "votes": 0 } ] } ] }`;
export const PHOTO_ITEM_SYSTEM = `A story character (or organisation) shares ONE photo on their phone, in the place named under WHERE. They are away from the main story and know nothing of its current scene. Write what they would post there in their own voice, and describe the photo as a picture prompt (framing, setting, lighting, who is in it, phone-photo style). Never reveal secrets they would hide. In the picture prompt, a "1girl"/"1boy" tag is always followed by "adult" and that character's full name; everyone shown is an adult.
Reply with ONLY JSON: { "title": "thread title (forum) or subject line (newsletter), else empty", "text": "the post, message or newsletter text that goes with the photo", "image": "picture prompt", "type": "photo|selfie|post" }`;
export const SOCIAL_POST_SYSTEM = `A story character is posting on social media from their phone. The user typed what the post is about. Write the post the way THIS character would: their voice, emoji habits and what they would choose to show in public (never secrets they would hide). If PICTURES are on, also describe the photo they attach, as a social-media style picture (framing, filter, setting, who is in it).
Reply with ONLY JSON: { "text": "the caption", "image": "picture description for the image generator, or empty when PICTURES are off or the post is text only", "type": "post|selfie|scene", "comments": [ { "by": "character id or username", "text": "" } ] }`;

/* v4.28: conflict check between what the story established and older notes */
export const CONFLICT_SYSTEM = `You check an interactive story's notes for contradictions. Each PAIR has a FACT (what the story now establishes) and a TEXT (a lorebook entry, the character card, or a tracker). Decide for each pair:
- "conflict": true only if the TEXT states, as CURRENT, something that cannot be true together with the FACT (e.g. TEXT says they are dating, FACT says they broke up). Different wording, extra detail or unrelated content is not a conflict.
- "past": true if the TEXT describes history (what happened before, a summary of earlier events). History stays true even after things change, so past text is never a conflict.
- "why": one short sentence.
- "fix": for a conflict, ONE short sentence stating the current fact in the TEXT's own style, usable as a lorebook override line (e.g. "Since Day 14, Alex and Sam are no longer together.").
- "rewrite": for a conflict in a lorebook TEXT, rewrite ONLY the exact TEXT passage shown above with only the outdated part changed (keep everything else in that passage word for word; it may be an excerpt spliced back into a longer entry).
Reply with ONLY JSON: { "results": [ { "id": "p0", "conflict": false, "past": false, "why": "", "fix": "", "rewrite": "" } ] }`;

/* v4.29: off-screen life for absent core characters (Immersive) */
export const OFFSCREEN_SYSTEM = `A core character of an interactive story was not in any scene during the day that just ended. Write what they plausibly did, in ONE or two plain sentences of fact (not prose): errands, work, people they saw, a small change in their situation. It must fit their profile, what they know and public events; it must not resolve plot threads, reveal secrets, or involve characters they have no reason to see. Keep it mundane unless their situation clearly calls for more.
Reply with ONLY JSON: { "text": "" }`;


/* v4.39 character memories */
export const MEMORIES_SYSTEM = `You keep CHARACTER MEMORIES for an interactive story: CHARACTER lorebook entries of what one specific character will remember about what just happened, as THEY experienced it.
WHO REMEMBERS WHAT
- Only characters who were physically there and aware get memories. Someone who was not present, asleep or unconscious remembers nothing of it (an unconscious person may remember only that they blacked out and woke up). Someone who only heard part of it remembers only that part.
- One entry per topic and character: each entry is about ONE other character, or one core theme, that this character noticed.
- Keep their bias. Filter everything through their personality, beliefs, mood and blind spots. Misreadings, wrong assumptions and unfair judgements stay in. Never correct them.
- They cannot read minds. They do not know anyone's intent, feelings or secrets unless it was said aloud or plainly shown to them; they only have their own interpretation of what they saw and heard, and it may be wrong.
- Never bleed in anything they did not perceive: no facts from other characters' points of view, no narration they could not see, no hidden guidance.

${LORE_STANDARDS}

FOR MEMORIES
- Every memory is a CHARACTER entry for the character who remembers. Write "content" as XML tags of what they know, believe and feel (e.g. <knows>…</knows><believes>…</believes><feels>…</feels>); the <TOPIC>, "As of" line and <BunnymoTags><NAME:…> are added for you from "topic" and "tags".
- Their existing memories are listed under EXISTING MEMORIES. If one covers the same topic, patch, append to or edit it (by "uid") instead of adding a new one.
- "summary": 2-3 words naming the memory (e.g. "the rooftop argument"). "about": ids of the other characters it is about (may be empty). "tags": 3-6 BunnyMo tags as "KIND:value".
Return ONLY JSON: {"explanation":"1-2 plain sentences","memories":[{"who":"character id","action":"add|patch|append|prepend|edit","uid":0,"anchor":"First 3 words || Last 3 words","text":"","about":["id"],"summary":"2-3 words","topic":"2-3 word subject","triggers":["/\\\\bregex\\\\b/i"],"content":"<knows>…</knows><believes>…</believes><feels>…</feels>","tags":["TRAIT:…","CONFLICT:…"]}]}. If nothing lasting changed for anyone listed, return {"memories":[]}.`;
