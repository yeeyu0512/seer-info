import { skillLearningLabel } from "../js/shared/skill-learning.js";
import { createSkillSnapshot } from "../js/data/skill-snapshot.js";
import { loadSkill } from "../js/lookup/skill-cache.js";
import test from "node:test";
import assert from "node:assert/strict";
import { buildSkillCatalog, packRows } from "../tools/prepare-effect-lookup.mjs";
import { decodeSkill, matchSkill, groupPets } from "../js/app/effect-lookup.js";

test("same-name skills remain distinct even without effects or known owners", () => {
    const ref = { effect: { id: 695 }, info: "封屬" };
    const { catalog, details } = buildSkillCatalog([{ id: 3506, skill: [
        { skill: { id: 1 }, learning_level: 77, is_fifth: true },
        { skill: { id: 2 }, skill_activation_item: { id: 3 }, is_advanced: true }
    ] }], [{ id: 1, name: "地震" }, { id: 2, skill_effect: [ref, ref], friend_skill_effect: [ref] },
        { id: 3, name: "地震", skill_effect: [ref] }], [{ id: 695 }]);
    const [c,b,a] = catalog.map(decodeSkill);
    assert.deepEqual(a.effects, []);
    assert.equal(a.owners[0].fifth, true);
    assert.deepEqual(b.effects, [695]);
    assert.equal(details[1][4].length, 3);
    assert.equal(details[1][4][2][2], true);
    assert.equal(b.owners[0].item, 3);
    assert.equal(b.owners[0].advanced, true);
    assert.deepEqual(c.owners, []);
    assert.equal(groupPets([a,b,c])[0][1].size, 2);
});

test("BOSS and learning filters require the matched effect and owner", () => {
    const skill = decodeSkill([1, "技能", 2, 7, 100, -1, true, [5,6], [[21,1,1,0],[22,1,2,0]]]);
    const effects = new Map([[5,{ pve: false }],[6,{ pve: true }]]);
    const filters = { type: "7", category: "2", powerMin: "100", priorityMax: "0", hit: true, boss: true, method: "fifth" };
    const match = (id, pet, extra) => matchSkill(skill, {...filters,...extra}, new Set([id]), new Set([pet]), effects);
    assert.equal(match(5,21), null);
    assert.equal(match(6,22), null);
    assert.equal(match(6,21,{ priorityMin: "0" }), null);
    assert.equal(match(6,21,{ powerMax: "99" }), null);
    assert.equal(match(6,21).owners.length, 1);
});

test("shards respect UTF-8 byte limits and preserve order", () => {
    const rows = Array.from({ length: 45 }, (_, id) => [id, "驚濤海皇".repeat(4)]);
    const files = packRows(rows, 400);
    assert.ok(files.length > 1);
    assert.ok(files.every(file => Buffer.byteLength(file) <= 400));
    assert.deepEqual(files.flatMap(file => JSON.parse(file)), rows);
    assert.throws(() => packRows(rows, 30), /Oversized record/);
});

test("pet detail and catalog share detail requests without downloading the full index", async () => {
    const calls = [];
    const snapshot = createSkillSnapshot(async path => {
        calls.push(path);
        if (path === "index.json") return { sourceCommit: "abc", details: [{skills: [12,10], id: 4}] };
        return [[12, 5, 95, "附註", [[5, "降低", false], [6, "友方", true]], "測試", 1, 7, 100, 2, true],
            [10, 10, 100, "", [], "地震", 1, 7, 100, 0, false]];
    });
    const fallback = async () => ({ name: "API" });
    const [a,b] = await Promise.all([loadSkill("12", fallback, snapshot), snapshot.detail(10)]);
    assert.equal(a.must_hit, true);
    assert.equal(a.skill_effect.length, 1);
    assert.equal(a.skill_effect[0].effect.id, 5);
    assert.equal(b.name, "地震");
    assert.equal((await loadSkill("11", fallback, snapshot)).name, "API");
    assert.deepEqual(calls, ["index.json", "4.json?v=abc"]);
    const unavailable = createSkillSnapshot(async () => { throw Error("offline"); });
    assert.equal((await loadSkill("12", fallback, unavailable)).name, "API");
});

test("non-level learning methods override source levels", () => {
    assert.equal(skillLearningLabel({ fifth: true, level: 76 }), "");
    assert.equal(skillLearningLabel({ fifth: true, advanced: true, level: 77 }), "神諭覺醒");
    assert.equal(skillLearningLabel({ fifth: true, item: 123, level: 76 }), "道具習得");
    assert.equal(skillLearningLabel({ advanced: true, level: 77 }), "神諭覺醒");
    assert.equal(skillLearningLabel({ special: true, level: 72 }), "特殊習得");
    assert.equal(skillLearningLabel({ special: true, item: 123, level: 72 }), "道具習得");
    assert.equal(skillLearningLabel({ level: 25 }), "25 級習得");
});
