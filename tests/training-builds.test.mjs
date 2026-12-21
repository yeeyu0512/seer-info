import test from "node:test";
import assert from "node:assert/strict";
import { createTrainingBuilds, shortUrl, fingerprint } from "../js/account/training-builds.js";
import { zeroStats } from "../js/seer-training-core.js";
import { createShareRestorer } from "../js/training/share-config.js";
import traits from "../data/training-traits.json" with {type:"json"};

const config = { v:1, pet:1, skin:2, nature:1, iv:31, ev:{...zeroStats(),atk:255,spd:255},
    team:zeroStats(), hp:20, year:true, mint:[3,null,4], suit:5, eye:6, title:7, mode:"PVP", awakened:true };
const input = {name:"方案",note:"備註",config};
const upgraded = {...config,v:6,skills:[null,null,null,null],fifthSkill:"auto",skillStone:null,gems:[null,null,null],trait:null};
const user = crypto.randomUUID();
const first = {...input,config:upgraded,pet_id:1,quota_slot:1,created_at:new Date().toISOString(),updated_at:new Date().toISOString(), id:crypto.randomUUID(), user_id:user, revision:1};
const updated = {...first, revision:2};

const code = "aBcD-123456789_0";
const privateShare = {build_id:first.id,share_code:code,visibility:"private",publication:null};

test("v6 trait edits, missing snapshot, retry and update use the correct RPC payload", async t => {
    const {store,calls,responses} = fixture();
    const selected = {...upgraded,trait:{id:49,star:0}};
    const raised = {...selected,trait:{id:49,star:5}};
    assert.equal(fingerprint(config),fingerprint(upgraded));
    assert.notEqual(fingerprint(selected),fingerprint(upgraded));
    assert.notEqual(fingerprint(raised),fingerprint(selected));
    assert.equal(fingerprint(raised),fingerprint({...raised,trait:{star:5,id:49}}));
    const fetch = t.mock.method(globalThis,"fetch",async () => new Response(null,{status:503}));
    await assert.rejects(store.save({...input,config:selected}),{kind:"invalidConfig"});
    assert.equal(calls.length,0);
    assert.deepEqual(selected.trait,{id:49,star:0});
    fetch.mock.mockImplementation(async () => Response.json(traits));
    responses.push({data:{build:{...first,config:selected},share:{...privateShare,visibility:"link"}}},
        {data:{...updated,config:raised}});
    const created = await store.save({...input,config:selected});
    assert.deepEqual(calls.at(-1)[2].p_config,selected);
    const edited = await store.save({...input,config:raised},created);
    assert.deepEqual(calls.at(-1)[2].p_config,raised);
    assert.equal(edited.revision,2);
    assert.equal(fetch.mock.callCount(),2);
    assert.equal(calls.length,2);
});

test("initial private share, publication errors, hidden state and session isolation",async () => {
    const {store,client,responses} = fixture();
    let calls = 0, result;
    client.rpc = (method,args) => ({abortSignal:async () => {
        if (method === "create_training_build") {
            assert.equal(args.p_visibility,"private");
            return {data:{build:first,share:privateShare}};
        }
        if (method === "get_training_build_shares") {
            calls++;
            return {data:[privateShare]};
        }
        assert.equal(method,"set_training_build_sharing");
        assert.deepEqual(args,{p_id:first.id,p_expected_revision:1,p_visibility:"public",p_public_name:"A",p_description:""});
        return result;
    }});
    await store.save({...input,visibility:"private"});
    assert.equal(calls,0);
    assert.equal(store.state.shares.get(first.id),privateShare);
    const publish = () => store.setSharing(first,"public"," A ","");
    for (const kind of ["limit_reached","hidden","profile_required","invalid_text","validation"]) {
        result = {error:{code:"23514",message:"training_publication_" + kind}};
        await assert.rejects(publish(),{kind});
    }
    const hidden = {...privateShare,publication:{status:"hidden"}};
    store.state.shares.set(first.id,hidden);
    for (const value of ["link","public"]) await assert.rejects(store.setSharing(first,value),{kind:"hidden"});
    assert.equal(shortUrl({...hidden,visibility:"link"}),undefined);
    store.state.shares.set(first.id,privateShare);
    const pending = Promise.withResolvers();
    result = pending.promise;
    const write = publish(), previous = store.state;
    await assert.rejects(store.save(input,first),{kind:"busy"});
    store.connect(client,crypto.randomUUID());
    pending.resolve({data:{...privateShare,visibility:"public",publication:{status:"published"}}});
    assert.equal(await write,null);
    assert.equal(previous.shares.size + store.state.shares.size,0);
});

test("anonymous short links wait for auth, reject private or missing data uniformly and cancel stale reads", async () => {
    const store = createTrainingBuilds();
    let data = {share_code:code,config,visibility:"link"}, count = 0;
    const client = {rpc(method,args) {
        count++;
        assert.equal(method,"get_shared_training_build");
        assert.deepEqual(args,{p_code:code});
        return {abortSignal:async () => ({data:await data})};
    }};
    const read = (value=code) => store.shared(value,new AbortController().signal);
    const request = read();
    assert.equal(count,0);
    store.connect(client);
    assert.deepEqual((await request).config,config);
    data = {...data,visibility:"public"};
    assert.deepEqual((await read()).config,config);
    data = {...data,visibility:"private"};
    await assert.rejects(read(),{kind:"unavailable"});
    store.connect(client,user);
    assert.deepEqual((await read()).config,config);
    data = null;
    await assert.rejects(read(),{kind:"unavailable"});
    await assert.rejects(read("bad"),{kind:"unavailable"});
    const pending = Promise.withResolvers();
    data = pending.promise;
    const stale = read();
    await Promise.resolve();
    store.connect(client,undefined,"logout");
    pending.resolve({share_code:code,config,visibility:"private"});
    await assert.rejects(stale,{name:"AbortError"});
});

function fixture() {
    const store = createTrainingBuilds(), calls = [], responses = [];
    const client = {};
    for (const method of ["from","insert","select","delete","eq","in","maybeSingle","single","order","rpc"]) {
        client[method] = (...args) => {
            if (args[0] === "get_training_build_shares") return {abortSignal:async () => ({data:[]})};
            calls.push([method,...args]);
            return ["maybeSingle","single","order","rpc"].includes(method) || method === "select" && args[0] === "id"
                ? responses.shift() : client;
        };
    }
    store.connect(client,user);
    return {store,client,calls,responses};
}

test("short restore rejects invalid config and ignores late responses and account changes", async () => {
    const applied = [], account = new AbortController(), slow = Promise.withResolvers();
    const lifetime = account.signal;
    const restorer = createShareRestorer({
        resolve:async () => ({}), apply:value => applied.push(value.pet), onStatus() {}
    });
    const pending = restorer.restore(() => slow.promise);
    assert.equal(await restorer.restore(async () => ({config,lifetime})),"success");
    slow.resolve({config:{...config,pet:2},lifetime});
    assert.equal(await pending,"cancelled");
    assert.equal(await restorer.restore(async () => ({config:{...config,v:5},lifetime})),"error");
    const change = restorer.restore(async () => ({config,lifetime}));
    account.abort();
    assert.equal(await change,"cancelled");
    assert.deepEqual(applied,[1]);
});

test("lazy list, same-pet copies, full v1 save and revision update", async () => {
    const {store,calls,responses} = fixture();
    assert.deepEqual(calls,[]);
    const copy = {...first,id:crypto.randomUUID()};
    const created = build => ({data:{build,share:{...privateShare,visibility:"link",build_id:build.id,share_code:build.id.slice(0,16)}}});
    responses.push({data:[]},created(first),{data:[updated]},created(copy));
    await store.load();
    assert.deepEqual(calls.at(-1),["order","updated_at",{ascending:false}]);
    assert.equal(await store.save(input),first);
    assert.deepEqual(calls.at(-1),["rpc","create_training_build",{p_name:input.name,p_note:input.note,p_config:upgraded,p_visibility:"link"}]);
    const original = store.state.shares.get(first.id);
    assert.equal(original.visibility,"link");
    assert.equal(await store.save(input,first),updated);
    assert.deepEqual(calls.at(-1),["rpc","update_training_build",{
        p_id:first.id,p_expected_revision:1,p_name:input.name,p_note:input.note,p_config:upgraded
    }]);
    await store.save(input);
    assert.deepEqual(store.state.rows,[copy,updated]);
    assert.equal(store.state.shares.get(first.id),original);
    assert.notEqual(store.state.shares.get(copy.id).share_code,original.share_code);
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
    responses.push({data:{...updated,config:Object.fromEntries(Object.entries(upgraded).reverse())}});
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

test("reject inconsistent creation and never retry uncertain creation",async () => {
    const {store,calls,responses} = fixture();
    const share = {...privateShare,visibility:"link"};
    for (const patch of [{build_id:user},{visibility:"private"},{share_code:"bad"},{publication:{status:"published"}}])
        responses.push({data:{build:first,share:{...share,...patch}}});
    for (const patch of [{revision:2},{user_id:crypto.randomUUID()},{quota_slot:null},{pet_id:3}])
        responses.push({data:{build:{...first,...patch},share}});
    responses.push({error:{message:"timeout"}});
    for (let i=0;i<9;i++) await assert.rejects(store.save(input),{kind:"unconfirmed"});
    assert.equal(calls.length,9);
    assert.ok(calls.every(call => call[1] === "create_training_build"));
    assert.equal(store.state.rows.length + store.state.shares.size,0);
});

test("reconcile publication text and status after response loss without replay",async () => {
    const {store,client} = fixture();
    store.state.shares.set(first.id,privateShare);
    const publication = {status:"published",public_name:"A",description:"B"};
    const item = {...privateShare,visibility:"public",publication};
    let actual, writes = 0;
    client.rpc = method => ({abortSignal:async () => {
        if (method === "get_training_build_shares") return {data:[actual]};
        writes++;
        if (writes === 1) throw Error("disconnect");
        return {data:null};
    }});
    let syncs = 0;
    client.functions = {async invoke() { syncs++; throw Error("offline"); }};
    const publish = () => store.setSharing(first,"public","A","B");
    actual = item;
    assert.equal(await publish(),item);
    assert.equal(syncs,1);
    for (const patch of [{public_name:"C"},{description:"D"},{status:"withdrawn"}]) {
        actual = {...item,publication:{...publication,...patch}};
        await assert.rejects(publish(),{kind:"pending"});
    }
    assert.equal(writes,4);
});

test("coalesce and retry share reads, ignore obsolete batches after creation or deletion",async () => {
    const {store,client,responses} = fixture();
    let result, reads = 0;
    const rpc = client.rpc;
    client.rpc = (method,...args) => method !== "get_training_build_shares" ? rpc(method,...args) :
        {abortSignal:() => { reads++; return result; }};
    result = {error:{}};
    await Promise.all([store.refreshShares(),store.refreshShares()]);
    assert.equal(reads,1);
    assert.equal(store.state.shareStatus,"failed");
    const other = {...first,id:crypto.randomUUID()};
    const published = {...privateShare,build_id:other.id,share_code:other.id.slice(0,16),visibility:"public",publication:{status:"published"}};
    result = {data:[published]};
    assert.ok(await store.refreshShares());
    store.state.rows = [other];
    for (const action of ["create","partial","create","single"]) {
        const pending = Promise.withResolvers();
        result = pending.promise;
        const stale = store.refreshShares();
        await Promise.resolve();
        if (action === "create") {
            responses.push({data:{build:first,share:{...privateShare,visibility:"link"}}});
            await store.save(input);
        } else {
            responses.push({data:[{id:first.id}]});
            if (action === "partial") await store.removeMany([first.id,other.id]);
            else await store.remove(first.id);
        }
        pending.resolve({data:[privateShare]});
        await stale;
        assert.equal(store.state.shares.get(first.id)?.visibility,action === "create" ? "link" : undefined);
        assert.equal(store.state.shares.get(other.id),published);
    }
    const session = store.state;
    store.connect(client,user);
    assert.equal(store.state,session);
    store.connect(client,undefined,"logout");
    const loggedOut = store.state;
    store.connect(client,undefined,"logout");
    assert.equal(store.state,loggedOut);
    assert.ok(session.lifetime.signal.aborted);
    assert.equal(session.shares.size,0);
});

test("a failed confirmation read allows manual recovery without another write or blocking CRUD",async () => {
    const {store,client,responses} = fixture();
    store.state.shares.set(first.id,privateShare);
    let writes = 0, offline = true;
    const rpc = client.rpc;
    client.rpc = (method,...args) => {
        if (method === "update_training_build") return rpc(method,...args);
        return {abortSignal:async () => {
            if (method === "set_training_build_sharing") {
                writes++;
                return {error:{message:"timeout"}};
            }
            if (offline) throw Error("offline");
            return {data:[{...privateShare,visibility:"link"}]};
        }};
    };
    await assert.rejects(store.setSharing(first,"link"),{kind:"pending"});
    assert.equal(store.state.shareStatus,"failed");
    assert.equal(store.state.shares.has(first.id),false);
    responses.push({data:updated});
    assert.equal(await store.save(input,first),updated);
    offline = false;
    assert.ok(await store.refreshShares());
    assert.equal(store.state.shares.get(first.id).visibility,"link");
    assert.equal(writes,1);
});
