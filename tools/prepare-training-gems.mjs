import { note, reused } from './sync-summary.mjs';
import { readJson } from './sync-request.mjs';
import { readFile, writeFile, rename } from "node:fs/promises";
import { readShardIndex, readAllShards } from "./prepare-pet-catalog.mjs";
import { validateGems } from "../js/data/training-snapshot.js";

const output = new URL("../data/training-gems.json", import.meta.url);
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
    const [rows, categories] = await Promise.all(["gem","gem_category"].map(resource));
    const groups = new Map(categories.map(group => [group.id,group]));
    const gems = rows.map(({id,item,name,generation_id:generation,category,level,effect}) => {
        const group = groups.get(category.id);
        if (item.id !== id || group?.generation_id !== generation || !group.gem.some(ref => ref.id === id))
            throw Error("Invalid gem category #" + id);
        const effects = effect.map(entry => ({id:entry.effect.id,args:entry.args,info:entry.info.trim()}));
        return {id,name,generation,category:{id:group.id,name:group.name},level,effects};
    });
    await Promise.all(gems.map(async ({id}) => {
        const png = await readFile(new URL("../assets/icons/gems/" + id + ".png", output));
        if (png.toString("hex",0,8) !== "89504e470d0a1a0a") throw Error("Invalid gem icon #" + id);
    }));
    return validateGems({schema:1,sourceCommit,counts:{gems:gems.length,categories:groups.size},gems});
}
let previous;
try { previous = validateGems(JSON.parse(await readFile(output))); } catch { /* First build. */ }
if (previous?.sourceCommit !== sourceCommit) {
    let data;
    try {
        data = await build();
        const ids = new Set(data.gems.map(row => row.id));
        if (previous?.gems.some(row => !ids.has(row.id))) throw Error("Unexpected gem loss");
    } catch (error) {
        if (!previous) throw error;
        reused('gems ' + error.message);
        console.warn("Keeping verified gems", error.message);
        data = previous;
    }
    if (data !== previous) {
        const temp = new URL(output.href + ".tmp");
        await writeFile(temp, JSON.stringify(data) + "\n");
        await rename(temp,output);
    }
    console.log("Training gems", data.counts);
    note('使用版本 ' + data.sourceCommit);
} else {
    note('已有相同版本 ' + sourceCommit);
}
