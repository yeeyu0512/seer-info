import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPetInfoSections } from "../js/lookup/pet-info-loader.js";
import { createPetInfoView } from "../js/lookup/pet-info-view.js";
import { createLookupRepository } from "../js/lookup/repository.js";
import { advanceForPet } from "../tools/prepare-effect-lookup.mjs";

function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
const drain = () => new Promise(resolve => setImmediate(resolve));
const base = { id: 4004, name: "聖光格勞瑞", type: { id: 80 }, base_stats: { hp: 181 },
    advance: { id: 26 }, soulmark: [{ id: 2121 }],
    skill: [{ skill: { id: 1 }, skill_activation_item: { id: 9 } }, { skill: { id: 2 }, is_advanced: true }] };
function scenario() {
    const gates = Object.fromEntries(["base", "form", "type", "pet_advance", "soulmark", "skill", "skill_activation_item"]
        .map(name => [name, deferred()]));
    const started = [];
    const drawn = [];
    const errors = [];
    let current = true;
    const fromGate = name => { started.push(name); return gates[name].promise; };
    const start = () => loadPetInfoSections({
        petId: String(base.id), isCurrent: () => current,
        fetchDetails: () => fromGate("base"), fetchForm: () => fromGate("form"),
        fetchType: () => fromGate("type"), fetchRelated: (_, resource) => fromGate(resource),
        onBase: () => drawn.push("base"), onForm: () => drawn.push("form"),
        onType: () => drawn.push("type"), onAdvance: () => drawn.push("advance"),
        onSoulmarks: () => drawn.push("soulmarks"), onSkills: () => drawn.push("skills"),
        onItems: () => drawn.push("items"), onError: section => errors.push(section),
    });
    return { gates, started, drawn, errors, start, close: () => { current = false; } };
}

test("base stats and soulmarks need not wait for skills, form, or advance", async () => {
    const s = scenario();
    const done = s.start();
    s.gates.base.resolve(base);
    await drain();
    assert.deepEqual(s.drawn, ["base"]);
    assert(s.started.indexOf("pet_advance") < s.started.indexOf("skill"), "advance begins while skills still wait");
    s.gates.soulmark.resolve([]);
    await drain();
    assert.deepEqual(s.drawn, ["base", "soulmarks"]);
    s.gates.skill.resolve([]);
    await drain();
    assert.deepEqual(s.drawn, ["base", "soulmarks", "skills"], "optional item lookup must not gate skills");
    for (const key of ["type", "form", "pet_advance", "skill_activation_item"]) s.gates[key].resolve([]);
    await done;
    assert.deepEqual(s.errors, []);
});

test("partial errors stay in their sections and do not prevent other sections from loading", async () => {
    const s = scenario();
    const done = s.start();
    s.gates.base.resolve(base);
    await drain();
    s.gates.skill.reject(new Error("timeout"));
    s.gates.pet_advance.reject(new Error("offline"));
    s.gates.soulmark.resolve([]);
    s.gates.skill_activation_item.resolve([]);
    s.gates.type.resolve({});
    s.gates.form.resolve(null);
    await done;
    assert.deepEqual(s.errors.sort(), ["advance", "skills"]);
    assert(s.drawn.includes("base") && s.drawn.includes("soulmarks"));
});

test("closing or switching prevents old detail sections and errors from rendering", async () => {
    const s = scenario();
    const done = s.start();
    s.gates.base.resolve(base);
    await drain();
    s.close();
    s.gates.skill.reject(new Error("old failure"));
    for (const key of ["type", "form", "pet_advance", "soulmark", "skill_activation_item"]) s.gates[key].resolve([]);
    await done;
    assert.deepEqual(s.drawn, ["base"]);
    assert.deepEqual(s.errors, []);
});

test("a slow base failure does not start any related API requests", async () => {
    const s = scenario();
    const done = s.start();
    s.gates.base.reject(new Error("base request failed"));
    await done;
    s.gates.form.resolve(null);
    assert.deepEqual(s.started, ["base", "form"]);
    assert.deepEqual(s.errors, ["base"]);
});

test("related API sections share at most eight active requests", async () => {
    let pending = 0, peak = 0, requests = 0;
    const repo = createLookupRepository({ fetchSeerJson: async (url, { signal }) => {
        assert(signal instanceof AbortSignal);
        requests++;
        peak = Math.max(peak, ++pending);
        await drain();
        pending--;
        return { id: Number(url.split("/").at(-1)) };
    } });
    const group = Array.from({ length: 6 }, (_, i) => ({ id: i + 1 }));
    const result = await Promise.all(["skill", "soulmark", "pet_advance", "skill_activation_item"]
        .map(kind => repo.fetchSeerPetRelatedRecords(group, kind)));
    assert.equal(result.flat().length, 24);
    assert.equal(requests, 24);
    assert.equal(peak, 8);
    peak = 0;
    await repo.fetchSeerPetRelatedRecords(Array.from({ length: 12 }, (_, i) => ({ id: i + 10 })), "skill");
    assert.equal(peak, 8);
});

test("a stalled skill does not hold back ready skills or discard them on failure", async () => {
    const slow = deferred();
    const repo = createLookupRepository({
        fetchSeerJson: url => url.endsWith("/1") ? slow.promise : Promise.resolve({ id: 2 }),
    });
    const ready = [];
    const done = repo.fetchSeerPetRelatedRecords(base.skill, "skill", () => true,
        (id, record) => ready.push([id, record.id]));
    await drain();
    assert.deepEqual(ready, [["2", 2]]);
    slow.reject(new Error("timeout"));
    await assert.rejects(done, /timeout/);
});

class TestNode {
    constructor(tag) {
        this.tag = tag;
        this.children = [];
        this.attributes = new Map();
        this.classList = { add() {} };
    }
    set textContent(value) { this.text = String(value); this.children = []; }
    get textContent() { return (this.text ?? "") + this.children.map(node => node.textContent).join(""); }
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
    replaceChildren(...nodes) { this.children = []; this.text = ""; this.append(...nodes); }
    replaceWith(node) { const list = this.parent.children; list[list.indexOf(this)] = node; node.parent = this.parent; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    removeAttribute(key) { this.attributes.delete(key); }
    addEventListener() {}
    removeEventListener() {}
}

test("view renders stats immediately and does not replace skill tabs when other results arrive", async t => {
    const original = globalThis.document;
    globalThis.document = { createElement: tag => new TestNode(tag) };
    t.after(() => { globalThis.document = original; });
    const panel = new TestNode("div");
    const view = createPetInfoView({
        seerPetInfoPanel: panel, seerPetInfoTitle: new TestNode("h2"),
        seerPetInfoAvatar: new TestNode("img"), seerPetInfoMeta: new TestNode("div"),
        convertToTraditionalChinese: value => value, resolveSeerWikiSoulmarkImage: async () => null,
    });
    const sections = view.beginSeerPetInfoSections(base, null);
    assert.match(panel.children[0].textContent, /體力181/);
    assert.match(panel.children[1].textContent, /正在載入魂印/);
    const slot = panel.children[2].children[2].children[0];
    assert.equal(slot.attributes.get("aria-busy"), "true");
    assert.equal(slot.textContent, "");
    sections.showSkills(base.skill.map((reference, i) => ({ reference, record: { name: `技能${i}` } })));
    const skillNode = panel.children[2];
    const skillTabs = skillNode.children[1];
    assert.match(skillNode.textContent, /道具習得/);
    assert.match(skillNode.textContent, /學習道具：#9/);
    sections.showActivationItems([{ record: { id: 9, name: "測試道具", item_number: 2 } }]);
    sections.showAdvance({ hp: 190 });
    sections.showError("soulmarks");
    assert.equal(panel.children[2], skillNode);
    assert.equal(skillNode.children[1], skillTabs);
    assert.match(skillNode.textContent, /學習道具：測試道具 ×2/);
    assert.match(panel.children[0].textContent, /神諭覺醒.*190/);
    assert.match(panel.children[1].textContent, /魂印資料暫時無法取得/);

    const next = view.beginSeerPetInfoSections(base, null);
    next.showSkill("2", { name: "先抵達的技能" });
    const tabs = panel.children[2].children[1];
    assert.match(panel.children[2].textContent, /先抵達的技能/);
    assert.doesNotMatch(panel.children[2].textContent, /技能載入中/);
    next.showError("skills");
    assert.equal(panel.children[2].children[1], tabs);
    assert.match(panel.children[2].textContent, /先抵達的技能/);
    assert.match(panel.children[2].textContent, /技能資料暫時無法取得/);
});

const pet = {id:3156, advance:{id:19}};
const base_stats = {hp:168, atk:70, def:114, sp_atk:138, sp_def:114, spd:136, total:740};
const record = {id:19, pet:{id:3156}, base_stats};

test("detail generation rejects missing, mismatched or incomplete advance stats", () => {
    assert.equal(advanceForPet({id:1}, new Map()), undefined);
    for (const row of [undefined, {...record,pet:{id:1}}, {...record,base_stats:{...base_stats,total:650}},
        {...record,base_stats:{...base_stats,hp:null}}]) {
        assert.throws(() => advanceForPet(pet,new Map([[19,row]])), /Invalid advance/);
    }
});

test("catalog uses embedded stats and falls back for older or damaged records", async () => {
    const embedded = advanceForPet(pet,new Map([[19,record]]));
    assert.deepEqual(embedded,{id:19,base_stats});
    for (const advance of [embedded,pet.advance,{id:19,base_stats:{hp:168}}]) {
        let requests = 0, displayed;
        const noop = () => {};
        await loadPetInfoSections({
            petId:pet.id, isCurrent:()=>true, fetchDetails:()=>({...pet,advance}),
            fetchForm:noop, onForm:noop, onBase:noop, onSkills:noop, onSoulmarks:noop, onItems:noop,
            fetchRelated:(_,resource)=>{
                if (resource !== "pet_advance") return [];
                requests++;
                return [{record}];
            },
            onAdvance:rows=>{ displayed = rows[0].record.base_stats; },
            onError:assert.fail
        });
        assert.equal(requests,advance === embedded ? 0 : 1);
        assert.deepEqual(displayed,base_stats);
    }
});
