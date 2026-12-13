import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { partitionChangelog } from '../js/data/changelog.js';
import { renderIndex, files } from '../tools/build-html.mjs';

test('public changelog uses one entry per date and titles of at most 18 characters', async () => {
    const { entries } = JSON.parse(await readFile(new URL('../data/changelog.json', import.meta.url), 'utf8'));
    assert.equal(new Set(entries.map(entry => entry.date)).size, entries.length, 'Merge same-day changes into one entry');
    for (const entry of entries) {
        assert.equal(typeof entry.title, 'string');
        const count = [...entry.title].length;
        assert.ok(count > 0 && count <= 18, `${entry.date}: title has ${count} characters: ${entry.title}`);
    }
});

test('changelog has a standalone route with shared page shell and an accessible homepage link', () => {
    assert.equal(files.get('changelog.html'), 'changelog');
    const home = renderIndex();
    const page = renderIndex('changelog');
    assert.match(home, /<a href="\.\/changelog\.html" id="open-changelog-link"/);
    assert.doesNotMatch(home, /id="changelog-dialog"/);
    assert.match(home, /id="bot-guide"/);
    assert.match(page, /data-page="changelog"/);
    assert.match(page, /rel="canonical" href="https:\/\/seerinfo\.app\/changelog\.html"/);
    assert.match(page, /id="changelog-timeline"/);
    assert.doesNotMatch(page, /class="changelog-back"/);
    const topbar = html => html.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0];
    assert.ok(topbar(page));
    assert.equal(topbar(page), topbar(renderIndex('types')));
    assert.equal(topbar(page), topbar(home));
    assert.match(topbar(page), /<details id="admin-tools" class="admin-nav">/);
    assert.match(topbar(page), /id="staff-login-trigger"/);
    assert.match(page, /\/23-changelog\.css/);
    assert.doesNotMatch(home, /\/23-changelog\.css/);
});

test('archive keeps every calendar month together without duplicate records', () => {
    const dates = ['2027-02-05', '2027-02-04', '2027-02-03', '2027-02-02', '2027-02-01',
        '2027-01-04', '2027-01-03', '2027-01-02', '2027-01-01', '2026-12-03', '2026-12-02', '2026-11-01'];
    const entries = dates.map(date => ({ date }));
    const { latestMonth, recent, years } = partitionChangelog(entries);
    assert.equal(latestMonth, "2027-02");
    assert.deepEqual(recent.map(entry => entry.date), dates.slice(0, 5));
    assert.deepEqual([...years.get("2027").keys()], ["2027-01"]);
    assert.deepEqual([...years.keys()], ['2027', '2026']);
    assert.deepEqual([...years.get('2026').keys()], ['2026-12', '2026-11']);
    assert.deepEqual([...years.values()].flatMap(months => [...months.values()].flat()).map(entry => entry.date), dates.slice(5));
    assert.equal(partitionChangelog(entries.slice(0, 3)).years.size, 0);
});
