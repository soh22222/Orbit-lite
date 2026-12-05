// Golden window math. Pure functions, no Slack, so it is easy to test.
//
// The day is split into 96 slots of 15 minutes (UTC). Each person is available in the
// slots that fall inside their working hours in their own time zone. The golden window
// is every slot where everyone is available. If there is none, we return the slots where
// the most people overlap, and who is missing.

const SLOT = 15;
const SLOTS = (24 * 60) / SLOT;
const DAY = 24 * 60;

const mod = (n, m) => ((n % m) + m) % m;

function isWorking(localMin, start, end) {
  return start < end ? localMin >= start && localMin < end : localMin >= start || localMin < end;
}

// people: [{ id, name, offsetMin, start, end }] where start/end are local minutes after midnight.
function availability(people) {
  return Array.from({ length: SLOTS }, (_, i) => {
    const utcMin = i * SLOT;
    return people.filter((p) => isWorking(mod(utcMin + p.offsetMin, DAY), p.start, p.end)).map((p) => p.id);
  });
}

// Contiguous runs of slots that pass `keep`, merged across midnight UTC.
function runs(slots, keep) {
  const out = [];
  let cur = null;
  slots.forEach((ids, i) => {
    const key = ids.slice().sort().join(',');
    if (keep(ids)) {
      if (cur && cur.key === key && cur.end === i) cur.end = i + 1;
      else {
        cur = { start: i, end: i + 1, key, ids };
        out.push(cur);
      }
    } else cur = null;
  });
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first.start === 0 && last.end === SLOTS && first.key === last.key) {
      last.end = SLOTS + first.end;
      out.shift();
    }
  }
  return out.map((r) => ({ startUtc: r.start * SLOT, endUtc: r.end * SLOT, available: r.ids }));
}

function findWindows(people) {
  if (!people.length) return { everyone: false, windows: [], best: 0 };
  const slots = availability(people);
  const best = Math.max(...slots.map((s) => s.length));
  if (best === 0) return { everyone: false, windows: [], best: 0 };
  const windows = runs(slots, (ids) => ids.length === best).map((w) => ({
    ...w,
    missing: people.filter((p) => !w.available.includes(p.id)).map((p) => p.id),
  }));
  return { everyone: best === people.length, windows, best };
}

function hhmm(min) {
  const m = mod(min, DAY);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function localRange(window, offsetMin) {
  return `${hhmm(window.startUtc + offsetMin)}–${hhmm(window.endUtc + offsetMin)}`;
}

// Minutes until the window opens (0 if it is open now) and minutes left if open.
function timing(window, now = new Date()) {
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const length = window.endUtc - window.startUtc;
  const sinceStart = mod(nowMin - window.startUtc, DAY);
  if (sinceStart < length) return { openNow: true, minutesLeft: length - sinceStart, startsIn: 0 };
  return { openNow: false, minutesLeft: 0, startsIn: mod(window.startUtc - nowMin, DAY) };
}

function duration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// "9-18", "9:30-18", "09:00 - 17:30" -> { start: 540, end: 1080 }
function parseHours(text) {
  const match = String(text || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*[-–~to]+\s*(\d{1,2})(?::(\d{2}))?$/i);
  if (!match) return null;
  const [, h1, m1 = '0', h2, m2 = '0'] = match;
  const start = Number(h1) * 60 + Number(m1);
  const end = Number(h2) * 60 + Number(m2);
  if (start > DAY || end > DAY || Number(m1) > 59 || Number(m2) > 59 || start === end) return null;
  return { start: mod(start, DAY), end: end === DAY ? DAY : mod(end, DAY) };
}

function localNow(offsetMin, now = new Date()) {
  return hhmm(now.getUTCHours() * 60 + now.getUTCMinutes() + offsetMin);
}

// "Asia/Seoul" -> "Seoul", "America/Los_Angeles" -> "Los Angeles"
function placeName(tz) {
  if (!tz) return 'UTC';
  return tz.split('/').pop().replace(/_/g, ' ');
}

module.exports = {
  findWindows,
  localRange,
  timing,
  duration,
  parseHours,
  localNow,
  placeName,
  isWorking,
  hhmm,
  DEFAULT_HOURS: { start: 9 * 60, end: 18 * 60 },
};
