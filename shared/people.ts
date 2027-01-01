/** Who is who: "my manager Minh", "Anna is my sister". Kept as plain facts, so a name later means someone. Pure. */
const ROLE = "wife|husband|partner|girlfriend|boyfriend|fianc[eé]e?|mom|mum|mother|dad|father|sister|brother|son|daughter|best friend|friend|roommate|boss|manager|team lead|lead|colleague|coworker|co-worker|teammate|assistant|client|customer|investor|co-founder|cofounder|accountant|lawyer|doctor|dentist|teacher|landlord|designer|developer|intern";
const NAME = "\\p{Lu}[\\p{Ll}'’-]+(?: \\p{Lu}[\\p{Ll}'’-]+){0,2}";
const MY_NAME = new RegExp(`\\b[Mm]y (?:new )?(${ROLE})(?:,| is| is called| is named|['’]s name is)? (${NAME})`, 'gu');
const NAME_MY = new RegExp(`(?<![\\p{L}])(${NAME}),? (?:is|who is|who['’]s|['’]s) my (?:new )?(${ROLE})\\b`, 'gu');
/** Capitalised words that start a sentence or name a day, not a person. */
const NOT_A_NAME = /^(?:He|She|They|It|This|That|Who|What|The|And|But|So|My|Our|Here|There|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|June|July|August|September|October|November|December|Please|Yes|No|Ok|Okay|Can|Could|Will|Is|Not|Now|Google|Gmail|Slack|Figma)\b/;

export function peopleIn(text: string): string[] {
  if (text.length > 2000) return [];
  const own = text.replace(/```[\s\S]*?```/g, ' ').replace(/^\s*>.*$/gm, ' ');
  const out = new Map<string, string>();
  const add = (name: string, role: string) => {
    const n = name.trim().replace(/['’]s$/, '');
    if (n.length > 1 && !NOT_A_NAME.test(n)) out.set(n.toLowerCase(), `${n} is the user's ${role.toLowerCase()}.`);
  };
  for (const m of own.matchAll(MY_NAME)) add(m[2], m[1]);
  for (const m of own.matchAll(NAME_MY)) add(m[1].replace(/^(?:And|But|So) /, ''), m[2]);
  return [...out.values()].slice(0, 4);
}
