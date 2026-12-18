import { createHash } from "node:crypto";
import { readdir, unlink, readFile, mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { readShardIndex, readAllShards } from "./prepare-pet-catalog.mjs";
import { hasAdvanceStats } from "../js/data/pet-advance.js";

export function buildSkillCatalog(pets, skills, types) {
    const owners = new Map();
    for (const pet of pets) {
        for (const ref of pet.skill || []) {
            const id = ref.skill?.id ?? ref.id;
            if (!owners.has(id)) owners.set(id, []);
            owners.get(id).push([pet.id, ref.learning_level, Boolean(ref.is_fifth) * 1 +
                Boolean(ref.is_advanced) * 2 + Boolean(ref.is_special) * 4, ref.skill_activation_item?.id ?? 0]);
        }
    }
    const effects = new Map(types.map(type => [type.id, [type.id, type.info || "", type.pve_effective]]));
    const details = [], catalog = [];
    for (const s of skills.toSorted((a,b) => b.id - a.id)) {
        const lines = [];
        for (const [entries, friend] of [[s.skill_effect, false], [s.friend_skill_effect, true]]) {
            for (const entry of entries || []) {
                const id = entry.effect?.id;
                if (!effects.has(id)) throw Error("Unknown effect " + id);
                lines.push([id, entry.info?.trim() || (entry.analyze_info || "").replace(/\[(?:sprite\s+[^\]]+|\/?color(?:=[^\]]*)?)\]/gi, "").trim(), friend]);
            }
        }
        details.push([s.id, s.max_pp, s.accuracy, s.info?.trim() || "", lines,
            s.name, s.category?.id, s.type?.id, s.power, s.priority, !!s.must_hit]);
        catalog.push([s.id, s.name, s.category?.id, s.type?.id, s.power, s.priority, !!s.must_hit,
            [...new Set(lines.map(line => line[0]))], owners.get(s.id) || []]);
    }
    return { effects: [...effects.values()], catalog, details };
}

// Put common moves together, then cluster the rest by their first learner.
// This keeps a pet's skill set close even when the skill IDs are far apart.
export function clusterDetails({ catalog, details }) {
    const order = new Map(catalog.map(([id, , , , , , , , owners]) =>
        [id, owners.length >= 10 ? -owners.length : owners[0]?.[0] ?? Infinity]));
    return details.toSorted((a, b) => order.get(a[0]) - order.get(b[0]));
}

export function packRows(rows, limit = 1_000_000) {
    const files = [];
    let items = [], bytes = 3;
    function flush() {
        if (items.length) files.push("[" + items.join(",") + "]\n");
        items = [];
        bytes = 3;
    }
    for (const row of rows) {
        const item = JSON.stringify(row), size = Buffer.byteLength(item);
        if (size + 3 > limit) throw Error("Oversized record " + row[0]);
        if (bytes + size + 1 > limit) flush();
        bytes += size + Number(items.length > 0);
        items.push(item);
    }
    flush();
    return files;
}

export function advanceForPet(pet, advances) {
    if (!pet.advance) return pet.advance;
    const record = advances.get(pet.advance.id);
    if (record?.pet?.id !== pet.id || !hasAdvanceStats(record)) {
        throw Error("Invalid advance stats for pet " + pet.id);
    }
    return { id: record.id, base_stats: record.base_stats };
}

export function shardId(file) {
    return createHash("sha256").update(file).digest("hex");
}

export async function hasEffectLookup(dir, sourceCommit) {
    try {
        const index = JSON.parse(await readFile(new URL("index.json", dir)));
        const existing = new Set(await readdir(dir));
        return index.schema === 3 && index.advanceStats === true && index.sourceCommit === sourceCommit &&
            ["catalog", "effects", "details", "soulmarks", "pets"].every(key =>
                Array.isArray(index[key]) && index[key].length &&
                index[key].every(f => existing.has(f.id + ".json")));
    } catch { return false; }
}

export async function prepareEffectLookup(directory = new URL("../data/", import.meta.url)) {
    const { sourceCommit } = JSON.parse(await readFile(new URL("pet-catalog.json", directory)));
    if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error("Missing catalog revision");
    const dir = new URL("effect-lookup/", directory);
    if (process.argv.includes("--ensure") && await hasEffectLookup(dir, sourceCommit)) return;
    const root = "https://raw.githubusercontent.com/SeerAPI/api-data/" + sourceCommit + "/data/v1/sharded_data/";
    async function read(url) {
        if (process.argv.includes("--offline")) {
            return JSON.parse(await readFile("tmp/reverse-" + sourceCommit + "/" + url.slice(root.length)));
        }
        const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
        if (!response.ok) throw new Error("Catalog HTTP " + response.status);
        return response.json();
    }
    async function rows(resource) {
        const base = root + resource + "/";
        const index = readShardIndex(await read(base + "id-index.json"), { maxIds: 50000, allowZero: true });
        return readAllShards(base, index, read);
    }
    const pets = await rows("pet");
    const data = buildSkillCatalog(pets, await rows("skill"), await rows("skill_effect_type"));
    await mkdir(dir, { recursive: true });
    data.details = clusterDetails(data);
    const files = new Map();
    function addFile(file) {
        const id = shardId(file);
        files.set(id, file);
        return id;
    }
    const index = { schema: 3, advanceStats: true, sourceCommit, count: data.catalog.length };
    for (const [key, records] of Object.entries(data)) {
        index[key] = packRows(records, key === "details" ? 120_000 : 1_000_000).map(file => {
            const rows = JSON.parse(file);
            const id = addFile(file);
            return key === "details" ? { id, skills: rows.map(row => row[0]) } : { id };
        });
    }
    const soulmarks = (await rows("soulmark")).sort((a, b) => a.id - b.id)
        .map(({ id, name, desc, analyze_desc, desc_formatting_adjustment, pve_effective,
            intensified, is_adv, from, intensified_to }) => ({
            id, name, desc, analyze_desc, desc_formatting_adjustment, pve_effective,
            intensified, is_adv, from: from && { id: from.id },
            intensified_to: intensified_to && { id: intensified_to.id }
        }));
    function packById(records) {
        if (!records.length) throw Error("Empty detail snapshot");
        return packRows(records, 120_000).map(file => {
            const batch = JSON.parse(file);
            return { id: addFile(file), first: batch[0].id, last: batch.at(-1).id };
        });
    }
    index.soulmarks = packById(soulmarks);
    const advances = new Map((await rows("pet_advance")).map(record => [record.id, record]));
    const ref = value => value && { id: value.id };
    index.pets = packById(pets.sort((a, b) => a.id - b.id).map(pet => ({
        id: pet.id, name: pet.name, base_stats: pet.base_stats,
        type: ref(pet.type), gender: ref(pet.gender), advance: advanceForPet(pet, advances),
        soulmark: pet.soulmark?.map(ref),
        skill: pet.skill?.map(({ skill, skill_activation_item, ...flags }) => ({
            ...flags, skill: ref(skill), skill_activation_item: ref(skill_activation_item)
        }))
    })));
    const manifest = JSON.stringify(index) + "\n";
    if (Buffer.byteLength(manifest) > 1_000_000) throw Error("Oversized skill manifest");
    for (const [i, file] of files) await writeFile(new URL(i + ".json", dir), file);
    await writeFile(new URL("index.json", dir), manifest);
    for (const name of await readdir(dir)) {
        if (/^(?:\d+|[a-f0-9]{64})\.json$/.test(name) && !files.has(name.slice(0, -5))) await unlink(new URL(name, dir));
    }
    console.log(index.count + " skills, " + files.size + " shards, largest " +
        Math.max(...[...files.values()].map(s => Buffer.byteLength(s))) + " bytes");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try { await prepareEffectLookup(); }
    catch (error) {
        if (!process.argv.includes("--ensure")) throw error;
        console.warn("技能圖鑑同步失敗，可使用 npm run effects:prepare 重試。", error.message);
    }
}
