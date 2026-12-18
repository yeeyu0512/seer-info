import { test } from "node:test";
import assert from "node:assert/strict";
import { zeroStats, trainingBaseStats, trainingModes, calculateTraining } from "../js/seer-training-core.js";
import { fillLearningEffort } from "../js/training/learning-effort.js";
import { createTrainingResultView } from "../js/training/result-view.js";
import { canEquipMintmark } from "../js/training/mintmark-limit.js";
import {EQUIPMENT_PRESETS,loadEquipmentPreset} from "../js/training/equipment-presets.js";
import {createSuitEyeDetector} from "../js/training/suit-equipment.js";

test("personality preserves learning fractions and exact integer boundaries", () => {
    const race = {...zeroStats(), sp_atk:132, hp:180};
    assert.equal(trainingBaseStats(race,{...zeroStats(),sp_atk:254},31,{sp_atk:10}).sp_atk,399);
    assert.equal(trainingBaseStats(race,{...zeroStats(),sp_atk:255},31,{sp_atk:10}).sp_atk,400);
    assert.equal(trainingBaseStats(race,zeroStats(),31,{hp:10}).hp,501);
});
test("three engravings and title/lens additions are included before suit percentage", () => {
    const race = {...zeroStats(),atk:100};
    const sources = [10,20,30,50,30].map(atk => ({stats:{...zeroStats(),atk},modes:["PVE","PVP"]}));
    const result = calculateTraining({race,ev:zeroStats(),sources,suit:{stats:{...zeroStats(),atk:8,percent:true},modes:["PVE"]}});
    assert.equal(result.base.atk,236);
    assert.equal(result.PVE.atk,406);
    assert.equal(result.PVP.atk,376);
});
test("fixed suit bonuses and per-mode additions are independent", () => {
    const result = calculateTraining({race:zeroStats(),ev:zeroStats(),sources:[{stats:{...zeroStats(),hp:40},modes:["PVP"]}],suit:{stats:{...zeroStats(),hp:60,percent:false},modes:["PVE"]}});
    assert.equal(result.PVE.hp,201);
    assert.equal(result.PVP.hp,181);
});
test("invalid EV allocation cannot produce plausible results", () => {
    const args = {race:zeroStats(),ev:zeroStats()};
    assert.throws(() => calculateTraining({...args,ev:{...args.ev,atk:256}}),/255/);
    assert.throws(() => calculateTraining({...args,ev:{...args.ev,atk:255,spd:255,hp:1}}),/510/);
    assert.throws(() => calculateTraining({...args,iv:NaN}),/個體/);
    assert.throws(() => calculateTraining({...args,ev:{...args.ev,hp:1.5}}),/整數/);
});
test("HP-limit cultivation adds at most 20 after suit scaling and leaves other stats unchanged", () => {
    const args = {race:{...zeroStats(),hp:166},ev:zeroStats(),suit:{stats:{...zeroStats(),hp:8,percent:true},modes:["PVE"]}};
    const baseline = calculateTraining(args);
    const trained = calculateTraining({...args,hpTraining:20});
    assert.equal(trained.PVE.hp - baseline.PVE.hp,20);
    assert.equal(trained.PVP.hp - baseline.PVP.hp,20);
    assert.deepEqual(trained.base,baseline.base);
    assert.equal(trained.PVE.atk,baseline.PVE.atk);
    for (const hpTraining of [-1,21,1.5,NaN]) assert.throws(() => calculateTraining({...args,hpTraining}),/體力上限/);
});
test("equipment occasions override descriptive text and support both scripts", () => {
    assert.deepEqual(trainingModes({occasion:{id:1}},"全部战斗有效"),["PVP"]);
    assert.deepEqual(trainingModes({occasion:{id:2}}),["PVE"]);
    assert.deepEqual(trainingModes(null,"（PVE無效）"),["PVP"]);
    assert.deepEqual(trainingModes(null,"仅限赛尔与赛尔之间对战"),["PVP"]);
    assert.deepEqual(trainingModes(null,"所有對戰有效"),["PVE","PVP"]);
});

test("fill allocates remaining EVs to one stat while preserving other allocations", () => {
    const ev = {...zeroStats(), sp_atk:200, hp:100, spd:20};
    assert.equal(fillLearningEffort(ev, "spd"),210);
    assert.deepEqual(ev, {...zeroStats(), sp_atk:200, hp:100, spd:20});
    assert.equal(fillLearningEffort({...ev, spd:210}, "spd"),210);
});
test("fill respects the 255 target cap even if the total cannot reach 510", () => {
    assert.equal(fillLearningEffort(zeroStats(), "spd"),255);
    assert.equal(fillLearningEffort({...zeroStats(), sp_atk:100, spd:250}, "spd"),255);
    assert.equal(fillLearningEffort({...zeroStats(), hp:255, atk:254}, "spd"),1);
});
test("full, overallocated or invalid inputs are not silently redistributed", () => {
    for (const ev of [{...zeroStats(),hp:255,atk:255}, {...zeroStats(),hp:255,atk:255,spd:5}, {...zeroStats(),atk:NaN}, {...zeroStats(),hp:-1}, {...zeroStats(),atk:256}, {...zeroStats(),atk:1.5}]) {
        assert.equal(fillLearningEffort(ev,"spd"),ev.spd);
    }
    assert.throws(()=>fillLearningEffort(zeroStats(),"invalid"));
});

test("an unselected nature is not substituted with a neutral nature; ID zero remains selectable",()=>{
    const nodes=new Map();
    const query=selector=>{
        if(!nodes.has(selector))nodes.set(selector,{value:"0",checked:false,textContent:"",classList:{toggle(){}},querySelectorAll:()=>[],replaceChildren(){},append(){},setAttribute(){}});
        return nodes.get(selector);
    };
    query("[data-iv]").value="31";
    query("[data-nature]").value="";
    const natures=[{id:0,attributes:{atk:10,def:-10}},{id:24,attributes:zeroStats()}];
    const {recalculate}=createTrainingResultView({query,vector:zeroStats,selected:new Map([["pet",{id:1,name:"測試精靈"}]]),name:record=>record.name,
        source:()=>null,description:()=>"",activeRace:()=>Object.fromEntries(Object.keys(zeroStats()).map(key=>[key,100])),
        getNatures:()=>natures,getAdvancedStats:()=>null,getResultMode:()=>"base"});
    recalculate();
    assert.equal(query("[data-error]").textContent,"請先選擇個性。");
    assert.equal(query('[data-result="atk"]').textContent,"—");
    query("[data-nature]").value="24";recalculate();
    assert.equal(query('[data-result="atk"]').textContent,236);
    query("[data-nature]").value="0";recalculate();
    assert.equal(query('[data-result="atk"]').textContent,259);
    query("[data-nature]").value="";recalculate();
    assert.equal(query('[data-result="atk"]').textContent,"—");
});

const mark = (id, series) => ({id, mintmark_class:series == null ? null : {id:series}});
test("two marks per series are allowed; a third is blocked even with a different mark ID", () => {
    const selected = new Map([["mint0",mark(1,10)]]);
    assert.equal(canEquipMintmark(selected,"mint1",mark(2,10)),true);
    selected.set("mint1",mark(2,10));
    assert.equal(canEquipMintmark(selected,"mint2",mark(3,10)),false);
    assert.equal(canEquipMintmark(selected,"mint2",mark(1,10)),false);
    assert.equal(canEquipMintmark(selected,"mint2",mark(3,20)),true);
});
test("replacement excludes the current slot, and unloading restores eligibility", () => {
    const selected = new Map([["mint0",mark(1,10)],["mint1",mark(2,"10")],["mint2",mark(3,20)]]);
    assert.equal(canEquipMintmark(selected,"mint0",mark(4,10)),true);
    assert.equal(canEquipMintmark(selected,"mint2",mark(4,10)),false);
    selected.delete("mint1");
    assert.equal(canEquipMintmark(selected,"mint2",mark(4,10)),true);
});
test("unclassified marks are not incorrectly grouped into one series", () => {
    const selected = new Map([["mint0",mark(1,null)],["mint1",mark(2,null)]]);
    assert.equal(canEquipMintmark(selected,"mint2",mark(3,null)),true);
    assert.equal(canEquipMintmark(selected,"mint2",mark(3,10)),true);
});

test("preset resolves the specified suit, face equipment and title in stable order",async () => {
    const calls = [];
    const records = await loadEquipmentPreset(EQUIPMENT_PRESETS[0],async url => {
        calls.push(url); const id = Number(url.split("/").at(-1)); return {id,name:"裝備",part_type:{id:1}};
    });
    assert.deepEqual(records.map(([kind,record]) => [kind,record.id]),[["suit",447],["eye",1301040],["title",300]]);
    assert.equal(calls.length,3);
});
test("a missing or invalid preset item rejects the whole batch",async () => {
    await assert.rejects(loadEquipmentPreset(EQUIPMENT_PRESETS[0],async url => {
        const id = Number(url.split("/").at(-1)); return {id,name:"裝備",part_type:{id:2}};
    }),/資料無效/);
    await assert.rejects(loadEquipmentPreset(EQUIPMENT_PRESETS[0],async url => {
        if (url.includes("title/")) throw new Error("offline");
        return {id:Number(url.split("/").at(-1)),name:"裝備",part_type:{id:1}};
    }),/offline/);
});

test("suit eye detection uses part types and reuses resolved requests",async () => {
    let requests = 0;
    const detect = createSuitEyeDetector(async url => {requests++; return {id:Number(url.split("/").at(-1)),part_type:{id:1}};});
    assert.equal(await detect({id:1,equips:[{id:100}]}),true);
    assert.equal(await detect({id:1,equips:[{id:100}]}),true);
    assert.equal(requests,1);
    assert.equal(await detect({id:2,equips:[{id:200,part_type:{id:2}},{id:201,part_type:{id:5}}]}),false);
    assert.equal(requests,1);
});
test("failed detection is retryable and does not assume a missing part is safe",async () => {
    let attempts = 0;
    const detect = createSuitEyeDetector(async () => {if (++attempts === 1) throw new Error("offline"); return {id:100,part_type:{id:1}};});
    const suit = {id:1,equips:[{id:100}]};
    await assert.rejects(detect(suit),/offline/);
    assert.equal(await detect(suit),true);
});
