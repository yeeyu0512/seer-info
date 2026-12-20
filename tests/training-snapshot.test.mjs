import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { validateEquipment, validateNatures, validateSuits } from "../js/data/training-snapshot.js";
import { buildEquipment, prepareEquipment } from "../tools/prepare-training-equipment.mjs";
import { createMintmarkSnapshotLoader } from "../js/data/mintmark-snapshot.js";
import { bundle } from "./helpers/mintmark-fixture.mjs";
import { createShareRestorer, waitForRestore } from "../js/training/share-config.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createSuitEyeDetector } from "../js/training/suit-equipment.js";
import { zeroStats } from "../js/seer-training-core.js";

const file = name => new URL("../data/training-" + name + ".json", import.meta.url);
const read = async name => JSON.parse(await readFile(file(name),"utf8"));

test("all nature IDs, descriptions and stat modifiers are present", async () => {
    const rows = validateNatures(await read("natures"));
    assert.equal(rows[0].name,"孤独");
    assert.equal(new Set(rows.slice(0,20).map(row => JSON.stringify(row.attributes))).size,20);
    rows[1].attributes.atk = 0;
    assert.throws(() => validateNatures(rows));
});

test("equipment rejects truncated records and retains the verified file on source failure", async () => {
    const data = validateEquipment(await read("equipment"));
    const previous = await prepareEquipment("a".repeat(40),new URL(".",file("equipment")),async () => { throw Error("offline"); });
    assert.deepEqual(previous.equipment,data);
    assert.deepEqual(previous.suits,await read("suits"));
    data.equip[0].part_type.id = 0;
    assert.throws(() => validateEquipment(data));
    data.equip[0].part_type.id = 1;
    data.title.pop();
    assert.throws(() => validateEquipment(data));
});

test("mark resolution only fetches needed full partitions and shares concurrent reads", async () => {
    const {manifest,files} = bundle(), requests = [];
    const loader = createMintmarkSnapshotLoader(async url => {
        const name = url.split("/").at(-1);
        requests.push(name);
        return name === "manifest.json" ? manifest : JSON.parse(files.get(name));
    });
    await loader.byIds([null,null,null]);
    assert.deepEqual(requests,[]);
    const [result] = await Promise.all([loader.byIds([1,3,1]),loader.byIds([1])]);
    assert.equal(result.get(3).pet[0].id,123);
    assert.deepEqual(requests,["manifest.json",manifest.categories.general.full.file,manifest.categories.exclusive.full.file]);
    await loader.byIds([1,3]);
    assert.equal(requests.length,3);
});

test("cancelling and timing out release only the consumer of shared resources", async () => {
    const request = Promise.withResolvers(), applied = [];
    const config = {v:1,pet:1,skin:null,nature:0,iv:31,ev:zeroStats(),team:zeroStats(),hp:0,year:false,
        mint:[null,null,null],suit:null,eye:null,title:null,mode:"base",awakened:false};
    const restorer = createShareRestorer({resolve:() => request.promise,apply:c => applied.push(c.iv),onStatus(){}});
    const first = restorer.restore(config);
    restorer.cancel();
    assert.equal(await first,"cancelled");
    const second = restorer.restore({...config,iv:14});
    await assert.rejects(waitForRestore(request.promise,undefined,5), /逾時/);
    request.resolve({});
    assert.equal(await second,"success");
    assert.deepEqual(applied,[14]);
});

test("suits contain all part slots for training and reject broken references", async () => {
    const data = validateSuits(await read("suits"));
    assert.equal(data.equipHash,(await read("equipment")).equipHash);
    const detect = createSuitEyeDetector(() => assert.fail("unexpected equipment request"));
    const normal = data.suit.find(row => row.id === 447);
    assert.equal(await detect(normal),false);
    assert.equal(await detect(data.suit.find(row => row.id === 440)),true);
    normal.bonus.effective_pets.push(0);
    assert.throws(() => validateSuits(data));
    normal.bonus.effective_pets.pop();
    delete normal.equips[0].part_type;
    assert.throws(() => validateSuits(data));
});

test("published training snapshots avoid shard downloads and require matching equipment hashes", async t => {
    const dir = await mkdtemp(join(tmpdir(),"training-suits-"));
    t.after(() => rm(dir,{recursive:true,force:true}));
    const target = pathToFileURL(dir + "/");
    const equipment = await read("equipment"), suits = await read("suits");
    const requests = [];
    const fetchPublished = async url => {
        requests.push(String(url));
        if (String(url).endsWith("training-equipment.json")) return equipment;
        if (String(url).endsWith("training-suits.json")) return suits;
        throw Error("offline");
    };
    await prepareEquipment(suits.sourceCommit,target,fetchPublished);
    await prepareEquipment(suits.sourceCommit,target,fetchPublished);
    assert.equal(requests.length,2);
    suits.sourceCommit = "b".repeat(40);
    suits.equipHash = "aaaaaaaa";
    const fallback = await prepareEquipment(suits.sourceCommit,target,fetchPublished);
    assert.equal(fallback.suits.sourceCommit,equipment.sourceCommit);
});

test("resource hashes limit downloads and propagate changed part slots without downloading suits", async () => {
    const resources = {
        title:[{id:10,name:"稱號",ability_desc:null,attr_bonus:null}],
        equip:[{id:11,name:"目鏡",part_type:{id:1},occasion:null,bonus:null},
            {id:12,name:"頭盔",part_type:{id:0}},{id:13,name:"鞋",part_type:{id:4}}],
        suit:[{id:20,name:"套裝",suit_desc:"介紹",transform:false,tran_speed:0,
            equips:[{id:12}],bonus:{attribute:null,desc:"效果",effective_pets:[{id:123}]}}]
    };
    const hashes = {title:"aaaaaaaa",equip:"bbbbbbbb",suit:"cccccccc"};
    const downloads = [];
    async function fetchSource(url) {
        const [kind,path] = url.split("sharded_data/")[1].split(/\/(.+)/);
        const rows = resources[kind];
        const shard = row => row.id === 13 ? "0002" : "0001";
        if (path === "id-index.json") {
            const shards = {}, by_id = {};
            for (const row of rows) {
                const key = by_id[row.id] = shard(row);
                shards[key] ??= {path:"id/shards/"+key+".json",count:0};
                shards[key].count++;
            }
            return {format:"sharded-v1",resource_hash:hashes[kind],shard_count:Object.keys(shards).length,by_id,shards};
        }
        const key = path.split("/").pop().slice(0,4);
        downloads.push(kind+key);
        return Object.fromEntries(rows.filter(row => shard(row) === key).map(row => [row.id,row]));
    }
    const first = await buildEquipment("1".repeat(40),fetchSource);
    downloads.length = 0;
    async function update(previous,expected) {
        const result = await buildEquipment("2".repeat(40),fetchSource,previous);
        assert.deepEqual(downloads.splice(0).sort(),expected);
        return result;
    }
    assert.deepEqual(await update(first,[]),first);
    hashes.title = "dddddddd";
    resources.title[0].name = "新稱號";
    const renamed = await update(first,["title0001"]);
    assert.equal(renamed.equipment.title[0].name,"新稱號");
    assert.equal(renamed.suits,first.suits);
    hashes.equip = "eeeeeeee";
    resources.equip[1] = {...resources.equip[0],id:12,name:"新目鏡"};
    const changed = await update(renamed,["equip0001","equip0002"]);
    assert.equal(changed.equipment.equip.length,2);
    assert.equal(changed.suits.suit[0].equips[0].part_type.id,1);
    assert.deepEqual(changed.suits.suit[0].bonus.effective_pets,[123]);
    hashes.suit = "ffffffff";
    resources.suit[0].name = "新套裝";
    const suitOnly = await update(changed,["suit0001"]);
    assert.equal(suitOnly.equipment,changed.equipment);
    assert.equal(suitOnly.suits.suit[0].name,"新套裝");
    hashes.suit = "12345678";
    resources.suit[0].equips.push({id:13});
    const extra = await update(suitOnly,["equip0002","suit0001"]);
    assert.equal(extra.suits.suit[0].equips[1].name,"鞋");
});

test("gem snapshot covers both generations and every local PNG", async () => {
    const {validateGems} = await import("../js/data/training-snapshot.js");
    const {gemIconUrl} = await import("../js/shared/assets.js");
    const {readFile,readdir} = await import("node:fs/promises");
    const data = validateGems(JSON.parse(await readFile("data/training-gems.json")));
    const files = (await readdir("assets/icons/gems")).filter(file => file.endsWith(".png"));
    assert.deepEqual(files.sort(),data.gems.map(gem => gem.id+".png").sort());
    for (const gem of data.gems) {
        const png = await readFile(new URL(gemIconUrl(gem.id)));
        assert.equal(png.toString("hex",0,8),"89504e470d0a1a0a");
        assert.ok(png.readUInt32BE(16) && png.readUInt32BE(20));
    }
    assert.deepEqual([1,2].map(gen => data.gems.filter(row => row.generation === gen).length),[130,115]);
    assert.match(data.gems.find(row => row.id === 1800010).effects[0].info,/30%/);
    assert.match(data.gems.find(row => row.id === 1800205).effects[0].info,/25%/);
    for (const change of [{level:2},{effects:[]},{id:1800002}]) {
        const broken = structuredClone(data);
        Object.assign(broken.gems[0],change);
        assert.throws(() => validateGems(broken));
    }
});
