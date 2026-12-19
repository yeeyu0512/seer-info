import test from "node:test";
import assert from "node:assert/strict";
import { createTrainingBuilds } from "../js/account/training-builds.js";
import { zeroStats } from "../js/seer-training-core.js";
import { createShareRestorer } from "../js/training/share-config.js";

const config = { v:1, pet:1, skin:2, nature:1, iv:31, ev:{...zeroStats(),atk:255,spd:255},
    team:zeroStats(), hp:20, year:true, mint:[3,null,4], suit:5, eye:6, title:7, mode:"PVP", awakened:true };
const input = {name:"方案",note:"備註",config};
const user = crypto.randomUUID();
const first = {...input, id:crypto.randomUUID(), user_id:user, revision:1};
const updated = {...first, revision:2};

function fixture() {
    const store = createTrainingBuilds(), calls = [], responses = [];
    const client = {};
    for (const method of ["from","insert","select","delete","eq","in","maybeSingle","single","order","rpc"]) {
        client[method] = (...args) => {
            calls.push([method,...args]);
            return ["maybeSingle","single","order","rpc"].includes(method) || method === "select" && args[0] === "id"
                ? responses.shift() : client;
        };
    }
    store.connect(client,user);
    return {store,client,calls,responses};
}

test("lazy list, same-pet copies, full v1 save and revision update", async () => {
    const {store,calls,responses} = fixture();
    assert.deepEqual(calls,[]);
    const copy = {...first,id:crypto.randomUUID()};
    responses.push({data:[]},{data:first},{data:[updated]},{data:copy});
    await store.load();
    assert.deepEqual(calls.at(-1),["order","updated_at",{ascending:false}]);
    assert.equal(await store.save(input),first);
    assert.deepEqual(calls.at(-3),["insert",input]);
    assert.equal(await store.save(input,first),updated);
    assert.deepEqual(calls.at(-1),["rpc","update_training_build",{
        p_id:first.id,p_expected_revision:1,p_name:input.name,p_note:input.note,p_config:config
    }]);
    await store.save(input);
    assert.deepEqual(store.state.rows,[copy,updated]);
    responses.push({data:[]},{data:[{id:first.id}]});
    await assert.rejects(store.remove(first.id),{kind:"missing"});
    assert.equal(store.state.rows.length,2);
    assert.equal(await store.remove(first.id),true);
    assert.deepEqual(store.state.rows,[copy]);
});

test("RPC requires one confirmed record, matching UUID, content, owner and next revision",async () => {
    const {store,responses} = fixture();
    for (const data of [null,[],[updated,updated],first,{...updated,id:crypto.randomUUID()},
        {...updated,user_id:"other"},{...updated,revision:3},{...updated,config:{...config,v:2,skills:[null,null,null,null]}},
        {...updated,config:{...config,iv:30}}]) {
        responses.push({data});
        await assert.rejects(store.save(input,first),{kind:"unconfirmed"});
        assert.deepEqual(store.state.rows,[]);
    }
    responses.push({data:{...updated,config:Object.fromEntries(Object.entries(config).reverse())}});
    assert.equal((await store.save(input,first)).revision,2);
});

test("invalid inputs never write, recoverable failures retain baseline and permit retry",async () => {
    const {store,responses,calls} = fixture();
    await assert.rejects(store.save({...input,config:{...config,v:2}}),{kind:"invalidConfig"});
    for (const patch of [{name:" "},{name:"字".repeat(31)},{note:"字".repeat(201)}])
        await assert.rejects(store.save({...input,...patch}),{kind:"invalid"});
    assert.equal(calls.length,0);
    responses.push({data:[first]});
    await store.load();
    responses.push({error:{code:"23514",message:"training_build_limit_reached"}});
    await assert.rejects(store.save(input),{kind:"limit"});
    for (const [code,kind] of [["23514","validation"],["40001","conflict"],["P0002","missing"],["fetch","network"]]) {
        responses.push({error:{code}});
        await assert.rejects(store.save(input,first),{kind});
        assert.deepEqual(store.state.rows,[first]);
        assert.equal(store.state.busy,null);
    }
    responses.push({data:updated});
    assert.equal(await store.save(input,first),updated);
});

test("session replacement and expiry discard stale reads, writes and private rows",async () => {
    const {store,responses,client} = fixture();
    const request = Promise.withResolvers();
    responses.push(request.promise);
    const pending = store.load();
    store.connect(client,"other");
    request.resolve({data:[first]});
    assert.equal(await pending,null);
    assert.deepEqual(store.state.rows,[]);
    store.connect(client,user);
    const write = Promise.withResolvers();
    responses.push(write.promise);
    const saving = store.save(input);
    await new Promise(resolve => setImmediate(resolve));
    store.connect(client);
    store.connect(client,user);
    write.resolve({data:first});
    assert.equal(await saving,null);
    assert.deepEqual(store.state.rows,[]);
    responses.push({data:[first]},{status:401,error:{message:"expired"}});
    await store.load();
    await assert.rejects(store.load(),{kind:"expired"});
    assert.equal(store.state.user,undefined);
    assert.deepEqual(store.state.rows,[]);
});

test("cloud restore reports success, failure and cancellation without replacing unsaved edits",async () => {
    let editor = "draft";
    const restorer = createShareRestorer({resolve:async c => {
        if (c.pet === 2) throw Error("offline");
        return c;
    },apply:c => { editor = c; },onStatus(){}});
    assert.equal(await restorer.restore({...config,v:2}),"error");
    assert.equal(await restorer.restore({...config,pet:2}),"error");
    const pending = restorer.restore(config);
    restorer.cancel();
    assert.equal(await pending,"cancelled");
    assert.equal(editor,"draft");
    assert.equal(await restorer.restore(config),"success");
    assert.deepEqual(editor,config);
});

test("private editor reads only the signed-in owner's exact UUID and revision", async () => {
    const {store,calls,responses} = fixture();
    await assert.rejects(store.readOne("invalid"),{kind:"missing"});
    assert.equal(calls.length,0);
    for (const data of [null,{...first,user_id:"other"},{...first,id:crypto.randomUUID()},{...first,revision:0}]) {
        responses.push({data});
        await assert.rejects(store.readOne(first.id),{kind:"missing"});
    }
    responses.push({data:first});
    assert.equal(await store.readOne(first.id),first);
    assert.deepEqual(calls.slice(-3),[["eq","user_id",user],["eq","id",first.id],["maybeSingle"]]);
    assert.equal(store.state.loaded,false);
});

test("set deletion ignores duplicates and unexpected IDs, locks writes and isolates account changes", async () => {
    const {store,calls,responses,client} = fixture();
    const rows = [first,...Array.from({length:99},()=>({...first,id:crypto.randomUUID()}))];
    responses.push({data:rows});
    await store.load();
    await assert.rejects(store.save(input),{kind:"limit"});
    const ids = [first.id,rows[1].id];
    responses.push({data:[first,first,rows[2]]});
    assert.deepEqual([...await store.removeMany(ids)],[first.id]);
    assert.equal(store.state.rows.length,99);
    assert.deepEqual(calls.slice(-3),[["eq","user_id",user],["in","id",ids],["select","id"]]);
    const request = Promise.withResolvers();
    responses.push(request.promise);
    const pending = store.removeMany([ids[1]]);
    await assert.rejects(store.removeMany([ids[1]]),{kind:"busy"});
    store.connect(client,"other");
    request.resolve({data:[rows[1]]});
    assert.equal(await pending,null);
    assert.deepEqual(store.state.rows,[]);
});

test("concurrent list reads share a session request and reopening checks fresh revisions", async () => {
    const {store,calls,responses} = fixture();
    const request = Promise.withResolvers();
    responses.push(request.promise,{data:[updated]});
    const a = store.load(), b = store.load();
    assert.equal(a,b);
    request.resolve({data:[first]});
    await a;
    assert.deepEqual(await store.load(),[updated]);
    assert.equal(calls.filter(([kind]) => kind === "order").length,2);
});
