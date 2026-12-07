/**
 * Device check-up rules: turn raw readings (disk, battery, memory, busy apps, uptime, network,
 * pending updates) into a short list of findings in plain words. Pure functions, no I/O, so the
 * same rules run on macOS and Windows and are tested without a real machine.
 */

const GB = 1024 ** 3;
const round1 = (n) => Math.round(n * 10) / 10;

/** `df -kP` output -> the disks a person cares about: the main data volume and anything mounted under /Volumes. */
export function parseDf(stdout) {
  const disks = [];
  for (const line of String(stdout || '').split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 6 || !cols[0].startsWith('/dev/')) continue;
    const mount = cols.slice(5).join(' ');
    const main = mount === '/System/Volumes/Data';
    const external = mount.startsWith('/Volumes/');
    if (!main && !external && mount !== '/') continue;
    const totalGB = round1((Number(cols[1]) * 1024) / GB);
    const freeGB = round1((Number(cols[3]) * 1024) / GB);
    if (!(totalGB > 0)) continue;
    disks.push({ name: main || mount === '/' ? 'Main disk' : mount.slice('/Volumes/'.length), mount, totalGB, freeGB, main: main || mount === '/' });
  }
  // On APFS "/" is the sealed system snapshot; the Data volume is the one that fills up
  if (disks.some((d) => d.mount === '/System/Volumes/Data')) return disks.filter((d) => d.mount !== '/');
  return disks;
}

/** `pmset -g batt` -> charge and whether it is charging; null on a desktop with no battery. */
export function parsePmsetBatt(stdout) {
  const text = String(stdout || '');
  const m = /(\d{1,3})%;\s*([a-z ]+?)(?:;|$)/im.exec(text);
  if (!m) return null;
  const state = m[2].trim().toLowerCase();
  return { percent: Number(m[1]), charging: state === 'charging' || state === 'charged' || /AC Power/.test(text), state };
}

/** `ioreg -rn AppleSmartBattery` -> cycle count and how much of its original charge the battery holds. */
export function parseIoregBattery(stdout) {
  const text = String(stdout || '');
  const num = (key) => {
    const m = new RegExp(`"${key}"\\s*=\\s*(\\d+)`).exec(text);
    return m ? Number(m[1]) : null;
  };
  const cycleCount = num('CycleCount');
  const design = num('DesignCapacity');
  const max = num('AppleRawMaxCapacity') ?? num('NominalChargeCapacity');
  const healthPercent = design && max && max <= design * 1.2 ? Math.min(100, Math.round((max / design) * 100)) : null;
  if (cycleCount == null && healthPercent == null) return null;
  return { cycleCount, healthPercent };
}

/** `ps -Aceo pcpu,rss,comm -r` -> the busiest apps, by CPU then memory. */
export function parsePs(stdout, limit = 5) {
  const rows = [];
  for (const line of String(stdout || '').split('\n').slice(1)) {
    const m = /^\s*([\d.]+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    rows.push({ name: m[3], cpu: Number(m[1]), memMB: Math.round(Number(m[2]) / 1024) });
  }
  return rows.sort((a, b) => b.cpu - a.cpu || b.memMB - a.memMB).slice(0, limit);
}

/** `memory_pressure -Q` -> the share of memory still free (null when it cannot be read). */
export function parseMemoryPressure(stdout) {
  const m = /free percentage:\s*(\d+)%/i.exec(String(stdout || ''));
  return m ? Number(m[1]) : null;
}

/** `softwareupdate -l` -> the names of pending updates. */
export function parseSoftwareUpdate(stdout) {
  const out = [];
  for (const line of String(stdout || '').split('\n')) {
    const m = /^\s*\*\s*Label:\s*(.+?)\s*$/.exec(line);
    if (m) out.push(m[1]);
  }
  return out;
}

/**
 * The findings, worst first. level 'act' needs the person soon, 'warn' is worth knowing,
 * 'ok' lines say what was checked and is fine.
 * @param {import('./device-health.d.mts').DeviceReport} r
 */
export function deviceFindings(r) {
  const act = [];
  const warn = [];
  const ok = [];
  for (const d of r.disks || []) {
    const pct = d.totalGB ? (d.freeGB / d.totalGB) * 100 : 100;
    const where = d.main ? 'Your main disk' : `The disk "${d.name}"`;
    const amount = `${fmtGB(d.freeGB)} free of ${fmtGB(d.totalGB)}`;
    if (pct < 10 || (d.main && d.freeGB < 10)) act.push({ level: 'act', area: 'disk', text: `${where} is almost full: ${amount}.` });
    else if (pct < 20) warn.push({ level: 'warn', area: 'disk', text: `${where} is getting full: ${amount}.` });
    else if (d.main) ok.push({ level: 'ok', area: 'disk', text: `${where} has room: ${amount}.` });
  }
  const b = r.battery;
  if (b) {
    if (b.percent != null && b.percent <= 15 && !b.charging) act.push({ level: 'act', area: 'battery', text: `Battery is at ${b.percent}% and not charging.` });
    if (b.healthPercent != null && b.healthPercent < 80) warn.push({ level: 'warn', area: 'battery', text: `Battery holds ${b.healthPercent}% of its original charge${b.cycleCount != null ? ` after ${b.cycleCount} charge cycles` : ''}; it may need service.` });
    else if (b.cycleCount != null && b.cycleCount >= 1000) warn.push({ level: 'warn', area: 'battery', text: `Battery has ${b.cycleCount} charge cycles; it may need service soon.` });
    else if (b.percent != null) ok.push({ level: 'ok', area: 'battery', text: `Battery is at ${b.percent}%${b.charging ? ' and charging' : ''}${b.healthPercent != null ? `, ${b.healthPercent}% health` : ''}.` });
  }
  const m = r.memory;
  if (m) {
    const freePct = m.freePercent ?? (m.totalGB ? Math.round((m.freeGB / m.totalGB) * 100) : null);
    const hog = [...(r.topProcesses || [])].sort((a, b2) => b2.memMB - a.memMB)[0];
    if (freePct != null && freePct < 10) warn.push({ level: 'warn', area: 'memory', text: `Memory is nearly used up (${freePct}% free)${hog && hog.memMB >= 1024 ? `; ${hog.name} uses ${fmtGB(hog.memMB / 1024)}` : ''}.` });
    else if (freePct != null) ok.push({ level: 'ok', area: 'memory', text: `Memory is fine (${freePct}% free).` });
  }
  for (const p of r.topProcesses || []) {
    if (p.cpu >= 80) warn.push({ level: 'warn', area: 'cpu', text: `${p.name} is keeping the processor busy (${Math.round(p.cpu)}%).` });
  }
  if (r.uptimeDays != null && r.uptimeDays >= 14) warn.push({ level: 'warn', area: 'uptime', text: `Not restarted in ${Math.floor(r.uptimeDays)} days; a restart often clears slowdowns.` });
  if (r.network && r.network.online === false) act.push({ level: 'act', area: 'network', text: 'Not connected to the internet.' });
  if (Array.isArray(r.updates) && r.updates.length) {
    warn.push({ level: 'warn', area: 'updates', text: `${r.updates.length === 1 ? 'One system update is' : `${r.updates.length} system updates are`} waiting: ${r.updates.slice(0, 3).join(', ')}${r.updates.length > 3 ? ', and others' : ''}.` });
  }
  return [...act, ...warn, ...ok];
}

/** One short plain message: what needs attention, or that everything checked is fine. */
export function deviceSummary(findings) {
  const urgent = findings.filter((f) => f.level !== 'ok');
  if (!urgent.length) {
    const fine = findings.filter((f) => f.level === 'ok').map((f) => f.text);
    return fine.length ? `Everything looks fine. ${fine.join(' ')}` : 'I could not read anything about this computer.';
  }
  const head = urgent.length === 1 ? 'One thing needs a look:' : `${urgent.length} things need a look:`;
  return `${head}\n${urgent.map((f) => `- ${f.text}`).join('\n')}`;
}

function fmtGB(gb) {
  if (gb >= 1000) return `${round1(gb / 1024)} TB`;
  return `${gb >= 10 ? Math.round(gb) : round1(gb)} GB`;
}
