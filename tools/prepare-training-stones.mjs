import { note, reused } from './sync-summary.mjs';
import { readJson } from './sync-request.mjs';
import { readFile, writeFile, rename } from "node:fs/promises";
import { readShardIndex, readAllShards } from "./prepare-pet-catalog.mjs";
import { getSkillStoneTypes } from "../js/types/core.js";
import { validateStones } from "../js/data/training-snapshot.js";

const output = new URL("../data/training-stones.json", import.meta.url);
const {sourceCommit} = JSON.parse(await readFile(new URL("pet-catalog.json", output)));
async function read(url) {
    return readJson(url);
}
async function resource(kind) {
    const base = "https://raw.githubusercontent.com/SeerAPI/api-data/" + sourceCommit + "/data/v1/sharded_data/" + kind + "/";
    const index = readShardIndex(await read(base + "id-index.json"));
    return readAllShards(base, index, read);
}
async function build() {
    const [rows, categories] = await Promise.all(["skill_stone","skill_stone_category"].map(resource));
    const supported = new Set(getSkillStoneTypes().map(type => type.id));
    const types = new Map(categories.map(c => [c.id,c]));
    const stones = rows.map(({id,name,rank,power,max_pp,accuracy,category,effect}) => {
        const group = types.get(category.id);
        if (!supported.has(group?.type?.id) || !group.skill_stone.some(ref => ref.id === id)
            || name !== "DCBAS"[rank - 1] + "级" + group.name) throw Error("Invalid stone category #" + id);
        const effects = effect.map(option => ({
            id:option.inner_id, info:option.effect.map(entry => entry.info.trim()).join("；")
        }));
        return {id,name,rank,power,max_pp,accuracy,type:{id:group.type.id},effects};
    });
    return validateStones({schema:1,sourceCommit,counts:{stones:stones.length,types:types.size},stones});
}
let previous;
try { previous = validateStones(JSON.parse(await readFile(output))); } catch { /* First build. */ }
if (previous?.sourceCommit !== sourceCommit) {
    let data;
    try {
        data = await build();
        if (data.counts.stones < previous?.counts.stones * .9) throw Error("Unexpected skill stone loss");
    } catch (error) {
        if (!previous) throw error;
        reused('skill stones ' + error.message);
        console.warn("Keeping verified skill stones", error.message);
        data = previous;
    }
    if (data !== previous) {
        const temp = new URL(output.href + ".tmp");
        await writeFile(temp, JSON.stringify(data) + "\n");
        await rename(temp,output);
    }
    console.log("Training skill stones", data.counts);
    note('使用版本 ' + data.sourceCommit);
} else {
    note('已有相同版本 ' + sourceCommit);
}
