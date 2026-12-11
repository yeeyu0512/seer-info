import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { validatePetCatalogSnapshot } from '../js/data/pet-catalog-snapshot.js';
import { createLookupRepository } from '../js/lookup/repository.js';
import { buildPetCatalogSnapshot, preparePetCatalog } from '../tools/prepare-pet-catalog.mjs';

const older = '1'.repeat(40);
const newer = '2'.repeat(40);
const oldDate = '2026-12-04T04:39:15Z';
const newDate = '2026-12-11T04:06:42Z';
const sample = { schema: 1, sourceCommit: older, sourceUpdatedAt: oldDate, petHash: '11111111',
    typeHash: '33333333', petCount: 1, typeCount: 1,
    pets: [{ id: 1, name: '精靈', typeId: 2 }], types: [{ id: 2, name: '火', isDouble: false }] };
const types = { 2: { id: 2, name: '火', is_double: false }, hash: '88888888' };
const pets = { 1: { id: 1, name: '精靈', type: { id: 2 } }, 4974: { id: 4974, name: '新精靈', type: { id: 2 }, advance: { id: 12 } }, hash: '99999999' };
const shardIndex = (rows, hash) => {
    const ids = Object.keys(rows).filter(key => key !== 'hash');
    return { format: 'sharded-v1', resource_hash: hash, shard_count: 1,
        by_id: Object.fromEntries(ids.map(id => [id, '0000'])),
        shards: { '0000': { path: 'id/shards/0000.json', count: ids.length } } };
};
const source = (records = pets) => async url => {
    if (url.endsWith('/commits/main')) return { sha: newer, commit: { committer: { date: newDate } } };
    assert(url.includes('/' + newer + '/'), 'each data file is fetched by the same immutable Git revision');
    const isPet = url.includes('/pet/');
    if (url.endsWith('/id-index.json')) return isPet ? shardIndex(pets, '22222222') : shardIndex(types, '33333333');
    if (url.endsWith('/id/shards/0000.json')) return isPet ? records : types;
    throw new Error('Unexpected request');
};

test('checked-in pet snapshot includes the new ID and exact unique totals', async () => {
    const file = new URL('../data/pet-catalog.json', import.meta.url);
    const published = validatePetCatalogSnapshot(JSON.parse(await readFile(file, 'utf8')));
    assert.equal(published.pets.length, published.petCount);
    assert.equal(new Set(published.pets.map(pet => pet.id)).size, published.petCount);
    assert.ok(published.pets.some(pet => pet.id === 4974));
});

test('a cold visitor reads the pet catalog and filter types without relying on SeerAPI', async () => {
    let loads = 0;
    const repo = createLookupRepository({
        loadPetCatalogSnapshot: async () => { loads++; return sample; },
        fetchSeerJson: async () => { assert.fail('The upstream API may be completely offline'); },
    });
    const [rows, filters, another] = await Promise.all([
        repo.fetchSeerPetCatalog(), repo.fetchSeerElementTypeCombinations(), repo.fetchSeerPetCatalog(),
    ]);
    assert.equal(loads, 1);
    assert.equal(rows, another);
    assert.deepEqual(rows, sample.pets);
    assert.deepEqual(filters, sample.types);
});

test('snapshot rejects duplicate IDs and mismatched type revisions', () => {
    assert.throws(() => validatePetCatalogSnapshot({ ...sample, petCount: 2, pets: [...sample.pets, ...sample.pets] }), /快照/);
    assert.throws(() => validatePetCatalogSnapshot({ ...sample, pets: [{ ...sample.pets[0], typeId: 999 }] }), /快照/);
});

test('updater combines only a complete pinned data revision', async () => {
    const snapshot = await buildPetCatalogSnapshot({ getJson: source(), previous: sample });
    assert.equal(snapshot.sourceCommit, newer);
    assert.equal(snapshot.petCount, 2);
    assert.deepEqual(snapshot.pets[0], { id: 4974, name: '新精靈', typeId: 2, advance: { id: 12 } });
    await assert.rejects(buildPetCatalogSnapshot({
        getJson: source({ 1: pets[1] }), previous: sample,
    }), /does not match its pinned index/);
});

test('a failed update republishes the newest complete version, not an incomplete shard or older seed', async t => {
    const directory = await mkdtemp(join(tmpdir(), 'seer-catalog-test-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const path = pathToFileURL(join(directory, 'pet-catalog.json'));
    await writeFile(path, JSON.stringify(sample));
    const recent = { ...sample, sourceCommit: '3'.repeat(40), sourceUpdatedAt: '2026-12-10T10:00:00Z' };
    const missingShard = source({ 1: pets[1] });
    const getJson = url => url === 'https://seerinfo.app/data/pet-catalog.json' ? recent : missingShard(url);
    const log = { warn() {}, info() {} };
    assert.deepEqual(await preparePetCatalog({ path, getJson, log }), recent);
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), recent);
});

test('the actual browse controller renders the published catalog when live API calls fail', async t => {
    const [{ createLookupBrowseController }, snapshot] = await Promise.all([
        import('../js/lookup/browse-controller.js'),
        readFile(new URL('../data/pet-catalog.json', import.meta.url), 'utf8').then(JSON.parse),
    ]);
    const failOnLive = async () => { assert.fail('The main catalog should not need live API data'); };
    const repo = createLookupRepository({ loadPetCatalogSnapshot: async () => snapshot, fetchSeerJson: failOnLive });
    t.mock.method(globalThis, 'fetch', failOnLive);
    const previousObserver = globalThis.IntersectionObserver;
    const previousDocument = globalThis.document;
    globalThis.IntersectionObserver = class { unobserve() {} };
    globalThis.document = { createElement: () => ({ addEventListener() {}, remove() {} }) };
    t.after(() => { globalThis.IntersectionObserver = previousObserver; globalThis.document = previousDocument; });
    const status = {};
    const results = { replaceChildren() {}, append() {} };
    const previews = [];
    const controller = createLookupBrowseController({
        seerLookupResults: results, seerLookupMessage: status, seerLookupPreview: {},
        resetSeerPetInfo() {}, getTaiwanProgressSettings: async () => ({}), fetchSeerJson: failOnLive,
        getPetSearchMethod: () => 'type', fetchSeerElementTypeCombinations: repo.fetchSeerElementTypeCombinations,
        convertToTraditionalChinese: value => value, renderSeerPetTypeOptions() {},
        fetchSeerPetCatalog: repo.fetchSeerPetCatalog, getPetTypeCategory: () => 'all',
        getSelectedPetTypeId: () => null, matchesTaiwanPetProgress: () => true,
        renderSeerPetSearchResults: pets => previews.push(...pets), getLookupRequestId: () => 1,
        getLookupMode: () => 'pet',
    });
    await controller.startSeerPetTypeFilter(1);
    assert.equal(results.hidden, false);
    assert.equal(previews.length, 20);
    assert.equal(status.textContent, `共 ${snapshot.petCount} 隻精靈 · 已顯示 20 隻`);
});
