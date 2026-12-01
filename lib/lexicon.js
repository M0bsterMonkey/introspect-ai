// Word lists the rule engine uses to tag entries. Kept small and readable on purpose.

export const CANCEL_RE = /\b(cancel(?:l?ed|ling|s)?|bail(?:ed|ing)?|flak(?:e|ed|ing)|rain ?check|(?:can'?t|couldn'?t|won'?t|cannot) make it|skip(?:ped)?|bow(?:ed)? out|no[- ]show|ditch(?:ed)?|stood (?:\w+ )?up|blew (?:\w+ )?off)\b/i;

export const LATE_RE = /\b(sorry (?:for|about) the (?:late|slow) (?:reply|response|text)|just saw this|late reply|forgot to (?:reply|text|respond|answer)|left (?:you|\w+) on read|sorry i'?m (?:so )?late)\b/i;

export const NEG_RE = /\b(anxious|anxiety|stress(?:ed|ful)?|overwhelm(?:ed|ing)?|dread(?:ing)?|panic(?:king|ked)?|exhausted|drained|burn(?:ed|t) out|can'?t sleep|insomnia|sad|lonely|guilty|spiral(?:l?ing)?|worried|worrying|behind on|scaries|nervous|tense)\b/i;

export const POS_RE = /\b(happy|grateful|calm|proud|excited|energi[sz]ed|relaxed|good day|great day|fun|peaceful)\b/i;

export const NIGHT_RE = /\b(tonight|late night|midnight|[1-4]\s?am|can'?t sleep|in bed|before bed|night)\b/i;

// Safety: if any of these appear we surface crisis resources (we never "pattern" them).
export const CRISIS_RE = /\b(suicid\w*|kill myself|end it all|self[- ]harm|hurt myself|don'?t want to (?:live|be here))\b/i;

// Phrases that make an apology defensive (Lewicki et al., 2016: excuses undercut apologies).
export const DEFENSIVE_RE = /\b(but you know|it'?s not my fault|if you (?:were|felt) (?:offended|hurt)|sorry (?:that |if )?you feel|you always|you never|to be fair|i was just)\b/i;

const NAME_BEFORE = String.raw`(?:with|w\/|on|to|texted|text|told|call(?:ed)?|meet(?:ing)?|see(?:ing)?|cancel(?:l?ed)? on|bailed on|flaked on|ditched|for)`;
export const NAME_RE = new RegExp(String.raw`\b${NAME_BEFORE}\s+([A-Z][a-z]{1,15})\b`, 'g');

export const NOT_NAMES = new Set(
  ('Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July ' +
    'August September October November December Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec Mon Tue Wed Thu Fri Sat Sun ' +
    'I The My A An It This That Lab Class Chem Bio Physics Calc Zoom Club Office Hours Study Group Dr Prof Work Gym Practice ' +
    'Today Tomorrow Tonight Yesterday Coffee Lunch Dinner Brunch Breakfast Everyone Nobody Someone Me Him Her Them Us Exam Quiz ' +
    'Midterm Final Homework Meeting Session Library Campus Discord Instagram Text Call')
    .split(' ')
);
