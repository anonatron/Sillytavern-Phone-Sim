# 📱 Phone Sim for SillyTavern

**A living smartphone for every character, paired with a narrative assistant for long-form stories.**

Phone Sim turns SillyTavern into a richer world-building and storytelling workspace. Every character gets a persistent, interactive phone filled with texts, calls, feeds, photos, and custom apps written in their own voice. Behind the scenes, it also tracks limited knowledge, character voice, relationships, continuity, and long-term plot arcs so your cast stays grounded and secrets stay hidden until you choose to reveal them.

It works for casual roleplay, ensemble casts, and multi-POV, multi-book fiction. It runs as plain ES modules with no build step and no runtime npm dependencies.

![A phone moment rendered inside a SillyTavern reply, with the pop-out phone on the right](docs/hero.png)

## What it does

* **Living, interactive phones.** Each character keeps their own contacts, saved names, chats, photos, apps, and active screen, saved per chat. You can read along or pick up any phone to text, call, post, and browse.
* **No head-hopping or leaked secrets.** Characters only know what they witnessed, were told, or saw on their own phone. Secret names, hidden mysteries, and locked plot lines stay out of scenes and prompts where they do not belong.
* **Distinct voices on every page and screen.** Automated prompt handoffs pass narrative style, internal world, and blind spots for the active POV, voice and demeanor for others in the scene, and a separate texting voice for phone messages.
* **AI starting points with full control.** Almost every feature offers reviewable AI proposals with undo, so you can start from a tailored draft and adjust the levers yourself.
* **Transparent token control.** A dedicated Cost Center tracks calls and token budgets, supports mixed free and paid APIs across four routing tiers, and lets you pause background AI in one click.

## How it works

During a story, the narrator writes a short `<phone>` block inside a reply (the format is editable in settings):

```text
<phone pov="Sam" mood="LOCK RAIN">
Alex: you up?
> news alert about a fire downtown, then a missed call from Alex
Sam: im fine. go to sleep
</phone>
```

A separate, configurable Phone AI expands that block into a full phone screen with timestamps, reactions, typing habits, missed calls, and app content. If the Phone AI is off or a call fails, the moment still renders as a plain phone.

You can also open the draggable, resizable pop-out phone from the Extensions drawer, the wand menu, or `/phone`. Actions you take on a phone go into the **Story Queue** so you can review or retract them before they feed back to the narrator on your next turn.

## The phone experience

![Sample DMs, group chat, day stamp, and home screen](docs/phones.png)

### Built-in and opt-in apps

Every phone includes 15 built-in apps plus a cross-app Share Sheet, and 5 optional apps you can enable per character card, chat, or individual phone.

| Category | Apps |
| --- | --- |
| **Communication** | Messages (DMs and group chats), Contacts, Phone (keypad, voicemail, hotlines, and secret numbers), Mail |
| **World & feeds** | News, Forum (boards and threads), Social, Browser, Jobs, Calendar |
| **Everyday & media** | Weather (story-clock forecast, °C/°F, pinned days, custom conditions; no extra AI call), Notes, Photos, Camera (uses optional image generation), Settings |
| **Opt-in apps** | Wallet, Maps, Voice Memos, Music, Clock |

![Messages, Photos, News, and Social apps](docs/apps.png)

### Shared notifications and narrative mechanics

* **Shared world feeds.** News, Forum, and Weather show the same world across every phone. Opening an update on any character's phone clears that unread badge for everyone.
* **Clean character switcher.** Unread badges sit inside the phone's top character switcher, and each character's phone remembers the screen you left open.
* **Immersion mechanics.** Optional tools add phone snooping, burner phones, emergency and weather alerts, and discoverable evidence clues.

### Theming and OS shell

Tailor phones to match your setting using four layered theme scopes: **global**, **character card**, **chat**, and **individual phone**.

* **8 built-in theme packs:** Modern Glass, Clean Light, Minimal OLED, Retro 2000s, Cyberpunk / Terminal, Arcane / Parchment & Brass, Cozy Pastel, and Noir / Editorial.
* **Theme Studio:** Rename apps, swap icons and colors, customize home-screen layouts, add scoped custom CSS, and preview changes live (or generate a theme with AI).
* **Device state:** Set carrier name, battery, signal bars, screen condition, read receipts, and story-prop passcodes per phone.
* **Fonts:** Open-source external Google Fonts are enabled by default, with an offline toggle in Display settings and the walkthrough.

### Custom App Studio

Build story-specific apps styled to your world's lore and motif, either from a prompt or from **6 App Kits**: Private board, Playable arcade, Shop / delivery, Wiki / directory, Tracker / vitals, and Bookings / reservations.

* **Surgical diff editing.** Follow-up edits apply targeted patches instead of rewriting the whole app, saving tokens and preserving working code.
* **Dedicated coding tier.** Route custom app creation and edits to a stronger coding model without changing your everyday phone model.
* **In-tab live preview.** Test a custom app in a sandboxed preview right inside the Apps tab where you edit it.
* **Scoped sandbox and local images.** Custom apps can display approved local raster images and trigger extension features such as calendar events, lorebook updates, automations, photo generation, recurring subscriptions, character replies, and relationship updates. They run inside a restricted iframe with per-app permissions, AI call and token limits, user-gesture checks, and undo support, with no access to move, delete, or edit your files.

## Pictures and media

![The Pictures page with matched pictures](docs/pictures.png)

* **Automatic discovery.** Phone Sim scans `user/images`, character cards, personas, and sprites, and matches images to characters. Optional image generation creates new photos, and optional vision support helps describe and name them.
* **Rename-proof storage.** A UID-based asset manifest and virtual folder-tree browser organize photos by chat, character, and event inside SillyTavern's flat image-folder layout. Files are deduplicated, and renaming a character or chat keeps links intact.
* **Visibility rules and triggers.** Hold event photos until a trigger fires (event, story words, location, time, weather, or story day), set never-show lists, and check who can see each photo.
* **Pictures for missing photo tags.** When a `[SOCIAL:id]` or `[EMOJI:id]` tag has no matching picture, Phone Sim can write a prompt, generate the picture and show it in place of the tag (off by default; set a per-message limit). This covers chats, feeds and app content (notes, news, social posts and other app text). Tap a photo tag in a chat and choose **Generate this picture**, or tap the 📷 chip shown where an app's picture is missing, to make one on demand. Custom apps' own code is not scanned.
* **No more empty photo boxes.** The phone AI is told how many new pictures can really be made right now (your per-message and per-day picture limits, approval mode), so it stops writing photos that would never be painted. A photo whose picture doesn't exist shows "No picture yet · tap to make it". Links returned by a custom image endpoint are downloaded and saved, so they don't expire.
* **Adult name tag.** Picture prompts always follow a "1girl"/"1boy" tag with "adult" and the character's name (Pictures setting `adultNameTag`, on by default).
* **Emoji cues in apps.** Cues like `[OK]` or `[happy]` turn into the phone theme's emoji in app text too (notes, mail, posts, news), not only in chat bubbles.
* **Photo-bank callbacks.** Characters can reuse eligible photos from their own or shared Photo bank as casual callbacks in chats and social posts.
* **Storage Health.** Inspect sizes and duplicates, migrate older layouts safely, export or import with ZIP support, and clean up orphaned folders. Phone Sim only moves or deletes files inside its own folders.

## Narrative assistant and world-building

### Style dials and limited knowledge

Four style dials shape the narrator guidance:

* **Perspective:** 1st person, rotating deep 1st, 2nd person, 3rd limited, rotating 3rd limited, 3rd person, or turn-based group.
* **Plot:** Epic, novel, roleplay, or non-prose.
* **Narrator:** Omniscient, limited, or unreliable (with hidden `<filter="notes">` strategy blocks kept out of view).
* **World:** Immersive, concentrated, or whimsical.

An epistemic firewall tracks the active POV, maintains a **Knowledge Ledger**, injects context in tiers, and guards against secret leaks. Swiping, editing, or deleting a message rolls back the changes it introduced.

### Narrative voice, POV, and Txt Voice

Each character's **Identity & Voice** tab includes eight editable narrative fields (spoken voice, demeanor, prose style, internal world, blind spots, self-image, lens, and quirks) plus a separate **Txt Voice** field for messaging.

* **Automatic handoff (no extra AI calls).** The active POV receives full POV and voice guidance, while other characters in the scene receive voice and demeanor. Standalone POV-shift headers are detected automatically and roll back on swipe or regenerate.
* **Phone Comms guidance.** Character-appropriate voice and texting guidance also flows into phone message, call, and post prompts.
* **Lorebook-aware AI fill.** Fill fields manually or with AI, drawing from ranked character lorebook entries and BunnyMo tags. A 5-tab live preview shows the exact injected text before you send a turn.

### Cast, relationships, and continuity

* **Profiles and secret identities.** Manage main characters, NPCs, entities (outlets, businesses, bots, organizations), and **Mystery** profiles for anonymous senders or alter egos (which you can even hide from yourself). Secret names stay concealed until marked revealed.
* **Birthdays.** Characters and NPCs have a birthday field. Each birthday appears in the calendar of everyone connected to them (contacts, relationships, shared networks), and when a main Character's birthday matches the story date while they're in the scene, the narrator is told.
* **Relationship Web.** Track each direction of a relationship with trust, warmth, tension, shared or mistaken beliefs, open threads, and an interactive visual map. Group people with networks and linked group chats.
* **NPCs and scene privacy.** Scenes are rated public, semi-public, or private so nearby NPCs only surface where they fit.
* **Continuity Watcher and Canon.** Periodically track story changes with a review queue and undo. Rank canon sources (story, Phone Sim, DES, lorebooks, card) to catch and resolve conflicting facts.
* **Character Memories.** Optionally write short, biased, first-hand lorebook memories for characters who were physically in the scene. Each memory is a CHARACTER entry (see below) limited to what that character perceived, and an existing memory on the same topic is updated instead of duplicated.
* **Lorebook entry standards.** Every entry Phone Sim proposes is one of three types: **CANON** (`<TOPIC:…><ANCHOR:CANON>`, fixed world facts that Phone Sim never changes on its own), **PLOT** (`<TOPIC:…> As of Day #, Month DD, YYYY:` then facts in XML tags) or **CHARACTER** (the same header, then what that one character knows, believes and feels, then `<BunnymoTags><NAME:…>, …</BunnymoTags>`). Entries stay under about 200 words and record only established facts. Primary keywords are a topic regex; CHARACTER entries also get one regex of the character's names and nicknames as the secondary keyword (AND ANY) and a scan depth of 8. Before proposing, the AI checks the active lorebooks and patches an existing entry instead of adding a duplicate, using add, patch ("First 3 words || Last 3 words" anchors that must match exactly once), prepend, append, edit (under 300 words) or delete. Changing a dated entry moves its "As of" line to today. Proposals can set native SillyTavern settings, including outlet entries (position 7), and every field they don't set is kept. Deletes and changes to CANON entries always wait in the inbox. Titles still end with "… as of Nov 18, 2026 10:00 (Day 1)".

### Plot arcs, automations, and off-screen life

* **Unified Plot Arcs.** Plan long-running arcs with a 6-state lifecycle, planned beats, multi-party threads, climax and reveal gates, and a Story Timeline. Seed subtle, deniable clues into News, Forum, and shared feeds without resolving an arc early.
* **Automations.** Manage events, IF/THEN rules, scheduled shared feeds, app activity, and outreach in one place with a shared trigger builder (turns, story date/time, weather, location, scene presence, keywords, relationship shifts, flags, arc stages, and phone actions). Automations can ask before acting. Apps you made for the story (custom and App Kit apps) appear in the app pickers for events, rules and triggers, and an event or rule can update them: kit apps refill their own content, other custom apps receive the update in their in-app feed.
* **Off-screen life and Co-pilot.** Let absent characters and networks continue living on their own using only what they know, and use Co-pilot for scene-aware phone ideas.
* **A living community.** Each off-screen run mixes absent main characters with NPCs and organisations that have presence on, and spreads the activity across group chats, social posts and comments, forum threads, newsletters and work-portal notices, with people replying to each other instead of one person texting everyone. Photo items are made one at a time afterwards (the text and picture prompt, then the picture, then the item goes up with it attached), as a social post, forum thread, group-chat photo or newsletter, whichever fits the person. NPC outreach picks one channel and one or two people each time.

## Studio, setup, and multi-book play

The Extensions drawer stays compact with quick launch buttons, a global or per-chat scope switch, the Cost Center strip, and API setup. Everything else lives in **Studio**, organized into 6 hubs with collapsible advanced controls, inline tooltips, and spoiler-safe Quick Search:

1. **Overview & Inbox**: Review pending updates, new characters, and queued items.
2. **Cast & World**: Characters (5-tab editor), Web, Networks, Groups, World sheet, NPCs & Scene.
3. **Plot & Automations**: Plot Arcs & Timeline, Automations, Hotlines, Immersion, Co-pilot.
4. **Continuity & Lore**: Knowledge Ledger, Watcher, Canon, Lorebooks, Character Memories, Names & Secrets, State Inspector.
5. **Apps & Pictures**: Apps & Custom App Studio, Pictures & Storage Health, Theme Studio.
6. **Budget & Settings**: Cost Center, Phone AI & API, Style & Narrator, Weather & Start Date, Display & Notifications, Integrations, Library & Data.

### Guided setup and carry-over

* **First-run walkthrough.** A one-time, 6-step, zero-AI-call popup guides initial global setup, API presets, POV defaults, and features to explore. Re-open it anytime from the Extensions drawer, Studio Display settings, or Quick Search.
* **New-chat setup.** When you start a fresh chat, a zero-AI-call popup lets you either configure chat-only settings (start date, weather, POV, style, opt-in apps, AI pace) or carry over up to 7 sections from another chat on the same character card or group in a single undoable step. You can turn off the automatic prompt globally.
* **Story Setup Wizard.** A non-blocking 5-step wizard builds reviewable AI starting points for a chat when you want help filling things in.
* **Series Carry-Forward.** Export, inspect, and import spoiler-safe, credential-scrubbed snapshots to move a cast and world into the next book.

## Token control and API routing

Use your main chat API, a SillyTavern Connection Manager profile, or any OpenAI-compatible endpoint.

* **Four routing tiers:** Assign call kinds to fast, standard, strong, or coding, each with its own limits, pricing, and 429 fallback.
* **API-mix presets:** Preview and apply ready-made presets (with undo) to match your budget and model mix.
* **Cost Center:** Inspect per-call token accounting, prompt injection size, pre-flight cost badges, and recent call logs. Set per-message ceilings so extra background calls defer cleanly to later turns.
* **Pause background AI:** Hold scheduled background calls with one toggle while keeping manual actions available.

## Optional integrations

* **BunnyMo:** Coordinate character tags with profiles, prompts, and narrative AI fill. Character memories reuse a character's existing BunnyMo tags for their `<BunnymoTags>` block instead of inventing new ones. Tag blocks are read by their `<NAME:…>` tag (any case; several NAMEs per block; `Sam_Rivera`, `Ash (Alex Reed)` and family-name-first spellings all match), and the older `Name:` header still works.
* **Hidden note tags:** POV, story day, time and date written in hidden note tags in the chat drive the phone's POV and clock. The tag and attribute names don't matter; the quoted values are read (`<x="notes" pov="Sam" time="11:35"/>`, `<note="POV: Sam | Day 2, 11:35 | Nov 19, 2026"/>`, or lines inside a `<…="notes">…</…>` block). Can be turned off under Story settings.
* **Background NPCs:** a new Kind choice for faces in the crowd (a reporter handle, a regular poster, a clerk). They appear only in public spaces, as recurring voices the World voice can use, and get no phone screen, memories, psychology, off-screen life or narrator direction.
* **World voice (living world):** an optional wild-card voice for the society around the story (Automations → 🌍 World voice). Every N messages, one public-knowledge-only call posts a varied batch across News, Forum, Social, newsletters, faction group chats and your story apps, as randos, working people, public figures, background NPCs, entities and factions, with styles that differ per voice. Photos are painted one at a time before their post goes up. The World brief is editable, with ✨ Tailor to this story to fit your canon. It never moves the plot or touches secrets.
* **Picture looks:** AI-filled and ✨-suggested "Look, for pictures" values always start with a base set of picture tags: `1girl`/`1boy` (`1other` otherwise), the name with the canon franchise in brackets (name alone for original characters), `adult woman`/`adult man`, `humanization` for non-human characters the setting shows in human form, 1-2 distinctive features, and `casual clothes` or their signature accessories. Looks you wrote yourself are kept.
* **Style guide hand-off:** the style guide no longer dictates its own POV or hidden-note format. It follows the format your preset already uses, and gives one (`<pov="Name" day="N" date="…" time="HH:MM">`, `<narrative note="…" context="…">`) only when the chat has none (setting: POV line & hidden-note format). `<pov="…">` lines drive the phone's POV, and one-line hidden notes are kept from the phone AI. The current POV, who it may pass to next with their narration style, and each present character's voice and demeanor now arrive in one narrative block.
* **Doom's Enhancement Suite (DES):** Sync story clock, scene, weather, and location.
* **TunnelVision:** Configure lorebook keyword handling for compatibility. When TunnelVision's post-turn processor is on, Phone Sim reuses its after-each-reply pass: character memories and the Continuity Watcher wait for it, skip their AI call when it found no lasting change (no new facts, tracker updates, scene archives or arc changes), and are shown the facts it already stored so they don't extract them again. Turn this off under Integrations if you want Phone Sim to check every stretch itself.
* **SillyTavern Image Generation:** Power the Camera app and optional generated photos.

## Slash commands

| Command | Purpose |
| --- | --- |
| `/phone [name]` | Open the pop-out phone (optionally for a specific character). |
| `/phone-close` | Close the pop-out phone. |
| `/phone-gen` | Re-run the Phone AI on the newest reply containing a `<phone>` tag. |
| `/phone-scan` | Detect characters, relationships, and nicknames from the story. |
| `/phone-app for=<name> <idea>` | Build a custom AI app for a character's phone. |
| `/phone-event pov=<name> <idea>` | Create a phone event with the Phone AI. |
| `/phone-pic pov=<name> <id>` | Generate a picture on a character's phone. |
| `/phone-text pov=<name> to=<name> <text>` | Send a text from one character's phone to another. |

## Install and quick start

1. In SillyTavern, open **Extensions** → **Install extension**.
2. Paste `https://github.com/anonatron/Sillytavern-Phone-Sim` and click **Install**.
3. Reload SillyTavern and follow the **First-run walkthrough** to choose your API setup, POV defaults, and background AI pace.
4. Open or create a chat, run **New-chat setup** (or **Story Setup** for AI-drafted starting points), and start writing.

To install manually, clone the repository into your SillyTavern third-party extensions folder:

```bash
git clone https://github.com/anonatron/Sillytavern-Phone-Sim
```

To update, run `git pull` inside the extension folder (or update from SillyTavern's Extensions menu) and reload. Back up your `phonesim-*.json` files before major updates.

## Privacy, storage, and safety

* **Local data.** Phone memory (`phonesim-*.json`), pictures, and settings stay in your SillyTavern data folder.
* **API calls and keys.** Phone AI calls go only to the endpoints you configure. Custom endpoint API keys are stored globally in plain text inside SillyTavern's settings file, never inside chat overrides, sibling-chat carry-over, or Series Carry-Forward exports.
* **External fonts.** When external Google Fonts are enabled, the browser fetches font stylesheets from Google Fonts. Turn the toggle off to stay fully offline.
* **Carry-over hardening.** Sibling-chat carry-over excludes lock-screen passcodes by default and hardens carried custom apps, disables or pauses app-owned automations and subscriptions, and restricts incoming app flags unless you explicitly choose to trust permissions.

## Running tests

The repository includes a zero-dependency Node test suite:

```bash
node --test tests/*.test.mjs
```
