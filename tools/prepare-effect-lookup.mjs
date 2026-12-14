import { readdir, unlink, readFile, mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { readShardIndex, readAllShards } from "./prepare-pet-catalog.mjs";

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

export async function prepareEffectLookup() {
    const { sourceCommit } = JSON.parse(await readFile(new URL("../data/pet-catalog.json", import.meta.url)));
    if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error("Missing catalog revision");
    const dir = new URL("../data/effect-lookup/", import.meta.url);
    if (process.argv.includes("--ensure")) {
        try {
            const index = JSON.parse(await readFile(new URL("index.json", dir)));
            const existing = new Set(await readdir(dir));
            if (index.schema === 3 && index.sourceCommit === sourceCommit && index.catalog?.length &&
                [...index.catalog, ...index.effects, ...index.details].every(f => existing.has(f.id + ".json"))) return;
        } catch { /* Build missing or incomplete local data. */ }
    }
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
    const data = buildSkillCatalog(await rows("pet"), await rows("skill"), await rows("skill_effect_type"));
    await mkdir(dir, { recursive: true });
    data.details = clusterDetails(data);
    const files = [];
    const index = { schema: 3, sourceCommit, count: data.catalog.length };
    for (const [key, records] of Object.entries(data)) {
        index[key] = packRows(records, key === "details" ? 120_000 : 1_000_000).map(file => {
            const rows = JSON.parse(file);
            const id = files.push(file) - 1;
            return key === "details" ? { id, skills: rows.map(row => row[0]) } : { id };
        });
    }
    const manifest = JSON.stringify(index) + "\n";
    if (Buffer.byteLength(manifest) > 1_000_000) throw Error("Oversized skill manifest");
    for (const [i, file] of files.entries()) await writeFile(new URL(i + ".json", dir), file);
    await writeFile(new URL("index.json", dir), manifest);
    for (const name of await readdir(dir)) {
        if (/^\d+\.json$/.test(name) && parseInt(name, 10) >= files.length) await unlink(new URL(name, dir));
    }
    console.log(index.count + " skills, " + files.length + " shards, largest " +
        Math.max(...files.map(s => Buffer.byteLength(s))) + " bytes");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try { await prepareEffectLookup(); }
    catch (error) {
        if (!process.argv.includes("--ensure")) throw error;
        console.warn("技能圖鑑同步失敗，可使用 npm run effects:prepare 重試。", error.message);
    }
}
