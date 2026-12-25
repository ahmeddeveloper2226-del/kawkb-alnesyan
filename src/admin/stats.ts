import type { AdminData } from '../lib/types';
import { PAGES_PER_GATE } from '../lib/novelContent';

export const DAY = 86_400_000;

/** One person: all the devices of the same account together. */
export interface Person {
  key: string;
  uid?: string;
  name?: string;
  email?: string;
  devices: ('phone' | 'laptop')[];
  /** Null for readers known only from before the visit log existed. */
  firstSeen: Date | null;
  lastSeen: Date | null;
  visits: number;
  clicks: number;
  seconds: number;
  lastPage: number;
  maxPage: number;
  /** Days with activity, sorted, as day numbers (see dayNumber). */
  days: number[];
  hours: number[];
  logged: boolean;
}

/** Calendar day as a running number, so days can be subtracted. */
export function dayNumber(d: Date): number {
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
}
export function dayFromNumber(n: number): Date {
  const u = new Date(n * DAY);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
}
function parseDay(key: string): number | null {
  const m = /^d(\d{4})(\d{2})(\d{2})$/.exec(key);
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : null;
}

export function mergePeople(data: AdminData): Person[] {
  const people = new Map<string, Person>();
  const newestFirst = [...data.visitors].sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime());
  for (const v of newestFirst) {
    const key = v.uid ?? v.id;
    let p = people.get(key);
    if (!p) {
      p = {
        key,
        uid: v.uid,
        name: v.name,
        email: v.email,
        devices: [],
        firstSeen: v.firstSeen,
        lastSeen: v.lastSeen,
        visits: 0,
        clicks: 0,
        seconds: 0,
        lastPage: 0,
        maxPage: 0,
        days: [],
        hours: new Array<number>(24).fill(0),
        logged: true,
      };
      people.set(key, p);
    }
    if (!p.devices.includes(v.device)) p.devices.push(v.device);
    if (v.firstSeen < p.firstSeen!) p.firstSeen = v.firstSeen;
    p.visits += v.visits;
    p.clicks += v.clicks;
    p.seconds += v.seconds;
    p.lastPage ||= v.lastPage; // newest device first
    p.maxPage = Math.max(p.maxPage, v.maxPage, v.lastPage);
    for (const k of Object.keys(v.days)) {
      const n = parseDay(k);
      if (n !== null && !p.days.includes(n)) p.days.push(n);
    }
    for (const [k, n] of Object.entries(v.hours)) {
      const h = Number(k.slice(1));
      if (h >= 0 && h < 24) p.hours[h] += n;
    }
  }
  for (const p of people.values()) {
    p.days.sort((a, b) => a - b);
    p.visits = Math.max(1, p.visits);
  }

  // Readers from before the visit log: known from their saved progress and ratings only.
  const names = new Map(data.reviews.map((r) => [r.userId, r.displayName]));
  for (const g of data.progress) {
    if (people.has(g.userId)) continue;
    const reached = Math.max(g.lastPage, (g.unlockedChapterOrder - 1) * PAGES_PER_GATE + 1);
    people.set(g.userId, {
      key: g.userId,
      uid: g.userId,
      name: names.get(g.userId),
      devices: [],
      firstSeen: null,
      lastSeen: g.updatedAt,
      visits: 0,
      clicks: 0,
      seconds: 0,
      lastPage: g.lastPage,
      maxPage: reached,
      days: [],
      hours: new Array<number>(24).fill(0),
      logged: false,
    });
  }
  return [...people.values()];
}

export type Status = 'finished' | 'active' | 'away';
export function finished(p: Person, totalPages: number): boolean {
  return p.maxPage >= totalPages - 1; // the last two pages can be on screen together
}
export function statusOf(p: Person, awayDays: number, totalPages: number, now: number): Status {
  if (finished(p, totalPages)) return 'finished';
  return now - (p.lastSeen?.getTime() ?? 0) > awayDays * DAY ? 'away' : 'active';
}

export interface Rate {
  part: number;
  of: number;
  /** Null while nobody can be counted yet. */
  rate: number | null;
}
const rate = (part: number, of: number): Rate => ({ part, of, rate: of ? part / of : null });

/** Churn: of the people who first came more than N days ago and didn't finish, who stayed away N days. */
export function churn(people: Person[], awayDays: number, totalPages: number, now: number): Rate {
  const old = people.filter(
    (p) => p.logged && now - p.firstSeen!.getTime() > awayDays * DAY && !finished(p, totalPages)
  );
  return rate(old.filter((p) => now - p.lastSeen!.getTime() > awayDays * DAY).length, old.length);
}

/** Of the people whose first visit is at least N days old, who was back on a later day within N days. */
export function cameBackWithin(people: Person[], n: number, now: number): Rate {
  const today = dayNumber(new Date(now));
  const known = people.filter((p) => p.logged && p.days.length && today - p.days[0] >= n);
  return rate(known.filter((p) => p.days.some((d) => d > p.days[0] && d <= p.days[0] + n)).length, known.length);
}

export function analyse(people: Person[], opts: { awayDays: number; rangeDays: number; totalPages: number; now: number }) {
  const { awayDays, rangeDays, totalPages, now } = opts;
  const logged = people.filter((p) => p.logged);
  const n = logged.length;
  const count = (f: (p: Person) => boolean) => logged.filter(f).length;
  const today = dayNumber(new Date(now));

  const daily = Array.from({ length: rangeDays }, (_, i) => {
    const day = today - rangeDays + 1 + i;
    const there = logged.filter((p) => p.days.includes(day));
    const fresh = there.filter((p) => p.days[0] === day).length;
    return { day, fresh, returning: there.length - fresh };
  });

  const statuses = { active: 0, away: 0, finished: 0 };
  for (const p of logged) statuses[statusOf(p, awayDays, totalPages, now)] += 1;

  const readers = logged.filter((p) => p.maxPage > 0);
  const unfinished = readers.filter((p) => !finished(p, totalPages));
  const step = 25;
  const stops = Array.from({ length: Math.ceil(totalPages / step) }, (_, i) => {
    const from = i * step + 1;
    const to = Math.min(totalPages, from + step - 1);
    return { from, to, people: unfinished.filter((p) => p.lastPage >= from && p.lastPage <= to).length };
  });

  const times = logged.map((p) => p.seconds).sort((a, b) => a - b);
  return {
    total: n,
    cameBack: rate(count((p) => p.visits > 1), n),
    churn: churn(people, awayDays, totalPages, now),
    interacted: rate(count((p) => p.clicks > 0), n),
    signedIn: rate(count((p) => !!p.uid), n),
    completed: rate(readers.length - unfinished.length, readers.length),
    visitsPerPerson: n ? logged.reduce((s, p) => s + p.visits, 0) / n : null,
    medianSeconds: n ? times[Math.floor(n / 2)] : null,
    daily,
    statuses,
    frequency: [
      count((p) => p.visits === 1),
      count((p) => p.visits >= 2 && p.visits <= 3),
      count((p) => p.visits >= 4 && p.visits <= 9),
      count((p) => p.visits >= 10),
    ],
    devices: {
      phone: count((p) => p.devices.length === 1 && p.devices[0] === 'phone'),
      laptop: count((p) => p.devices.length === 1 && p.devices[0] === 'laptop'),
      both: count((p) => p.devices.length > 1),
    },
    retention: [1, 7, 30].map((d) => ({ days: d, ...cameBackWithin(people, d, now) })),
    funnel: [
      { label: 'دخلوا الموقع', people: n },
      { label: 'سجّلوا الدخول', people: count((p) => !!p.uid) },
      { label: 'فتحوا الرواية', people: readers.length },
      ...[50, 100, 150, 200].map((pg) => ({ label: `تجاوزوا صفحة ${pg}`, people: count((p) => p.maxPage > pg) })),
      { label: 'أنهوا الرواية', people: count((p) => finished(p, totalPages)) },
    ],
    stops,
    hours: Array.from({ length: 24 }, (_, h) => logged.reduce((s, p) => s + p.hours[h], 0)),
  };
}
