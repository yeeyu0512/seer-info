import { note, reused } from './sync-summary.mjs';
import { readJson } from './sync-request.mjs';
import { readFile, writeFile, rename } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { readShardIndex, readAllShards } from "./prepare-pet-catalog.mjs";
import { validateEquipment, validateSuits } from "../js/data/training-snapshot.js";

const destination = new URL("../data/", import.meta.url);
const published = new URL("https://seerinfo.app/data/");
const validators = {equipment:validateEquipment, suits:validateSuits};
const file = (base, kind) => new URL("training-" + kind + ".json", base);
async function getJson(url) {
    return readJson(url);
}

const hashPattern = /^[a-f0-9]{7,64}$/i;
function indexed(pair) {
    return pair && [pair.equipment.titleHash,pair.equipment.equipHash,pair.suits.suitHash]
        .every(hash => typeof hash === "string" && hashPattern.test(hash))
        && pair.equipment.equipHash === pair.suits.equipHash;
}

export async function buildEquipment(sourceCommit, read = getJson, previous) {
    if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw Error("Invalid equipment source revision");
    async function resource(kind) {
        const base = "https://raw.githubusercontent.com/SeerAPI/api-data/" + sourceCommit + "/data/v1/sharded_data/" + kind + "/";
        const index = readShardIndex(await read(base + "id-index.json"));
        return {
            hash:index.hash,
            rows(ids) {
                if (!ids) return readAllShards(base,index,read);
                const expectedIds = new Map([...index.expectedIds].filter(([,members]) =>
                    members.some(id => ids.has(Number(id)))));
                return readAllShards(base,{expectedIds},read);
            }
        };
    }
    const [titles,parts,suits] = await Promise.all(["title","equip","suit"].map(resource));
    const old = indexed(previous) ? previous : null;
    const titleChanged = titles.hash !== old?.equipment.titleHash;
    const equipChanged = parts.hash !== old?.equipment.equipHash;
    const suitChanged = suits.hash !== old?.suits.suitHash;
    const [newTitles,newParts,newSuits] = await Promise.all([
        titleChanged && titles.rows(), equipChanged && parts.rows(), suitChanged && suits.rows()
    ]);

    const title = titleChanged ? newTitles.map(({id,name,ability_desc,attr_bonus}) =>
        ({id,name,ability_desc,attr_bonus})) : old.equipment.title;
    if (equipChanged && newParts.some(part => !Number.isSafeInteger(part.part_type?.id))) throw Error("Missing equipment type");
    const equip = equipChanged ? newParts.filter(part => part.part_type.id === 1).map(({id,name,bonus,occasion}) => ({
        id,name,part_type:{id:1},occasion:occasion && {id:occasion.id},
        bonus:bonus && {desc:bonus.desc,attribute:bonus.attribute}
    })) : old.equipment.equip;
    const equipment = titleChanged || equipChanged ? validateEquipment({
        schema:1,sourceCommit,titleHash:titles.hash,equipHash:parts.hash,
        counts:{title:title.length,equip:equip.length},title,equip
    }) : old.equipment;
    if (!equipChanged && !suitChanged) return {equipment,suits:old.suits};

    // A suit-only update can normally reuse the part names and slots already published.
    const source = suitChanged ? newSuits : old.suits.suit;
    const slots = new Map();
    function addParts(rows) {
        for (const {id,name,part_type} of rows) slots.set(id,{id,name,part_type:{id:part_type.id}});
    }
    if (equipChanged) addParts(newParts);
    else {
        addParts(old.suits.suit.flatMap(row => row.equips));
        addParts(equip);
        // A new suit may reference an existing part that no previous suit used.
        const missing = new Set(source.flatMap(row => row.equips.map(part => part.id)).filter(id => !slots.has(id)));
        if (missing.size) addParts(await parts.rows(missing));
    }
    const suit = source.map(({id,name,suit_desc,transform,tran_speed,equips,bonus,occasion}) => ({
        id,name,suit_desc,transform,tran_speed,
        equips:equips.map(part => slots.get(part.id)),
        ...(occasion && {occasion:{id:occasion.id}}),
        bonus:bonus && {
            desc:bonus.desc, attribute:bonus.attribute,
            effective_pets:bonus.effective_pets.map(pet => pet.id ?? pet)
        }
    }));
    return {equipment,suits:validateSuits({
        schema:1,sourceCommit,suitHash:suits.hash,equipHash:parts.hash,counts:{suit:suit.length},suit
    })};
}

// Files may have different build commits, but must agree on the shared equipment data.
async function readPair(base, read) {
    try {
        const [equipment,suits] = await Promise.all(Object.entries(validators).map(async ([kind,validate]) =>
            validate(await read(file(base,kind)))));
        const pair = {equipment,suits};
        if (indexed(pair) || (!equipment.equipHash && !suits.equipHash && equipment.sourceCommit === suits.sourceCommit)) return pair;
    } catch { /* Missing or invalid pairs cannot be reused. */ }
    return null;
}

export async function prepareEquipment(sourceCommit, directory = destination, read = getJson) {
    const local = await readPair(directory, async url => JSON.parse(await readFile(url,"utf8")));
    const current = pair => indexed(pair) && pair.equipment.sourceCommit === sourceCommit && pair.suits.sourceCommit === sourceCommit;
    if (current(local)) return local;
    const live = await readPair(published, read);
    const previous = live || local;
    let data = live;
    if (!current(live)) {
        try {
            data = await buildEquipment(sourceCommit,read,previous);
            for (const kind of Object.keys(validators)) {
                for (const [key,count] of Object.entries(data[kind].counts)) {
                    if (count < previous?.[kind].counts[key] * 0.9) throw Error("Unexpected loss of " + key);
                }
            }
        } catch (error) {
            if (!previous) throw error;
            reused('training snapshots ' + error.message);
            console.warn("Keeping verified training snapshots", error.message);
            if (!live) return local;
            data = live;
        }
    }
    for (const kind of Object.keys(validators)) {
        if (local && JSON.stringify(local[kind]) === JSON.stringify(data[kind])) continue;
        const output = file(directory,kind);
        const temp = new URL(output.href + ".tmp");
        await writeFile(temp, JSON.stringify(data[kind]) + "\n");
        await rename(temp,output);
    }
    return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const {sourceCommit} = JSON.parse(await readFile(new URL("../data/pet-catalog.json", import.meta.url)));
    const {equipment,suits} = await prepareEquipment(sourceCommit);
    note('裝備 ' + equipment.sourceCommit + '，套裝 ' + suits.sourceCommit);
    console.log("Training resources", equipment.counts, suits.counts, equipment.titleHash, equipment.equipHash, suits.suitHash);
}
