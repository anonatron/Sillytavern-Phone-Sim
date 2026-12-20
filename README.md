# 📱 Phone Sim for SillyTavern

**A living smartphone for every character in your story.** Texts, group chats, calls, photos, news and social feeds appear as the story happens, written in each character's own voice. You can pick the phone up and use it yourself.

![A phone moment rendered inside a SillyTavern reply, with the pop-out phone on the right](docs/hero.png)

## Why use it

- **Phones feel real.** The narrator only writes a short `<phone>` note. A separate phone AI turns it into a full screen with timestamps, typing habits, emoji, reactions, missed calls and app content.
- **Everyone has their own phone.** Each character keeps their own contacts, nicknames, chats, photos and apps, saved per chat. The phone remembers every text ever sent, not just the ones still in context.
- **You can play on it.** Text anyone and they answer in character. Call people, post, browse, and open apps.
- **The story notices.** What happens on the phone flows back to the narrator, and characters only know what their own phone told them.
- **It runs itself, if you want.** Events, outreach and rules let the world text you first, from breaking news to a friend checking in. Every automation can ask before it acts.

## What it looks like

**Chats that read like the real thing.** DMs and group chats in each character's voice, with photos, reactions, read receipts and date stamps that follow the story clock ("Day 2 · Sun, Oct 4").

![Leo's DM with a photo, the Flat 4B group chat, a DM with a day stamp, and the home screen](docs/phones.png)

**Real apps.** Messages, Photos, News, Social, Browser, Notes, Jobs, Mail, Phone and Contacts all work. The Photos app collects what each character took, received or posted, grouped by story day. The AI can also build custom apps for a character, such as a forum, a shop, a game or anything else that fits the story, and extend them later with ✨ Edit with AI. Apps can book things for a future story day (a session, a meeting, a reminder); when the story reaches that day it plays out on the phones. Edits are sent as small find-and-replace patches instead of rewriting the whole app, and apps can show any character's profile picture by name. Phone text size and how frosted message bubbles are can be set in the settings. Each built-in app has its own design on a solid surface, so text stays readable over any wallpaper: a newspaper-style News app, a job board with rank colours, a photo library with albums, a camera with a viewfinder grid, a phone app with contacts, keypad and voicemail, and searchable Messages, Contacts, Mail and Notes. On the Apps page you can rename the built-in apps and change their icons and colours for your story's world, or let the AI theme them.

![Messages list, Photos app, News app and Social app](docs/apps.png)

**Your pictures, found automatically.** Phone Sim scans the pictures you already have (any folder in `user/images`, character cards, personas, sprites) and matches them to characters by name and folder. When someone sends a photo, the phone AI picks one that fits the moment. It prefers unused photos and keeps private ones off public posts. If a photo is missing, it's listed so you can add one. Picture generation through SillyTavern's Image Generation is optional.

![The Pictures page with matched pictures and newly found characters](docs/pictures.png)

**Name pictures so the AI can find the right one.** File names like `GIF__school-maya-happy_dance.gif` or `SOCIAL__rooftop-night-jordan-city_view.png` tell the phone AI the type, the event, the place or time, whose picture it is, and what it shows (`TYPE__event-situation-character-description`, every part but the type optional). Pictures that fit the current scene and characters are offered first. Not sure about names? **✨ Name with AI** renames copies for you, and **＋ Create with AI** makes a new picture and files it under the right name. Each picture lives in its chat's own folder or, when you choose, in the library every chat shares. Names come from your words or, with the optional **Images in AI calls** switch, from a model that actually looks at the picture, and you review every rename first.

**People and contacts without ids.** Pick who's in each character's life from a list, set the relationship (add your own types), and choose whether they actually have each other's number and what they're saved as. Add a whole network (a workplace, a club, a family) as one row to give everyone in it the same relationship and numbers at once; a row for one person still overrides it. Duplicates such as a nickname and a real name are spotted and can be merged. Each phone's older chats are written for that character, in their contacts' voices.

**Photo rules.** Event photos are held, never shown or offered, until their event fires or a rule shares them: when (an event, words in the story, a place, time or weather), the chance, who sends it, where it goes (DM, group chat, social, news, email or just their camera roll), who gets it and who must never see it. The extension enforces the never list itself, and every share can be undone.

**Tidy picture storage.** Each chat keeps its pictures in one folder of its own (`PhoneSim_chat_<chat id>`), and `PhoneSim_library` holds only what you choose to share with every chat. File names start with the owner (`<id>__SELFIE__gym-mirror.jpg`), so a folder sorts by person. Every file is stored once: pictures are fingerprinted, a picture saved again is reused, and sharing a photo with someone records who holds it instead of copying the file. Big photos can be shrunk on import. One visibility check decides everywhere whether a picture may show (held for an event, never-show lists, not before a story day, private or shared), and each picture card says who can see it right now. The chat's picture id lives in the chat's own metadata, so renaming a chat changes nothing and branches share their parent's pictures until you split them. **🗄 Storage & clean-up** shows sizes and duplicates, merges duplicates, moves pictures from the old layout with a preview (each old copy is deleted only after the new one reads back the same), and finds folders of deleted chats. Phone Sim only ever moves or deletes files inside its own `PhoneSim` folders: pictures matched in any other folder (yours, other extensions', sprites) are copied, and the originals are never touched.

**Pictures page.** Pick a person on the left to see their Saved, Events and Profile pictures, with counts. Drop files onto a tab to add them there. Search and filter by type, event or unused. Each picture can be hidden or left out of this chat only, and pictures in PhoneSim folders can be deleted for good. The Inbox lets you tick several pictures and give them to someone at once, or have them described and named.

**A Camera app on every phone.** Press the shutter and the phone's owner takes a photo of the current moment: a selfie, the people they're with, or whatever they would actually point a phone at. It's saved to their Camera and Photos apps and to the picture library (needs picture generation turned on).

**Narrative style.** Four dials describe how your story is told: perspective (1st, rotating deep 1st, 2nd, 3rd or turn-based group), plot (epic, novel, roleplay or non-prose), narrator (omniscient, limited or unreliable) and world (immersive, concentrated or whimsical). The narrator gets a short guide built from them, and one click applies settings that fit (light, balanced or max). Rotating POV sections are marked for the reader, an unreliable narrator can keep hidden notes that are never shown, and you can lock plot lines so they stay open until you say so.

**Continuity watcher.** Every few story replies, the phone AI reads what happened and keeps relationships, phone numbers, saved names, profile details and network memberships in step. Changes the story states or shows are applied with undo, while implied changes and anything you set by hand wait in a Story updates list for your OK. Each profile keeps a relationship history with the line that caused each change, and swiping, editing or deleting a message undoes what it caused.

**Relationship web.** Each direction of a link also tracks trust, warmth and tension (0 to 100), what one person knows about the other and who else knows it, open threads between them, and when and where they were last together. The watcher moves feelings a few points at a time, always with the line that caused it, and flags possible continuity slips for you without fixing them. A 🔗 Web tab maps the cast (main characters in the middle, NPCs grouped by network around them; colour = relationship type, thickness = tension); click a line to see and edit both sides, or a person to open their profile. The narrator gets a short dynamics note for the characters present, with its own token cap, and never sees links of people who are not there. With deeper narrative styles, profiles add an outer persona, an inner world and a list of beliefs, including mistaken ones the story keeps alive.

**One place for characters.** Each character has a profile: who they are, how they text, relationships, networks (family, friends, company), outreach and apps. You can fill any field with AI or write it yourself. New characters found in the story wait for your OK.

![A character profile in the Characters & phones tab](docs/characters.png)

**Full control over cost and context.** A dashboard shows everything the phone adds to the narrator prompt and every phone AI call it makes, with token estimates. Light, Balanced and Rich presets get you started. The phone AI can use your chat API, a Connection Manager profile, or any OpenAI-compatible endpoint, such as a cheap fast model just for phones.

![The context and calls dashboard](docs/context.png)

## Features at a glance

| | |
| --- | --- |
| **Story-driven phones** | The narrator writes `<phone>` moments and the phone AI renders them. History, contacts and app content are kept per chat in `user/files/`. |
| **Pop-out phone** | Draggable and resizable. Text, call, post and browse yourself. Long-press a message to edit, delete or regenerate it. |
| **Group chat beats** | Every few replies (default 10) the narrator sees the latest lines of a group chat that someone in the scene belongs to, so a character can check it, reply or react on screen. |
| **Shared world feeds** | News and the Forum are the same on every phone, built from public events and everyday world flavor. Local stories can be tagged with an area. A new edition can arrive each story day. |
| **Forum** | A Reddit-style app with boards and threads. Each character follows boards that match their networks and group chats, and you can star or unstar any board. |
| **Social** | Profiles for everyone in a character's networks and everyone whose number they have. Type what a post is about and the phone AI writes the caption in their voice, with a generated photo when pictures are on. |
| **Home screen** | Apps start in Inbox, World, Utilities and Media folders. Drag to rearrange, hold one app over another for 5 seconds to make a folder, tap a folder's name to rename it. Messages, Contacts, Phone, Photos and Social sit on a frosted copy of the wallpaper. |
| **Canon and conflicts** | Rank your sources (story, Phone Sim, DES, lorebooks, card). An optional Canon block tells the narrator which facts are current. When the story changes a fact, Phone Sim checks only the notes that name the same people and topic, and offers a fix: a chat-only override entry, an edit to the entry, or copy-ready text for the card. History entries are never treated as wrong. |
| **NPCs and scene privacy** | People marked as NPCs (role, places they hang out, where they live, networks) are scored without an AI call, and only a few that fit the scene show up in phone content. Scenes are rated public, semi-public or private (automatic from the tracker location, or set by hand). In public scenes the narrator may get one short "may be around" hint per reply; private scenes never get one. Optional off-screen life gives absent characters a brief day of their own, and people who keep coming back are suggested for promotion to main characters. |
| **Secret names** | A character can go by one name while their real name stays secret. The real name still finds the right person in the story, tags and picture names, but it is never listed for the AIs, and both the narrator and the phone are told to use only the known name. Tick who knows the secret, optionally let them use it in private, and mark it revealed when it comes out. |
| **Ids follow names** | Every character has an internal id (used in file names, chat keys and the lists the AIs read). When you rename someone, the profile shows the old id and offers to change it, and the Characters tab lists everyone whose id is left over from an earlier name. Changing an id moves every reference in the chat with it; old records and picture files still find the person, but the old id stops counting as one of their names. |
| **Focused calls** | Each phone AI call lists only the people it needs (the scene, the POV, anyone named lately, event people) and only the connections among them. NPCs, entities and people without a phone profile get no app content of their own; they can still text a main character when it involves them. A switch in Co-pilot & context brings back the whole cast. |
| **New-content badges** | App and chat badges count only what is new since that phone last opened them, and clear when you open the app or chat. The pop-out header shows how much is new on every other phone, so you can jump straight there. |
| **Richer events** | Events can be about people, networks or group chats (people are grouped as main characters, others, NPCs and entities), pick exactly which apps to update, generate one picture, and place existing photos with a description and where each goes (news article, social post, chat, group chat, forum post, email). |
| **App activity** | Keep apps and group chats alive: every N turns, a network, a group chat or the AI's pick posts and replies in one app or group chat, with its own token limit and optional focus. |
| **Weather and story date** | A Weather app on every phone (°C by default, °F optional) shows today and a Sunday-to-Saturday forecast for this week and next, with its own look for each kind of weather. Today follows the DES tracker; the forecast shifts gradually with the season and climate, and rain, storms, snow, sleet or hail never last two days in a row. The narrator gets a one-line weather note so the story stays consistent. New chats ask for the start date (MM-DD, 24 h time, weekday), and the date moves with the story day. No AI call. |
| **Budget & calls** | One panel in the Extensions drawer lists every call Phone Sim can make after one of your messages, how often it runs, its measured prompt size and reply cap, and projects the total after 1 message, after 2, and over the full cycle of your schedules. Set a ceiling per message; background calls that would pass it wait for your next message. "Adjust levels proportionally" scales every reply cap so the busiest message fits. A log shows the last 50 calls. |
| **Automations** | Events, rules, app activity and outreach live in one ⚡ Automations list, each showing when it runs and whether it is ready. Every automation uses the same trigger builder: every N messages, weekday, date, story day, time, weather and weather changes, season, temperature, location, who is or isn't in the scene, story words, a relationship between two people rising, falling or changing, someone learning something, joining or leaving a network, another automation firing, flags, quest stages, and things you do on a phone. Quest stages can advance by the same triggers. The editor is split into What happens, When, Who, Where, Pictures, How often and Advanced call. Describe what you want in plain words and the AI fills the sections, or ask it for ideas. Automations that come due on the same message share one call. |
| **Shared feeds on a schedule** | News, Forum, Social, a new Calendar app (holidays, matches, festivals, deadlines) and Jobs can each refresh once per story day or every N messages, with their own token limit and an optional focus. They write everyday world-building from public knowledge only, so nothing is revealed unless an event made it public. |
| **Tidier settings** | Every section of the Extensions panel folds and remembers whether it was open. The panel lists every automation with on/off switches and what it is waiting for. Limits for events, rules and outreach sit under Advanced, call caps live only in Budget & calls, and the phone's Settings app keeps just the quick toggles. |
| **Profiles from each person's side** | "People in X's life" rows say what each person is to X; how they see X lives on their own profile. Pick a network or group chat, set one relationship for all of them, then add every member as their own row and adjust each one. |
| **Psychology and secrets** | Outer persona, inner world, beliefs and a Secrets field: narrative guidance that is never revealed or hinted at directly but steers how the character acts, in phone content and (optionally) the narrator. AI fill works per field or with the whole profile, and you choose its sources; by default it reads who the character is in the world (card, their lorebook entries, world sheet), not the current chat. |
| **Living world off-screen** | Every N messages, characters who have been away from the scene for a while, and the networks around them, carry on with their own lives: texting each other, posting, replying in group chats. Each one knows only what they saw, were told or read in public news, so nothing from the scene leaks to someone who wasn't there. Shared Social, News and Calendar feeds now lean towards the groups around the characters in the scene. |
| **NPC and entity presence** | NPCs and entities can post, reply in group chats, send DMs and email on a chance per message or every N messages, each with its own token limit and an optional picture. Entities get a type (admin/system, news outlet, forum, app developer, service, business, organisation, bot) that sets their voice and channels, and can publish news articles, forum threads and updates to a chosen app. |
| **Mystery profiles** | A new 🎭 Mystery profile kind for anonymous senders and hidden agents. You can write who they really are, or let the AI develop the identity, motive, end game and next clue over time. They can be linked as an alter ego of another profile, and you choose how much they let slip (from no hints to closing in). The truth reaches the phone AI only as hidden guidance, their thread and voice stay separate from the linked person, and nobody in the story knows until you mark it revealed. You can keep it a mystery to yourself too. |
| **Character memories** | Switch Memories on per character, each with its own token limit. Every N messages, Phone Sim writes short lorebook entries of what each character physically there remembers, in their own biased, limited view: one entry per thing they noticed about someone or something, impressions rather than fine detail, and no mind-reading. Entries go into the chat's lorebook with the character's names and nicknames as keys, and the people, date and topics as AND ANY secondary keys, titled "{date time}: {name} remembers {summary}". You can review them first in the Memory tab, grouped by character. |
| **Photo posts and albums** | 📎 in Social posts one of the character's photos (or one from your device) with your caption exactly as typed, with no AI call. Albums in Photos open on their own, and the viewer steps through photos with arrow buttons or the arrow keys. Social uses cleaner type. |
| **Story Queue** | What you do on the phone is handed to the narrator on your next turn. You choose what counts and can retract it. |
| **Knowledge boundaries** | Each character only knows their own chats. Hidden notes stay hidden. A lorebook gate keeps character secrets out of scenes they're not in. |
| **Events & rules** | Breaking news, storms, birthdays and leaks, triggered by time, place, keywords or chance. IF/THEN rules make networks and apps feel alive. |
| **Networks and group chats** | Link a network (family, club, company) to one or more group chats to add all its members at once, then take single people in or out per character. |
| **Outreach** | Businesses, guilds, bots and NPCs text, email and post on their own, with daily limits and quiet hours. |
| **World, quests and lorebooks** | A world sheet pulled from your card and lorebooks. Optional quest clues hidden in spam, ads and trending tags, just for you as the reader. Confirmed facts can become lorebook entries. |
| **Co-pilot** | Suggests small phone moments that fit the scene, with ✨ Suggest and ⚡ Generate on every text field. |
| **Date stamps** | Day and date dividers come from the story clock, or from the Doom's Enhancement Suite tracker. Older background chats are dated before the story starts and are the same on both people's phones. |
| **Integrations** | Optional: BunnyMo tags on profiles, TunnelVision-friendly lorebook entries, and the Doom's Enhancement Suite tracker for clock, weather and location. |

## Install

1. SillyTavern → Extensions (🧊) → **Install extension** → paste `https://github.com/anonatron/Sillytavern-Phone-Sim` → Install.
2. Open the Extensions panel → **📱 Phone Sim**, pick which API the phone AI should use, and start chatting.

Or clone it yourself into `SillyTavern/public/scripts/extensions/third-party/`. To update, run `git pull` in that folder and reload SillyTavern.

Built and tested on SillyTavern 1.19.

## Quick start

1. Chat as usual. When a reply includes a `<phone>` moment, the phone appears inside the message.
2. Click ⧉ (or the 📱 button next to Send) to open the pop-out phone, then text someone.
3. Open **Phones & cast** (⚙ in the phone header) to review characters, pictures, apps, events and rules.
4. Put your own pictures in any folder of `user/images` (for example `Avatars/Alex.png` or `Social/alex_beach_selfie.png`), then press **Rescan** on the Pictures page.

The narrator writes phone moments like this (the format is editable in settings):

```
<phone pov="Sam" mood="LOCK RAIN">
Alex: you up?
> news alert about a fire downtown, then a missed call from Alex
Sam: im fine. go to sleep
</phone>
```

If the phone AI is off or fails, the moment still shows as a plain phone, so nothing breaks.

## Privacy and cost

- Phone memory, pictures and settings stay in your SillyTavern data folder.
- Phone AI calls go to the API you choose. The dashboard shows how many calls each turn makes, and every automation has caps and an "ask first" mode.
- A custom endpoint key is stored in plain text in SillyTavern's settings file, like other SillyTavern keys.
