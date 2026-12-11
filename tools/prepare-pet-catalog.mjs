import { readFile, writeFile, rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { mapWithConcurrency } from '../js/shared/concurrency.js';
import { validatePetCatalogSnapshot } from '../js/data/pet-catalog-snapshot.js';

const sourceRepo = 'https://api.github.com/repos/SeerAPI/api-data/commits/main';
const rawRoot = 'https://raw.githubusercontent.com/SeerAPI/api-data/';
const liveUrl = 'https://seerinfo.app/data/pet-catalog.json';
const destination = new URL('../data/pet-catalog.json', import.meta.url);
const hashPattern = /^[a-f0-9]{7,64}$/i;
const commitPattern = /^[a-f0-9]{40}$/i;

async function fetchJson(url) {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error(`精靈目錄來源 HTTP ${response.status}`);
    return response.json();
}

export function readShardIndex(index) {
    if (index?.format !== 'sharded-v1' || !hashPattern.test(index.resource_hash || '')
        || !index.by_id || !index.shards) throw new Error('Invalid SeerAPI shard index');
    const shards = Object.entries(index.shards);
    const ids = Object.entries(index.by_id);
    if (!shards.length || shards.length > 100 || index.shard_count !== shards.length
        || !ids.length || ids.length > 20000) throw new Error('Invalid SeerAPI shard counts');
    const expectedIds = new Map();
    for (const [key, item] of shards) {
        if (!/^\d{4}$/.test(key) || item?.path !== `id/shards/${key}.json`
            || !Number.isSafeInteger(item.count) || item.count < 1) throw new Error('Invalid SeerAPI shard path');
        expectedIds.set(key, []);
    }
    for (const [id, shard] of ids) {
        if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || !expectedIds.has(shard)) throw new Error('Invalid SeerAPI shard membership');
        expectedIds.get(shard).push(id);
    }
    if (shards.some(([key, item]) => expectedIds.get(key).length !== item.count)) throw new Error('SeerAPI index is incomplete');
    return { hash: index.resource_hash, expectedIds };
}

async function readAllShards(base, index, getJson) {
    const groups = await mapWithConcurrency([...index.expectedIds], 4, async ([shard, ids]) => {
        const rows = await getJson(`${base}id/shards/${shard}.json`);
        if (!rows || Array.isArray(rows) || Object.keys(rows).filter(key => key !== 'hash').length !== ids.length
            || ids.some(id => !Object.hasOwn(rows, id) || Number(rows[id]?.id) !== Number(id))) throw new Error('SeerAPI shard does not match its pinned index');
        return ids.map(id => rows[id]);
    });
    return groups.flat();
}

export async function buildPetCatalogSnapshot({ getJson = fetchJson, previous }) {
    const revision = await getJson(sourceRepo);
    const sourceCommit = revision?.sha;
    const sourceUpdatedAt = revision?.commit?.committer?.date;
    if (!commitPattern.test(sourceCommit || '') || !Number.isFinite(Date.parse(sourceUpdatedAt))) throw new Error('Invalid SeerAPI source revision');
    if (previous && (previous.sourceCommit === sourceCommit
        || Date.parse(previous.sourceUpdatedAt) > Date.parse(sourceUpdatedAt))) return previous;
    const base = `${rawRoot}${sourceCommit}/data/v1/sharded_data/`;
    const petBase = `${base}pet/`;
    const typeBase = `${base}element_type_combination/`;
    const [petIndex, typeIndex] = await Promise.all([getJson(`${petBase}id-index.json`), getJson(`${typeBase}id-index.json`)]).then(indexes => indexes.map(readShardIndex));
    if (previous?.petHash === petIndex.hash && previous?.typeHash === typeIndex.hash) return previous;
    const [petRows, typeRows] = await Promise.all([readAllShards(petBase, petIndex, getJson), readAllShards(typeBase, typeIndex, getJson)]);
    const pets = petRows.map(record => ({
        id: record.id,
        name: record.name,
        typeId: record.type?.id ?? null,
        ...(record.advance?.id != null ? { advance: { id: record.advance.id } } : {}),
    })).sort((first, second) => second.id - first.id);
    const types = typeRows.map(record => ({ id: record.id, name: record.name, isDouble: record.is_double }))
        .sort((first, second) => first.id - second.id);
    return validatePetCatalogSnapshot({ schema: 1, sourceCommit, sourceUpdatedAt, petHash: petIndex.hash,
        typeHash: typeIndex.hash, petCount: pets.length, typeCount: types.length, pets, types });
}

async function usable(promise) {
    try { return validatePetCatalogSnapshot(await promise); } catch { return null; }
}

export async function preparePetCatalog({ getJson = fetchJson, path = destination, published = liveUrl, log = console } = {}) {
    const [bundled, live] = await Promise.all([
        usable(readFile(path, 'utf8').then(JSON.parse)),
        published ? usable(getJson(published)) : null,
    ]);
    const previous = live && (!bundled || Date.parse(live.sourceUpdatedAt) >= Date.parse(bundled.sourceUpdatedAt)) ? live : bundled;
    let snapshot;
    try {
        snapshot = await buildPetCatalogSnapshot({ getJson, previous });
    } catch (error) {
        if (!previous) throw error;
        log.warn(`精靈目錄更新失敗，沿用完整版本 ${previous.sourceCommit.slice(0, 7)}：${error.message}`);
        snapshot = previous;
    }
    const temp = new URL(`${path.href}.tmp`);
    // Atomic replace only after the next complete or last known good snapshot was validated.
    await writeFile(temp, JSON.stringify(snapshot) + '\n');
    await rename(temp, path);
    log.info(`精靈目錄：${snapshot.petCount} 隻，來源 ${snapshot.sourceCommit.slice(0, 7)}。`);
    return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await preparePetCatalog({ published: process.argv.includes('--bootstrap') ? null : liveUrl });
}
