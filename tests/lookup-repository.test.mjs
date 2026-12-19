import assert from "node:assert/strict";
import { test } from "node:test";
import { createSkillSnapshot } from "../js/data/skill-snapshot.js";
import { createLookupRepository } from "../js/lookup/repository.js";

const repository = fetchSeerJson => createLookupRepository({
    fetchSeerJson, convertToTraditionalChinese: value => value,
    convertToSimplifiedChinese: value => value
});

test("direct skin lookup uses the snapshot before browsing and leaves misses for API fallback", async () => {
    const skin = { id: 817, name: "Skin", pet: { id: 1 } };
    const repo = createLookupRepository({
        loadPetCatalogSnapshot: async () => ({ skins: [skin], pets: [{ id: 1, name: "Pet", typeId: 2 }] })
    });
    assert.deepEqual(await repo.findCatalogSkinEntry(817), { skin, pet: { id: 1, name: "Pet", type: { id: 2 } } });
    assert.equal(await repo.findCatalogSkinEntry(818), null);
    assert.equal(await repository().findCatalogSkinEntry(817), null);
});

test("loading the published pet catalog also makes preview types available synchronously", async () => {
    const snapshot = {
        petCount: 1, pets: [{ id: 3507, typeId: 46 }],
        types: [{ id: 46, name: "超能 冰", isDouble: true }]
    };
    const repo = createLookupRepository({
        loadPetCatalogSnapshot: async () => snapshot,
        fetchSeerJson: () => assert.fail("local type needs no API request")
    });
    const [pet] = await repo.fetchSeerPetCatalog();
    assert.equal(repo.getElementTypeCombinations().find(type => type.id === pet.typeId).name, "超能 冰");
});

test("form switches reuse catalog rows without replacing full details or blocking direct lookups", async () => {
    const row = { id: 13311, name: "聖光靈神SP", typeId: 65 };
    const calls = [];
    const repo = createLookupRepository({
        loadPetCatalogSnapshot: async () => ({ petCount: 1, pets: [row] }),
        fetchSeerJson: async url => { calls.push(url); return { id: Number(url.split("/").at(-1)), skill: [] }; }
    });
    await repo.fetchSeerPetCatalog();
    assert.equal(await repo.fetchPetFormPreview("13311"), row);
    assert.equal(calls.length, 0);
    assert.deepEqual((await repo.fetchSeerPetInfo(13311)).skill, []);
    await Promise.all([repo.fetchPetFormPreview(3311), repo.fetchPetFormPreview("3311")]);
    assert.equal(calls.length, 2);
});

test("pet catalog stays separate from full details and duplicate consumers share requests", async () => {
    const calls = [];
    const repo = repository(async url => {
        calls.push(url);
        return new URL(url).pathname.endsWith("/pet")
            ? {count:1,results:[{id:1,name:"精靈",type:{id:2}}]}
            : {id:1,name:"精靈",base_stats:{hp:120}};
    });
    assert.deepEqual(await repo.fetchSeerPetCatalog(() => {}), [{id:1,name:"精靈",typeId:2}]);
    const [first, second] = await Promise.all([repo.fetchSeerPetInfo(1),repo.fetchSeerPetInfo(1)]);
    assert.equal(first, second);
    assert.equal(first.base_stats.hp, 120);
    assert.equal(await repo.fetchSeerPetDetails(1), first, "list names and full info reuse the same pet response");
    assert.equal(calls.length, 2);
});

test("pet catalog repairs 4959 expanded records from the complete 4960-record index", async () => {
    const records = Array.from({length:4960}, (_, i) => ({id:i+1, name:`精靈${i+1}`, type:{id:2}}));
    const calls = [];
    const progress = [];
    const repo = repository(async url => {
        calls.push(url);
        const parsed = new URL(url);
        if (parsed.pathname === '/v1/pet/4950') return records[4949];
        const offset = Number(parsed.searchParams.get('offset'));
        const expanded = parsed.searchParams.get('expand') === 'true';
        const results = records.slice(offset, offset+200);
        return {count:expanded && offset > 0 ? 4959 : 4960,
            results:expanded ? results.filter(pet => pet.id !== 4950) : results.map(({id}) => ({id}))};
    });
    const [first, second] = await Promise.all([
        repo.fetchSeerPetCatalog((loaded, total) => progress.push([loaded, total])), repo.fetchSeerPetCatalog()
    ]);
    assert.equal(first, second);
    assert.equal(first.length, 4960);
    assert.equal(new Set(first.map(pet => pet.id)).size, 4960);
    assert.equal(first.find(pet => pet.id === 4950).name, '精靈4950');
    assert.equal(first[0].id, 4960);
    assert.deepEqual(progress.at(-1), [4960, 4960]);
    assert.equal(await repo.fetchSeerPetCatalog(), first);
    assert.equal(calls.filter(url => url.includes("offset=") && !url.includes("expand")).length, 25,
        'conflicting counts require checking the complete index');
    assert.deepEqual(calls.filter(url => !url.includes("offset=")), ["https://api.seerapi.com/v1/pet/4950"]);
});

test("incomplete pet indexes fail without caching and a later complete load can retry", async () => {
    let complete = false;
    const repo = repository(async () => ({count:2, results:complete ? [{id:1}, {id:2}] : [{id:1}]}));
    await assert.rejects(repo.fetchSeerPetCatalog(), /索引不完整/);
    complete = true;
    assert.equal((await repo.fetchSeerPetCatalog()).length, 2);
});

test("pet catalog recovery rejects changed indexes, duplicate indexes and wrong detail IDs", async () => {
    for (const mode of ['changed', 'duplicate', 'wrong-detail']) {
        const repo = repository(async url => {
            const parsed = new URL(url);
            if (parsed.pathname === '/v1/pet/2') return {id:3};
            if (parsed.searchParams.has('expand')) return {count:2, results:[{id:1}]};
            return {count:mode === 'changed' ? 3 : 2, results:[{id:1}, {id:mode === 'duplicate' ? 1 : 2}]};
        });
        await assert.rejects(repo.fetchSeerPetCatalog(), /不完整|不一致|ID 不符/);
    }
});

test("pet catalogs reject duplicate IDs even when the total count matches", async () => {
    const repo = repository(async () => ({count:2, results:[{id:1}, {id:1}]}));
    await assert.rejects(repo.fetchSeerPetCatalog(), /索引不完整/);
});

test("a duplicate within an expanded page is repaired from a unique index", async () => {
    const repo = repository(async url => {
        if (url.endsWith("/pet/2")) return { id: 2 };
        return { count: 2, results: [{ id: 1 }, { id: url.includes("expand") ? 1 : 2 }] };
    });
    assert.deepEqual((await repo.fetchSeerPetCatalog()).map(pet => pet.id), [2, 1]);
});

test("a count change on a full page recovers the additional index page", async () => {
    const rows = Array.from({ length: 401 }, (_, i) => ({ id: i + 1 }));
    const repo = repository(async url => {
        if (url.endsWith("/pet/401")) return rows[400];
        const query = new URL(url).searchParams;
        const offset = Number(query.get("offset"));
        const count = query.has("expand") && offset === 0 ? 400 : 401;
        return { count, results: rows.slice(offset, offset + 200) };
    });
    assert.deepEqual((await repo.fetchSeerPetCatalog()).map(pet => pet.id), rows.map(row => row.id).reverse());
});

test("missing records across short pages share one detail request budget", async () => {
    const rows = Array.from({ length: 401 }, (_, i) => ({ id: i + 1 }));
    let details = 0;
    const repo = repository(async url => {
        const parsed = new URL(url);
        if (parsed.pathname !== "/v1/pet") {
            details++;
            return { id: Number(parsed.pathname.split("/").pop()) };
        }
        const offset = Number(parsed.searchParams.get("offset"));
        return { count: rows.length, results: parsed.searchParams.has("expand") ? [] : rows.slice(offset, offset + 200) };
    });
    await assert.rejects(repo.fetchSeerPetCatalog(), /超過 200/);
    assert.equal(details, 0);
});

test("failed details and paginated catalogs can be retried", async () => {
    let failures = 2;
    const repo = repository(async url => {
        if (failures-- > 0) throw new Error("offline");
        return url.includes("pet_skin") ? {results:[],next:null} : {id:1};
    });
    await assert.rejects(repo.fetchSeerPetInfo(1), /offline/);
    await assert.rejects(repo.fetchSeerSkinCatalog(), /offline/);
    assert.equal((await repo.fetchSeerPetInfo(1)).id, 1);
    assert.deepEqual(await repo.fetchSeerSkinCatalog(), []);
});

test("related records deduplicate fetches but preserve reference order and metadata", async () => {
    const calls = [];
    const repo = repository(async url => {
        calls.push(url);
        await new Promise(resolve => setTimeout(resolve, url.endsWith("/1") ? 5 : 1));
        return {id:Number(url.split("/").at(-1))};
    });
    const references = [{skill:{id:2},level:10},{skill:{id:1},level:20},{skill:{id:2},level:30}];
    const result = await repo.fetchSeerPetRelatedRecords(references,"skill");
    assert.deepEqual(result.map(item => item.record.id), [2,1,2]);
    assert.deepEqual(result.map(item => item.reference.level), [10,20,30]);
    assert.equal(calls.length, 2);
    await repo.fetchSeerPetRelatedRecords(references,"skill");
    assert.equal(calls.length, 2);
});

test("each repository instance owns its caches and invalid reference URLs are rejected", async () => {
    let count = 0;
    const fetch = async () => ({id:++count});
    const first = repository(fetch), second = repository(fetch);
    assert.notEqual(await first.fetchSeerPetInfo(1),await second.fetchSeerPetInfo(1));
    await assert.rejects(first.fetchSeerPetRelatedRecords([{id:9,url:"https://example.com/skill/9"}],"skill"), /無效/);
    assert.equal(count, 2);
});

test("886 skins share five catalog requests across concurrent consumers and later reads", async () => {
    const records = Array.from({length:886}, (_, index) => ({id:index+1, name:`皮膚${index}`, pet:{id:5000}}));
    const calls = [];
    const repo = repository(async url => {
        calls.push(url);
        const params = new URL(url).searchParams;
        const offset = Number(params.get('offset'));
        const limit = Number(params.get('limit'));
        return { count:records.length, results:records.slice(offset, offset+limit),
            next:offset+limit < records.length ? `https://api.seerapi.com/v1/pet_skin?offset=${offset+limit}&limit=${limit}&expand=true` : null };
    });
    const [first, second] = await Promise.all([repo.fetchSeerSkinCatalog(), repo.fetchSeerSkinCatalog()]);
    assert.equal(first, second);
    assert.equal(first.length, 886);
    assert.equal(await repo.fetchSeerSkinCatalog(), first);
    assert.equal(calls.length, 5);
    assert(calls.every(url => new URL(url).pathname === '/v1/pet_skin'));
});

test("partial or duplicate skin catalogs are not retained as successful cache entries", async () => {
    let mode = 'partial';
    const repo = repository(async () => {
        const skin = {id:1, pet:{id:2}};
        return {count:mode === 'valid' ? 1 : 2, results:mode === 'duplicate' ? [skin, skin] : [skin], next:null};
    });
    await assert.rejects(repo.fetchSeerSkinCatalog(), /不完整/);
    mode = 'duplicate';
    await assert.rejects(repo.fetchSeerSkinCatalog(), /重複/);
    mode = 'valid';
    assert.equal((await repo.fetchSeerSkinCatalog()).length, 1);
});

test("skin names and preview types reuse the shared pet catalog without fetching pet details", async () => {
    const calls = [];
    const repo = repository(async url => {
        calls.push(url);
        const resource = new URL(url).pathname;
        if (resource === '/v1/pet') return {count:1, results:[{id:7, name:'綁定精靈', type:{id:3}}]};
        if (resource === '/v1/pet_skin') return {count:2, next:null, results:[
            {id:12, name:'甲', pet:{id:7}}, {id:13, name:'乙', pet:{id:7}}
        ]};
        return {id:7, name:'綁定精靈', base_stats:{hp:120}};
    });
    await repo.fetchSeerPetCatalog();
    const [first, second] = await Promise.all([repo.fetchSeerSkinEntries(), repo.fetchSeerSkinEntries()]);
    assert.equal(first, second);
    assert.equal(first.length, 2);
    assert.equal(first[0].pet.name, '綁定精靈');
    assert.equal(first[0].pet.type.id, 3);
    assert.equal(first[0].pet.base_stats, undefined);
    assert.equal(calls.length, 2, 'warm pet catalog is not downloaded again for skins');
    await repo.fetchSeerSkinEntries();
    assert.equal(calls.length, 2);
    await repo.fetchSeerPetInfo(7);
    assert.equal(calls.length, 3, 'full details are fetched only for the info view');
});

test("missing skin-linked pets are filled once and failed joined catalogs can retry", async () => {
    let fail = true, detailsCalls = 0;
    const repo = repository(async url => {
        const resource = new URL(url).pathname;
        if (resource === '/v1/pet') return {count:0, results:[]};
        if (resource === '/v1/pet_skin') return {count:2, next:null, results:[{id:1, pet:{id:9}}, {id:2, pet:{id:9}}]};
        detailsCalls++;
        if (fail) throw new Error('offline');
        return {id:9, name:'補齊精靈', type:{id:1}};
    });
    await assert.rejects(repo.fetchSeerSkinEntries(), /offline/);
    fail = false;
    const entries = await repo.fetchSeerSkinEntries();
    assert.equal(entries.length, 2);
    assert.equal(entries[1].pet.name, '補齊精靈');
    assert.equal(detailsCalls, 2);
});

test("catalogs retry transient failures but do not retry permanent HTTP errors", async () => {
    let calls = 0;
    const transient = repository(async () => {
        if (++calls === 1) throw new TypeError('Failed to fetch');
        return {count:0, results:[], next:null};
    });
    assert.deepEqual(await transient.fetchSeerSkinCatalog(), []);
    assert.equal(calls, 2);
    calls = 0;
    const permanent = repository(async () => { calls++; throw Object.assign(new Error('not found'), {status:404}); });
    await assert.rejects(permanent.fetchSeerSkinCatalog(), /not found/);
    assert.equal(calls, 1);
    calls = 0;
    const limited = repository(async () => { calls++; throw Object.assign(new Error('busy'), {status:429}); });
    await assert.rejects(limited.fetchSeerSkinCatalog(), /busy/);
    assert.equal(calls, 3, 'retries are bounded');
});

test("pet catalog recovers IDs across shifted expanded pages without using stale extras", async () => {
    const ids = Array.from({ length: 402 }, (_, index) => index + 1);
    const pet = id => ({ id, name: `pet ${id}`, type: { id: 2 } });
    // A stale ID replaces 401; 400 lands on the short final page.
    const expanded = [ids.slice(0, 200), [...ids.slice(201, 399), 9999], [400]];
    const details = [];
    const repo = repository(async url => {
        const parsed = new URL(url);
        const match = parsed.pathname.match(/\/pet\/(\d+)$/);
        if (match) {
            const id = Number(match[1]);
            details.push(id);
            return pet(id);
        }
        const offset = Number(parsed.searchParams.get("offset"));
        const count = ids.length;
        if (parsed.searchParams.has("expand")) return { count, results: expanded[offset / 200].map(pet) };
        return { count, hash: "current", results: ids.slice(offset, offset + 200).map(id => ({ id })) };
    });

    const pets = await repo.fetchSeerPetCatalog();
    assert.deepEqual(pets.map(pet => pet.id), ids.toReversed());
    assert.deepEqual(details.sort((a, b) => a - b), [201, 401, 402]);
    assert.equal(pets.find(pet => pet.id === 201).typeId, 2);
});

test("pet catalog compares revisions even when expanded pages have the expected length", async () => {
    const repo = repository(async url => {
        const parsed = new URL(url);
        if (parsed.pathname.endsWith("/201")) return { id: 201, name: "new pet" };
        const offset = Number(parsed.searchParams.get("offset"));
        const expanded = parsed.searchParams.has("expand");
        const ids = offset === 0 ? Array.from({ length: 200 }, (_, i) => i + 1) : [expanded ? 9999 : 201];
        return { count: 201, hash: expanded && offset > 0 ? "old" : "current", results: ids.map(id => ({ id })) };
    });
    assert.equal((await repo.fetchSeerPetCatalog())[0].name, "new pet");
});

test("pet catalog refuses to combine mismatched compact-index revisions", async () => {
    let coherent = false;
    const repo = repository(async url => {
        const parsed = new URL(url);
        const offset = Number(parsed.searchParams.get("offset"));
        const expanded = parsed.searchParams.has("expand");
        return {
            count: 201,
            hash: !coherent && offset > 0 ? (expanded ? "old expanded" : "old index") : "current",
            results: (offset === 0 ? Array.from({ length: 200 }, (_, i) => i + 1) : [201]).map(id => ({ id }))
        };
    });
    await assert.rejects(repo.fetchSeerPetCatalog(), /索引不完整或已變動/);
    coherent = true;
    assert.equal((await repo.fetchSeerPetCatalog()).length, 201);
});

test("404 recovery requires a known pet and a matching refreshed snapshot", async () => {
    const pet = { id: 4978, name: "new", type: { id: 1 }, skill: [], soulmark: [],
        base_stats: { hp: 1, atk: 1, def: 1, sp_atk: 1, sp_def: 1, spd: 1, total: 6 } };
    let revision = "old", indexes = 0, requests = 0;
    const snapshot = createSkillSnapshot(async path => {
        if (path === "index.json") {
            indexes++;
            return { sourceCommit: revision, pets: [{ first: 4978, last: 4978, id: 1 }] };
        }
        return [pet];
    });
    const repo = createLookupRepository({
        snapshot, loadPetCatalogSnapshot: async () => ({ sourceCommit: "new", pets: [pet] }),
        fetchSeerJson: async (_, options) => {
            assert.equal(options.cache, "no-cache");
            requests++;
            throw Object.assign(Error("missing"), { status: 404 });
        }
    });
    await repo.fetchSeerPetCatalog();
    await assert.rejects(repo.fetchSeerPetDetails(9999), { status: 404 });
    assert.equal(indexes, 0);
    await assert.rejects(repo.fetchSeerPetInfo(4978), { status: 404 });
    revision = "new";
    const records = await Promise.all([repo.fetchSeerPetDetails(4978), repo.fetchSeerPetDetails(4978)]);
    assert.deepEqual(records, [pet, pet]);
    assert.equal(requests, 3);
    assert.equal(await repo.fetchSeerPetInfo(4978), pet);
});

test("a stale detail index is renewed before contacting the API for a published pet", async () => {
    const pet = { id: 4975, name: "new", type: { id: 1 }, skill: [], soulmark: [],
        base_stats: { hp: 1, atk: 1, def: 1, sp_atk: 1, sp_def: 1, spd: 1, total: 6 } };
    const calls = [];
    const snapshot = createSkillSnapshot(async (path, reload) => {
        calls.push(path);
        if (path === "index.json") return { sourceCommit: reload ? "new" : "old",
            pets: [{ first: 4975, last: 4975, id: 3 }] };
        return [pet];
    });
    const repo = createLookupRepository({
        snapshot, loadPetCatalogSnapshot: async () => ({ sourceCommit: "new", pets: [pet] }),
        fetchSeerJson: () => assert.fail("no API fallback needed")
    });
    await repo.fetchSeerPetCatalog();
    assert.equal(await repo.fetchSeerPetInfo(4975), pet);
    assert.deepEqual(calls, ["index.json", "index.json", "3.json?v=new"]);
});
