import { validateTraitSnapshot } from "../js/data/training-traits.js";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {readFile, writeFile} from "node:fs/promises";
import {readAllShards, readShardIndex} from "./prepare-pet-catalog.mjs";

const output = new URL("../data/training-traits.json", import.meta.url);
const sourceCommit = "7f053e57c86dee138fe98c4a2de371315ea8e563";
const configCommit = "8847a36614166bf88deb1a577adbf64df921be0b";
const source = {
    sourceCommit, configCommit,
    resources:["pet_effect_group","pet_effect"],
    config:"flash/config.xml.PetEffectXMLInfo.xml",
    acquisition:"https://wiki.biligame.com/seer/培养机制"
};

function kindFor(name) {
    return ["反弹","吸血"].includes(name) ? "chipOnly" : "standard";
}

export function validateTraits(data) {
    assert.equal(data.schema, 1);
    assert.deepEqual(data.source, source);
    const groups = new Set(), effects = new Set();
    for (const trait of data.traits) {
        const {id,name,kind,levels} = trait;
        assert(Number.isSafeInteger(id) && id >= 0 && id <= 99999999 && !groups.has(id), "Invalid or duplicate group ID");
        groups.add(id);
        assert(typeof name === "string" && name.trim());
        assert.equal(kind, kindFor(name));
        assert(Array.isArray(levels) && levels.length);
        let previous = -1;
        for (const level of levels) {
            const {effectId,stars,description,alias} = level;
            assert(Number.isSafeInteger(effectId) && effectId > 0 && !effects.has(effectId), "Invalid or duplicate effect ID");
            effects.add(effectId);
            assert(Number.isInteger(stars) && stars > previous && stars <= 5, "Invalid or duplicate stars");
            previous = stars;
            assert(typeof description === "string" && description.trim(), "Missing description");
            assert(typeof alias === "string" && /^\d+(_\d+)*$/.test(alias), "Invalid effect alias");
        }
    }
    // Snapshot totals only. Individual level lists come from group membership.
    assert.equal(groups.size, 50);
    assert.equal(effects.size, 300);
    validateTraitSnapshot(data);
    return data;
}

async function download(url) {
    const response = await fetch(url, {signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw Error(url + " HTTP " + response.status);
    return response.text();
}

async function resource(kind) {
    const base = "https://raw.githubusercontent.com/SeerAPI/api-data/" + sourceCommit + "/data/v1/sharded_data/" + kind + "/";
    const read = async url => JSON.parse(await download(url));
    return readAllShards(base, readShardIndex(await read(base + "id-index.json")), read);
}

async function build() {
    const [groups, rows, xml] = await Promise.all([
        ...source.resources.map(resource),
        download("https://raw.githubusercontent.com/SeerAPI/config-sources/" + configCommit + "/" + source.config)
    ]);
    // Only active Stat=1 entries in this pinned NewSeIdx format.
    const entries = new Map();
    for (const [tag] of xml.replace(/<!--[\s\S]*?-->/g,"").matchAll(/<NewSeIdx\s[^>]+>/g)) {
        const item = Object.fromEntries([...tag.matchAll(/(\w+)=\s*"([^"]*)"/g)].map(match => match.slice(1)));
        if (item.Stat !== "1") continue;
        assert(!entries.has(Number(item.Idx)));
        entries.set(Number(item.Idx), item);
    }
    const byId = new Map(rows.map(row => [row.id,row]));
    const traits = groups.map(({id,name,effect}) => {
        const levels = effect.map(({id:effectId}) => {
            const row = byId.get(effectId), item = entries.get(effectId);
            assert(row && item && row.effect_group.id === id && row.name === name);
            assert.equal(item.Desc, name);
            assert.equal(item.Intro, row.desc);
            assert.equal(item.StarLevel, String(row.star_level));
            assert.equal(item.CanReset, kindFor(name) === "chipOnly" ? undefined : "1");
            assert.equal([row.effect.effect.id,...row.effect.effect_args].join("_"), row.effect_alias);
            byId.delete(effectId);
            entries.delete(effectId);
            return {effectId,stars:row.star_level,description:row.desc,alias:row.effect_alias};
        }).sort((a,b) => a.stars - b.stars);
        return {id,name,kind:kindFor(name),levels};
    }).sort((a,b) => a.id - b.id);
    assert.equal(byId.size + entries.size, 0);
    return validateTraits({schema:1,source,traits});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const rebuild = process.argv.includes("--build");
    const compare = process.argv.includes("--compare");
    assert(!(compare && rebuild), "Choose either --build or --compare");
    const data = rebuild ? await build() : validateTraits(JSON.parse(await readFile(output)));
    if (compare) {
        assert.deepEqual(data, await build());
        console.log("Local snapshot matches pinned SeerAPI and XML descriptions, IDs and stars");
    }
    if (rebuild) await writeFile(output, JSON.stringify(data,null,2) + "\n");
    console.log(data.traits.length, "traits,", data.traits.flatMap(t => t.levels).length, "effects");
}
