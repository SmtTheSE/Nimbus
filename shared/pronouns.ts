/**
 * Status lines are spoken by the bot to the user, but they often reuse the user's own words
 * ("upload my mac files"). Turn the user's first person into second person so the bot says
 * "Uploading your Mac files", never "Uploading my mac files". Pure: see tests/pronouns.test.ts.
 */

const SWAPS: Record<string, string> = {
  i: 'you',
  me: 'you',
  my: 'your',
  mine: 'yours',
  myself: 'yourself',
  "i'm": "you're",
  "i've": "you've",
  "i'll": "you'll",
  "i'd": "you'd",
  am: 'are',
  we: 'you',
  us: 'you',
  our: 'your',
  ours: 'yours',
  ourselves: 'yourselves',
  "we're": "you're",
  "we've": "you've",
  "we'll": "you'll",
};

/** Product names people type in lower case. */
const PROPER: Record<string, string> = {
  mac: 'Mac',
  macbook: 'MacBook',
  imac: 'iMac',
  iphone: 'iPhone',
  ipad: 'iPad',
  macos: 'macOS',
  ios: 'iOS',
  gmail: 'Gmail',
  github: 'GitHub',
  youtube: 'YouTube',
};

/** "upload my mac files to drive" -> "upload your Mac files to drive". */
export function toSecondPerson(text: string): string {
  return String(text || '').replace(/[A-Za-z]+(?:['’][a-z]+)?/g, (word: string, offset: number, whole: string) => {
    const key = word.toLowerCase().replace('’', "'");
    // "am" only follows "I": "I am" -> "you are"; "8 am" stays
    if (key === 'am') return /\bi$/i.test(whole.slice(0, offset).trimEnd()) ? 'are' : word;
    // "US" (the country) stays; "us" the pronoun turns
    if (key === 'us' && word === 'US') return word;
    const swap = SWAPS[key];
    if (swap) {
      // "I" is always written as a capital, so mid-line it becomes a lower-case "you"
      const capital = /^[A-Z]/.test(word) && (offset === 0 || !/^i(?:$|')/.test(key));
      return capital ? swap[0].toUpperCase() + swap.slice(1) : swap;
    }
    if (PROPER[key] && /^[a-z]+$/.test(word)) return PROPER[key];
    return word;
  });
}
