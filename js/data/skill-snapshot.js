import { previewPetData } from "./pet-catalog-snapshot.js";

// Shared by the catalog and pet dialogs. Opening a pet only needs the manifest
// and the detail shards that contain its skills, never the full search index.
export function createSkillSnapshot(read) {
    let generation = createGeneration(read);
    return {
        refresh() { generation = createGeneration(read, true); },
        manifest: () => generation.manifest(),
        // Older cached catalog pages still request individual files.
        shard: id => generation.shard(id),
        catalog: pets => generation.catalog(pets),
        detail: id => generation.detail(id),
        soulmark: id => generation.soulmark(id),
        async pet(id, commit) {
            const current = generation;
            if (commit && (await current.manifest()).sourceCommit !== commit && current === generation) {
                generation = createGeneration(read, true);
            }
            return generation.pet(id, commit);
        }
    };
}

// In-flight requests keep their own index, detail map and shard promises.
function createGeneration(read, reload = false) {
    const pending = new Map();
    function cached(path) {
        if (!pending.has(path)) {
            pending.set(path, read(path, reload).catch(error => {
                pending.delete(path);
                throw error;
            }));
        }
        return pending.get(path);
    }
    const manifest = () => cached("index.json");
    async function shard(id) {
        const index = await manifest();
        if (typeof id === "string" && /^[a-f0-9]{64}$/.test(id)) return cached(id + ".json");
        if (!Number.isSafeInteger(id)) throw Error("Invalid shard ID");
        return cached(id + ".json?v=" + index.sourceCommit);
    }
    async function catalog(pets) {
        const index = await manifest();
        if (index.sourceCommit !== pets.sourceCommit) throw Error("Snapshot revision mismatch");
        const [effects, skills] = await Promise.all([index.effects, index.catalog].map(
            files => Promise.all(files.map(file => shard(file.id))).then(parts => parts.flat())
        ));
        if (skills.length !== index.count) throw Error("Incomplete skill catalog");
        if (!skills.every(row => Array.isArray(row) && Array.isArray(row[7]) && Array.isArray(row[8]))
            || !effects.every(row => Array.isArray(row) && row.length === 3 && typeof row[1] === "string")) {
            throw Error("Invalid skill shard");
        }
        return { effects, skills };
    }
    let bySkill;
    async function detail(id) {
        const index = await manifest();
        if (!bySkill) {
            const lookup = new Map();
            for (const file of index.details) {
                for (const skill of file.skills) lookup.set(skill, file.id);
            }
            bySkill = lookup;
        }
        const file = bySkill.get(Number(id));
        if (file == null) return null;
        const rows = await shard(file);
        const row = rows.find(item => item[0] === Number(id));
        if (!row || !row[5] || !Array.isArray(row[4])) return null;
        const [, max_pp, accuracy, info, lines, name, category, type, power, priority, must_hit] = row;
        return {
            id: Number(id), name, category: { id: category }, type: { id: type },
            power, priority, must_hit, max_pp, accuracy, info,
            skill_effect: lines.filter(line => !line[2]).map(([effectId, text]) => ({
                effect: { id: effectId }, info: text
            })),
            lines
        };
    }
    async function byId(section, id) {
        const index = await manifest();
        const file = index[section]?.find(({ first, last }) => first <= id && id <= last);
        if (!file) return null;
        return (await shard(file.id)).find(row => row.id === Number(id));
    }
    async function pet(id, commit) {
        if (commit && (await manifest()).sourceCommit !== commit) return null;
        const record = await byId("pets", id);
        if (!record?.name || !record.type?.id || !Array.isArray(record.skill) || !Array.isArray(record.soulmark)) return null;
        return ["hp", "atk", "def", "sp_atk", "sp_def", "spd", "total"]
            .every(key => Number.isFinite(record.base_stats?.[key])) ? record : null;
    }
    async function soulmark(id) {
        const record = await byId("soulmarks", id);
        return [record?.desc, record?.analyze_desc, record?.desc_formatting_adjustment]
            .some(text => typeof text === "string" && text.trim()) ? record : null;
    }
    return { manifest, shard, catalog, detail, soulmark, pet };
}

export const skillSnapshot = createSkillSnapshot(async (path, reload) => {
    const source = await previewPetData()?.catch(() => null);
    if (!reload && path === "index.json" && source?.index) return source.index;
    const url = new URL("effect-lookup/" + path, source?.base ?? new URL("../../data/", import.meta.url));
    const immutable = /^[a-f0-9]{64}\.json$/.test(path);
    const response = await fetch(url, {
        cache: reload ? "reload" : immutable ? "default" : "no-cache",
        signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw Error("Skill snapshot HTTP " + response.status);
    if (immutable && globalThis.crypto?.subtle) {
        const bytes = await response.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        if (hash + ".json" !== path) throw Error("Skill shard checksum mismatch");
        return JSON.parse(new TextDecoder().decode(bytes));
    }
    return response.json();
});
