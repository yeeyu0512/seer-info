import { officialNewsTitle } from '../js/data/official-news-title.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readOfficialNews, prepareOfficialNews, validateOfficialNews } from '../tools/fetch-official-news.mjs';

const source = 'https://www.61.com.tw/seer_df/news/more';
const log = { warn() {}, info() {} };
const bundle = JSON.parse(await readFile(new URL('../data/official-news.json', import.meta.url)));
const snapshot = (day, id, fetchedAt = '2026-12-17T00:00:00Z') => ({
    source, fetchedAt, items: [{ title: '12月' + day + '日活動更新公告', date: '12/' + day,
        publishedAt: '2026-12-' + day + 'T17:00:00+08:00', url: 'https://www.61.com.tw/seer_df/news/page/' + id }]
});
const targetFor = async input => {
    const directory = await mkdtemp(resolve(tmpdir(), 'seer-official-news-test-'));
    const target = pathToFileURL(resolve(directory, 'official-news.json'));
    if (input !== undefined) await writeFile(target, input);
    return target;
};
const okJson = value => ({ ok: true, json: async () => value });
const okHtml = body => ({ ok: true, text: async () => body });
const bad = { ok: false, status: 503 };
const fromDisk = async target => JSON.parse(await readFile(target, 'utf8'));

test('bundled news satisfies the same validation as the published fallback', () => {
    assert(bundle.items.length > 0);
    assert.equal(validateOfficialNews(bundle).items.length, bundle.items.length);
    const attacker = snapshot('11', 'valid');
    attacker.items[0].url = 'https://example.com/seer_df/news/page/x';
    assert.throws(() => validateOfficialNews(attacker), /Invalid announcement URL/);
});

test('parsing fails mid-pagination: archive reuses the validated published snapshot unchanged', async () => {
    const saved = snapshot('16', 'latest');
    const target = await targetFor(JSON.stringify(snapshot('12', 'bundled')));
    const parsed = '<a href="/seer_df/news/page/partial"><h1>12月17日活動更新公告</h1><h4>2026-12-17 17:00:00</h4></a>';
    const result = await prepareOfficialNews({ target, log, fetcher: async url => {
        if (url.startsWith('https://seerinfo.app/')) return okJson(saved);
        if (url === source) return okHtml(parsed + '<a href="/seer_df/news/more?page=2">下一頁</a>');
        return okHtml('<html>Unexpected layout</html>');
    } });
    assert.deepEqual(result, saved);
    assert.deepEqual(await fromDisk(target), saved);
});

test('source and published fetch failure keep the validated bundled file byte-for-byte', async () => {
    const old = JSON.stringify(snapshot('12', 'bundled'));
    const target = await targetFor(old);
    await prepareOfficialNews({ target, log, fetcher: async () => bad });
    assert.equal(await readFile(target, 'utf8'), old);
});

test('no validated fallback rejects without changing an existing invalid file', async () => {
    const target = await targetFor('previous malformed data');
    await assert.rejects(prepareOfficialNews({ target, log, fetcher: async () => bad }), /No validated official news fallback/);
    assert.equal(await readFile(target, 'utf8'), 'previous malformed data');
});

test('valid source refresh retains newer items available only in last published news', async () => {
    const saved = snapshot('16', 'latest');
    const target = await targetFor(JSON.stringify(snapshot('12', 'bundled')));
    const html = '<a href="/seer_df/news/page/official"><h1>12月15日維護與活動更新公告</h1><h4>2026-12-15 17:00:00</h4></a>';
    const result = await prepareOfficialNews({ target, log, fetcher: async url => url === source ? okHtml(html) : okJson(saved) });
    assert.deepEqual(result.items.map(item => item.date), ['12/16', '12/15', '12/12']);
    assert.deepEqual(await fromDisk(target), result);
});

test('maintenance variants retain original titles and event dates with short homepage labels', async () => {
    const titles = ['12月16日例行維護調整與活動更新公告', '12月14日臨時維護暨本週更新時程調整公告',
        '周年珍藏館調整公告', '12月14日防詐騙提醒', '12月14日商城調整公告'];
    const html = titles.map((title, i) =>
        `<a href="/seer_df/news/page/${i}"><h1>${title}</h1><h4>發佈時間：2026-12-${15-i} 15:44:24</h4></a>`).join('');
    const { items } = await readOfficialNews({ fetcher: async () => okHtml(html) });
    assert.deepEqual(items.map(item => item.title), titles.slice(0, 2));
    assert.equal(items[0].date, '12/15');
    assert.deepEqual(items.map(item => officialNewsTitle(item.title)),
        ['12月16日維護調整與活動更新', '12月14日臨時維護與時程調整']);
    assert.equal(officialNewsTitle('12月9日 活動更新公告'), '12月9日活動更新');
    assert.equal(officialNewsTitle('12月9日維護與活動更新公告'), '12月9日維護與活動更新');
});
