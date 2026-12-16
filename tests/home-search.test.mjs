import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bundle, fixtureRecords } from "./helpers/mintmark-fixture.mjs";
import { createSearchCatalog, createSearchMintmarkCatalog, saveSearchPreview, takeSearchPreview, withSearchDeadline } from "../js/app/home-search-data.js";
import { validatePetCatalogSnapshot } from "../js/data/pet-catalog-snapshot.js";
import { SEARCH_CATEGORIES, homeSearchEasterEgg, homeSearchThumbnail, searchHomeCategory } from "../js/app/home-search.js";

test("the VRC easter egg matches whole queries only", () => {
    for (const q of ["VRC", "vrc", " vRc ", "ＶＲＣ"]) {
        assert.equal(homeSearchEasterEgg(q), "請不要搜尋陰溝老鼠");
    }
    for (const q of ["VR", "VRChat", "VRC 123", "aVRC", ""]) assert.equal(homeSearchEasterEgg(q), null);
});

test("global search uses lightweight static thumbnails only", () => {
    const base = "https://newseer.61.com/web/monster/head/";
    assert.equal(homeSearchThumbnail("pet", { id: 5000 }), base + "5000.png");
    assert.equal(homeSearchThumbnail("skin", { id: 12 }), base + "140012.png");
    assert.equal(homeSearchThumbnail("skin", { id: 12, resource_id: 12345 }), base + "12345.png");
    assert.equal(homeSearchThumbnail("skin", { id: 702 }), base + "164.png");
    assert.equal(homeSearchThumbnail("skin", { id: 840 }), base + "1400812.png");
    assert.equal(homeSearchThumbnail("abnormal", { icon: "assets/icons/example.png" }), "assets/icons/example.png");
    for (const category of ["mintmark", "suit", "tools"]) assert.equal(homeSearchThumbnail(category, { id: 12 }), null);
});

const catalog = JSON.parse(readFileSync(new URL("../data/abnormal.json", import.meta.url), "utf8"));
const abnormal = SEARCH_CATEGORIES.find(category => category.key === "abnormal");
const localFetch = async url => {
    assert.equal(url.pathname.endsWith("/data/abnormal.json"), true);
    return { ok: true, json: async () => structuredClone(catalog) };
};

test("global search includes abnormal names, effect keywords and numeric ID zero", async () => {
    assert(abnormal);
    for (const [query, ids] of [["麻痺", [0]], ["0", [0]], ["１５", [15]], ["真實傷害", [42, 36]], ["山神守護", [12]], ["神話", [17]], ["21", [21]], ["不存在的異常", []], ["", []]]) {
        const result = await searchHomeCategory(abnormal, query, { fetchImpl: localFetch });
        assert.deepEqual(result.records.map(item => item.id), ids);
        assert.equal(result.more, false);
    }
    const simplified = value => value.replaceAll("凍", "冻");
    const result = await searchHomeCategory(abnormal, "冻傷", { fetchImpl: localFetch, simplified });
    assert.equal(result.records[0].id, 5);
});

test("abnormal search ranks exact names and reports additional matches", async () => {
    const result = await searchHomeCategory(abnormal, "無法行動", { fetchImpl: localFetch });
    assert.equal(result.records.length, 4);
    assert.equal(result.more, true);
    const exact = await searchHomeCategory(abnormal, "燒傷", { fetchImpl: localFetch });
    assert.equal(exact.records[0].id, 2);
});

test("abnormal search forwards cancellation and reports unavailable local data", async () => {
    const controller = new AbortController();
    await assert.rejects(searchHomeCategory(abnormal, "冰封", { signal: controller.signal, fetchImpl: async (_url, options) => {
        assert.equal(options.signal, controller.signal);
        return { ok: false, status: 503 };
    } }), /503/);
});

test("existing API categories retain their endpoints and reject invalid records", async () => {
    for (const category of SEARCH_CATEGORIES.filter(item => item.key !== "abnormal")) {
        const result = await searchHomeCategory(category, "雷伊", { fetchImpl: async url => {
            assert.equal(new URL(url).pathname, `/v1/${category.endpoint}`);
            return { ok: true, json: async () => ({ results: [{ id: 1, name: "雷伊" }, { id: 0, name: "錯誤" }, { id: 2, name: "隱藏", is_hidden: true }], next: null }) };
        } });
        assert.deepEqual(result.records.map(item => item.id), [1]);
    }
});

const pet = SEARCH_CATEGORIES.find(category => category.key === "pet");
const skin = SEARCH_CATEGORIES.find(category => category.key === "skin");
const snapshot = validatePetCatalogSnapshot(JSON.parse(readFileSync(new URL("../data/pet-catalog.json", import.meta.url), "utf8")));
const simplified = text => text.replaceAll("勞", "劳").replaceAll("聖", "圣");
const offline = async () => assert.fail("a valid snapshot must not call SeerAPI");

test("pet/skin searches share a lazy snapshot, rank exact names first and paginate before rendering", async () => {
    let loads = 0;
    const getCatalog = createSearchCatalog(async () => { loads++; return snapshot; });
    assert.equal(loads, 0);
    const find = (category, query, offset = 0) => searchHomeCategory(category, query, {
        catalog: getCatalog(), simplified, fetchImpl: offline, limit: 12, offset
    });
    const [pets, skins] = await Promise.all([find(pet, "格勞瑞"), find(skin, "格劳瑞")]);
    assert.equal(loads, 1);
    assert.equal(pets.records[0].id, 3150);
    assert.equal(skins.records[0].id, 866);
    assert.equal((await find(pet, "４００４")).records[0].id, 4004);
    assert.equal((await find(skin, "８９７")).records[0].id, 897);
    assert.deepEqual(await find(skin, "無此皮膚"), { records: [], more: false });
    for (const [category, rows] of [[pet, snapshot.pets], [skin, snapshot.skins]]) {
        const ids = [];
        let page;
        do {
            page = await find(category, "聖", ids.length);
            assert(page.records.length > 0 && page.records.length <= 12);
            ids.push(...page.records.map(record => record.id));
            assert(ids.length <= rows.length);
        } while (page.more);
        const expected = rows.filter(row => row.name.includes("圣")).map(row => row.id);
        assert.equal(ids.length, expected.length);
        assert.deepEqual(new Set(ids), new Set(expected));
    }
    assert.equal(loads, 1);
});

test("legacy snapshots still serve pets; absent skin data falls back without reinterpreting IDs", async () => {
    const catalog = createSearchCatalog(async () => ({ schema: 1, pets: [
        { id: 7, name: "角色", searchAliases: ["別名"] }, { id: 8, name: "別名", is_hidden: true }
    ] }))();
    const pets = await searchHomeCategory(pet, "別名", { catalog, fetchImpl: offline });
    assert.deepEqual(pets.records.map(record => record.id), [7]);
    const skins = await searchHomeCategory(skin, "７", { catalog, fetchImpl: async url => {
        assert.equal(url, "https://api.seerapi.com/v1/pet_skin/7");
        return { ok: true, json: async () => ({ id: 7, name: "皮膚" }) };
    } });
    assert.equal(skins.records[0].name, "皮膚");
});

test("snapshot failure can recover, while a superseded query never starts fallback API requests", async () => {
    let loads = 0;
    const getCatalog = createSearchCatalog(async () =>
        ++loads === 1 ? validatePetCatalogSnapshot({ ...snapshot, skinCount: -1 }) : snapshot);
    const catalog = getCatalog();
    const controller = new AbortController();
    const pending = searchHomeCategory(pet, "舊詞", { catalog, signal: controller.signal, fetchImpl: offline });
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    await assert.rejects(searchHomeCategory(skin, "格勞瑞", { catalog, simplified, fetchImpl: async url => {
        assert.equal(new URL(url).searchParams.get("name"), "格劳瑞");
        return { ok: false, status: 503 };
    } }), /503/);
    const retry = await searchHomeCategory(skin, "格勞瑞", { catalog: getCatalog(), simplified, fetchImpl: offline });
    assert.equal(retry.records[0].id, 866);
    assert.equal(loads, 2);
});

test("preview handoff is single-use, exact, short-lived and carries only complete safe fields", t => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    t.after(() => {
        if (original) Object.defineProperty(globalThis, "sessionStorage", original);
        else delete globalThis.sessionStorage;
    });
    let raw;
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
        setItem(_key, value) { raw = value; }, getItem() { return raw; }, removeItem() { raw = null; }
    } });
    const save = () => saveSearchPreview("格勞瑞", "all", new Map([
        ["pet", { records: [{ id: 3150, name: "格劳瑞", extra: "ignored" }], more: true }],
        ["skin", { records: [{ id: 866, name: "格劳瑞", resource_id: 1400866, pet: { id: 4004, extra: "ignored" } }], more: false }],
        ["suit", { records: [], more: false }]
    ]));
    const read = () => takeSearchPreview("格勞瑞", "all");
    save();
    assert(!raw.includes("ignored"));
    const groups = read();
    assert.deepEqual([...groups.keys()].sort(), ["skin", "suit"]);
    assert.deepEqual(groups.get("skin").records[0].pet, { id: 4004 });
    assert.equal(groups.get("skin").records[0].resource_id, 1400866);
    assert.equal(read().size, 0);
    save();
    assert.equal(takeSearchPreview("格勞瑞", "skin").size, 0);
    save();
    assert.equal(takeSearchPreview("別的字", "all").size, 0);
    save();
    raw = JSON.stringify({ ...JSON.parse(raw), time: Date.now() - 31000 });
    assert.equal(read().size, 0);
    raw = "not JSON";
    assert.equal(read().size, 0);
    Object.defineProperty(globalThis, "sessionStorage", { get() { throw new Error("blocked"); } });
    save();
    assert.equal(read().size, 0);
});

test("search deadlines, snapshot loading and cancellation work without modern AbortSignal APIs", async t => {
    const removals = [[AbortSignal, "any"], [AbortSignal, "timeout"], [AbortSignal.prototype, "throwIfAborted"]];
    for (const [target, key] of removals) {
        const descriptor = Object.getOwnPropertyDescriptor(target, key);
        delete target[key];
        t.after(() => { if (descriptor) Object.defineProperty(target, key, descriptor); });
    }
    const parent = new AbortController();
    const fetchBefore = globalThis.fetch;
    t.after(() => { globalThis.fetch = fetchBefore; });
    globalThis.fetch = async (url, { signal }) => {
        assert(url.endsWith("/data/pet-catalog.json"));
        assert.equal(signal.aborted, false);
        return { ok: true, json: async () => snapshot };
    };
    const catalog = createSearchCatalog()();
    const get = () => withSearchDeadline(
        signal => searchHomeCategory(skin, "格勞瑞", { catalog, simplified, signal, fetchImpl: offline }),
        { signal: parent.signal }
    );
    assert.equal((await get()).records[0].id, 866);
    const waitForAbort = signal => new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("legacy fetch abort")), { once: true });
    });
    await assert.rejects(withSearchDeadline(waitForAbort, { signal: parent.signal, timeout: 5 }), { name: "TimeoutError" });
    assert.equal(parent.signal.aborted, false);
    assert.equal((await get()).records[0].id, 866);
    const pending = withSearchDeadline(waitForAbort, { signal: parent.signal });
    parent.abort();
    await assert.rejects(pending, { name: "AbortError" });
    await assert.rejects(get(), { name: "AbortError" });
});

const mintmark = SEARCH_CATEGORIES.find(category => category.key === "mintmark");
const mintmarkFixture = bundle("2026-12-11T10:00:00Z", [
    ...fixtureRecords, ...Array.from({ length: 16 }, (_, i) => ({
        id: 40000 + i, name: i === 0 ? "弗里德" : "弗里德·印" + i,
        type: { id: [3, 1, 0, 3][i % 4] }, is_exclusive: i % 4 === 3
    }))
]);
const mintmarkBase = "https://test.example/data/mintmarks/";
const searchMintmark = (catalog, query, options = {}) => searchHomeCategory(mintmark, query, {
    catalog, fetchImpl: offline, simplified: value => value.replaceAll("專屬", "专属"), ...options
});
function mintmarkResponse(bundle, url) {
    const file = new URL(url).pathname.split("/").at(-1);
    if (file === "manifest.json") return { ok: true, json: async () => bundle.manifest };
    assert.match(file, /^(general|exclusive|ability|skill)-list[.]/);
    assert(bundle.files.has(file), "the list must come from the fixture manifest revision");
    return { ok: true, json: async () => JSON.parse(bundle.files.get(file)) };
}

test("mintmark snapshot only reads four lists, shares the download, and returns all sorted pages and exact IDs", async () => {
    const calls = [];
    const load = createSearchMintmarkCatalog({ baseUrl: mintmarkBase, fetchImpl: async (url, { signal, cache }) => {
        assert.equal(signal.aborted, false);
        assert.equal(cache, url.endsWith("manifest.json") ? "no-cache" : "default");
        calls.push(url);
        return mintmarkResponse(mintmarkFixture, url);
    } });
    assert.equal(calls.length, 0);
    const [preview, full] = await Promise.all([
        searchMintmark(load(), "弗里德"), searchMintmark(load(), "弗里德", { limit: 12 })
    ]);
    assert.equal(calls.length, 5);
    assert.equal(preview.records.length, 4);
    assert.equal(full.records.length, 12);
    assert.equal(preview.records[0].id, 40000);
    assert.equal(full.more, true);
    const tail = await searchMintmark(load(), "弗里德", { limit: 12, offset: 12 });
    assert.equal(tail.more, false);
    assert.deepEqual(full.records.concat(tail.records).map(record => record.id), [40000, ...Array.from({ length: 15 }, (_, i) => 40015 - i)]);
    assert.deepEqual((await searchMintmark(load(), "４０００３")).records.map(row => row.id), [40003]);
    for (const name of ["專屬全能", "专属全能"]) assert.equal((await searchMintmark(load(), name)).records[0].id, 2);
    for (const query of ["5", "隱藏", "", "找不到"]) assert.deepEqual(await searchMintmark(load(), query), { records: [], more: false });
    assert.equal(calls.length, 5, "pagination and subsequent searches need no more downloads");
});

test("Go Live without a local mintmark manifest uses the published manifest and same-origin shards", async () => {
    const calls = [];
    const load = createSearchMintmarkCatalog({ baseUrl: "http://127.0.0.1:5500/preview/data/mintmarks/", fetchImpl: async url => {
        calls.push(url);
        if (url.startsWith("http://127.0.0.1:5500/")) return { ok: false, status: 404 };
        return mintmarkResponse(mintmarkFixture, url);
    } });
    assert.equal((await searchMintmark(load(), "能力")).records[0].id, 6);
    assert.equal(calls.length, 6);
    assert.match(calls[0], /^http:\/\/127[.]0[.]0[.]1:5500\/preview\/data\/mintmarks\/manifest[.]json$/);
    assert.equal(calls[1], "https://seerinfo.app/data/mintmarks/manifest.json");
    assert(calls.slice(2).every(url => url.startsWith("https://seerinfo.app/data/mintmarks/")));
});

test("missing, truncated or cross-category duplicate mintmark lists fall back, and a later query retries the whole snapshot", async () => {
    for (const problem of ["missing", "truncated", "duplicate"]) {
        let broken = true, manifests = 0, api = 0;
        const load = createSearchMintmarkCatalog({ baseUrl: mintmarkBase, fetchImpl: async url => {
            if (url.endsWith("manifest.json")) manifests++;
            if (broken && url.includes("/skill-list.")) {
                if (problem === "missing") return { ok: false, status: 404 };
                const data = await mintmarkResponse(mintmarkFixture, url).json();
                if (problem === "truncated") data.records.pop();
                else data.records[0][0] = 1; // also belongs to general
                return { ok: true, json: async () => data };
            }
            return mintmarkResponse(mintmarkFixture, url);
        } });
        const fallback = await searchMintmark(load(), "弗里德", { fetchImpl: async url => {
            assert.equal(new URL(url).pathname, "/v1/mintmark");
            assert.equal(new URL(url).searchParams.get("name"), "弗里德");
            api++;
            return { ok: true, json: async () => ({ results: [{ id: 99, name: "弗里德", type: { id: 1 } }], next: null }) };
        } });
        assert.deepEqual(fallback.records.map(row => row.id), [99]);
        broken = false;
        assert.equal((await searchMintmark(load(), "弗里德")).records[0].id, 40000);
        assert.equal(manifests, 2);
        assert.equal(api, 1);
    }
});

test("a failed mintmark shard cancels other in-flight downloads from that attempt", async () => {
    let siblingsAborted = 0;
    const load = createSearchMintmarkCatalog({ baseUrl: mintmarkBase, fetchImpl: async (url, { signal }) => {
        if (url.includes("/skill-list.")) return { ok: false, status: 503 };
        if (url.includes("/ability-list.") || url.includes("/exclusive-list.")) {
            return new Promise((_, reject) => signal.addEventListener("abort", () => {
                siblingsAborted++;
                reject(new DOMException("Offline", "AbortError"));
            }, { once: true }));
        }
        return mintmarkResponse(mintmarkFixture, url);
    } });
    assert.equal(await load(), null);
    assert.equal(siblingsAborted, 2);
});
