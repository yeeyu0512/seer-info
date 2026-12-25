import { note, reused } from './sync-summary.mjs';
import { readJson } from './sync-request.mjs';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { mapWithConcurrency } from '../js/shared/concurrency.js';
import { validatePetCatalogSnapshot } from '../js/data/pet-catalog-snapshot.js';

const sourceRepo = 'https://api.github.com/repos/SeerAPI/api-data/commits?sha=main&per_page=1';
const rawRoot = 'https://raw.githubusercontent.com/SeerAPI/api-data/';
const liveUrl = 'https://seerinfo.app/data/pet-catalog.json';
const destination = new URL('../data/pet-catalog.json', import.meta.url);
const hashPattern = /^[a-f0-9]{7,64}$/i;
const commitPattern = /^[a-f0-9]{40}$/i;

async function fetchJson(url) {
    return readJson(url);
}

export function readShardIndex(index, { allowZero = false, maxIds = 20000 } = {}) {
    if (index?.format !== 'sharded-v1' || !hashPattern.test(index.resource_hash || '')
        || !index.by_id || !index.shards) throw new Error('Invalid SeerAPI shard index');
    const shards = Object.entries(index.shards);
    const ids = Object.entries(index.by_id);
    if (!shards.length || shards.length > 100 || index.shard_count !== shards.length
        || !ids.length || ids.length > maxIds) throw new Error('Invalid SeerAPI shard counts');
    const expectedIds = new Map();
    for (const [key, item] of shards) {
        if (!/^\d{4}$/.test(key) || item?.path !== `id/shards/${key}.json`
            || !Number.isSafeInteger(item.count) || item.count < 1) throw new Error('Invalid SeerAPI shard path');
        expectedIds.set(key, []);
    }
    for (const [id, shard] of ids) {
        if (((!allowZero || id !== "0") && !/^[1-9]\d*$/.test(id)) || !Number.isSafeInteger(Number(id)) || !expectedIds.has(shard)) throw new Error('Invalid SeerAPI shard membership');
        expectedIds.get(shard).push(id);
    }
    if (shards.some(([key, item]) => expectedIds.get(key).length !== item.count)) throw new Error('SeerAPI index is incomplete');
    return { hash: index.resource_hash, expectedIds };
}

export async function readAllShards(base, index, getJson) {
    const groups = await mapWithConcurrency([...index.expectedIds], 4, async ([shard, ids]) => {
        const rows = await getJson(`${base}id/shards/${shard}.json`);
        if (!rows || Array.isArray(rows) || Object.keys(rows).filter(key => key !== 'hash').length !== ids.length
            || ids.some(id => !Object.hasOwn(rows, id) || Number(rows[id]?.id) !== Number(id))) throw new Error('SeerAPI shard does not match its pinned index');
        return ids.map(id => rows[id]);
    });
    return groups.flat();
}

export async function buildPetCatalogSnapshot({ getJson = fetchJson, previous, onRevision = () => {} }) {
    const revisions = await getJson(sourceRepo);
    const revision = Array.isArray(revisions) && revisions.length === 1 ? revisions[0] : null;
    const sourceCommit = revision?.sha;
    const sourceUpdatedAt = revision?.commit?.committer?.date;
    if (!commitPattern.test(sourceCommit || '') || !Number.isFinite(Date.parse(sourceUpdatedAt))) throw new Error('Invalid SeerAPI source revision');
    onRevision(sourceCommit, sourceUpdatedAt);
    if (previous?.schema === 2 && (previous.sourceCommit === sourceCommit
        || Date.parse(previous.sourceUpdatedAt) > Date.parse(sourceUpdatedAt))) return previous;
    const base = `${rawRoot}${sourceCommit}/data/v1/sharded_data/`;
    const resources = ['pet', 'element_type_combination', 'pet_skin', 'pet_skin_category'];
    const bases = resources.map(resource => `${base}${resource}/`);
    const indexes = await Promise.all(bases.map(async (resourceBase, i) => readShardIndex(
        await getJson(`${resourceBase}id-index.json`), { allowZero: resources[i] === 'pet_skin_category' },
    )));
    const [petHash, typeHash, skinHash, skinCategoryHash] = indexes.map(index => index.hash);
    if (previous?.schema === 2 && previous.petHash === petHash && previous.typeHash === typeHash
        && previous.skinHash === skinHash && previous.skinCategoryHash === skinCategoryHash) {
        // The skill catalog follows this revision even when only skill data changed.
        return { ...previous, sourceCommit, sourceUpdatedAt };
    }
    const [petRows, typeRows, skinRows, categoryRows] = await Promise.all(bases.map((resourceBase, i) =>
        readAllShards(resourceBase, indexes[i], getJson)));
    const pets = petRows.map(record => ({
        id: record.id,
        name: record.name,
        typeId: record.type?.id ?? null,
        ...(record.advance?.id != null ? { advance: { id: record.advance.id } } : {}),
    })).sort((first, second) => second.id - first.id);
    const types = typeRows.map(record => ({ id: record.id, name: record.name, isDouble: record.is_double }))
        .sort((first, second) => first.id - second.id);
    const skins = skinRows.map(record => ({ id: record.id, name: record.name,
        resource_id: record.resource_id ?? null, pet: { id: record.pet?.id },
        category: record.category == null ? null : { id: record.category.id },
    })).sort((first, second) => second.id - first.id);
    const skinCategoryIds = categoryRows.map(record => record.id).sort((first, second) => first - second);
    return validatePetCatalogSnapshot({ schema: 2, sourceCommit, sourceUpdatedAt, petHash, typeHash, skinHash,
        skinCategoryHash, petCount: pets.length, typeCount: types.length, skinCount: skins.length,
        skinCategoryCount: skinCategoryIds.length, pets, types, skins, skinCategoryIds });
}

async function usable(promise) {
    try { return validatePetCatalogSnapshot(await promise); } catch { return null; }
}

export async function preparePetCatalog({ getJson = fetchJson, path = destination, output = path, published = liveUrl, log = console } = {}) {
    const [bundled, live] = await Promise.all([
        usable(readFile(path, 'utf8').then(JSON.parse)),
        published ? usable(getJson(published)) : null,
    ]);
    const previous = live && (!bundled || (live.schema >= bundled.schema
        && Date.parse(live.sourceUpdatedAt) >= Date.parse(bundled.sourceUpdatedAt))) ? live : bundled;
    let snapshot, upstream;
    try {
        snapshot = await buildPetCatalogSnapshot({ getJson, previous, onRevision(sha, date) {
            upstream = sha;
            note('上游最新版本 ' + sha + ' (' + date + ')');
            if (previous?.schema === 2 && previous.sourceCommit !== sha && Date.parse(previous.sourceUpdatedAt) > Date.parse(date)) {
                reused('上游版本較舊，已阻止版本倒退');
            }
        } });
    } catch (error) {
        if (!upstream) note('上游最新版本無法確認');
        if (!previous) throw error;
        reused('精靈目錄更新失敗 ' + error.message);
        log.warn(`精靈目錄更新失敗，沿用完整版本 ${previous.sourceCommit.slice(0, 7)}：${error.message}`);
        snapshot = previous;
    }
    const temp = new URL(`${output.href}.tmp`);
    // Atomic replace only after the next complete or last known good snapshot was validated.
    await writeFile(temp, JSON.stringify(snapshot) + '\n');
    await rename(temp, output);
    note('實際採用版本 ' + snapshot.sourceCommit + '，來源更新時間 ' + snapshot.sourceUpdatedAt);
    note('精靈 ' + snapshot.petCount + '，皮膚 ' + (snapshot.skinCount ?? 0));
    log.info(`精靈目錄：${snapshot.petCount} 隻、${snapshot.skinCount ?? 0} 款皮膚，來源 ${snapshot.sourceCommit.slice(0, 7)}。`);
    return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await preparePetCatalog({ published: process.argv.includes('--bootstrap') ? null : liveUrl });
}
