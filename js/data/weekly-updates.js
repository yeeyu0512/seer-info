const day = 86400000;
const offset = 8 * 3600000;
const cutoff = 10 * 3600000;
export const weeklyKeys = ['pets', 'skins', 'skills', 'mintmarks'];

// Map a scheduled Friday to its earlier release, both at 10:00 UTC+8.
const earlyReleases = new Map([
    [Date.parse('2027-01-01T10:00:00+08:00'), Date.parse('2026-12-31T10:00:00+08:00')]
]);
const releaseAt = friday => earlyReleases.get(friday) ?? friday;

function weeklyPeriod(now) {
    const local = new Date(+now + offset - cutoff);
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    let friday = midnight - offset + cutoff - ((local.getUTCDay() + 2) % 7) * day;
    if (+now >= releaseAt(friday + 7 * day)) friday += 7 * day;
    return { previous: releaseAt(friday - 7 * day), start: releaseAt(friday), end: releaseAt(friday + 7 * day) };
}

export function weekStart(now = new Date()) {
    return new Date(weeklyPeriod(now).start).toISOString();
}

function validIds(ids) {
    return Array.isArray(ids) && ids.length <= 2000 && new Set(ids).size === ids.length
        && ids.every(id => Number.isSafeInteger(id) && id > 0);
}

export function validateWeeklyUpdates(value, now = new Date()) {
    const { start, through, baselineAt, changed } = value || {};
    const active = weeklyPeriod(now);
    const reportStart = Date.parse(start);
    if (value?.schema !== 3 || ![active.start, active.previous].includes(reportStart)
        || ![through, baselineAt].every(s => typeof s === 'string' && Number.isFinite(Date.parse(s)))
        || Date.parse(through) > +now || Date.parse(through) < reportStart
        || Date.parse(through) >= (reportStart === active.start ? active.end : active.start)
        || Date.parse(baselineAt) >= reportStart
        || ![value.sourceCommit, value.baselineCommit].every(s => /^[a-f0-9]{40}$/i.test(s || ''))
        || value.sourceCommit === value.baselineCommit
        || !Array.isArray(changed) || !changed.length || new Set(changed).size !== changed.length
        || changed.some(key => !weeklyKeys.includes(key))
        || weeklyKeys.some(key => !validIds(value[key]) || (value[key].length && !changed.includes(key)))) {
        throw Error('Invalid, incomplete or expired weekly batch');
    }
    return value;
}

// Preview servers often serve the checked-in report even after syncing pet data.
export async function readWeeklyReport(now, base = new URL('../../data/', import.meta.url)) {
    async function read(root) {
        try {
            const response = await fetch(new URL('weekly-updates.json', root), {
                cache: 'no-cache', signal: AbortSignal.timeout(5000)
            });
            if (response.ok) return validateWeeklyUpdates(await response.json(), now);
        } catch { /* Optional badges must not block a catalog. */ }
    }
    const reports = [read(base)];
    if (/^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(base.hostname)) {
        reports.push(read('https://seerinfo.app/data/'));
    }
    return (await Promise.all(reports)).filter(report => report?.start === weekStart(now))
        .sort((a, b) => Date.parse(b.through) - Date.parse(a.through))[0];
}

let cached;
export function nextBadgeRefresh() {
    return Math.min(cached?.expires ?? Infinity, weeklyPeriod(cached ? new Date(cached.start) : new Date()).end);
}

export function getWeeklyNewIds() {
    const now = new Date();
    const start = weekStart(now);
    if (cached?.start === start && +now < cached.expires) return cached.pending;
    const entry = { start, expires: Infinity };
    entry.pending = (async () => {
        const report = await readWeeklyReport(now);
        if (weekStart() !== start) return getWeeklyNewIds();
        // Permit retry while waiting for a verified batch or after a transient error.
        if (!report) entry.expires = Date.now() + 60000;
        return Object.fromEntries(weeklyKeys.map(key => [key, new Set(report?.[key] ?? [])]));
    })();
    cached = entry;
    return entry.pending;
}
