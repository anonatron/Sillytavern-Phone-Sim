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
   "icon": "💼",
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
     "can you send me that link from earlier?"
    ],
    [
     "m",
     "what do i get"
    ],
    [
     "t",
     "coffee next time"
    ],
    [
     "m",
     "deal"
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
     "same. today was exhausting"
    ]
   ],
   [
    [
     "m",
     "free friday evening?"
    ],
    [
     "t",
     "should be, what did you have in mind"
    ],
    [
     "m",
     "food and catching up"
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
     "Thank you. Meeting at 9:00."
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
     "Access updated. Please keep your login details private."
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
     "forget it. never mind"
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
     "Nothing to worry about. Just a quick check-in."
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
  "partner": [
   [
    ["t", "picking up dinner on my way back. any requests?"],
    ["m", "anything warm. thank you"],
    ["t", "on it. see you soon"]
   ],
   [
    ["m", "you left your jacket on the chair again"],
    ["t", "consider it a reason to come back"],
    ["m", "you already live here in spirit"]
   ],
   [
    ["t", "miss you today"],
    ["m", "miss you too. almost done here"]
   ]
  ],
  "ex": [
   [
    ["t", "found a box of your things in the closet"],
    ["m", "leave it by the door and I will grab it saturday"],
    ["t", "works for me"]
   ],
   [
    ["m", "hey, quick question about the old account"],
    ["t", "I already switched it over"],
    ["m", "thanks. take care"]
   ],
   [
    ["t", "heard you were doing well"],
    ["m", "keeping busy. hope you are too"]
   ]
  ],
  "crush": [
   [
    ["t", "saw something today that reminded me of what you said"],
    ["m", "oh? good or bad?"],
    ["t", "definitely good"]
   ],
   [
    ["m", "had a really nice time earlier"],
    ["t", "me too. we should do it again soon"],
    ["m", "I would like that"]
   ],
   [
    ["t", "are you going this weekend?"],
    ["m", "maybe. are you?"],
    ["t", "thinking about it"]
   ]
  ],
  "enemy": [
   [
    ["t", "stay out of my way"],
    ["m", "stop giving me a reason not to"]
   ],
   [
    ["m", "we are not finished talking about this"],
    ["t", "we are. do not contact me again"]
   ],
   [
    ["t", "you know what you did"],
    ["m", "keep it on record if you are going to accuse me"]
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
     "did anyone finish their part yet?"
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
     "who left the lights on"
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
  "happy": ["😊", "😄", "🙂"],
  "laugh": ["😂", "🤣", "💀"],
  "sad": ["😔", "😢", "🥺"],
  "sob": ["😭", "😢", "💔"],
  "playful": ["😉", "😜", "😘"],
  "angry": ["😤", "😠", "🙄"],
  "strong": ["💪", "🔥"],
  "shrug": ["🤷", "😐"],
  "thumbsup": ["👍", "👌", "✅"],
  "ok": ["👍", "👌", "✅"],
  "shock": ["😮", "😳", "🤯"],
  "fucku": ["🖕", "🙄"],
  "beg": ["🙏", "🥺"],
  "dead": ["💀", "😵", "⚰️"],
  "why": ["😩", "❓", "🤔"],
  "joke": ["😂", "🤣", "💀"],
  "teasing": ["😏", "😜", "😉"],
  "hug": ["🫂", "🤗"],
  "love": ["❤️", "🥰", "💕"],
  "comfort": ["🫂", "💛", "☕"],
  "despair": ["😩", "😞", "🫠"],
  "annoyed": ["😑", "😒", "🙄"],
  "embarrassed": ["😳", "🙈", "😅"],
  "eager": ["✨", "🙌", "😄"],
  "aware": ["👀", "🧐", "🤔"],
  "determined": ["🔥", "💪", "😤"],
  "innocent": ["😇", "🙂"],
  "tired": ["😴", "😮‍💨", "🥱"],
  "panic": ["😱", "😰", "💦"],
  "awkward": ["😅", "😬", "🫠"]
 },
 "emojiTriggers": {
  "happy": "happy",
  "joy": "happy",
  "yay": "happy",
  "laugh": "laugh",
  "shock": "shock",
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
  "typingMs": 1800,
  "messageMs": 60000,
  "interMs": 2200
 },
 "signatureTags": {}
};
