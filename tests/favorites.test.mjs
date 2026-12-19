import test from "node:test";
import assert from "node:assert/strict";
import { createFavorites, favoriteError } from "../js/account/favorites.js";

function mock(rows = {}) {
    const calls = [];
    return {
        calls,
        from(table) {
            const request = { table };
            calls.push(request);
            return {
                select(fields) { request.fields = fields; return this; },
                eq(field, value) { assert.equal(field, "user_id"); request.user = value; return this; },
                order(field) { assert.equal(field, "quota_slot"); return this; },
                range(start, end) {
                    const all = rows[table] || [];
                    return { data: all.slice(start, end + 1), count: all.length };
                },
                insert(row) { request.insert = row; return this; },
                delete() { request.delete = true; return this; },
                update(row) { request.update = row; return this; },
                match(row) { request.match = row; return this; },
                in(field, ids) { request.filter = { field, ids }; return this; },
                then: (resolve, reject) => Promise.resolve(this.respond(request)).then(resolve, reject),
                single: () => this.response || { data: { id: "id" + calls.length, ...request.insert } }
            };
        }
    };
}
const item = { item_type: "skin", item_id: 898 };
const key = "skin:898";
const seed = { user_favorites: [item], user_collections: [{ id: "a", name: "甲" }, { id: "b", name: "乙" }] };
const setup = async rows => {
    const db = mock(rows), store = createFavorites();
    await store.connect(db, "one");
    return { db, store };
};

const mixed = { ...seed, user_favorites: [item, { item_type: "suit", item_id: 898 }],
    user_collection_items: [{ ...item, collection_id: "a" }] };

test("batch classification adds missing pairs once and removal preserves other folders", async () => {
    const { db, store } = await setup(mixed);
    db.respond = request => ({ data: request.insert || [item] });
    const keys = [key, "suit:898"];
    assert.equal((await store.batch("add", [...keys, key], ["a", "b", "b"])).size, 0);
    assert.equal(db.calls.length, 4);
    assert.equal(db.calls.at(-1).insert.length, 3);
    await store.batch("add", keys, ["a", "b"]);
    assert.equal(db.calls.length, 4);
    await store.batch("remove", [key], ["a"]);
    assert.deepEqual(db.calls.at(-1).match, { user_id: "one", item_type: "skin", collection_id: "a" });
    assert.deepEqual(store.memberships(key), ["b"]);
    assert.deepEqual(store.memberships(keys[1]), ["a", "b"]);
    assert.equal(store.state.items.size, 2);
});

test("batch deletion groups ids by type and retains unconfirmed keys for retry", async () => {
    const { db, store } = await setup({ ...mixed, user_favorites: [...mixed.user_favorites, { ...item, item_id: 899 }] });
    db.respond = r => r.match.item_type === "skin" ? { data: [item] } : { error: { code: "42501" } };
    const failed = await store.batch("unfavorite", [...store.state.items.keys()]);
    assert.deepEqual(db.calls[3].filter, { field: "item_id", ids: [898, 899] });
    assert.equal(db.calls.length, 5);
    assert.deepEqual(failed, new Set(["suit:898", "skin:899"]));
    assert.deepEqual(new Set(store.state.items.keys()), failed);
    assert.equal(store.state.links.size, 0);
    assert.equal(store.state.busy, false);
});

test("batch quota rejects overflow before writing and database errors leave links intact", async () => {
    const { db, store } = await setup(mixed);
    db.respond = () => ({ error: { code: "23514" } });
    assert.deepEqual(await store.batch("add", [key], ["b"]), new Set([key]));
    assert.deepEqual(store.memberships(key), ["a"]);
    for (let i = 0; i < 749; i++) store.state.links.add("other/" + i);
    assert.deepEqual(await store.batch("add", [key], ["a", "b"]), new Set([key]));
    assert.equal(db.calls.length, 4);
    assert.equal(store.state.links.size, 750);
});

test("batch lock and account switch discard stale results and stop later deletes", async () => {
    const { db, store } = await setup(mixed);
    let finish;
    const response = new Promise(resolve => { finish = resolve; });
    db.respond = () => response;
    const pending = store.batch("unfavorite", [...store.state.items.keys()]);
    assert.ok(store.state.busy);
    await store.batch("add", [key], ["b"]);
    await store.connect(mock(seed), "two");
    finish({ data: [item] });
    assert.equal(await pending, undefined);
    assert.equal(db.calls.length, 4);
    assert.equal(store.state.user, "two");
    assert.ok(store.state.items.has(key));
});

test("all types use catalog ids, distinct keys and insert only client fields", async () => {
    const { db, store } = await setup();
    for (const type of ["pet", "skin", "mintmark", "suit"]) {
        await store.change("favorite", { key: type + ":898" });
        assert.deepEqual(db.calls.at(-1).insert, { user_id: "one", item_type: type, item_id: 898 });
    }
    assert.equal(store.state.items.size, 4);
    await store.connect(db, "one");
    assert.equal(db.calls.length, 7);
});

test("folder CRUD, Unicode name validation and no generated fields", async () => {
    const { db, store } = await setup();
    for (const name of [" ", "a\nb", "🐟".repeat(21)]) assert.ok(await store.change("create", { name }));
    const name = "🐟".repeat(20);
    await store.change("create", { name: " " + name + " " });
    assert.deepEqual(db.calls.at(-1).insert, { user_id: "one", name });
    await store.change("rename", { folder: "id4", name: " 新 " });
    assert.deepEqual(db.calls.at(-1).update, { name: "新" });
    assert.deepEqual(db.calls.at(-1).match, { id: "id4", user_id: "one" });
    assert.equal(store.state.folders.get("id4"), "新");
});

test("multiple folders, detach, delete folder and confirm cascading removal", async () => {
    const { db, store } = await setup(seed);
    for (const folder of ["a", "b", "b", "b"]) await store.change("classify", { folder, key });
    assert.deepEqual(store.memberships(key), ["a", "b"]);
    assert.deepEqual(db.calls.at(-1).insert, { ...item, user_id: "one", collection_id: "b" });
    await store.change("delete", { folder: "a" });
    assert.deepEqual(store.memberships(key), ["b"]);
    assert.ok(await store.change("favorite", { key }));
    assert.equal(store.state.items.size, 1);
    await store.change("favorite", { key, confirmed: true });
    assert.equal(store.state.links.size, 0);
    assert.equal(store.state.items.size, 0);
    assert.deepEqual(db.calls.at(-1).match, { user_id: "one", ...item });
});

test("page through all quotas and reject extra writes", async () => {
    const { db, store } = await setup({
        user_favorites: Array.from({length:250}, (_, i) => ({...item, item_id:i+1})),
        user_collections: Array.from({length:10}, (_, i) => ({ id:String(i), name:String(i) })),
        user_collection_items: Array.from({length:750}, (_, i) => ({ ...item, item_id:i%250+1, collection_id:String(Math.floor(i/250)) }))
    });
    assert.match(await store.change("favorite", { key }), /250/);
    assert.match(await store.change("create", { name:"滿" }), /10/);
    assert.match(await store.change("classify", { key:"skin:1", folder:"4" }), /750/);
    assert.equal(db.calls.length, 7);
    assert.ok(db.calls.every(c => c.user === "one"));
});

test("PostgreSQL errors roll back optimistic changes and release lock", async () => {
    const { db, store } = await setup(seed);
    for (const [code, text] of [["23503","失效"],["23505","重複"],["23514","750"],["42501","權限"]]) {
        db.response = { error: { code } };
        const pending = store.change("classify", { key, folder:"a" });
        assert.equal(store.state.links.size, 1);
        assert.ok(store.state.busy);
        await store.change("favorite", { key });
        assert.ok((await pending).includes(text));
        assert.equal(store.state.links.size, 0);
        assert.equal(store.state.items.size, 1);
        assert.ok(!store.state.busy);
    }
    for (const [table, quota] of [["favorites",250], ["collections",10], ["collection_items",750]]) {
        assert.ok(favoriteError({ code:"23514", message:"user_" + table + "_limit_reached" }).includes(String(quota)));
    }
});

test("stale writes, reads and expiry never expose another member's cache", async () => {
    const { db, store } = await setup(seed);
    let resolve;
    db.response = new Promise(done => { resolve = done; });
    const pending = store.change("favorite", { key:"pet:1" });
    const stale = store.connect(db, "two");
    await store.connect(mock(), "three");
    resolve({ data:item });
    await Promise.all([stale, pending]);
    assert.equal(store.state.user, "three");
    assert.equal(store.state.items.size, 0);
    db.response = { error: { code:"PGRST301" } };
    await store.connect(db, "one");
    await store.change("favorite", { key });
    assert.equal(store.state.status, "guest");
    assert.equal(store.state.folders.size, 0);
});
