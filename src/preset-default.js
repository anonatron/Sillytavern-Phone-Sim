// Built-in default library: neutral, no story-specific characters, groups, places or images.
// Your own story setup lives in a custom library (Phones & cast → Library), never in this file.
export const DEFAULT_LIBRARY = {
 "id": "default",
 "name": "Default (fresh: the AI detects everyone)",
 "world": {
  "networkName": "Carrier",
  "startWeekday": 0,
  "defaultWork": "Work Portal",
  "locations": [
   {
    "fromDay": 1,
    "label": ""
   }
  ],
  "dayStartHour": 7,
  "nightStartHour": 18,
  "chatAppName": "Messages",
  "socialAppName": "Social"
 },
 "characters": [
  {
   "id": "unknown",
   "name": "Unknown Sender",
   "handle": "unknown",
   "aliases": [
    "anonymous",
    "anon"
   ]
  },
  {
   "id": "notification",
   "name": "Notification",
   "handle": "Notification",
   "aliases": [
    "system"
   ]
  }
 ],
 "systemIds": [
  "notification"
 ],
 "intruderIds": [
  "unknown"
 ],
 "teams": {},
 "groups": [],
 "apps": [
  {
   "id": "chats",
   "icon": "💬",
   "label": "Messages",
   "color": "#34c759",
   "type": "chats"
  },
  {
   "id": "contacts",
   "icon": "👤",
   "label": "Contacts",
   "color": "#64748b",
   "type": "contacts"
  },
  {
   "id": "phone",
   "icon": "📞",
   "label": "Phone",
   "color": "#22c55e",
   "type": "phone"
  },
  {
   "id": "news",
   "icon": "📰",
   "label": "News",
   "color": "#ff6b6b",
   "type": "news"
  },
  {
   "id": "jobs",
   "icon": "⚔️",
   "label": "Jobs",
   "color": "#d97706",
   "type": "board"
  },
  {
   "id": "social",
   "icon": "📸",
   "label": "Social",
   "color": "#e1306c",
   "type": "social"
  },
  {
   "id": "browser",
   "icon": "🌐",
   "label": "Browser",
   "color": "#4aa3ff",
   "type": "browser"
  },
  {
   "id": "work",
   "icon": "🔐",
   "label": "Work",
   "color": "#8b5cf6",
   "type": "login"
  },
  {
   "id": "notes",
   "icon": "📝",
   "label": "Notes",
   "color": "#f5c542",
   "type": "notes"
  },
  {
   "id": "gallery",
   "icon": "🖼️",
   "label": "Photos",
   "color": "#ec4899",
   "type": "gallery"
  },
  {
   "id": "camera",
   "icon": "📷",
   "label": "Camera",
   "color": "#374151",
   "type": "camera"
  }
 ],
 "appShortcuts": {
  "NEWS": "news",
  "SEARCH": "browser",
  "WORK": "work",
  "NOTE": "notes",
  "POST": "social",
  "JOBS": "jobs",
  "GUILD": "jobs"
 },
 "flavor": {
  "close": [
   [
    [
     "t",
     "you ate yet?"
    ],
    [
     "m",
     "define \"ate\""
    ],
    [
     "t",
     "that is a no. go eat something real"
    ]
   ],
   [
    [
     "m",
     "i am fine"
    ],
    [
     "t",
     "that is what you say when you are not fine"
    ],
    [
     "m",
     "...ok maybe a little"
    ]
   ],
   [
    [
     "t",
     "home safe?"
    ],
    [
     "m",
     "home safe"
    ],
    [
     "t",
     "good. sleep. no doomscrolling"
    ]
   ],
   [
    [
     "m",
     "thinking about you"
    ],
    [
     "t",
     "bold of you to say that while i am in a meeting"
    ],
    [
     "t",
     "same though"
    ]
   ]
  ],
  "friend": [
   [
    [
     "t",
     "did you see that??"
    ],
    [
     "m",
     "i saw it. i cannot stop thinking about it"
    ],
    [
     "t",
     "we need to talk in person"
    ]
   ],
   [
    [
     "m",
     "lunch tomorrow?"
    ],
    [
     "t",
     "obviously. you are buying"
    ],
    [
     "m",
     "i regret everything"
    ]
   ],
   [
    [
     "t",
     "notes from today pls 🙏"
    ],
    [
     "m",
     "what do i get"
    ],
    [
     "t",
     "my eternal loyalty"
    ],
    [
     "m",
     "fine"
    ]
   ],
   [
    [
     "t",
     "u alive?"
    ],
    [
     "m",
     "barely"
    ],
    [
     "t",
     "same. training was brutal"
    ]
   ],
   [
    [
     "m",
     "karaoke friday??"
    ],
    [
     "t",
     "i will destroy you at karaoke"
    ],
    [
     "m",
     "bring it"
    ]
   ],
   [
    [
     "t",
     "lmaooo the group chat is on fire"
    ],
    [
     "m",
     "i muted it an hour ago"
    ],
    [
     "t",
     "coward"
    ]
   ]
  ],
  "family": [
   [
    [
     "t",
     "call me when you get a chance"
    ],
    [
     "m",
     "will do. busy day"
    ],
    [
     "t",
     "always is. take care of yourself"
    ]
   ],
   [
    [
     "t",
     "are you eating properly?"
    ],
    [
     "m",
     "yes"
    ],
    [
     "t",
     "send a picture as proof"
    ]
   ]
  ],
  "work": [
   [
    [
     "t",
     "Schedule updated, please confirm receipt."
    ],
    [
     "m",
     "Confirmed."
    ],
    [
     "t",
     "Thank you. Briefing at 0900."
    ]
   ],
   [
    [
     "t",
     "Report is overdue."
    ],
    [
     "m",
     "Sending it within the hour."
    ]
   ],
   [
    [
     "t",
     "Clearance level updated. Do not share credentials."
    ],
    [
     "m",
     "Understood."
    ]
   ]
  ],
  "rival": [
   [
    [
     "t",
     "do not think I did not notice"
    ],
    [
     "m",
     "notice what"
    ],
    [
     "t",
     "tch. never mind"
    ]
   ],
   [
    [
     "m",
     "rematch?"
    ],
    [
     "t",
     "name the time. you will lose anyway"
    ]
   ],
   [
    [
     "t",
     "you got lucky today"
    ],
    [
     "m",
     "skill. it is called skill"
    ]
   ]
  ],
  "teacher": [
   [
    [
     "t",
     "Please see me tomorrow morning."
    ],
    [
     "m",
     "Yes, understood."
    ],
    [
     "t",
     "It is not a punishment. Get some sleep."
    ]
   ],
   [
    [
     "t",
     "Your report was adequate."
    ],
    [
     "m",
     "thank you?"
    ],
    [
     "t",
     "That was a compliment. Do not make it weird."
    ]
   ]
  ],
  "group": [
   [
    [
     "t",
     "who is bringing snacks"
    ],
    [
     "t",
     "not me"
    ],
    [
     "t",
     "liar"
    ]
   ],
   [
    [
     "t",
     "did anyone finish the assignment?"
    ],
    [
     "t",
     "define finish"
    ],
    [
     "t",
     "oh no"
    ]
   ],
   [
    [
     "t",
     "who left the rice cooker on"
    ],
    [
     "t",
     "..."
    ],
    [
     "t",
     "we know it was you"
    ]
   ],
   [
    [
     "t",
     "movie night??"
    ],
    [
     "t",
     "only if it is not another true crime documentary"
    ],
    [
     "t",
     "it is another true crime documentary"
    ]
   ]
  ]
 },
 "flavorPairs": {},
 "emojiBank": {
  "happy": [
   "😊",
   "(˶ᵔ ᵕ ᵔ˶)",
   "😁",
   "(＾▽＾)",
   "(*´꒳`*)",
   "٩(ˊᗜˋ*)و"
  ],
  "sad": [
   "😢",
   "😞",
   "🥺",
   "(´；ω；`)",
   "*(>_<)*",
   "(っ´ω`)💧"
  ],
  "sob": [
   ".·°՞(≧□≦)՞°·.",
   "( ;´꒳`;)",
   "🥀",
   "(இ﹏இ`｡)",
   "ಥ﹏ಥ"
  ],
  "playful": [
   "(*´з`)ノ～♡",
   "(´³`)ノ～♡",
   "(っ˘з(˘⌣˘ )",
   "💋",
   "(づ￣ ³￣)づ♡",
   "(´ε｀ )♡",
   "( ˶˘ ³˘)♡"
  ],
  "angry": [
   "😡",
   "(╬ Ò﹏Ó)",
   "(ﾉಥ益ಥ）ﾉ ┻━┻",
   "(¬_¬\")",
   "(｡•̀ ⤙ •́ ｡ꐦ) !!!"
  ],
  "strong": [
   "( ◡̀_◡́)ᕤ",
   "( • ̀ω•́ )੭ ✧´-"
  ],
  "shrug": [
   "¯\\_(ツ)_/¯",
   "┐(´ー｀)┌",
   "╮(ᵕ—ᴗ—)╭",
   "┐(´～｀;)┌"
  ],
  "thumbsup": [
   "✧(˶^ᗜ^˶)",
   "(👍ᐛ )👍",
   "(☆｀• ω •´)ｂ"
  ],
  "fucku": [
   "凸( •̀_•́ )凸",
   "( ◡̀_◡́)-o",
   "凸(◣ 益 ◢)凸",
   "🖕(◡̀.◡́)🖕"
  ],
  "beg": [
   "(,,>﹏<,,)👉👈",
   "(ㅅ´ ˘ `)",
   "(੭ ˊ^ˋ)੭ ♡",
   "(ㅅ•́ ₃•̀)"
  ],
  "dead": [
   "( -_•) 🔫",
   "(҂ ꒦ິヮ꒦ິ)",
   "(⌣_⌣) ~ ︵ ┻━┻",
   "💀"
  ],
  "why": [
   "(ง ͠ಥ_ಥ)ง",
   "ಇ(˵ಥ_ಥ˵)ಇ",
   "( ≖ ‿  ≖ )",
   "(˶°ㅁ°)!!"
  ],
  "joke": [
   "😏",
   "🤣",
   "(｀▽´)",
   "(￣▽￣)ノ",
   "✧(≖ ◡ ≖✿)",
   "🥀🪦⚰️"
  ],
  "teasing": [
   "😏",
   "😜",
   "(＾艸＾)",
   "(￣ω￣;)",
   "ᕕ( ᐛ )ᕗ"
  ],
  "hug": [
   "(つ´ω`)つ",
   "(つ≧▽≦)つ",
   "(っ´ω`)づ",
   "(つ• ⌣ •)つ"
  ],
  "love": [
   "❤️",
   "💕",
   "(´｡• ᵕ •｡`) ♡",
   "(˘ ³˘)♥(˘ ε˘ʃ)",
   "(ღ˘⌣˘ღ)",
   "(*ﾉ▽ﾉ)♡"
  ],
  "comfort": [
   "(つ´∀｀)つ",
   "(´・ω・)つ旦",
   "🫂",
   "(•́ ‿ •̀｡)"
  ],
  "despair": [
   "(╯︵╰,)",
   "(ノ_<。)",
   "ಥ_ಥ",
   "🕳️👤",
   "(；￣Д￣)"
  ],
  "annoyed": [
   "(눈_눈)",
   "(ーー;)",
   "😑",
   "😒",
   "ಠ_ಠ"
  ],
  "embarrassed": [
   "(///▽///)",
   "(⁄ ⁄>⁄ ▽ ⁄<⁄ ⁄)",
   "😳",
   "(〃ﾉωﾉ)",
   "(／≧ω＼)"
  ],
  "eager": [
   "٩(๑•̀ω•́๑)۶",
   "(๑˃̵ᴗ˂̵)و",
   "✨(๑•̀ㅂ•́)و✧",
   "😤"
  ],
  "aware": [
   "👀",
   "(￢‿￢ )",
   "( ͡° ͜ʖ ͡°)",
   "🧐"
  ],
  "determined": [
   "( ๑•̀ㅂ•́)و✧",
   "(ง •̀_•́)ง",
   "🔥",
   "💪(˘︶˘💪)"
  ],
  "innocent": [
   "(*´ω`*)",
   "(๑˃̵‿˂̵)",
   "😇",
   "(´･ω･`)?"
  ],
  "tired": [
   "(-_-) zzz",
   "(－ω－) zzZ",
   "(´-﹏-`；)",
   "_(´ཀ`」 ∠) _"
  ],
  "panic": [
   "(((；ﾟДﾟ)))",
   "(；´Д｀)",
   "😱",
   "💦"
  ],
  "awkward": [
   "(；￣Д￣)",
   "(￣▽￣;)",
   "😅",
   "(´-ω-`;)ゞ"
  ]
 },
 "emojiTriggers": {
  "happy": "happy",
  "joy": "happy",
  "yay": "happy",
  "sad": "sad",
  "cry": "sad",
  "upset": "sad",
  "sob": "sob",
  "playful": "playful",
  "smooch": "playful",
  "kiss": "playful",
  "angry": "angry",
  "mad": "angry",
  "grr": "angry",
  "shrug": "shrug",
  "idk": "shrug",
  "thumbsup": "thumbsup",
  "ok": "thumbsup",
  "whatever": "thumbsup",
  "joke": "joke",
  "lol": "joke",
  "dead": "dead",
  "teasing": "teasing",
  "tease": "teasing",
  "hug": "hug",
  "cuddle": "hug",
  "love": "love",
  "fond": "love",
  "comfort": "comfort",
  "soothe": "comfort",
  "despair": "despair",
  "doomed": "despair",
  "annoyed": "annoyed",
  "irritated": "annoyed",
  "embarrassed": "embarrassed",
  "flustered": "embarrassed",
  "blush": "embarrassed",
  "eager": "eager",
  "hype": "eager",
  "excited": "eager",
  "aware": "aware",
  "sus": "aware",
  "determined": "determined",
  "innocent": "innocent",
  "angel": "innocent",
  "tired": "tired",
  "sleepy": "tired",
  "zzz": "tired",
  "panic": "panic",
  "scared": "panic",
  "awkward": "awkward",
  "awk": "awkward",
  "fucku": "fucku",
  "fuckyou": "fucku",
  "beg": "beg",
  "please": "beg",
  "why": "why",
  "strong": "strong"
 },
 "reactions": {
  "love": "❤️",
  "heart": "❤️",
  "joke": "😂",
  "lol": "😂",
  "haha": "😂",
  "sad": "😢",
  "cry": "😢",
  "angry": "😡",
  "mad": "😡",
  "wow": "😮",
  "shock": "😮",
  "aware": "👀",
  "eyes": "👀",
  "ok": "👍",
  "like": "👍",
  "yes": "👍",
  "no": "👎",
  "fire": "🔥",
  "determined": "🔥",
  "dead": "💀",
  "skull": "💀",
  "fuckyou": "🖕",
  "comfort": "🫂",
  "hug": "🫂",
  "question": "❓"
 },
 "memeAliases": {},
 "memes": [],
 "overlayFiles": {},
 "txtt": {
  "typingMs": 180000,
  "messageMs": 180000,
  "interMs": 30000
 },
 "signatureTags": {}
};
