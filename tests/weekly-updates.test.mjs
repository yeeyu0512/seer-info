import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { weekStart, validateWeeklyUpdates, readWeeklyReport } from '../js/data/weekly-updates.js';
import { buildWeeklyUpdates, prepareWeeklyReport } from '../tools/prepare-weekly-updates.mjs';
import { preparePublishedMintmarks } from '../tools/prepare-mintmarks.mjs';

const now = new Date('2026-12-17T07:00:00Z');
const next = new Date('2026-12-18T03:00:00Z');
const later = new Date('2026-12-25T02:00:00Z');
const baseline = 'a'.repeat(40), current = 'b'.repeat(40);
const catalog = { ...JSON.parse(await readFile(new URL('../data/pet-catalog.json', import.meta.url), 'utf8')),
    sourceCommit: current, sourceUpdatedAt: '2026-12-17T00:00:00Z' };
const nextCatalog = { ...catalog, sourceUpdatedAt: '2026-12-18T02:30:00Z', sourceCommit: 'c'.repeat(40) };
const liveUrl = 'https://seerinfo.app/data/weekly-updates.json';
const log = { warn() {} };
const index = (ids, hash = '12345678') => ({ format: 'sharded-v1', resource_hash: hash, shard_count: 1,
    shards: { '0000': { path: 'id/shards/0000.json', count: ids.length } },
    by_id: Object.fromEntries(ids.map(id => [id, '0000'])) });

function source({ runAt = now, live, unchanged = false, contentOnly = false, failedGroup, badHash = false, hidden = false, badRow = false } = {}) {
    return async url => {
        if (url === liveUrl) return live;
        const u = new URL(url);
        if (u.hostname === 'api.github.com') {
            const until = new Date(Date.parse(weekStart(runAt)) - 1000).toISOString();
            assert.equal(u.searchParams.get('until'), until);
            return [{ sha: baseline, commit: { committer: { date: until } } }];
        }
        if (u.pathname.includes('/' + failedGroup + '/')) throw Error('offline');
        if (u.pathname.includes('/mintmark/id/shards/')) return badRow ? {} : { 12: { id: 12, is_hidden: hidden } };
        if (u.pathname.includes('/pet_skin/')) {
            return index(catalog.skins.slice(unchanged || contentOnly ? 0 : 1).map(row => row.id),
                unchanged || badHash ? catalog.skinHash : '12345678');
        }
        if (u.pathname.includes('/pet/')) {
            return index(catalog.pets.slice(unchanged || contentOnly ? 0 : 1).map(row => row.id),
                unchanged || contentOnly ? catalog.petHash : '12345678');
        }
        const ids = Array.from({ length: 12 }, (_, i) => i + 1);
        return u.pathname.includes(baseline) && !unchanged && !contentOnly
            ? index(ids.slice(0, -1), '87654321') : index(ids);
    };
}

test('weekly cutoff is exactly Friday 10:00:00 UTC+8, including across year boundaries', () => {
    assert.equal(weekStart(new Date('2026-12-18T01:59:59.999Z')), '2026-12-11T02:00:00.000Z');
    assert.equal(weekStart(new Date('2026-12-18T02:00:00Z')), '2026-12-18T02:00:00.000Z');
});

test('early release replaces the Friday cutoff and excludes mixed December batches', async () => {
    const start = '2026-12-31T02:00:00.000Z';
    const before = new Date('2026-12-31T01:59:59.999Z');
    const end = new Date('2027-01-08T02:00:00Z');
    assert.equal(weekStart(before), later.toISOString());
    assert.equal(weekStart(new Date(start)), start);
    assert.equal(weekStart(new Date('2027-01-01T02:00:00Z')), start);
    assert.equal(weekStart(new Date(+end - 1)), start);
    assert.equal(weekStart(end), end.toISOString());

    const runAt = new Date('2026-12-31T07:00:00Z');
    const report = await buildWeeklyUpdates({ ...catalog, sourceUpdatedAt: runAt.toISOString() },
        { now: runAt, read: source({ runAt }) });
    assert.equal(report.baselineAt, '2026-12-31T01:59:59.000Z');
    const old = { ...report, start: later.toISOString(), baselineAt: now.toISOString() };
    assert.throws(() => validateWeeklyUpdates(old, runAt), /expired/);
    validateWeeklyUpdates({ ...old, through: before.toISOString() }, runAt);
    validateWeeklyUpdates({ ...report, through: new Date(+end - 1).toISOString() }, end);
});

test('all four resources use verified hashes and paired pinned IDs', async () => {
    const report = await buildWeeklyUpdates(catalog, { now, read: source() });
    assert.deepEqual(report.pets, [catalog.pets[0].id]);
    assert.deepEqual(report.skins, [catalog.skins[0].id]);
    assert.deepEqual(report.skills, [12]);
    assert.deepEqual(report.mintmarks, [12]);
    assert.deepEqual(report.changed, ['pets', 'skins', 'skills', 'mintmarks']);
    assert.throws(() => validateWeeklyUpdates({ ...report, skills: [12, 12] }, now), /incomplete/);
    assert.throws(() => validateWeeklyUpdates({ ...report, skins: null }, now), /incomplete/);
    await assert.rejects(buildWeeklyUpdates(catalog, { now, read: source({ badHash: true }) }), /unchanged resource hash/);
});

test('pre-cutoff and metadata-only snapshots retain the published batch, genuine changes replace it', async () => {
    const live = await buildWeeklyUpdates(catalog, { now, read: source() });
    assert.deepEqual(await prepareWeeklyReport(catalog, { now: next, read: source({ runAt: next, live }), log }), live);
    await assert.rejects(buildWeeklyUpdates(nextCatalog, { now: next,
        read: source({ runAt: next, unchanged: true }) }), /No actual catalog changes/);
    assert.deepEqual(await prepareWeeklyReport(nextCatalog, { now: next, log,
        read: source({ runAt: next, live, unchanged: true }) }), live);
    const replacement = await prepareWeeklyReport(nextCatalog, { now: next, read: source({ runAt: next, live }), log });
    assert.equal(replacement.start, weekStart(next));
    assert.equal(replacement.sourceCommit, nextCatalog.sourceCommit);
    assert.deepEqual(replacement.skins, [catalog.skins[0].id]);
});

test('failure in any source keeps a compatible verified batch intact', async () => {
    const live = await buildWeeklyUpdates(catalog, { now, read: source() });
    for (const failedGroup of ['pet', 'pet_skin', 'skill', 'mintmark']) {
        assert.deepEqual(await prepareWeeklyReport(nextCatalog, { now: next, log,
            read: source({ runAt: next, live, failedGroup }) }), live);
    }
    const current = await buildWeeklyUpdates(nextCatalog, { now: next, read: source({ runAt: next }) });
    const failed = source({ runAt: next, live, failedGroup: 'skill' });
    assert.deepEqual(await prepareWeeklyReport(nextCatalog, { now: next, read: failed, log, previous: current }), current);
    assert.equal((await prepareWeeklyReport(catalog, { now: later, read: failed, log, previous: live })).unavailable, true);
});

test('a complete content-only change advances the batch but creates no NEW IDs', async () => {
    const live = await buildWeeklyUpdates(catalog, { now, read: source() });
    const report = await prepareWeeklyReport(nextCatalog, { now: next, log,
        read: source({ runAt: next, live, contentOnly: true }) });
    assert.equal(report.start, weekStart(next));
    assert.deepEqual(report.changed, ['skins']);
    for (const key of ['pets', 'skins', 'skills', 'mintmarks']) assert.deepEqual(report[key], []);
});

test('weekly mintmark IDs honor the pinned records’ visibility and refuse incomplete shards', async () => {
    const report = await buildWeeklyUpdates(catalog, { now, read: source({ hidden: true }) });
    assert.deepEqual(report.mintmarks, []);
    assert.ok(report.changed.includes('mintmarks'));
    await assert.rejects(buildWeeklyUpdates(catalog, { now, read: source({ badRow: true }) }), /visibility/);
});

test('new batch becomes visible only when all its mintmark IDs are in the public compact lists', async () => {
    const last = await buildWeeklyUpdates(catalog, { now, read: source() });
    const live = { ...last, mintmarks: [9] };
    const read = source({ runAt: next, live });
    const deferred = await prepareWeeklyReport(nextCatalog, { now: next, read, log,
        syncMintmarks: async ({ expectedNewIds, retainIds }) => {
            assert.deepEqual(expectedNewIds, [12]);
            assert.deepEqual(retainIds, [9]);
            return new Set([9]);
        } });
    assert.deepEqual(deferred, live);
    const ready = await prepareWeeklyReport(nextCatalog, { now: next, read, log,
        syncMintmarks: async () => new Set([9, 12]) });
    assert.equal(ready.sourceCommit, nextCatalog.sourceCommit);
    assert.deepEqual(ready.mintmarks, [12]);
});

test('mintmarks only refresh early when expected IDs are absent and reject lagging API bundles before publication', async () => {
    const options = {
        now: next, log, sync: async () => ({ fetchedAt: '2026-12-11T11:00:00Z', ids: [9] }),
        readIds: async manifest => new Set(manifest.ids),
    };
    const refresh = async () => { throw Error('Unexpected refresh'); };
    assert.deepEqual(await preparePublishedMintmarks({ ...options, refresh, expectedNewIds: [9] }), new Set([9]));
    assert.deepEqual(await preparePublishedMintmarks({ ...options, refresh, expectedNewIds: [12] }), new Set([9]));
    let writes = 0;
    const freshBundle = ids => async ({ verifyBundle }) => {
        await verifyBundle({ manifest: { ids } });
        writes++;
    };
    assert.deepEqual(await preparePublishedMintmarks({ ...options, refresh: freshBundle([9]), expectedNewIds: [12] }), new Set([9]));
    assert.equal(writes, 0);
    assert.deepEqual(await preparePublishedMintmarks({ ...options, refresh: freshBundle([9, 12]), expectedNewIds: [12] }), new Set([9, 12]));
    assert.equal(writes, 1);
});

test('ordinary Friday 18:00 and manual refresh still run without weekly work', async () => {
    let refreshes = 0;
    const options = { log, sync: async () => ({ fetchedAt: '2026-12-11T11:00:00Z' }),
        refresh: async () => { refreshes++; } };
    await preparePublishedMintmarks({ ...options, now: new Date('2026-12-18T09:59:59Z') });
    assert.equal(refreshes, 0);
    await preparePublishedMintmarks({ ...options, now: new Date('2026-12-18T10:00:00Z') });
    assert.equal(refreshes, 1);
    await preparePublishedMintmarks({ ...options, now: next, refreshRequested: true });
    assert.equal(refreshes, 2);
});

test('badge reader loads only on demand, shares one request and ignores stale data', async t => {
    const request = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () =>
        ({ schema: 3, start: '2000-01-01T00:00:00Z', pets: [12] }) }));
    const { getWeeklyNewIds } = await import('../js/data/weekly-updates.js?lazy');
    assert.equal(request.mock.callCount(), 0);
    const [a, b] = await Promise.all([getWeeklyNewIds(), getWeeklyNewIds()]);
    assert.equal(request.mock.callCount(), 1);
    assert.equal(a, b);
    assert.ok(Object.values(a).every(set => set instanceof Set && !set.size));
});

test('local preview prefers a newer published badge batch and hides last week when offline', async t => {
    const old = await buildWeeklyUpdates(catalog, { now, read: source() });
    const fresh = await buildWeeklyUpdates(nextCatalog, { now: next, read: source({ runAt: next }) });
    let online = true;
    const local = new URL('http://127.0.0.1:5500/data/');
    const request = t.mock.method(globalThis, 'fetch', async url => {
        if (url.href === liveUrl && !online) throw Error('offline');
        return { ok: true, json: async () => url.href === liveUrl ? fresh : old };
    });
    assert.equal(await readWeeklyReport(next, local), fresh);
    online = false;
    assert.equal(await readWeeklyReport(next, local), undefined);
    await readWeeklyReport(next, new URL('https://seerinfo.app/data/'));
    assert.equal(request.mock.callCount(), 5);
});

test('home weekly tiles group pets, skins and mintmarks without skills or lost IDs', async () => {
    const { weeklyItems } = await import('../js/app/home-weekly.js');
    const report = { pets: [4978, 4975], skins: [899], skills: [1], mintmarks: [2] };
    const items = weeklyItems(report, { pets: [{ id: 4978 }], skins: [{ id: 899 }] }, [{ id: 2 }]);
    assert.deepEqual(items.map(item => [item.label, item.id, item.row?.id]), [
        ['精靈', 4978, 4978], ['精靈', 4975, undefined], ['皮膚', 899, 899], ['刻印', 2, 2]
    ]);
});

test('weekly skin fallback uses the matching skin name, never an unrelated owner portrait', async () => {
    const { weeklySkinFallback } = await import('../js/app/home-weekly.js');
    const skin = { id: 899, name: '圣光灵皇', pet: { id: 3311 } };
    const pets = [{ id: 3311, name: '圣光灵神' }, { id: 2873, name: '圣光灵皇' }];
    assert.match(weeklySkinFallback(skin, pets), /head\/2873\.png$/);
    assert.equal(weeklySkinFallback(skin, pets.slice(0, 1)), null);
});

test('badges drop the previous week at Friday cutoff and retry when the new batch arrives', async t => {
    const old = await buildWeeklyUpdates(catalog, { now, read: source() });
    const fresh = await buildWeeklyUpdates(nextCatalog, { now: next, read: source({ runAt: next }) });
    const cutoff = Date.parse('2026-12-18T02:00:00Z');
    t.mock.timers.enable({ apis: ['Date'], now: cutoff - 1 });
    let report = old;
    t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => report }));
    const { getWeeklyNewIds } = await import('../js/data/weekly-updates.js?cutoff');
    assert.ok((await getWeeklyNewIds()).pets.size);
    t.mock.timers.tick(1);
    assert.ok(Object.values(await getWeeklyNewIds()).every(ids => !ids.size));
    report = fresh;
    t.mock.timers.setTime(+next);
    assert.deepEqual([...(await getWeeklyNewIds()).pets], fresh.pets);
});

test('weekly summary includes empty categories', async () => {
    const { weeklySummary } = await import('../js/app/home-weekly.js');
    assert.equal(weeklySummary({ pets: [1, 2], skins: [3], mintmarks: [], skills: [4, 5] }).replace(/\s/g, ''),
        '本週更新了2隻精靈、1款皮膚、0個刻印、2個技能。');
});
