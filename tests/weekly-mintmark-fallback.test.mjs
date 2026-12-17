import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchPinnedMintmarkSnapshot, refreshMintmarkFiles } from '../tools/fetch-mintmarks.mjs';
import { mintmarkListIds, preparePublishedMintmarks } from '../tools/prepare-mintmarks.mjs';
import { readMintmarkFiles, writeMintmarkFiles } from '../tools/mintmark-files.mjs';
import { fixtureRecords, fixtureSeries, bundle, page } from './helpers/mintmark-fixture.mjs';

const commit = 'a'.repeat(40);
const rows = [...fixtureRecords.map(row => ({ is_hidden: false, ...row })),
    { id: 42744, name: 'New', type: { id: 3 }, mintmark_class: { id: 1 }, is_hidden: false }];
const wait = new Date('2026-11-04T11:00:00Z');
const logger = { warn() {} };
const fixtureIndex = list => ({ format: 'sharded-v1', resource_hash: '12345678', shard_count: 1,
    shards: { '0000': { path: 'id/shards/0000.json', count: list.length } },
    by_id: Object.fromEntries(list.map(row => [row.id, '0000'])) });
async function scratch(t) {
    const path = await mkdtemp(join(tmpdir(), 'weekly-mintmark-test-'));
    t.after(() => rm(path, { recursive: true, force: true }));
    return new URL('./', pathToFileURL(join(path, 'placeholder')));
}
function mockSource(requests, { missingRow = false, failedApi = false } = {}) {
    return async url => {
        requests.push(url);
        const u = new URL(url);
        if (u.hostname === 'api.seerapi.com') {
            if (failedApi) throw Error('Service unavailable');
            if (u.pathname.endsWith('mintmark_class')) return page(fixtureSeries);
            return u.searchParams.get('offset') === '0'
                ? page(rows.slice(0, 2), 7, 'https://api.seerapi.com/v1/mintmark?offset=2') : page(rows.slice(2), 6);
        }
        assert.ok(u.pathname.includes('/' + commit + '/'));
        const list = u.pathname.includes('/mintmark_class/') ? fixtureSeries : rows;
        if (u.pathname.endsWith('id-index.json')) return fixtureIndex(list);
        return Object.fromEntries(list.filter(row => !missingRow || row.id !== 42744).map(row => [row.id, row]));
    };
}

test('pinned fallback rebuilds every validated list and preserves the existing generation', async t => {
    const directory = await scratch(t), requests = [];
    const previous = bundle();
    await writeMintmarkFiles(previous, directory);
    const ids = await preparePublishedMintmarks({
        directory, now: wait, log: logger, expectedNewIds: [42744], weeklySourceCommit: commit,
        sync: async () => previous.manifest,
        refresh: opts => refreshMintmarkFiles({ ...opts, fetchJson: mockSource(requests) })
    });
    assert.deepEqual([...ids].sort((a, b) => a - b), [1, 2, 3, 4, 6, 42744]);
    const current = await readMintmarkFiles(directory);
    assert.equal(current.manifest.previous.revision, previous.manifest.revision);
    assert.equal(requests.filter(url => url.includes('raw.githubusercontent.com')).length, 4);
});

test('pinned fallback rejects invalid revisions, missing rows and remains disabled for ordinary API failures', async t => {
    const directory = await scratch(t), requests = [];
    await assert.rejects(fetchPinnedMintmarkSnapshot('main', mockSource(requests)), /Invalid pinned/);
    const previous = bundle();
    await writeMintmarkFiles(previous, directory);
    const ids = await preparePublishedMintmarks({
        directory, now: wait, log: logger, expectedNewIds: [42744], weeklySourceCommit: commit,
        sync: async () => previous.manifest,
        refresh: opts => refreshMintmarkFiles({ ...opts, fetchJson: mockSource(requests, { missingRow: true }) }),
    });
    assert.ok(!ids.has(42744));
    assert.equal((await readMintmarkFiles(directory)).manifest.revision, previous.manifest.revision);
    requests.length = 0;
    await assert.rejects(refreshMintmarkFiles({ directory, fallbackSourceCommit: commit, log: logger,
        fetchJson: mockSource(requests, { failedApi: true }) }), /Service unavailable/);
    await assert.rejects(refreshMintmarkFiles({ directory, log: logger, fetchJson: mockSource(requests) }), /count changed/);
    assert.ok(requests.every(url => url.startsWith('https://api.seerapi.com/')));
});
