const day = 86400000;
const offset = 8 * 3600000;
const cutoff = 10 * 3600000;
export const weeklyKeys = ['pets', 'skins', 'skills', 'mintmarks'];

// Shift the game clock to Friday 10:00 UTC+8 independently of the device time zone.
export function weekStart(now = new Date()) {
    const local = new Date(+now + offset - cutoff);
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    return new Date(midnight - offset + cutoff - ((local.getUTCDay() + 2) % 7) * day).toISOString();
}

function validIds(ids) {
    return Array.isArray(ids) && ids.length <= 2000 && new Set(ids).size === ids.length
        && ids.every(id => Number.isSafeInteger(id) && id > 0);
}

export function validateWeeklyUpdates(value, now = new Date()) {
    const { start, through, baselineAt, changed } = value || {};
    const active = Date.parse(weekStart(now));
    const reportStart = Date.parse(start);
    if (value?.schema !== 3 || ![0, 7 * day].includes(active - reportStart)
        || ![through, baselineAt].every(s => typeof s === 'string' && Number.isFinite(Date.parse(s)))
        || Date.parse(through) > +now || Date.parse(through) < reportStart
        || Date.parse(through) >= reportStart + 7 * day || Date.parse(baselineAt) >= reportStart
        || ![value.sourceCommit, value.baselineCommit].every(s => /^[a-f0-9]{40}$/i.test(s || ''))
        || value.sourceCommit === value.baselineCommit
        || !Array.isArray(changed) || !changed.length || new Set(changed).size !== changed.length
        || changed.some(key => !weeklyKeys.includes(key))
        || weeklyKeys.some(key => !validIds(value[key]) || (value[key].length && !changed.includes(key)))) {
        throw Error('Invalid, incomplete or expired weekly batch');
    }
    return value;
}

let cached;
export function getWeeklyNewIds() {
    const now = new Date();
    const start = weekStart(now);
    if (cached?.start === start && +now < cached.expires) return cached.pending;
    const entry = { start, expires: Infinity };
    entry.pending = (async () => {
        let report;
        try {
            const response = await fetch(new URL('../../data/weekly-updates.json', import.meta.url), {
                cache: 'no-cache', signal: AbortSignal.timeout(5000)
            });
            if (response.ok) report = validateWeeklyUpdates(await response.json(), now);
        } catch { /* Optional badges must not block a catalog. */ }
        // Permit retry while waiting for a verified batch or after a transient error.
        if (report?.start !== start) entry.expires = +now + 60000;
        return Object.fromEntries(weeklyKeys.map(key => [key, new Set(report?.[key] ?? [])]));
    })();
    cached = entry;
    return entry.pending;
}
