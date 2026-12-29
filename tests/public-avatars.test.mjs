import test from "node:test";
import assert from "node:assert/strict";
import {createAvatarReader, syncPublicAvatar} from "../js/account/public-avatars.js";

const origin = "https://project.supabase.co";
test("Discord sync skips repeat page loads but retries failures and new logins", async t => {
    const cache = new Map();
    globalThis.sessionStorage = { getItem: k => cache.get(k) ?? null,
        setItem: (k,v) => cache.set(k,v), removeItem: k => cache.delete(k) };
    t.after(() => delete globalThis.sessionStorage);
    let calls = 0;
    const client = { functions: { async invoke() {
        return ++calls === 1 ? {error: true} : {data: {status: "fresh"}};
    }}};
    for (let i = 0; i < 5; i++) await syncPublicAvatar(client, "member", false, "login1");
    assert.equal(calls, 2);
    await syncPublicAvatar(client, "member", false, "login2");
    await syncPublicAvatar(client, "member", true, "login2");
    assert.equal(calls, 4);
});
const signed = origin + "/storage/v1/object/sign/public-author-avatars/a.png?token=example";

test("batch distinct authors and merge expired reads", async () => {
    const calls = [], ids = Array.from({length:25}, () => crypto.randomUUID());
    let time = 0;
    const read = createAvatarReader(() => ({supabaseUrl:origin, functions:{
        async invoke(name,{body}) {
            assert.equal(name,"public-author-avatars");
            calls.push(body.author_ids);
            return {data:{expires_in:300,items:body.author_ids.map(author_id => ({author_id,url:signed+time}))}};
        }
    }}), () => time);
    const results = await Promise.all([...ids,ids[0],"invalid"].map(read));
    assert.deepEqual(calls,[ids.slice(0,24),ids.slice(24)]);
    assert.equal(results[0].url,signed+"0");
    assert.equal(results[0],results[25]);
    assert.equal(results[26],undefined);
    time = 290000;
    assert.equal(await read(ids[0]),results[0]);
    time = 300000;
    const [a,b] = await Promise.all([read(ids[0]),read(ids[0])]);
    assert.equal(a,b);
    assert.equal(a.url,signed+time);
    assert.equal(calls.length,3);
});

test("reject provider URLs, wrong storage paths and unsigned images", async () => {
    const id = crypto.randomUUID();
    for (const url of ["https://lh3.googleusercontent.com/private","https://cdn.discordapp.com/avatars/private",
        signed.replace("https","http"),signed.replace(origin,origin+".invalid"),signed.split("?")[0],
        signed.replace("/sign/","/public/"),signed.replace("public-author-avatars","other")]) {
        const read = createAvatarReader(() => ({supabaseUrl:origin,functions:{
            invoke:async () => ({data:{items:[{author_id:id,url}],expires_in:300}})
        }}));
        assert.equal(await read(id),undefined);
    }
});

test("sync coalesces without forwarding identity and tolerates failure", async () => {
    const calls = [];
    const client = {functions:{async invoke(...args) { calls.push(args); throw Error("offline"); }}};
    await Promise.all([syncPublicAvatar(client,"member"),syncPublicAvatar(client,"member")]);
    assert.deepEqual(calls,[["sync-public-avatar",{body:{}}]]);
});
