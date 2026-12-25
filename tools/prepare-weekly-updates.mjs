import { note, reused } from './sync-summary.mjs';
import { readJson } from './sync-request.mjs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readShardIndex } from './prepare-pet-catalog.mjs';
import { validatePetCatalogSnapshot } from '../js/data/pet-catalog-snapshot.js';
import { validateWeeklyUpdates, weeklyKeys, weekStart } from '../js/data/weekly-updates.js';
import { preparePublishedMintmarks } from './prepare-mintmarks.mjs';

const resources = { pets: 'pet', skins: 'pet_skin', skills: 'skill', mintmarks: 'mintmark' };
const published = 'https://seerinfo.app/data/weekly-updates.json';

async function getJson(url) {
    return readJson(url);
}

export async function buildWeeklyUpdates(snapshot, { now = new Date(), read = getJson } = {}) {
    const current = validatePetCatalogSnapshot(snapshot);
    const start = weekStart(now);
    if (current.schema !== 2 || weekStart(new Date(current.sourceUpdatedAt)) !== start
        || Date.parse(current.sourceUpdatedAt) > +now) throw Error('No complete post-cutoff catalog');

    const until = new Date(Date.parse(start) - 1000).toISOString();
    const revisions = await read('https://api.github.com/repos/SeerAPI/api-data/commits?'
        + new URLSearchParams({ sha: 'main', until, per_page: '1' }));
    const baseline = revisions?.[0];
    const baselineAt = baseline?.commit?.committer?.date;
    if (!/^[a-f0-9]{40}$/i.test(baseline?.sha || '') || !Number.isFinite(Date.parse(baselineAt))
        || Date.parse(baselineAt) >= Date.parse(start) || baseline.sha === current.sourceCommit) {
        throw Error('Invalid pre-cutoff baseline');
    }

    async function indexAt(sha, key) {
        const base = 'https://raw.githubusercontent.com/SeerAPI/api-data/' + sha
            + '/data/v1/sharded_data/' + resources[key] + '/';
        const index = readShardIndex(await read(base + 'id-index.json'), {
            allowZero: key === 'skills' || key === 'mintmarks', maxIds: 50000
        });
        return { base, hash: index.hash, membership: index.expectedIds,
            ids: new Set([...index.expectedIds.values()].flat().map(Number)) };
    }

    async function visibleMintmarkIds(ids, index) {
        const wanted = new Set(ids);
        const groups = [...index.membership].map(([shard, members]) =>
            [shard, members.map(Number).filter(id => wanted.has(id))]).filter(([, members]) => members.length);
        const result = await Promise.all(groups.map(async ([shard, members]) => {
            const rows = await read(index.base + 'id/shards/' + shard + '.json');
            for (const id of members) {
                if (rows?.[id]?.id !== id || typeof rows[id].is_hidden !== 'boolean') {
                    throw Error('New mintmark does not match the verified visibility data');
                }
            }
            return members.filter(id => !rows[id].is_hidden);
        }));
        return result.flat();
    }

    // The already verified pet and skin snapshot carries the hashes of its pinned indexes.
    // For the other groups, read only pinned indexes, not bulk records.
    const groups = await Promise.all(weeklyKeys.map(async key => {
        try {
            const [before, after] = await Promise.all([
                indexAt(baseline.sha, key),
                current[key] ? { hash: current[key === 'pets' ? 'petHash' : 'skinHash'],
                    ids: new Set(current[key].map(row => row.id)) } : indexAt(current.sourceCommit, key)
            ]);
            if (after.ids.size < before.ids.size * .9 || before.ids.size < after.ids.size * .9) {
                throw Error('Incompatible counts');
            }
            const changed = before.hash !== after.hash;
            const added = [...after.ids].filter(id => !before.ids.has(id));
            if (!changed && (added.length || after.ids.size !== before.ids.size)) {
                throw Error('IDs do not match unchanged resource hash');
            }
            const positive = added.filter(id => id > 0);
            const visible = key === 'mintmarks' ? await visibleMintmarkIds(positive, after) : positive;
            return { key, changed, ids: visible.sort((a, b) => b - a) };
        } catch (cause) {
            throw Error(key + ': ' + cause.message, { cause });
        }
    }));
    const changed = groups.filter(group => group.changed).map(group => group.key);
    if (!changed.length) throw Error('No actual catalog changes since cutoff');
    return validateWeeklyUpdates({ schema: 3, start, baselineAt, baselineCommit: baseline.sha,
        through: current.sourceUpdatedAt, sourceCommit: current.sourceCommit, changed,
        ...Object.fromEntries(groups.map(group => [group.key, group.ids])) }, now);
}

export async function prepareWeeklyReport(snapshot, {
    now = new Date(), read = getJson, log = console, previous, syncMintmarks
} = {}) {
    let report;
    try {
        report = await buildWeeklyUpdates(snapshot, { now, read });
    } catch (error) {
        reused('每週更新 ' + error.message);
        log.warn('Weekly refresh deferred: ' + error.message);
    }
    // Pick a whole verified batch. Never mix categories across revisions or publish a partial refresh.
    const candidates = [];
    for (const candidate of [report, previous]) {
        try { candidates.push(validateWeeklyUpdates(candidate, now)); } catch { /* optional candidate */ }
    }
    try {
        candidates.push(validateWeeklyUpdates(await read(published), now));
    } catch (error) {
        if (!candidates.length) log.warn('Weekly published fallback unavailable: ' + error.message);
    }
    candidates.sort((a, b) => Date.parse(b.through) - Date.parse(a.through));
    let selected = candidates[0];
    if (syncMintmarks) {
        const ids = await syncMintmarks({ expectedNewIds: selected?.mintmarks ?? [],
            retainIds: candidates.slice(1).flatMap(candidate => candidate.mintmarks),
            weeklySourceCommit: selected === report ? report?.sourceCommit : undefined });
        selected = candidates.find(candidate => candidate.mintmarks.every(id => ids.has(id)));
        if (selected !== candidates[0]) log.warn('Weekly batch deferred until published mintmark lists include its visible new entries.');
    }
    if (selected !== report && report) reused('每週更新保留其他完整批次');
    note('每週資料 ' + (selected?.sourceCommit ?? '無可用批次'));
    return selected ?? { schema: 3, unavailable: true };
}

async function readLocalJson(path) {
    try { return JSON.parse(await readFile(path, 'utf8')); } catch { return undefined; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const syncCatalog = process.argv.includes('--sync-mintmarks');
    const [input = new URL('../data/pet-catalog.json', import.meta.url),
        target = new URL('../data/weekly-updates.json', import.meta.url)] = process.argv.slice(2).filter(arg => arg !== '--sync-mintmarks');
    const report = await prepareWeeklyReport(await readLocalJson(input), { previous: await readLocalJson(target),
        syncMintmarks: syncCatalog ? expected => preparePublishedMintmarks({ ...expected,
            source: process.env.MINTMARK_SOURCE_URL,
            refreshRequested: process.env.MINTMARK_REFRESH === 'true'
        }) : undefined });
    const temp = typeof target === 'string' ? target + '.tmp' : new URL(target.href + '.tmp');
    await writeFile(temp, JSON.stringify(report, null, 2) + '\n');
    await rename(temp, target);
    console.log('Weekly badges:', weeklyKeys.map(key => key + ': ' + (report[key]?.length ?? 'unavailable')).join(', '));
}
