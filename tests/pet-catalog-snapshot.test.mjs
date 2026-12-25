import { createReader } from '../tools/sync-request.mjs';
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
test('skill-only revisions advance the catalog cache key without refetching pet shards', async () => {
    const current = await buildPetCatalogSnapshot({ getJson: source() });
    const previous = { ...current, sourceCommit: older, sourceUpdatedAt: oldDate };
    const snapshot = await buildPetCatalogSnapshot({ previous, getJson: async url => {
        assert.ok(!url.includes('/id/shards/'));
        return source()(url);
    } });
    assert.deepEqual(snapshot, current);
    assert.equal(snapshot.pets, previous.pets);
    assert.equal(previous.sourceCommit, older);
});
const sample = { schema: 1, sourceCommit: older, sourceUpdatedAt: oldDate, petHash: '11111111',
    typeHash: '33333333', petCount: 1, typeCount: 1,
    pets: [{ id: 1, name: '精靈', typeId: 2 }], types: [{ id: 2, name: '火', isDouble: false }] };
const types = { 2: { id: 2, name: '火', is_double: false }, hash: '88888888' };
const skins = { 10: { id: 10, name: '現有皮膚', resource_id: 1400010, pet: { id: 1 }, category: { id: 0 } },
    11: { id: 11, name: '新皮膚', resource_id: 1400011, pet: { id: 4974 }, category: { id: 0 } }, hash: '88888888' };
const categories = { 0: { id: 0, name: '普通' }, hash: '77777777' };
const pets = { 1: { id: 1, name: '精靈', type: { id: 2 } }, 4974: { id: 4974, name: '新精靈', type: { id: 2 }, advance: { id: 12 } }, hash: '99999999' };
const shardIndex = (rows, hash) => {
    const ids = Object.keys(rows).filter(key => key !== 'hash');
    return { format: 'sharded-v1', resource_hash: hash, shard_count: 1,
        by_id: Object.fromEntries(ids.map(id => [id, '0000'])),
        shards: { '0000': { path: 'id/shards/0000.json', count: ids.length } } };
};
const source = (records = pets) => async url => {
    if (url.endsWith('/commits?sha=main&per_page=1')) return [{ sha: newer, commit: { committer: { date: newDate } } }];
    assert(url.includes('/' + newer + '/'), 'each data file is fetched by the same immutable Git revision');
    const resource = url.match(/sharded_data\/([^/]+)\//)[1];
    const fixtures = { pet: [pets, '22222222'], element_type_combination: [types, '33333333'],
        pet_skin: [skins, '44444444'], pet_skin_category: [categories, '55555555'] };
    const [rows, hash] = fixtures[resource];
    if (url.endsWith('/id-index.json')) return shardIndex(rows, hash);
    if (url.endsWith('/id/shards/0000.json')) return resource === 'pet' ? records : rows;
    throw new Error('Unexpected request');
};

test('checked-in pet snapshot includes the new ID and exact unique totals', async () => {
    const file = new URL('../data/pet-catalog.json', import.meta.url);
    const published = validatePetCatalogSnapshot(JSON.parse(await readFile(file, 'utf8')));
    assert.equal(published.pets.length, published.petCount);
    assert.equal(new Set(published.pets.map(pet => pet.id)).size, published.petCount);
    assert.ok(published.pets.some(pet => pet.id === 4974));
    assert.equal(new Set(published.skins.map(skin => skin.id)).size, published.skinCount);
    assert.ok(published.skinCategoryIds.includes(0));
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
    assert.equal(snapshot.skinCount, 2);
    assert.deepEqual(snapshot.skinCategoryIds, [0]);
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
        resetSeerPetInfo() {}, getEditionProgressSettings: async () => ({}), fetchSeerJson: failOnLive,
        getPetSearchMethod: () => 'type', fetchSeerElementTypeCombinations: repo.fetchSeerElementTypeCombinations,
        convertToTraditionalChinese: value => value, renderSeerPetTypeOptions() {},
        fetchSeerPetCatalog: repo.fetchSeerPetCatalog, getPetTypeCategory: () => 'all',
        getSelectedPetTypeId: () => null, matchesEditionPetProgress: () => true,
        renderSeerPetSearchResults: pets => previews.push(...pets), getLookupRequestId: () => 1,
        getLookupMode: () => 'pet',
    });
    await controller.startSeerPetTypeFilter(1);
    assert.equal(results.hidden, false);
    assert.equal(previews.length, 27);
    assert.equal(status.textContent, `共 ${snapshot.petCount} 隻精靈 · 已顯示 27 隻`);
});

test('one snapshot provides skins, their categories and linked pets without live API calls', async () => {
    const snapshot = await buildPetCatalogSnapshot({ getJson: source() });
    const repo = createLookupRepository({
        loadPetCatalogSnapshot: async () => snapshot,
        fetchSeerJson: async () => assert.fail('The skin list should not use the live API'),
    });
    const [entries, categoryIds] = await Promise.all([repo.fetchSeerSkinEntries(), repo.fetchSeerSkinCategoryIds()]);
    assert.equal(entries.length, 2);
    assert.deepEqual(categoryIds, [0]);
    assert.equal(entries[0].skin.id, 11);
    assert.equal(entries[0].pet.id, 4974);
    assert.equal(entries[0].pet.name, '新精靈');
    assert.throws(() => validatePetCatalogSnapshot({
        ...snapshot, skins: [{ ...snapshot.skins[0], pet: { id: 9999 } }, snapshot.skins[1]],
    }), /快照/);
});

test('the actual skin browse controller shows the whole list without live API pagination', async t => {
    const [{ createLookupBrowseController }, snapshot] = await Promise.all([
        import('../js/lookup/browse-controller.js'),
        readFile(new URL('../data/pet-catalog.json', import.meta.url), 'utf8').then(JSON.parse),
    ]);
    const failOnLive = async () => assert.fail('Skin browse must not use the live API');
    const repo = createLookupRepository({ loadPetCatalogSnapshot: async () => snapshot, fetchSeerJson: failOnLive });
    const previousObserver = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = class {};
    t.after(() => { globalThis.IntersectionObserver = previousObserver; });
    const status = {};
    const results = { replaceChildren() {} };
    const rendered = [];
    const controller = createLookupBrowseController({
        seerLookupResults: results, seerLookupIdInput: { value: '' },
        seerLookupMessage: status, seerLookupPreview: {}, resetSeerPetInfo() {},
        getEditionProgressSettings: async () => ({}), fetchSeerJson: failOnLive,
        fetchSeerSkinEntries: repo.fetchSeerSkinEntries, matchesSelectedSkinCategory: () => true,
        convertToSimplifiedChinese: value => value, matchesEditionSkinProgress: () => true,
        renderSeerSkinSearchResults: entries => rendered.push(...entries),
        getLookupRequestId: () => 1, getLookupMode: () => 'skin', getSkinSearchMode: () => 'skin',
    });
    await controller.startLatestSeerBrowse(1);
    assert.equal(results.hidden, false);
    assert.equal(rendered.length, snapshot.skinCount);
    assert.equal(status.textContent, `共 ${snapshot.skinCount} 款皮膚`);
});

const quiet = { log() {}, wait: async () => {} };
const pinned = 'https://raw.githubusercontent.com/SeerAPI/api-data/' + newer + '/data/v1/sharded_data/pet/id-index.json';

test('revision requires a single valid commit and cannot roll back a complete snapshot', async () => {
    const previous = await buildPetCatalogSnapshot({ getJson: source() });
    for (const invalid of [[], { sha: newer }, [{ sha: newer }], [{ sha: 'main', commit: { committer: { date: newDate } } }]]) {
        await assert.rejects(buildPetCatalogSnapshot({ getJson: async () => invalid }), /source revision/);
    }
    const getJson = async () => [{ sha: older, commit: { committer: { date: oldDate } } }];
    assert.equal(await buildPetCatalogSnapshot({ previous, getJson }), previous);
});

test('504 and socket reset recover with backoff respecting Retry-After', async () => {
    const delays = [];
    let calls = 0;
    const read = createReader({ ...quiet, wait: async ms => delays.push(ms), request: async () => {
        if (++calls === 1) return new Response(null, { status: 504, headers: { 'Retry-After': '3' } });
        if (calls === 2) throw Object.assign(Error(), { code: 'ECONNRESET' });
        return Response.json([1]);
    } });
    assert.deepEqual(await read(pinned), [1]);
    assert.equal(delays[0], 3000);
    assert.ok(delays[1] >= 2000 && delays[1] < 2500);
});

test('permanent errors and malformed JSON never retry or switch sources', async () => {
    for (const status of [200, 403, 404]) {
        let calls = 0;
        const read = createReader({ ...quiet, request: async () => {
            calls++;
            return new Response('broken', { status });
        } });
        await assert.rejects(read(pinned), { status });
        assert.equal(calls, 1);
    }
});

test('persistent raw 504 uses identical Contents ref and path, or restores the whole verified snapshot', async t => {
    const directory = await mkdtemp(join(tmpdir(), 'seer-retry-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const path = pathToFileURL(join(directory, 'catalog.json'));
    for (const mode of ['success', 'unavailable', 'corrupt']) {
        await writeFile(path, JSON.stringify(sample));
        let raw = 0, backup = 0;
        const getJson = createReader({ ...quiet, request: async (url, options) => {
            if (url === pinned) {
                raw++;
                return new Response(null, { status: 504 });
            }
            if (url.includes('/contents/')) {
                backup++;
                assert.equal(url, 'https://api.github.com/repos/SeerAPI/api-data/contents/data/v1/sharded_data/pet/id-index.json?ref=' + newer);
                assert.equal(options.headers.Accept, 'application/vnd.github.raw+json');
                if (mode === 'unavailable') return new Response(null, { status: 504 });
                if (mode === 'corrupt') return Response.json({});
                return Response.json(await source()(pinned));
            }
            return Response.json(await source()(url));
        } });
        const result = await preparePetCatalog({ getJson, path, published: null, log: { info() {}, warn() {} } });
        assert.equal(raw, 4);
        assert.equal(backup, mode === 'unavailable' ? 4 : 1);
        assert.deepEqual(result, mode === 'success' ? await buildPetCatalogSnapshot({ getJson: source() }) : sample);
        assert.deepEqual(JSON.parse(await readFile(path)), result);
    }
});
