import assert from "node:assert/strict";
import { test } from "node:test";
import { groupMintmarksForExport } from "../js/seer-mintmark-export.js";
import { selectMintmarks } from "../js/seer-mintmarks.js";
import { MintmarkImageQueue, mintmarkSourceUrl } from "../js/seer-mintmark-images.js";

test("export groups by series ID, preserves chosen ordering within groups and does not mutate records", () => {
    const records = [
        { id: 5, mintmark_class: { id: 62 } },
        { id: 4, mintmark_class: null },
        { id: 3, mintmark_class: { id: 61 } },
        { id: 2, mintmark_class: { id: 62 } },
        { id: 1, mintmark_class: { id: 61 } },
    ];
    const groups = groupMintmarksForExport(records, new Map([[61, "英雄之證系列"]]));
    assert.deepEqual(groups.map(group => [group.id, group.name, group.records.map(item => item.id)]), [
        [62, "系列 #62", [5, 2]], [61, "英雄之證系列", [3, 1]], [null, "未分類", [4]],
    ]);
    assert.deepEqual(records.map(item => item.id), [5, 4, 3, 2, 1]);
});

test("newest series comes first even when stat sorting puts its older member first; unclassified stays last", () => {
    const records = [
        { id: 42000, mintmark_class: { id: 97 } },
        { id: 41000, mintmark_class: { id: 61 } },
        { id: 42729, mintmark_class: { id: 61 } },
        { id: 50000, mintmark_class: null },
    ];
    const groups = groupMintmarksForExport(records);
    assert.deepEqual(groups.map(group => group.id), [61, 97, null]);
    assert.deepEqual(groups[0].records.map(record => record.id), [41000, 42729]);
});

test("export includes all filtered results across page boundaries and excludes hidden, exclusive and unreleased entries", () => {
    const records = Array.from({ length: 60 }, (_, index) => ({ id: index + 1, name: `刻印${index}`, type: { id: 3 }, mintmark_class: { id: 61 }, max_attr_value: { atk: 5, hp: 10 } }));
    records[0].is_hidden = true;
    records[1].pet = [{ id: 5000 }];
    const groups = groupMintmarksForExport(selectMintmarks(records, { maxId: 50, corners: "2", series: "61" }));
    assert.equal(groups[0].records.length, 48);
    assert.equal(groups[0].records[0].id, 50);
    assert.equal(groups[0].records.at(-1).id, 3);
    assert.deepEqual(groupMintmarksForExport([]), []);
});

test("only positive integer IDs form official source URLs", () => {
    assert.equal(mintmarkSourceUrl(42415), "https://seer.61.com/resource/countermark/icon/42415.swf");
    for (const value of [0, -1, 1.5, "../x", "https://example.com", Infinity]) assert.throws(() => mintmarkSourceUrl(value));
});
test("concurrent duplicate IDs share one conversion and cached results", async () => {
    const calls = [];
    const queue = new MintmarkImageQueue(async id => { calls.push(id); return `png:${id}`; }, { delay: 0 });
    const [a, b, c] = await Promise.all([queue.get(1), queue.get(1), queue.get(2)]);
    assert.deepEqual([a, b, c], ["png:1", "png:1", "png:2"]);
    assert.deepEqual(calls, [1, 2]);
    await queue.get(1);
    assert.equal(calls.length, 2);
});
test("conversion is serial, skips invisible requests, and permits visible duplicate consumers", async () => {
    let concurrent = 0, peak = 0;
    const calls = [];
    const queue = new MintmarkImageQueue(async id => {
        peak = Math.max(peak, ++concurrent); calls.push(id);
        await new Promise(resolve => setTimeout(resolve, 5));
        concurrent--; return `png:${id}`;
    }, { delay: 0 });
    await Promise.all([queue.get(1), queue.get(2), queue.get(3, () => false)]);
    assert.equal(peak, 1);
    assert.deepEqual(calls, [1, 2]);
    assert.equal(queue.cache.has(3), false);
    await Promise.all([queue.get(3, () => false), queue.get(3, () => true)]);
    assert.deepEqual(calls, [1, 2, 3]);
});
test("failures are remembered for this page and memory cache stays bounded", async () => {
    let calls = 0;
    const queue = new MintmarkImageQueue(async id => { calls++; if (id === 1) throw Error("404"); return `png:${id}`; }, { delay: 0, limit: 2 });
    assert.equal(await queue.get(1), null);
    assert.equal(await queue.get(1), null);
    assert.equal(calls, 1);
    await queue.get(2); await queue.get(3);
    assert.equal(queue.cache.size, 2);
});
