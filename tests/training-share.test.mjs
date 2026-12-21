import test from "node:test";
import assert from "node:assert/strict";
import { toV7, checkConfigSize, encodeShareConfig, decodeShareConfig, createShareUrl, resolveShareConfig, createShareRestorer, MAX_BUILD_LENGTH } from "../js/training/share-config.js";
import { calculateTraining, zeroStats } from "../js/seer-training-core.js";
import { createSuitEyeDetector } from "../js/training/suit-equipment.js";
import { createNavigation } from "../js/app/navigation.js";
import traits from "../data/training-traits.json" with {type:"json"};
import { resolveTrait, availableStars, validateTraitSnapshot } from "../js/data/training-traits.js";

const config = () => ({v:1,pet:1,skin:2,nature:1,iv:31,ev:{...zeroStats(),atk:255,spd:255},team:zeroStats(),hp:20,year:true,mint:[3,null,4],suit:5,eye:6,title:7,mode:"PVP",awakened:true});
const stats = value => Object.fromEntries(Object.keys(zeroStats()).map(key => [key,value]));

test("v6 counts UTF-8 and PostgreSQL jsonb separator spaces", () => {
    // {"x": "界", "y": ""} is 21 bytes in jsonb::text.
    const sample = n => ({x:"界",y:"a".repeat(n)});
    const limit = 2048 - Buffer.byteLength('{"x": "界", "y": ""}');
    assert.doesNotThrow(() => checkConfigSize(sample(limit)));
    assert.throws(() => checkConfigSize(sample(limit+1)), /過長/);
    assert.doesNotThrow(() => checkConfigSize({x:",:".repeat(1019)}));
});

test("v6 rejects malformed or unknown traits and preserves other equipment", () => {
    const base = {...toV7(config()),v:6};
    const {trait,...missing} = base;
    assert.equal(trait,null);
    assert.throws(() => encodeShareConfig(missing));
    for (const trait of [undefined,[],{}, {id:1}, {id:49,stars:0}, {id:1,star:0,name:"x"},
        ...[-1,0,51,2187,99999999,100000000,"1",1.5].map(id => ({id,star:0})),
        ...[-1,6,1.5,"0",null].map(star => ({id:50,star}))]) {
        const bad = {...base,trait};
        assert.throws(() => encodeShareConfig(bad));
        assert.throws(() => decodeShareConfig(Buffer.from(JSON.stringify(bad)).toString("base64url")));
    }
    const build = {...base,trait:{id:1,star:0},skills:[12,null,null,null],
        gems:[{id:1800010,skillId:12},null,null],
        skillStone:{slot:1,id:1,attackType:"physical",effectId:null}};
    assert.deepEqual(decodeShareConfig(encodeShareConfig(build)),build);
});

test("all 300 v6 choices resolve from one snapshot, failed restore is atomic and retryable", async t => {
    let requests = 0, applied = false;
    t.mock.method(globalThis,"fetch",async url => {
        assert.match(String(url),/\/data\/training-traits.json$/);
        return ++requests === 1 ? new Response(null,{status:503}) : Response.json(traits);
    });
    const base = {...toV7(config()),v:6};
    const build = {...base,trait:{id:49,star:0}};
    const messages = [];
    const restorer = createShareRestorer({resolve:c => resolveShareConfig(c,dependencies(records())),
        apply:() => { applied = true; },onStatus:m => messages.push(m)});
    assert.equal(await restorer.restore(build),"error");
    assert.match(messages.at(-1),/通用特性資料載入失敗/);
    assert.equal(applied,false);
    const [a,b] = await Promise.all([resolveShareConfig(build,dependencies(records())),
        resolveShareConfig(base,dependencies(records()))]);
    assert.deepEqual(a.stats,b.stats);
    assert.equal(b.trait,null);
    assert.equal(a.trait.star,0);
    const seen = new Set();
    for (const {id,levels,name,kind} of traits.traits) {
        for (const {stars:star,effectId,description} of levels) {
            const config = {...base,trait:{id,star}};
            const decoded = decodeShareConfig(encodeShareConfig(config));
            assert.deepEqual(decoded,config);
            const record = await resolveTrait(decoded.trait);
            assert.deepEqual([record.id,record.star,record.name,record.description,record.special],
                [id,star,name,description,kind === "chipOnly"]);
            if (record.note) {
                assert.doesNotMatch(record.note,/BWIKI|尚未實機驗證/);
            }
            seen.add(effectId);
        }
    }
    assert.equal(seen.size,300);
    assert.equal(requests,2);
    const note = async (id,star) => (await resolveTrait({id,star})).note;
    assert.match(await note(18,4),/9%/);
    assert.match(await note(21,0),/0\.3%/);
    for (const [star,n] of [0,6,7,8,9,10].entries())
        assert.equal(await note(42,star),"群體攻擊增傷 "+n+"%，由於組隊戰下線，該特性已無實際作用。");
    assert.equal(await note(37,3),"");
    assert.match(await note(37,5),/80 點/);
    assert.equal(await note(50,0),"");
    const copy = structuredClone(traits);
    copy.traits[48].levels.pop();
    assert.deepEqual(availableStars(copy.traits[48]),[0,1,2,3,4]);
    assert.throws(() => validateTraitSnapshot(copy));
    const swapped = structuredClone(traits);
    swapped.traits[0].name = "其他";
    assert.throws(() => validateTraitSnapshot(swapped));
});
const records = () => ({
    "pet/1":{id:1,name:"精靈",base_stats:stats(100),advance:{id:9}},
    "pet_skin/2":{id:2,name:"皮膚",pet:{id:1}},
    "nature/1":{id:1,name:"個性",attributes:{atk:10,sp_atk:-10}},
    "mintmark/3":{id:3,name:"刻印",max_attr_value:stats(10),mintmark_class:{id:1},pet:[{id:1}]},
    "mintmark/4":{id:4,name:"刻印2",max_attr_value:stats(20),mintmark_class:{id:1}},
    "suit/5":{id:5,name:"套裝",equips:[{id:8}],bonus:{attribute:{...stats(10),percent:true}}},
    "equip/8":{id:8,name:"部件",part_type:{id:2}},
    "equip/6":{id:6,name:"目鏡",part_type:{id:1},bonus:{attribute:stats(5)}},
    "title/7":{id:7,name:"稱號",attr_bonus:stats(5)},
    "pet_advance/9":{id:9,base_stats:stats(120)}
});
const dependencies = data => {const fetchCached = async url => {const key=url.split("/v1/")[1]; if (!data[key]) throw new Error("API 無法取得資料"); return data[key];}; return {fetchCached,suitHasEye:createSuitEyeDetector(fetchCached),loadNatures:async () => Object.values(data).filter(item => item.attributes)};};

test("share round trips every field and drops unrelated URL information",() => {
    for (const mode of ["base","PVE","PVP"]) { const c={...config(),mode}; assert.deepEqual(decodeShareConfig(encodeShareConfig(c)),c); }
    const url=new URL(createShareUrl("https://example.com/seer-info/?token=secret&tab=home#auth",config()));
    assert.equal(url.pathname,"/seer-info/training.html"); assert.equal(url.searchParams.has("tab"),false);
    assert.deepEqual([...url.searchParams.keys()],["build"]); assert.equal(url.hash,"");
});
test("lonely nature ID zero can be shared and restored",async () => {
    const c={...config(),nature:0},data=records(),applied=[],messages=[];
    data["nature/0"]={id:0,name:"孤獨",attributes:{atk:10,def:-10}};
    const url=new URL(createShareUrl("https://example.com/seer-info/",c));
    const encoded=url.searchParams.get("build");
    assert.deepEqual(decodeShareConfig(encoded),toV7(c));
    const restorer=createShareRestorer({
        resolve:value => resolveShareConfig(value,dependencies(data)),
        apply:(value,resolved) => applied.push({value,resolved}),
        onStatus:message => messages.push(message)
    });
    await restorer.restore(encoded);
    assert.equal(applied.length,1);
    assert.deepEqual(applied[0].value,toV7(c));
    assert.deepEqual(applied[0].resolved.nature,data["nature/0"]);
    assert.match(messages.at(-1),/已開啟分享副本/);
});
test("malformed, oversized, unsupported and out-of-range configurations are rejected",() => {
    for (const encoded of ["", "%%%", "a".repeat(MAX_BUILD_LENGTH+1),btoa("null"),btoa("{")]) assert.throws(() => decodeShareConfig(encoded));
    for (const patch of [{v:2},{iv:32},{iv:1.5},{hp:21},{pet:-1},{pet:0},{nature:-1},{nature:null},{nature:"0"},{nature:0.5},{nature:100000000},{year:1},{mode:"unknown"},{mint:[1,2]},{ev:{...zeroStats(),atk:255,spd:255,hp:1}},{team:{...zeroStats(),hp:31}},{team:{...zeroStats(),spd:-1}},{ev:{...zeroStats(),atk:256}},{personal:"secret"}]) assert.throws(() => encodeShareConfig({...config(),...patch}));
});
test("full restore resolves skin, slot order, equipment, awakening and recomputes editable results",async () => {
    const data=records(), applied=[],messages=[];
    const restorer=createShareRestorer({resolve:c => resolveShareConfig(c,dependencies(data)),onStatus:m => messages.push(m),apply:(c,r) => {
        applied.push({c,r});
        const result=calculateTraining({race:r.advance.base_stats,ev:c.ev,iv:c.iv,nature:r.nature.attributes,sources:[{stats:stats(50),modes:["PVE","PVP"]}],suit:{stats:r.suit.bonus.attribute,modes:["PVE","PVP"]},hpTraining:c.hp});
        assert.deepEqual(r.stats,result);
        assert.equal(result.PVP.hp,494);
        c.ev.atk=0;
        assert.ok(calculateTraining({race:r.advance.base_stats,ev:c.ev,iv:c.iv,nature:r.nature.attributes}).base.atk < result.base.atk);
    }});
    await restorer.restore(encodeShareConfig(config()));
    assert.equal(applied.length,1); assert.deepEqual(applied[0].r.mint.map(r => r?.id ?? null),[3,null,4]);
    assert.equal(applied[0].r.skin.id,2); assert.equal(applied[0].r.eye.id,6); assert.equal(applied[0].r.title.id,7);
    assert.match(messages.at(-1),/已開啟分享副本/);
});
test("API failures and special restrictions fail before applying any state",async () => {
    for (const mutate of [d=>delete d["pet/1"],d=>d["pet_skin/2"].pet.id=9,d=>d["equip/8"].part_type.id=1,d=>d["equip/6"].part_type.id=2,d=>d["mintmark/3"].pet=[{id:9}],d=>delete d["pet/1"].advance,d=>delete d["pet_advance/9"].base_stats,d=>d["title/7"].attr_bonus.percent=true]) {
        const d=records();mutate(d);await assert.rejects(resolveShareConfig(config(),dependencies(d)));
    }
    await assert.rejects(resolveShareConfig({...config(),mint:[3,4,3]},dependencies(records())),/同系列/);
});
test("late restores and cancelled restores cannot replace newer selections",async () => {
    const pending=[],applied=[],messages=[];
    const restorer=createShareRestorer({resolve:c => new Promise(resolve=>pending.push(()=>resolve(c))),apply:c=>applied.push(c.pet),onStatus:m=>messages.push(m)});
    const old=restorer.restore(encodeShareConfig(config()));
    const next=restorer.restore(encodeShareConfig({...config(),pet:2}));pending[1]();await next;pending[0]();await old;
    assert.deepEqual(applied,[2]);
    const cancelled=restorer.restore(encodeShareConfig(config()));restorer.cancel();pending[2]();await cancelled;
    assert.deepEqual(applied,[2]);
    assert.match(messages.at(-1),/停止還原/);
    await restorer.restore("bad!");assert.match(messages.at(-1),/還原失敗/);
});

test("shared training restores embedded advance stats without an advance request", async () => {
    const data = records();
    data["pet/1"].advance = {id:9,base_stats:{...stats(120),total:720}};
    delete data["pet_advance/9"];
    const restored = await resolveShareConfig(config(),dependencies(data));
    assert.deepEqual(restored.advance,data["pet/1"].advance);
});

test("related SP form restores the original form's skin without changing its own pet or stats", async () => {
    const data = records();
    data["pet/3311"] = {id:3311,name:"聖光靈神",base_stats:stats(100)};
    data["pet/13311"] = {id:13311,name:"聖光靈神SP",base_stats:stats(120)};
    data["pet_skin/2"] = {id:2,name:"原型態皮膚",pet:{id:3311}};
    const build = {...config(),mint:[null,null,null],suit:null,eye:null,title:null,awakened:false};
    for (const id of [3311,13311]) {
        const resolved = await resolveShareConfig({...build,pet:id},dependencies(data));
        assert.deepEqual(resolved.pet,data[`pet/${id}`]);
        assert.deepEqual(resolved.skin,data["pet_skin/2"]);
    }
    await assert.rejects(resolveShareConfig(build,dependencies(data)),/皮膚不屬於此精靈/);
});

test("direct routes, reload, history and tab switches coordinate build restoration",() => {
    const previousWindow=globalThis.window, previousDocument=globalThis.document;
    const element=()=>({hidden:true,querySelectorAll:()=>[],classList:{toggle(){}},setAttribute(){}});
    const elements=new Map(), listeners={},calls=[],entries=[];
    globalThis.document={getElementById:id=>{if (!elements.has(id)) elements.set(id,element());return elements.get(id);}};
    const location={href:"https://example.com/?tab=training&build=encoded",get search(){return new URL(this.href).search;}};
    globalThis.window={location,history:{pushState(_state,_title,url){entries.push(location.href);location.href=url.href;}},addEventListener:(type,callback)=>listeners[type]=callback};
    try {
        const navigation=createNavigation({primaryMainTabs:[],seerLookup:{getMode:()=>"pet",setMode(){},browseLatestIfEmpty(){}},sealEncyclopediaSection:element(),seerMintmarks:{load(){}},suitEncyclopediaSection:element(),seerSuits:{load(){}},typeChartSection:element(),trainingSection:element(),seerTraining:{load:()=>calls.push("load"),restoreBuild:build=>calls.push(build),restorePet:id=>calls.push("pet:"+id),cancelRestore:()=>calls.push("cancel")},encyclopediaSubTabs:element(),loadCurrentCompetitivePool(){}});
        navigation.restoreRouteFromUrl({initial:true});assert.deepEqual(calls,["load","encoded"]);
        navigation.restoreRouteFromUrl({initial:true});assert.equal(calls.at(-1),"encoded");
        navigation.activateTab("seer-lookup-section");assert.equal(new URL(location.href).searchParams.has("build"),false);assert.equal(new URL(location.href).searchParams.get("tab"),"pet");
        const forward=location.href;location.href=entries[0];listeners.popstate();assert.equal(calls.at(-1),"encoded");
        location.href=forward;listeners.popstate();assert.equal(calls.at(-1),"cancel");
        navigation.activateTab("training-section");assert.equal(new URL(location.href).searchParams.has("build"),false);
        location.href="https://example.com/?tab=training&build=encoded";navigation.activateTab("about-section");assert.equal(new URL(location.href).searchParams.has("build"),false);
        location.href="https://example.com/?tab=training&pet=13311";navigation.restoreRouteFromUrl();
        assert.equal(calls.at(-1),"pet:13311");
        location.href="https://example.com/?tab=training&pet=13311&build=encoded";navigation.restoreRouteFromUrl();
        assert.equal(calls.at(-1),"encoded");
        navigation.activateTab("seer-lookup-section");
        assert.equal(new URL(location.href).searchParams.has("pet"),false);
    } finally {globalThis.window=previousWindow;globalThis.document=previousDocument;}
});

test("v2 preserves sparse slot order and accepts only four unique IDs or nulls", () => {
    const build = {...config(), v:2, skills:[99999999,null,1,null]};
    assert.deepEqual(decodeShareConfig(encodeShareConfig(build)), build);
    for (const skills of [null, {}, [], Array(4), [1,2,3], [1,2,3,4,5], [1,null,1,null],
        ...[0,-1,1.5,100000000,"1",{},true,undefined].map(id => [null,id,null,null])])
        assert.throws(() => encodeShareConfig({...build, skills}));
    assert.throws(() => encodeShareConfig({...build,v:1}));
    assert.throws(() => encodeShareConfig({...build,fifth:2}));
});

test("v1 and empty v2 compare equally without changing the stored config", async () => {
    const { fingerprint } = await import("../js/account/training-builds.js");
    const original = config(), empty = {...original,v:2,skills:Array(4).fill(null)};
    assert.equal(fingerprint(original),fingerprint(empty));
    assert.deepEqual(original,config());
    const equipped = {...empty,skills:[1,null,null,null]};
    assert.notEqual(fingerprint(original),fingerprint(equipped));
    assert.notEqual(fingerprint(equipped),fingerprint({...equipped,skills:[null,1,null,null]}));
    assert.deepEqual((await resolveShareConfig(original,dependencies(records()))).skills.slots,empty.skills);
});

test("restore validates special, awakened and fifth references before applying any edit", async () => {
    const data = records(), pet = data["pet/1"];
    pet.skill = [
        {skill:{id:1},is_special:true}, {skill:{id:2},is_advanced:true},
        {skill:{id:3},is_fifth:true}, {skill:{id:4},is_fifth:true,is_advanced:true}
    ];
    const repository = {
        fetchSeerPetInfo: async () => pet,
        getPetCatalogSnapshot: async () => ({skins:[data["pet_skin/2"]]}),
        fetchSeerPetRelatedRecords: async refs => refs.map(({skill}) => ({record:{...skill,name:"技能"}}))
    };
    const build = {...config(),v:2,skills:[2,null,1,null]};
    const resolve = value => resolveShareConfig(value,{...dependencies(data),repository});
    const {skills} = await resolve(build);
    assert.deepEqual(skills.slots.map(row => row?.id ?? null),build.skills);
    assert.deepEqual([...skills.fifth.keys()],[3,4]);
    const base = {...build,awakened:false};
    assert.deepEqual([...(await resolve({...base,skills:[null,null,1,null]})).skills.fifth.keys()],[3]);
    await assert.rejects(resolve(base));
    for (const id of [3,4,99]) await assert.rejects(resolve({...build,skills:[id,null,null,null]}));
    repository.fetchSeerPetRelatedRecords = async () => [];
    let applied = false;
    const restorer = createShareRestorer({resolve,apply:()=>{ applied=true; },onStatus:()=>{}});
    assert.equal(await restorer.restore(build),"error");
    assert.equal(applied,false);
    assert.deepEqual(build.skills,[2,null,1,null]);
});

test("v3 requires an explicit fifth choice and preserves auto, none and selected IDs", async () => {
    const { fingerprint } = await import("../js/account/training-builds.js");
    const old = {...config(), v:2, skills:[7,null,null,null]};
    const build = {...old, v:3, fifthSkill:"auto"};
    assert.equal(fingerprint(old),fingerprint(build));
    assert.notEqual(fingerprint(build),fingerprint({...build,fifthSkill:null}));
    assert.notEqual(fingerprint(build),fingerprint({...build,fifthSkill:1}));
    for (const fifthSkill of ["auto",null,1,99999999]) {
        const value = {...build,fifthSkill};
        assert.deepEqual(decodeShareConfig(encodeShareConfig(value)),value);
    }
    for (const fifthSkill of [undefined,"","1","none",false,{},[],7,0,-1,2.1,100000000])
        assert.throws(() => encodeShareConfig({...build,fifthSkill}));
    assert.throws(() => encodeShareConfig({...old,v:3}));
    assert.throws(() => encodeShareConfig({...build,v:2}));
});

test("v3 restores only an eligible fifth skill and batches its lookup with ordinary skills",async () => {
    const data = records(), pet = data["pet/1"];
    pet.skill = [{skill:{id:7}}, {skill:{id:8},is_fifth:true}, {skill:{id:9},is_advanced:true,is_fifth:true}];
    const calls = [];
    const repository = {
        fetchSeerPetInfo: async () => pet,
        getPetCatalogSnapshot: async () => ({skins:[data["pet_skin/2"]]}),
        fetchSeerPetRelatedRecords: async refs => {
            calls.push(refs.map(r => r.skill.id));
            return refs.map(({skill}) => ({record:{...skill,name:"技能"}}));
        }
    };
    const build = {...config(),v:3,skills:[7,null,null,null],fifthSkill:9};
    const resolve = value => resolveShareConfig(value,{...dependencies(data),repository});
    assert.equal((await resolve(build)).skills.selectedFifth.id,9);
    assert.deepEqual(calls,[[7,9]]);
    assert.equal((await resolve({...build,fifthSkill:null})).skills.choice,null);
    assert.deepEqual(calls[1],[7]);
    await assert.rejects(resolve({...build,awakened:false}));
    await assert.rejects(resolve({...build,fifthSkill:123}));
    await assert.rejects(resolve({...build,skills:[null,null,null,null],fifthSkill:7}));
    repository.fetchSeerPetRelatedRecords = async () => [{record:{id:7,name:"技能"}}];
    await assert.rejects(resolve(build));
});

test("v4 requires one nullable stone, disjoint slots and independent ID namespaces", async () => {
    const { fingerprint } = await import("../js/account/training-builds.js");
    const old = {...config(),v:3,skills:[5,null,null,null],fifthSkill:6};
    const stone = {slot:3,id:5,attackType:"physical",effectId:1};
    const build = {...old,v:4,skillStone:stone};
    assert.equal(fingerprint(old),fingerprint({...build,skillStone:null}));
    for (const skillStone of [null,stone,{...stone,slot:1,attackType:"special",effectId:null}]) {
        const value = {...build,skillStone};
        assert.deepEqual(decodeShareConfig(encodeShareConfig(value)),value);
    }
    for (const patch of [{slot:2},{effectId:null},{attackType:"special"},{id:6}])
        assert.notEqual(fingerprint(build),fingerprint({...build,skillStone:{...stone,...patch}}));
    for (const patch of [{slot:0},{slot:-1},{slot:4},{slot:2.5},{id:0},{id:100000000},{attackType:"other"},
        {effectId:0},{effectId:1.1},{effectId:"1"},{effectId:100000000},{extra:true}])
        assert.throws(() => encodeShareConfig({...build,skillStone:{...stone,...patch}}));
    for (const skillStone of [false,[],{},undefined,{slot:3,id:5,attackType:"physical"}])
        assert.throws(() => encodeShareConfig({...build,skillStone}));
    assert.throws(() => encodeShareConfig({...old,v:4}));
    assert.throws(() => encodeShareConfig({...build,fifthSkill:5}));
    for (const v of [1,2,3]) assert.throws(() => encodeShareConfig({...build,v,skillStone:null}));
});

test("v4 resolves the stone's own option and retains explicit fifth choices", async t => {
    const {readFile} = await import("node:fs/promises");
    const {validateStones} = await import("../js/data/training-snapshot.js");
    const {stoneRecord} = await import("../js/training/skill-loadout.js");
    const snapshot = validateStones(JSON.parse(await readFile(new URL("../data/training-stones.json",import.meta.url))));
    const {getSkillStoneTypes} = await import("../js/types/core.js");
    assert.deepEqual(new Set(snapshot.stones.map(row => row.type.id)),new Set(getSkillStoneTypes().map(type => type.id)));
    assert.throws(() => validateStones({...snapshot,stones:snapshot.stones.slice(1)}));
    t.mock.method(globalThis,"fetch",async () => Response.json(snapshot));
    const data = records();
    data["pet/1"].skill = [{skill:{id:5},is_fifth:true}];
    const repository = {
        fetchSeerPetInfo:async () => data["pet/1"],
        getPetCatalogSnapshot:async () => ({skins:[data["pet_skin/2"]]}),
        fetchSeerPetRelatedRecords:async () => [{record:{id:5,name:"第五技能"}}]
    };
    const stone = {slot:1,id:5,attackType:"special",effectId:1};
    const resolve = (skillStone,fifthSkill=5) => resolveShareConfig({...config(),v:4,
        skills:[null,null,null,null],fifthSkill,skillStone},{...dependencies(data),repository});
    const {skills} = await resolve(stone);
    assert.equal(skills.selectedFifth.id,5);
    assert.equal(skills.slots[1].name,"草石之力-S");
    assert.equal(skills.slots[1].category.id,2);
    assert.match(skills.slots[1].info,/中毒/);
    assert.equal((await resolve(stone,null)).skills.choice,null);
    await assert.rejects(resolve({...stone,id:99999999}));
    await assert.rejects(resolve({...stone,effectId:99999999}));
    for (const row of snapshot.stones) {
        const record = stoneRecord(row,{attackType:"physical",effectId:null});
        assert.match(record.name,/^[^级系]+石之力-[SABCD]$/);
        assert.equal(record.info,"無額外效果");
        for (const effect of row.effects)
            assert.equal(stoneRecord(row,{...stone,effectId:effect.id}).info,effect.info);
    }
});

test("v5 resolves gems once, validates ordinary skills and preserves legacy stats", async t => {
    const {readFile} = await import("node:fs/promises");
    const {fingerprint} = await import("../js/account/training-builds.js");
    const data = records();
    data["pet/1"].skill = [{id:123},{id:456,is_fifth:true}];
    const deps = {...dependencies(data),repository:{
        fetchSeerPetInfo:async () => data["pet/1"],
        getPetCatalogSnapshot:async () => ({skins:[data["pet_skin/2"]]}),
        fetchSeerPetRelatedRecords:async refs => refs.map(({id}) => ({record:{id,name:"技能"+id}}))
    }};
    let reads = 0;
    t.mock.method(globalThis,"fetch",async url => {
        assert.match(String(url),/data\/training-gems.json$/);
        reads++;
        return new Response(await readFile("data/training-gems.json"));
    });
    const legacy = config();
    const empty = {...legacy,v:5,skills:[null,null,null,null],skillStone:null,fifthSkill:"auto",gems:[null,null,null]};
    assert.equal(fingerprint(legacy),fingerprint(empty));
    const baseline = await resolveShareConfig(legacy,deps);
    for (let v=1;v<=4;v++) {
        const old = {...legacy,v};
        if (v>=2) old.skills = empty.skills;
        if (v>=3) old.fifthSkill = "auto";
        if (v>=4) old.skillStone = null;
        assert.deepEqual((await resolveShareConfig(old,deps)).gems,empty.gems);
        assert.equal(fingerprint(old),fingerprint(empty));
    }
    assert.equal(reads,0);
    const a = {id:1800010,skillId:123}, b = {id:1800205,skillId:null};
    const build = {...empty,skills:[123,null,null,null],fifthSkill:456,gems:[a,null,b]};
    assert.deepEqual(decodeShareConfig(encodeShareConfig(build)),build);
    assert.notEqual(fingerprint(build),fingerprint({...build,gems:empty.gems}));
    for (const gems of [[],[a,null],[a,b,null],[a,null,a],[{...a,x:1},null,b],[{id:a.id},null,b],
        [{...a,skillId:456},null,b],[{...a,skillId:987},null,b],[{...a,id:0},null,b]])
        assert.throws(() => encodeShareConfig({...build,gems}));
    const result = await resolveShareConfig(build,deps);
    assert.deepEqual(result.stats,baseline.stats);
    assert.equal(result.gems[0].skillId,123);
    assert.equal(result.gems[2].level,5);
    await assert.rejects(resolveShareConfig({...build,gems:[{...a,id:999},null,b]},deps),/寶石/);
    await assert.rejects(resolveShareConfig({...build,fifthSkill:"auto",skills:[456,null,null,null],
        gems:[{...a,skillId:456},null,b]},deps),/技能/);
    assert.equal(reads,1);
});

test("v7 isolates stone bindings from normal IDs and rejects invalid legacy upgrades", async () => {
    const {fingerprint} = await import("../js/account/training-builds.js");
    const {sameStone,gemTarget} = await import("../js/training/skill-loadout.js");
    const stone = {slot:1,id:5,attackType:"special",effectId:1};
    const gem = {id:1800205,skillId:"stone"};
    const build = {...toV7(config()),trait:{id:49,star:5},skills:[5,null,null,null],
        skillStone:stone,fifthSkill:9,gems:[{id:1800010,skillId:5},null,gem]};
    assert.equal(gemTarget({id:5}),5);
    assert.equal(gemTarget({id:5,stoneChoice:stone}),"stone");
    assert.ok(sameStone(stone,{...stone,slot:3}));
    for (const patch of [{id:10},{attackType:"physical"},{effectId:null}])
        assert.ok(!sameStone(stone,{...stone,...patch}));
    assert.deepEqual(decodeShareConfig(encodeShareConfig(build)),build);
    const {trait,...v5} = {...build,v:5};
    for (const bad of [v5,{...build,v:6},{...build,skillStone:null},{...build,gems:[gem,null,gem]},
        {...build,trait:{id:49,star:6}},{...build,mint:[3,null,null]},
        ...[9,"5","STONE",0].map(skillId => ({...build,gems:[{...gem,skillId},null,null]}))])
        assert.throws(() => toV7(bad));
    const legacy = {...build,v:6,gems:[build.gems[0],null,null]};
    assert.deepEqual(toV7(legacy),{...legacy,v:7});
    assert.equal(fingerprint(legacy),fingerprint(toV7(legacy)));
    assert.notEqual(fingerprint(legacy),fingerprint(build));
});
