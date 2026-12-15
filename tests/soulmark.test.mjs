import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { glossaryForPet } from "../js/lookup/glossary.js";
import { soulmarkBossStatus, soulmarkLines, soulmarkVersions, compareSoulmarkLine } from "../js/lookup/soulmark.js";

test("soulmark BOSS notes take priority over the API flag", () => {
    const status = (desc, flag) => soulmarkBossStatus(soulmarkLines({ desc }), flag);
    assert.equal(status("效果|（boss无效）", true), false);
    assert.equal(status("效果 (BOSS 有效)。", false), true);
    assert.equal(status("（標註部分boss有效，其餘無效）", true), "partial");
    assert.equal(status("甲（boss有效）|乙（boss无效）", false), "partial");
    assert.equal(status("效果", false), false);
    assert.equal(status("效果"), undefined);
});

test("soulmark versions follow links regardless of API order and leave unrelated records alone", () => {
    const rows = [
        { id: 1209, intensified: true, from: { id: 752 } },
        { id: 752, intensified_to: { id: 1209 } },
        { id: 9 }
    ].map(record => ({ record, reference: { id: record.id } }));
    const versions = soulmarkVersions(rows);
    assert.equal(versions[0].label, "強化前");
    assert.equal(versions[0].after.id, 1209);
    assert.equal(versions[0].after.before.id, 752);
    assert.equal(versions[1].label, "魂印");
    assert.equal(versions[1].before, undefined);
});

test("only highlight corresponding values; do not pair changed effects or ambiguous repeats", () => {
    const old = "提高50%，低於對手額外提高25%";
    const line = "提高60%，低於對手額外提高25%";
    assert.deepEqual(compareSoulmarkLine(line, [old]).filter(part => part.other), [{ text: "60%", other: "50%" }]);
    for (const lines of [[old, old], ["降低50%"], [line], []]) {
        assert.deepEqual(compareSoulmarkLine(line, lines), [{ text: line }]);
    }
    assert.deepEqual(soulmarkLines({ analyze_desc: "[進攻效果]:|[sprite name=dot4]{吸取}200點[color=#aaa]體力[/color]；" }),
        ["[進攻效果]:", "吸取200點體力"]);
});

test("the published glossary resolves 黃金萬象 for #4000 and excludes placeholders", async () => {
    const { entries } = JSON.parse(await readFile(new URL("../data/glossary.json", import.meta.url)));
    const convert = s => s.replaceAll("黄金万象", "黃金萬象");
    const { terms, pattern } = glossaryForPet(entries, 4000, convert);
    assert.equal("附加黃金萬象".match(pattern).at(-1), "黃金萬象");
    assert.match([...terms.get("黃金萬象").explanations].join(""), /消耗黃金萬象/);
    assert.ok(!terms.has("待补"));
    assert.ok(!glossaryForPet(entries, 1, convert).terms.has("黃金萬象"));
});

test("prefer pet-specific definitions and longest matching terms", () => {
    const entries = [
        { name: "萬象", desc: "較短", pets: [] },
        { name: "黃金萬象", desc: "一般", pets: [] },
        { name: "黃金萬象", desc: "專屬", pets: [4000] }
    ];
    const { terms, pattern } = glossaryForPet(entries, 4000, text => text);
    assert.deepEqual([...terms.get("黃金萬象").explanations], ["專屬"]);
    assert.deepEqual("黃金萬象".match(pattern), ["黃金萬象"]);
});
