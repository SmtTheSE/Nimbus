/**
 * Instant answers with no model, the way a good chat bot answers small things at once:
 *  - math: "what's 15% of 240", "12 * 7", "sqrt 144", "(3 + 4) x 2", "20% off 85", "18% tip on 64"
 *  - units: "5 km in miles", "convert 70 f to c", "how many cups in a liter", "2.5 lb to grams"
 *  - world time: "what time is it in Tokyo", "time in London"
 *  - dates: "how many days until Christmas", "days until dec 25", "what day is March 3",
 *    "what's the date in 10 days", "how many days since jan 1"
 *
 * Pure and deterministic (the clock is passed in). Words either read as one clear question of these
 * kinds, or not at all, and then go to the bot as a normal message. See tests/quick-answers.test.ts.
 */

const MAX_CHARS = 160;

export function quickAnswer(text: string, now: Date = new Date()): string | null {
  const raw = String(text ?? '').trim();
  if (!raw || raw.length > MAX_CHARS || raw.includes('\n')) return null;
  return worldTime(raw, now) ?? dateAnswer(raw, now) ?? unitAnswer(raw) ?? mathAnswer(raw);
}

// ---------- numbers ----------

/** 36, 1,234.5, 0.3333333333, 1.5e+21. */
export function formatNumber(n: number): string {
  if (Object.is(n, -0)) n = 0;
  const a = Math.abs(n);
  if (a !== 0 && (a >= 1e15 || a < 1e-9)) return Number(n.toPrecision(6)).toExponential().replace(/\.?0+e/, 'e');
  return Number(n.toPrecision(12)).toLocaleString('en-US', { maximumFractionDigits: 10 });
}

/** Rounded for a measurement: 8.05, 0.0353, 1,609.3. */
function formatAmount(n: number): string {
  const a = Math.abs(n);
  if (a !== 0 && (a >= 1e15 || a < 1e-6)) return formatNumber(n);
  if (a >= 100) return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
  if (a >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return Number(n.toPrecision(3)).toLocaleString('en-US', { maximumFractionDigits: 10 });
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50, hundred: 100, half: 0.5, 'half a': 0.5,
};

function readNumber(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1');
  if (t in WORD_NUMBERS) return WORD_NUMBERS[t];
  if (/^-?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/.test(t)) return Number(t);
  const frac = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac && Number(frac[2]) !== 0) return Number(frac[1]) / Number(frac[2]);
  return null;
}

// ---------- math ----------

const LEAD = /^(?:(?:hey\s+)?(?:nimbus[,:]?\s+)?)(?:what(?:'s|’s| is)|whats|calculate|calc|compute|solve|work out|how much is|tell me)\s+/i;

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string };

function tokenize(src: string): Tok[] | null {
  let s = ` ${src.toLowerCase()} `
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\bto the power of\b|\braised to\b|\bto the\b|\bpower\b/g, ' ^ ')
    .replace(/\bmultiplied by\b|\btimes\b/g, ' * ')
    .replace(/\bdivided by\b|\bover\b/g, ' / ')
    .replace(/\bsquare root of\b|\bsquare root\b|\bsqrt\b|√/g, ' sqrt ')
    .replace(/\bplus\b|\band\b/g, ' + ')
    .replace(/\bminus\b|\bless\b/g, ' - ')
    .replace(/\bpercent\b|\bper cent\b|\bpct\b/g, ' % ')
    .replace(/\bmod(?:ulo)?\b/g, ' mod ')
    .replace(/[×✕]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/(\d|\))\s*x\s*(?=[\d(.])/g, '$1 * ');
  s = s.trim();
  const out: Tok[] = [];
  const re = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?|(\*\*|[-+*/^%()!])|(sqrt|squared|cubed|of|mod))/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m || m[0].length === 0) {
      if (/^\s+$/.test(s.slice(i))) break;
      return null;
    }
    i = re.lastIndex;
    if (m[1] !== undefined) out.push({ t: 'num', v: Number(m[1] + (m[2] ? `e${m[2]}` : '')) });
    else out.push({ t: 'op', v: m[3] === '**' ? '^' : (m[3] ?? m[4]) });
  }
  return out;
}

class MathError extends Error {}

interface Val {
  v: number;
  /** A bare "15%", so "80 + 15%" adds 15 percent of 80. */
  pct: boolean;
}

function evaluate(tokens: Tok[]): number {
  let p = 0;
  const peek = () => tokens[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const take = (v: string) => (isOp(v) ? (p++, true) : false);

  const expr = (): Val => {
    let left = term();
    for (;;) {
      if (take('+')) {
        const r = term();
        left = { v: r.pct ? left.v * (1 + r.v) : left.v + r.v, pct: false };
      } else if (take('-')) {
        const r = term();
        left = { v: r.pct ? left.v * (1 - r.v) : left.v - r.v, pct: false };
      } else return left;
    }
  };
  const term = (): Val => {
    let left = power();
    for (;;) {
      if (take('*') || take('of')) left = { v: left.v * power().v, pct: false };
      else if (take('/')) {
        const r = power().v;
        if (r === 0) throw new MathError('zero');
        left = { v: left.v / r, pct: false };
      } else if (take('mod')) {
        const r = power().v;
        if (r === 0) throw new MathError('zero');
        left = { v: left.v % r, pct: false };
      } else if (peek()?.t === 'num' || isOp('(') || isOp('sqrt')) left = { v: left.v * power().v, pct: false };
      else return left;
    }
  };
  const power = (): Val => {
    const base = unary();
    if (take('^')) return { v: Math.pow(base.v, power().v), pct: false };
    return base;
  };
  const unary = (): Val => {
    if (take('-')) {
      const u = unary();
      return { v: -u.v, pct: u.pct };
    }
    if (take('+')) return unary();
    if (take('sqrt')) {
      const u = unary();
      if (u.v < 0) throw new MathError('sqrt');
      return { v: Math.sqrt(u.v), pct: false };
    }
    return postfix();
  };
  const postfix = (): Val => {
    let val = primary();
    for (;;) {
      if (take('%')) val = { v: val.v / 100, pct: true };
      else if (take('squared')) val = { v: val.v ** 2, pct: false };
      else if (take('cubed')) val = { v: val.v ** 3, pct: false };
      else if (take('!')) {
        if (!Number.isInteger(val.v) || val.v < 0 || val.v > 170) throw new MathError('factorial');
        let f = 1;
        for (let k = 2; k <= val.v; k++) f *= k;
        val = { v: f, pct: false };
      } else return val;
    }
  };
  const primary = (): Val => {
    const tok = tokens[p];
    if (!tok) throw new MathError('end');
    if (tok.t === 'num') {
      p++;
      return { v: tok.v, pct: false };
    }
    if (take('(')) {
      const v = expr();
      if (!take(')')) throw new MathError('paren');
      return { v: v.v, pct: false };
    }
    throw new MathError('token');
  };

  const result = expr();
  if (p !== tokens.length) throw new MathError('trailing');
  return result.v;
}

function mathAnswer(raw: string): string | null {
  const led = LEAD.test(raw);
  // A "!" after a number is a factorial, not the end of the sentence
  let body = raw.replace(LEAD, '').replace(/\s*=\s*\??$/, '').replace(/[?.]+$/, '').replace(/([^\d)\s])!+$/, '$1').trim();
  body = body.replace(/^(?:the\s+)?(?:answer to|result of|value of)\s+/i, '');
  if (!body || /[a-z]{2,}/i.test(body.replace(/\b(?:sqrt|square root(?: of)?|squared|cubed|of|plus|minus|times|multiplied by|divided by|over|to the power of|power|percent|pct|mod|modulo|and|x|off|tip|on|less)\b/gi, ''))) return null;

  // "20% off 85", "18% tip on 64"
  const off = body.match(/^(\d+(?:\.\d+)?)\s*(?:%|percent)\s+off\s+(?:of\s+)?\$?(\d[\d,]*(?:\.\d+)?)$/i);
  if (off) {
    const pct = Number(off[1]);
    const price = readNumber(off[2])!;
    const save = (price * pct) / 100;
    return `${off[1]}% off ${formatNumber(price)} is ${formatMoneyish(price - save)} (you save ${formatMoneyish(save)}).`;
  }
  const tip = body.match(/^(\d+(?:\.\d+)?)\s*(?:%|percent)\s+tip\s+(?:on|for|of)\s+\$?(\d[\d,]*(?:\.\d+)?)$/i);
  if (tip) {
    const bill = readNumber(tip[2])!;
    const t = (bill * Number(tip[1])) / 100;
    return `A ${tip[1]}% tip on ${formatNumber(bill)} is ${formatMoneyish(t)}, ${formatMoneyish(bill + t)} in all.`;
  }

  const tokens = tokenize(body);
  if (!tokens || tokens.length < 2) return null;
  const ops = tokens.filter((k) => k.t === 'op');
  if (!ops.length || !tokens.some((k) => k.t === 'num')) return null;
  // "555-1234", "10/4", "2026-12-06" read as a phone number or a date, not sums, unless asked as math
  if (!led && ops.every((k) => k.v === '-' || k.v === '/') && !/\s[-/]\s/.test(body)) return null;
  // A lone number with a sign is not a question
  if (!led && tokens.length === 2 && ops.length === 1 && (ops[0].v === '-' || ops[0].v === '+')) return null;
  try {
    const v = evaluate(tokens);
    if (!Number.isFinite(v)) return 'That number is too big to show.';
    return `${tidyExpression(body)} = **${formatNumber(v)}**`;
  } catch (e) {
    if (!(e instanceof MathError)) throw e;
    if (e.message === 'zero') return "That divides by zero, so there's no answer.";
    if (e.message === 'sqrt') return 'A negative number has no real square root.';
    return null;
  }
}

function formatMoneyish(n: number): string {
  return Number.isInteger(Math.round(n * 100) / 100) && Math.abs(n - Math.round(n)) < 1e-9
    ? formatNumber(Math.round(n))
    : (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function tidyExpression(body: string): string {
  return body.replace(/\s+/g, ' ').replace(/\*/g, '×').trim();
}

// ---------- units ----------

type Dim = 'length' | 'mass' | 'volume' | 'temperature' | 'speed' | 'data' | 'time' | 'area';
interface Unit {
  dim: Dim;
  /** Size in the dimension's base unit (temperature: special). */
  f: number;
  one: string;
  many: string;
}

const UNITS: Record<string, Unit> = {};
function unit(dim: Dim, f: number, one: string, many: string, ...names: string[]) {
  const u: Unit = { dim, f, one, many };
  for (const n of [one, many, ...names]) UNITS[n.toLowerCase()] = u;
}
unit('length', 0.001, 'millimeter', 'millimeters', 'mm', 'millimetre', 'millimetres');
unit('length', 0.01, 'centimeter', 'centimeters', 'cm', 'centimetre', 'centimetres');
unit('length', 1, 'meter', 'meters', 'm', 'metre', 'metres');
unit('length', 1000, 'kilometer', 'kilometers', 'km', 'kms', 'kilometre', 'kilometres', 'k');
unit('length', 0.0254, 'inch', 'inches', 'in', '"');
unit('length', 0.3048, 'foot', 'feet', 'ft', "'");
unit('length', 0.9144, 'yard', 'yards', 'yd', 'yds');
unit('length', 1609.344, 'mile', 'miles', 'mi');
unit('length', 1852, 'nautical mile', 'nautical miles', 'nmi');
unit('mass', 1e-6, 'milligram', 'milligrams', 'mg');
unit('mass', 0.001, 'gram', 'grams', 'g', 'gr', 'gramme', 'grammes');
unit('mass', 1, 'kilogram', 'kilograms', 'kg', 'kgs', 'kilo', 'kilos');
unit('mass', 1000, 'tonne', 'tonnes', 'metric ton', 'metric tons');
unit('mass', 0.028349523125, 'ounce', 'ounces', 'oz');
unit('mass', 0.45359237, 'pound', 'pounds', 'lb', 'lbs');
unit('mass', 6.35029318, 'stone', 'stones', 'st');
unit('volume', 0.001, 'milliliter', 'milliliters', 'ml', 'millilitre', 'millilitres');
unit('volume', 1, 'liter', 'liters', 'l', 'litre', 'litres', 'ltr');
unit('volume', 0.00492892159375, 'teaspoon', 'teaspoons', 'tsp');
unit('volume', 0.01478676478125, 'tablespoon', 'tablespoons', 'tbsp');
unit('volume', 0.0295735295625, 'fluid ounce', 'fluid ounces', 'fl oz', 'floz', 'fl. oz');
unit('volume', 0.2365882365, 'cup', 'cups');
unit('volume', 0.473176473, 'pint', 'pints', 'pt');
unit('volume', 0.946352946, 'quart', 'quarts', 'qt');
unit('volume', 3.785411784, 'gallon', 'gallons', 'gal');
unit('temperature', 0, 'degree Celsius', 'degrees Celsius', 'c', 'celsius', '°c', 'centigrade', 'degrees c', 'degree c');
unit('temperature', 1, 'degree Fahrenheit', 'degrees Fahrenheit', 'f', 'fahrenheit', '°f', 'degrees f', 'degree f');
unit('temperature', 2, 'kelvin', 'kelvin', 'kelvins');
unit('speed', 1, 'meter per second', 'meters per second', 'm/s', 'mps');
unit('speed', 1 / 3.6, 'km/h', 'km/h', 'kph', 'kmh', 'kmph', 'kilometers per hour', 'kilometres per hour');
unit('speed', 0.44704, 'mph', 'mph', 'miles per hour', 'mile per hour');
unit('speed', 1852 / 3600, 'knot', 'knots', 'kn', 'kt');
unit('data', 1, 'byte', 'bytes', 'b');
unit('data', 1e3, 'kilobyte', 'kilobytes', 'kb');
unit('data', 1e6, 'megabyte', 'megabytes', 'mb');
unit('data', 1e9, 'gigabyte', 'gigabytes', 'gb', 'gig', 'gigs');
unit('data', 1e12, 'terabyte', 'terabytes', 'tb');
unit('time', 0.001, 'millisecond', 'milliseconds', 'ms');
unit('time', 1, 'second', 'seconds', 's', 'sec', 'secs');
unit('time', 60, 'minute', 'minutes', 'min', 'mins');
unit('time', 3600, 'hour', 'hours', 'h', 'hr', 'hrs');
unit('time', 86400, 'day', 'days');
unit('time', 604800, 'week', 'weeks', 'wk', 'wks');
unit('time', 31557600, 'year', 'years', 'yr', 'yrs');
unit('area', 1, 'square meter', 'square meters', 'm2', 'm²', 'sq m', 'sqm', 'square metre', 'square metres');
unit('area', 1e6, 'square kilometer', 'square kilometers', 'km2', 'km²', 'sq km', 'square kilometre', 'square kilometres');
unit('area', 0.09290304, 'square foot', 'square feet', 'ft2', 'ft²', 'sq ft', 'sqft');
unit('area', 2589988.110336, 'square mile', 'square miles', 'mi2', 'sq mi');
unit('area', 4046.8564224, 'acre', 'acres');
unit('area', 10000, 'hectare', 'hectares', 'ha');

function findUnit(name: string): Unit | null {
  const n = name.trim().toLowerCase().replace(/\.$/, '').replace(/^(?:degrees?|deg)\s+(?=celsius|fahrenheit|kelvin)/, '');
  return UNITS[n] ?? null;
}

/** "oz" next to a volume means fluid ounces. */
function pairUnits(a: string, b: string): [Unit, Unit] | null {
  let ua = findUnit(a);
  let ub = findUnit(b);
  if (!ua || !ub) return null;
  if (ua.dim !== ub.dim) {
    const fl = UNITS['fl oz'];
    if (/^(oz|ounces?)$/i.test(a.trim()) && ub.dim === 'volume') ua = fl;
    else if (/^(oz|ounces?)$/i.test(b.trim()) && ua.dim === 'volume') ub = fl;
    else return null;
  }
  return ua === ub ? null : [ua, ub];
}

function convert(n: number, from: Unit, to: Unit): number {
  if (from.dim !== 'temperature') return (n * from.f) / to.f;
  const c = from.f === 0 ? n : from.f === 1 ? ((n - 32) * 5) / 9 : n - 273.15;
  return to.f === 0 ? c : to.f === 1 ? (c * 9) / 5 + 32 : c + 273.15;
}

function named(n: number, u: Unit): string {
  if (u.dim === 'temperature') return u.f === 2 ? `${formatAmount(n)} K` : `${formatAmount(n)}°${u.f === 0 ? 'C' : 'F'}`;
  return `${formatAmount(n)} ${Math.abs(n) === 1 ? u.one : u.many}`;
}

const NUM = String.raw`(-?\d[\d,]*(?:\.\d+)?|-?\.\d+|\d+\s*/\s*\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|half(?: an?)?)`;
const UNIT_WORDS = String.raw`([a-z°'"²][a-z°/.²2 ]{0,22}?)`;
const CONVERT = new RegExp(String.raw`^(?:convert\s+|change\s+|what(?:'s|’s| is)\s+|whats\s+|how much is\s+|how many \S+(?: \S+)? is\s+)?${NUM}\s*${UNIT_WORDS}\s+(?:in|to|into|as|in to)\s+${UNIT_WORDS}$`, 'i');
const HOW_MANY = new RegExp(String.raw`^how many\s+${UNIT_WORDS}\s+(?:are\s+|is\s+)?(?:there\s+)?(?:in|per)\s+(?:${NUM}\s*)?${UNIT_WORDS}$`, 'i');

function unitAnswer(raw: string): string | null {
  const s = raw.replace(/[?!]+$/, '').replace(/\.$/, '').trim();
  let m = s.match(CONVERT);
  let n: number | null;
  let from: string;
  let to: string;
  if (m) {
    n = readNumber(m[1].replace(/^half an?$/i, 'half'));
    from = m[2];
    to = m[3];
  } else if ((m = s.match(HOW_MANY))) {
    n = m[2] ? readNumber(m[2].replace(/^half an?$/i, 'half')) : 1;
    from = m[3];
    to = m[1];
  } else return null;
  if (n === null) return null;
  const pair = pairUnits(from, to);
  if (!pair) return null;
  const [ua, ub] = pair;
  const result = convert(n, ua, ub);
  return `${named(n, ua)} is **${named(result, ub)}**.`;
}

// ---------- world time ----------

const PLACES: Record<string, string> = {
  utc: 'UTC', gmt: 'Etc/GMT', 'new york': 'America/New_York', nyc: 'America/New_York', ny: 'America/New_York',
  'los angeles': 'America/Los_Angeles', la: 'America/Los_Angeles', 'san francisco': 'America/Los_Angeles', sf: 'America/Los_Angeles',
  seattle: 'America/Los_Angeles', 'silicon valley': 'America/Los_Angeles', california: 'America/Los_Angeles',
  boston: 'America/New_York', miami: 'America/New_York', washington: 'America/New_York', 'washington dc': 'America/New_York', dc: 'America/New_York', atlanta: 'America/New_York',
  texas: 'America/Chicago', dallas: 'America/Chicago', houston: 'America/Chicago', austin: 'America/Chicago', chicago: 'America/Chicago',
  denver: 'America/Denver', 'las vegas': 'America/Los_Angeles', vegas: 'America/Los_Angeles', hawaii: 'Pacific/Honolulu', alaska: 'America/Anchorage',
  canada: 'America/Toronto', montreal: 'America/Toronto', mexico: 'America/Mexico_City', brazil: 'America/Sao_Paulo', rio: 'America/Sao_Paulo',
  argentina: 'America/Argentina/Buenos_Aires', 'buenos aires': 'America/Argentina/Buenos_Aires', peru: 'America/Lima', colombia: 'America/Bogota', chile: 'America/Santiago',
  uk: 'Europe/London', england: 'Europe/London', britain: 'Europe/London', scotland: 'Europe/London', ireland: 'Europe/Dublin',
  france: 'Europe/Paris', germany: 'Europe/Berlin', spain: 'Europe/Madrid', italy: 'Europe/Rome', netherlands: 'Europe/Amsterdam', holland: 'Europe/Amsterdam',
  switzerland: 'Europe/Zurich', sweden: 'Europe/Stockholm', norway: 'Europe/Oslo', poland: 'Europe/Warsaw', portugal: 'Europe/Lisbon',
  greece: 'Europe/Athens', turkey: 'Europe/Istanbul', russia: 'Europe/Moscow', ukraine: 'Europe/Kyiv', kiev: 'Europe/Kyiv',
  uae: 'Asia/Dubai', 'abu dhabi': 'Asia/Dubai', 'saudi arabia': 'Asia/Riyadh', israel: 'Asia/Jerusalem', 'tel aviv': 'Asia/Jerusalem', egypt: 'Africa/Cairo',
  nigeria: 'Africa/Lagos', kenya: 'Africa/Nairobi', 'south africa': 'Africa/Johannesburg', 'cape town': 'Africa/Johannesburg', morocco: 'Africa/Casablanca',
  india: 'Asia/Kolkata', mumbai: 'Asia/Kolkata', delhi: 'Asia/Kolkata', 'new delhi': 'Asia/Kolkata', bangalore: 'Asia/Kolkata', bengaluru: 'Asia/Kolkata', chennai: 'Asia/Kolkata',
  pakistan: 'Asia/Karachi', bangladesh: 'Asia/Dhaka', nepal: 'Asia/Kathmandu', 'sri lanka': 'Asia/Colombo',
  // Intl lists some zones by their old names (Asia/Rangoon, Asia/Saigon), so the new ones are spelled out here
  yangon: 'Asia/Yangon', 'ho chi minh': 'Asia/Ho_Chi_Minh', kolkata: 'Asia/Kolkata', calcutta: 'Asia/Kolkata', kathmandu: 'Asia/Kathmandu', kyiv: 'Europe/Kyiv',
  myanmar: 'Asia/Yangon', burma: 'Asia/Yangon', rangoon: 'Asia/Yangon', mandalay: 'Asia/Yangon', naypyidaw: 'Asia/Yangon',
  thailand: 'Asia/Bangkok', vietnam: 'Asia/Ho_Chi_Minh', 'viet nam': 'Asia/Ho_Chi_Minh', saigon: 'Asia/Ho_Chi_Minh', hcmc: 'Asia/Ho_Chi_Minh', 'ho chi minh city': 'Asia/Ho_Chi_Minh', hanoi: 'Asia/Ho_Chi_Minh', 'da nang': 'Asia/Ho_Chi_Minh',
  cambodia: 'Asia/Phnom_Penh', laos: 'Asia/Vientiane', malaysia: 'Asia/Kuala_Lumpur', kl: 'Asia/Kuala_Lumpur', indonesia: 'Asia/Jakarta', bali: 'Asia/Makassar',
  philippines: 'Asia/Manila', china: 'Asia/Shanghai', beijing: 'Asia/Shanghai', shenzhen: 'Asia/Shanghai', 'hong kong': 'Asia/Hong_Kong', hk: 'Asia/Hong_Kong',
  taiwan: 'Asia/Taipei', japan: 'Asia/Tokyo', osaka: 'Asia/Tokyo', kyoto: 'Asia/Tokyo', korea: 'Asia/Seoul', 'south korea': 'Asia/Seoul',
  australia: 'Australia/Sydney', 'new zealand': 'Pacific/Auckland', nz: 'Pacific/Auckland',
  pst: 'America/Los_Angeles', pdt: 'America/Los_Angeles', pt: 'America/Los_Angeles', pacific: 'America/Los_Angeles',
  est: 'America/New_York', edt: 'America/New_York', et: 'America/New_York', eastern: 'America/New_York',
  cst: 'America/Chicago', cdt: 'America/Chicago', central: 'America/Chicago', mst: 'America/Denver', mountain: 'America/Denver',
  cet: 'Europe/Paris', bst: 'Europe/London', ist: 'Asia/Kolkata', jst: 'Asia/Tokyo', ict: 'Asia/Bangkok', sgt: 'Asia/Singapore', aest: 'Australia/Sydney',
};

let zoneByCity: Map<string, string> | null = null;
function zoneFor(place: string): string | null {
  const key = place.trim().toLowerCase().replace(/^the\s+/, '').replace(/[.,]/g, '').replace(/\s+/g, ' ');
  if (PLACES[key]) return PLACES[key];
  if (!zoneByCity) {
    zoneByCity = new Map();
    const zones: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    for (const z of zones) zoneByCity.set(z.split('/').pop()!.replace(/_/g, ' ').toLowerCase(), z);
  }
  return zoneByCity.get(key) ?? null;
}

const TIME_IN = /^(?:(?:hey\s+)?(?:nimbus[,:]?\s+)?)(?:what(?:'s|’s| is)\s+(?:the\s+)?(?:current\s+)?time\s+(?:right\s+)?(?:now\s+)?in|whats\s+the\s+time\s+in|what\s+time\s+is\s+it\s+(?:right\s+)?(?:now\s+)?in|what\s+time\s+(?:is\s+it\s+)?in|current\s+time\s+in|time\s+(?:now\s+)?in|time\s+(?:right\s+)?now\s+in)\s+(.+?)(?:\s+(?:right\s+)?now)?$/i;

function worldTime(raw: string, now: Date): string | null {
  const m = raw.replace(/[?!.]+$/, '').trim().match(TIME_IN);
  if (!m) return null;
  const place = m[1].trim();
  const zone = zoneFor(place);
  if (!zone) return null;
  const time = now.toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
  const day = now.toLocaleDateString('en-US', { timeZone: zone, weekday: 'long', month: 'short', day: 'numeric' });
  const diff = offsetMinutes(now, zone) - -now.getTimezoneOffset();
  const where = place.length <= 4 && place === place.toUpperCase() ? place : titleCase(place);
  return `In ${where} it's **${time}**, ${day} (${relative(diff)}).`;
}

/** The zone's offset from UTC at that moment, in minutes. */
function offsetMinutes(now: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
  return Math.round((asUtc - Math.floor(now.getTime() / 60000) * 60000) / 60000);
}

function relative(diff: number): string {
  if (diff === 0) return 'same time as you';
  const a = Math.abs(diff);
  const h = Math.floor(a / 60);
  const mins = a % 60;
  const span = [h ? `${h} hour${h === 1 ? '' : 's'}` : '', mins ? `${mins} min` : ''].filter(Boolean).join(' ');
  return `${span} ${diff > 0 ? 'ahead of' : 'behind'} you`;
}

function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

// ---------- dates ----------

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function monthIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w.length < 3) return -1;
  return MONTHS.findIndex((m) => m.startsWith(w) && (w.length >= 3 && (w === m || w === m.slice(0, 3) || w === 'sept' || m.startsWith(w))));
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000);
}

interface When {
  date: Date;
  /** Said with a year, or a weekday: no need to roll to the next one. */
  fixed: boolean;
  label?: string;
}

const HOLIDAYS: Array<[RegExp, number, number, string]> = [
  [/^christmas(?: day)?$|^xmas$/, 11, 25, 'Christmas'],
  [/^christmas eve$/, 11, 24, 'Christmas Eve'],
  [/^new year'?s eve$|^nye$/, 11, 31, "New Year's Eve"],
  [/^(?:the )?new year(?:'?s)?(?: day)?$/, 0, 1, "New Year's Day"],
  [/^halloween$/, 9, 31, 'Halloween'],
  [/^valentine'?s(?: day)?$/, 1, 14, "Valentine's Day"],
];

/** "dec 25", "25 december 2027", "2027-01-01", "christmas", "friday", "next friday", "tomorrow". */
function readDay(words: string, now: Date): When | null {
  const w = words.trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').replace(/^the /, '');
  const today = startOfDay(now);
  if (w === 'today') return { date: today, fixed: true };
  if (w === 'tomorrow') return { date: new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1), fixed: true };
  if (w === 'yesterday') return { date: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1), fixed: true };
  for (const [re, mo, d, label] of HOLIDAYS) if (re.test(w)) return { date: new Date(today.getFullYear(), mo, d), fixed: false, label };
  const wd = w.match(/^(?:next |this |on )?(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?$/);
  if (wd) {
    const idx = WEEKDAYS.findIndex((x) => x.startsWith(wd[1].slice(0, 3)));
    let add = (idx - today.getDay() + 7) % 7;
    if (add === 0 || w.startsWith('next ')) add = add === 0 ? 7 : add;
    return { date: new Date(today.getFullYear(), today.getMonth(), today.getDate() + add), fixed: true };
  }
  let y: number | undefined;
  let mo = -1;
  let d = 0;
  let m = w.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  else if ((m = w.match(/^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/))) [mo, d, y] = [monthIndex(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined];
  else if ((m = w.match(/^(\d{1,2})(?:st|nd|rd|th)? (?:of )?([a-z]{3,9})\.?(?:,? (\d{4}))?$/))) [d, mo, y] = [Number(m[1]), monthIndex(m[2]), m[3] ? Number(m[3]) : undefined];
  else return null;
  if (mo < 0 || d < 1 || d > 31) return null;
  const date = new Date(y ?? today.getFullYear(), mo, d);
  if (date.getMonth() !== mo) return null; // Feb 30
  return { date, fixed: y !== undefined };
}

function longDate(d: Date, now: Date): string {
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
}

const UNTIL = /^(?:how many (?:more )?days (?:is it |are there |left )?(?:until|till|til|to|before)|days (?:left )?(?:until|till|til|to)|how long (?:is it )?(?:until|till|til|to)|countdown to|how many days away is|how far away is)\s+(.+)$/i;
const SINCE = /^(?:how many days (?:has it been |is it |have passed )?since|days since|how long (?:has it been |is it )?since)\s+(.+)$/i;
const WHAT_DAY = /^(?:what(?:'s|’s| is)?\s+day(?: of the week)?\s+(?:is|was|will be|falls on)\s+|what\s+day(?: of the week)?\s+(?:is|was|will be|does)\s+)(.+?)(?:\s+(?:fall on|land on|on))?$/i;
const IN_DAYS = /^(?:what(?:'s|’s| is| will be)?\s+(?:the\s+)?date\s+(?:in|after)\s+|what\s+(?:date|day)\s+is\s+(?:it\s+)?(?:in\s+)?|date\s+in\s+)(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(days?|weeks?|months?|years?)(?:\s+from\s+(?:now|today))?$/i;

function dateAnswer(raw: string, now: Date): string | null {
  const s = raw.replace(/[?!.]+$/, '').replace(/^(?:hey\s+)?nimbus[,:]?\s+/i, '').trim();
  let m = s.match(UNTIL);
  if (m) {
    const when = readDay(m[1], now);
    if (!when) return null;
    let date = when.date;
    if (!when.fixed && daysBetween(now, date) < 0) date = new Date(date.getFullYear() + 1, date.getMonth(), date.getDate());
    const n = daysBetween(now, date);
    const name = when.label ?? titleCase(m[1].trim());
    if (n === 0) return `${name} is today.`;
    if (n < 0) return `${name} was ${plural(-n, 'day')} ago (${longDate(date, now)}).`;
    const weeks = n >= 14 ? `, about ${plural(Math.round(n / 7), 'week')}` : '';
    return `${name} is in **${plural(n, 'day')}**${weeks} (${longDate(date, now)}).`;
  }
  if ((m = s.match(SINCE))) {
    const when = readDay(m[1], now);
    if (!when) return null;
    let date = when.date;
    if (!when.fixed && daysBetween(now, date) > 0) date = new Date(date.getFullYear() - 1, date.getMonth(), date.getDate());
    const n = daysBetween(date, now);
    if (n < 0) return `That's ${plural(-n, 'day')} from now (${longDate(date, now)}).`;
    return n === 0 ? "That's today." : `It's been **${plural(n, 'day')}** since ${longDate(date, now)}.`;
  }
  if ((m = s.match(IN_DAYS))) {
    const k = readNumber(m[1]) ?? 0;
    const unitWord = m[2].toLowerCase().replace(/s$/, '');
    const t = startOfDay(now);
    const date =
      unitWord === 'day' ? new Date(t.getFullYear(), t.getMonth(), t.getDate() + k)
        : unitWord === 'week' ? new Date(t.getFullYear(), t.getMonth(), t.getDate() + 7 * k)
          : unitWord === 'month' ? addMonths(t, k)
            : addMonths(t, 12 * k);
    return `In ${plural(k, unitWord)} it will be **${longDate(date, now)}**.`;
  }
  if ((m = s.match(WHAT_DAY))) {
    const target = m[1].replace(/^(?:on\s+)?/, '');
    if (/^(today|tomorrow|yesterday)$/i.test(target)) {
      const w = readDay(target, now)!;
      return `${titleCase(target)} is **${longDate(w.date, now)}**.`;
    }
    const when = readDay(target, now);
    if (!when || /^(?:next |this )?(sun|mon|tue|wed|thu|fri|sat)/i.test(target)) return null;
    const date = when.date;
    const verb = daysBetween(now, date) < 0 ? 'was' : 'is';
    return `${when.label ?? titleCase(target)} ${verb} a **${date.toLocaleDateString('en-US', { weekday: 'long' })}** (${longDate(date, now)}).`;
  }
  return null;
}

function addMonths(d: Date, k: number): Date {
  const target = new Date(d.getFullYear(), d.getMonth() + k, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
}
