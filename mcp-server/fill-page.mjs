/**
 * Runs inside the page, in a world of its own. `job` says where it must be and what to do:
 * nothing (only look), fill a login, fill listed values, or clear password fields.
 */
export function inPage(job) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
  };
  const inputs = [...document.querySelectorAll('input')].filter((i) => !i.disabled && !i.readOnly && visible(i));
  const hint = (i) => ['autocomplete', 'name', 'id', 'placeholder', 'aria-label', 'data-elements-stable-field-name'].map((a) => i.getAttribute(a) || '').concat([...(i.labels ?? [])].map((l) => l.textContent || '')).join(' ').toLowerCase();
  const pass = inputs.filter((i) => i.type === 'password' && !/one-time|otp|cvc|cvv|security.?code|\bpin\b/.test(hint(i)));
  // A code split over one box per digit
  const boxes1 = inputs.filter((i) => i.maxLength === 1 && /^(text|tel|number|password|)$/.test(i.type));
  const code = (boxes1.length >= 4 && boxes1.length <= 8 ? boxes1[0] : undefined) ?? inputs.find((i) => /^(text|tel|number|password|)$/.test(i.type) && !pass.includes(i) && /one-time-code|\botp\b|totp|2fa|mfa|two.?factor|verification.?code|auth(entication|enticator)?.?code|security.?code|6.?digit/.test(hint(i)) && !/cc-|card|cvc|cvv/.test(hint(i)));
  const user = inputs.find((i) => i !== code && /^(text|email|tel|)$/.test(i.type) && /user|e-?mail|login|phone|account|identifier|session\[/.test(hint(i)) && !/search|newsletter|subscribe|coupon/.test(hint(i)));
  const human = [...document.querySelectorAll('iframe')].some((f) => visible(f) && /recaptcha\/(api2|enterprise)\/bframe|hcaptcha\.com.*(challenge)|arkoselabs|funcaptcha|challenges\.cloudflare\.com/.test(f.src) && f.getBoundingClientRect().height > 60);
  const look = { url: location.href, host: location.hostname, ready: document.readyState, pass: pass.length > 0, signUp: pass.length > 1 || pass.some((p) => /new-password/.test(hint(p))), code: Boolean(code), user: Boolean(user), human, filled: 0 };
  if (job.do === 'look') return look;
  // Checked here, at the moment of writing: the page may have moved since Nimbus looked
  if (location.hostname !== job.host || (location.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname))) return look;
  const put = (el, value) => {
    if (!el || !value) return;
    if (el instanceof HTMLSelectElement) {
      const opt = [...el.options].find((o) => [o.value, o.text.trim()].some((x) => x === value || x === String(Number(value)) || x === `20${value}`)) ?? [...el.options].find((o) => o.text.trim().startsWith(value));
      if (!opt) return;
      el.value = opt.value;
    } else {
      el.focus();
      Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value);
    }
    for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
    look.filled++;
  };
  if (job.do === 'clear') {
    for (const p of pass) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(p, '');
      p.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return look;
  }
  const v = job.values ?? {};
  if (job.do === 'login') {
    const last = v.code ? code : v.password ? pass[0] : user;
    if (v.username && user && user.value !== v.username) put(user, v.username);
    if (v.password) put(pass[0], v.password);
    if (v.code && code === boxes1[0]) boxes1.forEach((b, i) => put(b, v.code[i]));
    else if (v.code) put(code, v.code);
    if (!last) return look;
    const wants = /^(sign|log)\s?-?\s?in|^(continue|next|submit|verify|confirm|send)|đăng nhập|tiếp|anmelden|weiter|connexion|suivant|iniciar|siguiente|entrar/i;
    const alone = /google|facebook|apple|github|microsoft|sso|passkey|forgot|with\b|\bqr\b/i;
    const buttons = [...(last.form ?? document).querySelectorAll('button, input[type=submit], [role=button]')].filter((b) => visible(b) && !b.disabled);
    const label = (b) => (b.value || b.textContent || b.getAttribute('aria-label') || '').trim();
    const button = buttons.find((b) => wants.test(label(b)) && !alone.test(label(b))) ?? buttons.find((b) => last.form && b.type === 'submit' && !alone.test(label(b)));
    // Let the page's own checks see the values first
    setTimeout(() => (button ? button.click() : last.form?.requestSubmit()), 150);
    return look;
  }
  // What the person typed for the labels on the page
  if (job.fields) {
    const plain = (t) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const all = [...inputs, ...[...document.querySelectorAll('textarea, select')].filter((e) => !e.disabled && visible(e))].filter((e) => !/^(checkbox|radio|submit|button|file|hidden)$/.test(e.type));
    const taken = new Set();
    look.missing = [];
    for (const [label, value] of job.fields) {
      const want = plain(label);
      const words = want.split(' ').filter((w) => w.length > 1);
      const free = all.filter((e) => !taken.has(e));
      const el = free.find((e) => plain(hint(e)).includes(want)) ?? free.find((e) => words.length && words.every((w) => plain(hint(e)).includes(w)));
      const before = look.filled;
      put(el, value);
      if (look.filled > before) taken.add(el);
      else look.missing.push(label);
    }
    return look;
  }
  // Listed values: a new password, or a card
  if (v.password) for (const p of pass) if (!/current|old/.test(hint(p))) put(p, v.password);
  if (v.number) {
    const boxes = [...inputs, ...[...document.querySelectorAll('select')].filter(visible)];
    const find = (re, not = /$^/) => boxes.find((b) => re.test(hint(b)) && !not.test(hint(b)));
    const number = find(/cc-number|card.?number|cardnumber|pan\b|encryptedcardnumber/);
    const cvc = find(/cc-csc|cvc|cvv|security.?code|card.?code/);
    const expiry = find(/cc-exp(?!-)|exp(iry|iration)?.?(date)?\b|mm.?\/.?yy/, /month|year|cc-exp-/);
    put(number, v.number);
    put(cvc, v.cvc);
    if (expiry) put(expiry, v.expiry);
    else {
      put(find(/cc-exp-month|exp\w*.?month/), v.month);
      put(find(/cc-exp-year|exp\w*.?year/), v.year);
    }
    // The name and postcode only where a card is
    if (number || cvc) {
      put(find(/cc-name|name.?on.?card|card.?holder/), v.name);
      put(find(/postal|zip/), v.postal);
    }
  }
  return look;
}
