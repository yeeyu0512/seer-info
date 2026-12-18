import { zeroStats } from "../js/seer-training-core.js";
import test from "node:test";
import assert from "node:assert/strict";
import {createTrainingPetIndex, searchTrainingPets} from "../js/training/pet-search.js";
import {createTrainingImages} from "../js/training/images.js";
import { canTrainPet, createTrainingPetEntry, parseTrainingPetId, trainingPetHref } from "../js/training/pet-entry.js";

const simplified = value => value.replaceAll("驚濤", "惊涛");
test("local training search keeps exact names first, supports aliases and full-width IDs", () => {
    const pets = [{id:3506,name:"惊涛海皇·波塞冬"},{id:2354,name:"波塞冬",searchAliases:["海神"]}];
    const find = createTrainingPetIndex(pets, simplified);
    assert.deepEqual(find("波塞冬").map(pet => pet.id), [2354,3506]);
    assert.deepEqual(find("波塞冬 驚濤"), [pets[0]]);
    assert.deepEqual(find("３５０６"), [pets[0]]);
    assert.deepEqual(find("海神"), [pets[1]]);
    assert.deepEqual(find(""), pets);
    assert.deepEqual(find("無符合項目"), []);
});
test("pet search normalizes separators and prioritizes exact matches", async () => {
    const pets = [{id:3506,name:"惊涛海皇·波塞冬"},{id:2354,name:"波塞冬"},{id:1,name:"其他"}];
    const fetchCached = async () => ({results:pets,count:3});
    assert.deepEqual((await searchTrainingPets("波塞冬",{fetchCached,simplified})).records.map(p => p.id),[2354,3506]);
    assert.deepEqual((await searchTrainingPets("驚濤海皇 波塞冬",{fetchCached,simplified})).records.map(p => p.id),[3506]);
    assert.deepEqual((await searchTrainingPets("波塞冬 驚濤",{fetchCached,simplified})).records.map(p => p.id),[3506]);
    let url;
    await searchTrainingPets("３５０６",{simplified,fetchCached:async value => { url = value; return pets[0]; }});
    assert.equal(url,"https://api.seerapi.com/v1/pet/3506");
});

class TestImage extends EventTarget {
    isConnected = true;
    complete = true;
    naturalWidth = 0;
    attrs = new Map();
    removeAttribute(name) { if (name === "src") this.src = ""; else this.attrs.delete(name); }
    getAttribute(name) { return name === "src" ? this.src : (this.attrs.get(name) ?? null); }
    hasAttribute(name) { return this.attrs.has(name); }
    setAttribute(name, value) { this.attrs.set(name, value); }
    fail() { this.dispatchEvent(new Event("error")); }
}
const image = () => new TestImage();
test("skin 702 uses pet 164 only for its thumbnail", async () => {
    const images = createTrainingImages({simplified,fetchCached:async () => ({results:[]})});
    const skin = {id:702,name:"闪光皮皮",pet:{id:4732},category:{id:0}};
    const head = image(), body = image();
    images.set(head,{id:1400702,skin});
    images.set(body,{id:1400702,skin,kind:"body"});
    assert.equal(head.src,"https://newseer.61.com/web/monster/head/164.png");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(body.src,"https://newseer.61.com/web/monster/body/1400702.png");
});
test("original skin uses exact-name pet image and shares the lookup", async () => {
    let requests = 0;
    const images = createTrainingImages({simplified,fetchCached:async () => {requests++; return {results:[{id:2354,name:"波塞冬"},{id:3506,name:"惊涛海皇·波塞冬"}]}; }});
    const skin = {id:859,name:"波塞冬",pet:{id:3506},category:{id:0}};
    const head = image(),body = image();
    images.set(head,{id:1400859,skin}); images.set(body,{id:1400859,skin,kind:"body"});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(head.src,"https://newseer.61.com/web/monster/head/2354.png");
    assert.equal(body.src,"https://newseer.61.com/web/monster/body/2354.png");
    assert.equal(requests,1);
});
test("late image fallback cannot replace a newly selected appearance", async () => {
    let finish;
    const images = createTrainingImages({simplified,fetchCached:() => new Promise(resolve => {finish = resolve;})});
    const img = image();
    images.set(img,{id:1400859,skin:{name:"波塞冬",category:{id:0}}});
    images.set(img,{id:523});
    finish({results:[{id:2354,name:"波塞冬"}]});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(img.src,"https://newseer.61.com/web/monster/head/523.png");
});
test("failed skin images retry the same path before trying the existing original image fallback", async t => {
    t.mock.timers.enable({apis:["setTimeout"]});
    const images = createTrainingImages({simplified,fetchCached:async () => ({results:[{id:2354,name:"波塞冬"}]})});
    const img = image(); images.set(img,{id:1400859,skin:{name:"波塞冬"}});
    img.fail();
    t.mock.timers.tick(300);
    assert.equal(img.src,"https://newseer.61.com/web/monster/head/1400859.png?skin_retry=1");
    img.fail();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(img.src,"https://newseer.61.com/web/monster/head/2354.png");
    img.fail();
    t.mock.timers.tick(300);
    assert.equal(img.src,"https://newseer.61.com/web/monster/head/2354.png?skin_retry=1");
    img.fail();
    assert.equal(img.hidden,true);
});
test("clearing a pet invalidates pending skin images", async () => {
    let finish;
    const images = createTrainingImages({simplified,fetchCached:() => new Promise(resolve => {finish = resolve;})});
    const img = image(); images.set(img,{id:1400859,skin:{name:"波塞冬",category:{id:0}}});
    images.clear(img); finish({results:[{id:2354,name:"波塞冬"}]});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(img.hidden,true); assert.equal(img.src,"");
});
test("training resolves original artwork from the existing pet snapshot", async () => {
    let requests = 0;
    const images = createTrainingImages({simplified,
        getSnapshot: async () => ({pets:[{id:2354,name:"波塞冬"}]}),
        fetchCached: async () => { requests++; return {results:[]}; }
    });
    const img = image();
    images.set(img,{id:1400859,skin:{name:"波塞冬",category:{id:0}}});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests,0);
    assert.equal(img.src,"https://newseer.61.com/web/monster/head/2354.png");
});

const pet = id => ({ id, base_stats: { ...zeroStats(), hp: 155 } });

test("catalog link transfers the exact form in a relative, pet-only URL", () => {
    assert.equal(trainingPetHref(pet(3311)), "training.html?pet=3311");
    assert.equal(trainingPetHref(pet(13311)), "training.html?pet=13311");
    assert.equal(new URL(trainingPetHref(pet(13311)), "https://example.test/seer-info/pet.html").pathname, "/seer-info/training.html");
    for (const id of ["", "0", "01", "1e2", " 2 ", "-1", "123456789", "4&build=a"]) assert.equal(parseTrainingPetId(id), null);
    for (const record of [null, {}, { ...pet(3311), is_hidden: true }, { id: 3311, base_stats: { hp: 155 } }]) {
        assert.equal(canTrainPet(record), false);
        assert.equal(trainingPetHref(record), null);
    }
});

test("newer entry or direct user selection cancels stale requests; errors remain editable", async () => {
    const chosen=[], statuses=[], requests=[];
    const entry=createTrainingPetEntry({
        fetchPet: id => new Promise((resolve, reject) => requests.push({id, resolve, reject})),
        selectPet: record => chosen.push(record.id),
        onStatus: (_,state) => statuses.push(state)
    });
    const old=entry.restore("3311"), sp=entry.restore("13311");
    assert.deepEqual(requests.map(r=>r.id),[3311,13311]);
    requests[1].resolve(pet(13311)); await sp;
    requests[0].resolve(pet(3311)); await old;
    assert.deepEqual(chosen,[13311]);
    const cancelled=entry.restore("3311");
    entry.cancel(); requests[2].resolve(pet(3311)); await cancelled;
    assert.equal(statuses.at(-1),"cancelled");
    const failed=entry.restore("3311");
    requests[3].reject(new Error("temporary")); await failed;
    assert.equal(statuses.at(-1),"error");
    const mismatched=entry.restore("3311");
    requests[4].resolve(pet(13311)); await mismatched;
    assert.equal(statuses.at(-1),"error");
    await entry.restore("bad");
    assert.equal(statuses.at(-1),"error");
    assert.equal(requests.length,5);
    assert.deepEqual(chosen,[13311]);
});
