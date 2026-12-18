import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chinesePoolNumber, competitivePoolTitle, normalizeSeasonName, requirePoolNumber } from '../js/competitive/seasons.js';

const queries = [];
let nextResult = [];
const client = { rpc: async (name, args) => { queries.push([['rpc', name, args]]); return { data: 'saved-pool', error: null }; }, from(table) {
    const calls = [['from', table]];
    queries.push(calls);
    const query = {};
    for (const method of ['select', 'eq', 'lte', 'gt', 'order', 'limit', 'insert', 'update', 'delete', 'in']) {
        query[method] = (...args) => { calls.push([method, ...args]); return query; };
    }
    query.maybeSingle = async () => ({ data: Array.isArray(nextResult) ? null : nextResult, error: null });
    query.single = async () => ({ data: { id: 'new' }, error: null });
    query.then = (resolve, reject) => Promise.resolve({ data: nextResult, error: null }).then(resolve, reject);
    return query;
} };
globalThis.window = { supabase: { createClient: () => client } };
const api = await import('../js/competitive-pool.js');
delete globalThis.window;

test('bulk removal targets only confirmed pets within one period and group', async () => {
    const before = queries.length;
    await assert.rejects(api.clearCompetitivePoolGroup(null, 'banned', [1]));
    await assert.rejects(api.clearCompetitivePoolGroup('period', 'all', [1]));
    await assert.rejects(api.clearCompetitivePoolGroup('period', 'restricted', []));
    assert.equal(queries.length, before);
    nextResult = [{ id: 'one' }, { id: 'two' }];
    for (const type of ['banned', 'restricted', 'semi_restricted']) {
        assert.equal(await api.clearCompetitivePoolGroup('period', type, [1, 2]), 2);
        assert.deepEqual(queries.at(-1), [
            ['from', 'competitive_pool_characters'], ['delete'],
            ['eq', 'competitive_pool_id', 'period'], ['eq', 'pool_type', type],
            ['in', 'seer_pet_id', [1, 2]], ['select', 'id']
        ]);
    }
    nextResult = [];
});

test('public and admin queries always filter explicitly by server', async () => {
    for (const server of ['tw', 'cn']) {
        await api.getCurrentCompetitivePool(server);
        assert(queries.at(-1).some(call => call[0] === 'eq' && call[1] === 'server' && call[2] === server));
        await api.getAdminCompetitivePools(server);
        assert(queries.at(-1).some(call => call[0] === 'eq' && call[1] === 'server' && call[2] === server));
    }
    const before = queries.length;
    await assert.rejects(api.getCurrentCompetitivePool());
    await assert.rejects(api.getAdminCompetitivePools('bad'));
    assert.equal(queries.length, before);
});

test('period writes atomically resolve the manually entered season through the admin RPC', async () => {
    assert.equal(await api.createCompetitivePool('帝皇', 1, 'start', 'end', 'cn'), 'saved-pool');
    assert.deepEqual(queries.at(-1)[0], ['rpc', 'save_competitive_pool_period', {
        p_pool_id: null, p_server: 'cn', p_season_name: '帝皇賽季', p_pool_number: 1, p_start_at: 'start', p_end_at: 'end'
    }]);
    await api.updateCompetitivePool('existing', '帝皇賽季', 2, 'start', 'end', 'cn');
    assert.equal(queries.at(-1)[0][2].p_pool_id, 'existing');
    assert.equal(queries.at(-1)[0][2].p_pool_number, 2);
    const before = queries.length;
    await assert.rejects(api.createCompetitivePool('帝皇', 0, 'start', 'end', 'tw'));
    await assert.rejects(api.createCompetitivePool('', 1, 'start', 'end', 'tw'));
    await assert.rejects(api.createCompetitivePool('帝皇', 1, 'start', 'end'));
    assert.equal(queries.length, before);
});

test('pool titles derive from season and ordinal, ignoring legacy title strings', async () => {
    const record = { id: 'period', name: 'old title', season_id: 'season', season: { id: 'season', name: '帝皇賽季' }, pool_number: 2 };
    nextResult = record;
    assert.equal((await api.getCurrentCompetitivePool('tw')).name, '帝皇賽季 第二池');
    nextResult = [record];
    assert.equal((await api.getAdminCompetitivePools('tw'))[0].name, '帝皇賽季 第二池');
    nextResult = [];
});

test('season names accept direct input and pool labels use traditional Chinese ordinals', () => {
    assert.equal(normalizeSeasonName(' 帝皇 '), '帝皇賽季');
    assert.equal(normalizeSeasonName('帝皇賽季'), '帝皇賽季');
    assert.equal(competitivePoolTitle('帝皇', 1), '帝皇賽季 第一池');
    for (const [number, label] of [[2, '二'], [10, '十'], [11, '十一'], [20, '二十'], [101, '一百零一'], [110, '一百一十'], [1001, '一千零一'], [1010, '一千零一十'], [9999, '九千九百九十九']]) {
        assert.equal(chinesePoolNumber(number), label);
    }
    assert.equal(requirePoolNumber('2'), 2);
    for (const value of ['', 0, -1, 1.5, '第一池', 10000, NaN]) assert.throws(() => requirePoolNumber(value));
});
