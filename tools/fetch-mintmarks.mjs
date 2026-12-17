import { pathToFileURL } from 'node:url';
import { fetchMintmarkCatalog, fetchMintmarkSeries, isExclusiveMintmark } from '../js/data/mintmark-catalog.js';
import { buildMintmarkFiles, LOCAL_MINTMARKS, readMintmarkFiles, writeMintmarkFiles } from './mintmark-files.mjs';
import { readAllShards, readShardIndex } from './prepare-pet-catalog.mjs';

const pageCountChanged = 'MINTMARK_PAGE_COUNT_CHANGED';

export async function fetchMintmarkSnapshot(fetchJson, fetchedAt = new Date().toISOString()) {
    const expectedCounts = new Map();
    const strictFetch = async url => {
        const data = await fetchJson(url);
        if (!Array.isArray(data.results) || !Number.isSafeInteger(data.count) || data.count < 1
            || !(data.next === null || typeof data.next === 'string')
            || data.results.some(record => !Number.isSafeInteger(record.id) || typeof record.name !== 'string')) {
            throw new Error('Invalid mintmark source page; preserving previous snapshot.');
        }
        const resource = new URL(url).pathname;
        if (expectedCounts.has(resource) && expectedCounts.get(resource) !== data.count) {
            throw Object.assign(new Error('Mintmark count changed during download.'), { code: pageCountChanged });
        }
        expectedCounts.set(resource, data.count);
        return data;
    };
    const [records, series] = await Promise.all([fetchMintmarkCatalog(strictFetch), fetchMintmarkSeries(strictFetch)]);
    if (records.length !== expectedCounts.get('/v1/mintmark') || series.length !== expectedCounts.get('/v1/mintmark_class')) throw new Error('Incomplete mintmark snapshot; preserving previous data.');
    return prepareMintmarkSnapshot(records, series, fetchedAt);
}

export async function fetchPinnedMintmarkSnapshot(commit, fetchJson, fetchedAt = new Date().toISOString()) {
    if (!/^[a-f0-9]{40}$/i.test(commit || '')) throw Error('Invalid pinned mintmark revision');
    const base = 'https://raw.githubusercontent.com/SeerAPI/api-data/' + commit + '/data/v1/sharded_data/';
    const [records, classes] = await Promise.all(['mintmark', 'mintmark_class'].map(async resource => {
        const resourceBase = base + resource + '/';
        const index = readShardIndex(await fetchJson(resourceBase + 'id-index.json'), { maxIds: 12000 });
        return readAllShards(resourceBase, index, fetchJson);
    }));
    const referencesValid = refs => refs == null || (Array.isArray(refs)
        && refs.every(ref => Number.isSafeInteger(ref?.id) && ref.id > 0));
    if (classes.some(row => !Number.isSafeInteger(row.id) || typeof row.name !== 'string')) {
        throw Error('Invalid pinned mintmark series');
    }
    const classesById = new Set(classes.map(row => row.id));
    if (records.some(row => !Number.isSafeInteger(row.id) || typeof row.name !== 'string'
        || typeof row.is_hidden !== 'boolean' || ![0, 1, 3].includes(row.type?.id)
        || (row.mintmark_class != null && !classesById.has(row.mintmark_class.id))
        || !referencesValid(row.pet) || !referencesValid(row.skill))) {
        throw Error('Invalid pinned mintmark detail data');
    }
    return prepareMintmarkSnapshot(records, classes.map(({ id, name }) => ({ id, name })), fetchedAt);
}

function prepareMintmarkSnapshot(records, series, fetchedAt) {
    records.sort((a, b) => a.id - b.id);
    const general = records.filter(record => !isExclusiveMintmark(record));
    const exclusive = records.filter(isExclusiveMintmark);
    if (!general.length || !exclusive.length) throw new Error('Empty mintmark partition; preserving previous data.');
    return {
        general: { version: 1, fetchedAt, series, records: general },
        exclusive: { version: 1, fetchedAt, records: exclusive },
    };
}

export async function refreshMintmarkFiles({ directory = LOCAL_MINTMARKS, verifyBundle, fallbackSourceCommit,
    log = console, fetchJson = async url => {
        const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`SeerAPI HTTP ${response.status}`);
        return response.json();
    } } = {}) {
    let snapshot;
    try {
        snapshot = await fetchMintmarkSnapshot(fetchJson);
    } catch (error) {
        if (!fallbackSourceCommit || error.code !== pageCountChanged) throw error;
        log.warn('Mintmark list counts disagree; verifying the weekly pinned snapshot instead.');
        snapshot = await fetchPinnedMintmarkSnapshot(fallbackSourceCommit, fetchJson);
    }
    const bundle = buildMintmarkFiles(snapshot);
    let previous;
    try { previous = await readMintmarkFiles(directory); }
    catch (error) { if (error.code && error.code !== 'ENOENT') throw error; }
    if (previous) for (const category of Object.keys(bundle.manifest.categories)) {
        if (bundle.manifest.categories[category].full.count < previous.manifest.categories[category].full.count * 0.9) throw new Error('Unexpected mintmark data loss; preserving previous snapshot.');
    }
    if (previous) {
        const old = previous.manifest.revision === bundle.manifest.revision ? previous.manifest.previous : previous.manifest;
        if (old) {
            const { previous: ignored, ...generation } = old;
            bundle.manifest.previous = generation;
            for (const entry of Object.values(generation.categories).flatMap(group => [group.list, group.full])) {
                bundle.files.set(entry.file, previous.files.get(entry.file));
            }
        }
    }
    await verifyBundle?.(bundle);
    await writeMintmarkFiles(bundle, directory);
    console.log(`刻印資料已驗證：${previous?.manifest.revision === bundle.manifest.revision ? '內容未變，沿用檔案' : '已產生新版列表與完整資料'}。`);
    return bundle;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await refreshMintmarkFiles();
