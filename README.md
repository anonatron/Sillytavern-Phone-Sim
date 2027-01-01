# 📱 Phone Sim for SillyTavern

**A living smartphone for every character, plus a narrative assistant for long-form stories.**

Phone Sim gives every character in your chat their own persistent phone, with texts, group chats, calls, photos, feeds and apps written in their voice. Behind the scenes it keeps the story honest: characters only know what they could know, each one keeps a distinct voice, and secrets stay hidden until you're ready.

It suits casual roleplay, ensemble casts and multi-POV, multi-book fiction. It's plain ES modules, with no build step and no npm dependencies.

![A phone moment inside a SillyTavern reply, with the pop-out phone on the right](docs/hero.png)

## Highlights

* **Phones that feel real.** Every character keeps their own contacts, chats, photos and apps, saved per chat. Read along, or pick up any phone to text, call, post and browse.
* **The world keeps moving.** Absent characters live their own lives off-screen. News, forums and social feeds fill with the chatter of the wider world, and an optional World voice speaks for the whole society around your story.
* **No head-hopping or leaked secrets.** A knowledge firewall tracks who saw, heard or was told what, so secret identities and locked plot lines stay out of scenes where they don't belong.
* **Distinct voices.** The narrator gets direction for the active POV and for everyone else in the scene. Characters also get a separate texting voice for their phones.
* **You stay in control.** Almost everything is a reviewable AI draft with undo, and a Cost Center shows every call and token before you spend it.

## How it works

The narrator writes a short `<phone>` block inside a reply:

```text
<phone pov="Sam" mood="LOCK RAIN">
Alex: you up?
> news alert about a fire downtown, then a missed call from Alex
Sam: im fine. go to sleep
</phone>
```

A separate Phone AI, which can be your main API or any other, turns that block into a full phone screen with timestamps, reactions, typing habits, missed calls and app content. You can also open the pop-out phone anytime with `/phone`. Anything you do on a phone waits in a **Story Queue**, so you can review it before the narrator sees it on your next turn.

## The phone

![DMs, a group chat and the home screen](docs/phones.png)

* **20 apps.** Messages, Contacts, Phone, Mail, News, Forum, Social, Browser, Jobs, Calendar, Weather, Notes, Photos, Camera and Settings, plus optional Wallet, Maps, Voice Memos, Music and Clock.
* **Shared world feeds.** News, Forum and Social show the same world on every phone.
* **Immersion extras.** Phone snooping, burner phones, emergency alerts, lock-screen passcodes and discoverable clues.

![Messages, Photos, News and Social](docs/apps.png)

### Themes

Eight built-in theme packs, layered per chat, card, or single phone. The Theme Studio lets you rename apps, swap icons and colors, and add custom CSS, or have the AI design a theme for your setting.

![Six of the built-in theme packs](docs/themes.png)

### Custom apps

Describe an app, or start from one of six kits (private board, arcade game, shop, wiki, tracker, bookings), and Phone Sim builds it in your world's style. Later edits patch only what changed. Apps run in a sandbox with their own permissions and limits.

## Pictures

Phone Sim finds your existing images (user images, cards, personas, sprites) and matches them to characters. With SillyTavern's image generation on, it can also paint new photos for texts, posts and news. Each character's "look" keeps pictures consistent, and photos can stay hidden until a story trigger fires.

## Narrative assistant

![Narrative voice and POV hand-off for one character](docs/voice.png)

* **Style dials.** Choose the perspective (first person, rotating POV, second person, third limited and more), the plot mode, the narrator type (including unreliable) and the world feel. The guide follows your preset's own POV and hidden-note format.
* **Voice and POV hand-off.** Each character has voice, demeanor, prose style, inner world and blind-spot fields. Every turn, the active POV's direction and the present characters' voices reach the narrator in one block, with no extra AI calls.
* **Cast and profiles.** Main characters, NPCs, Background NPCs, entities (outlets, businesses, guilds, bots) and Mystery senders whose real identity can stay hidden, even from you.
* **Continuity.** A Continuity Watcher, canon conflict checks, and character memories written to your lorebook as first-hand, possibly biased recollections.
* **Plot arcs and automations.** Plan long arcs with gated reveals, and seed deniable clues into the feeds. Set up events, IF/THEN rules and scheduled content with one trigger builder.

![Relationship Web](docs/web.png)

## Token control

Use your main chat API, a Connection Manager profile, or any OpenAI-compatible endpoint. You can route calls across four tiers (fast, standard, strong, coding), preview the cost of every background job, set per-message ceilings, and pause all background AI with one toggle.

![Cost Center](docs/budget.png)

## Works well with

* **BunnyMo:** character tags feed profiles, memories and AI fills.
* **TunnelVision:** Phone Sim reuses its after-reply pass instead of paying twice.
* **Doom's Enhancement Suite:** syncs the story clock, scene, weather and location.
* **SillyTavern Image Generation:** powers the Camera app and generated photos.

## Install

1. In SillyTavern, open **Extensions** → **Install extension**.
2. Paste `https://github.com/anonatron/Sillytavern-Phone-Sim` and click **Install**.
3. Reload, and follow the first-run walkthrough to pick your API setup and defaults.
4. Open a chat, run **New-chat setup** (or **Story Setup** for AI-drafted starting points), and start writing.

To update, use SillyTavern's Extensions menu or run `git pull` in the extension folder. Back up your `phonesim-*.json` files before major updates.

### Slash commands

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

## Privacy

Phone memory, pictures and settings stay in your SillyTavern data folder. Phone AI calls go only to the endpoints you configure. Custom endpoint keys are stored in SillyTavern's settings file, and they're never included in chat exports or carry-over. External Google Fonts can be switched off for fully offline use.

## Tests

```bash
node --test tests/*.test.mjs
```
