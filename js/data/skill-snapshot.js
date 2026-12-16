import { previewPetData } from "./pet-catalog-snapshot.js";

// Shared by the catalog and pet dialogs. Opening a pet only needs the manifest
// and the detail shards that contain its skills, never the full search index.
export function createSkillSnapshot(read) {
    const pending = new Map();
    function cached(path) {
        if (!pending.has(path)) {
            pending.set(path, read(path).catch(error => {
                pending.delete(path);
                throw error;
            }));
        }
        return pending.get(path);
    }
    const manifest = () => cached("index.json");
    async function shard(id) {
        const index = await manifest();
        return cached(id + ".json?v=" + index.sourceCommit);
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
    async function pet(id) {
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
    return { manifest, shard, detail, soulmark, pet };
}

export const skillSnapshot = createSkillSnapshot(async path => {
    const source = await previewPetData()?.catch(() => null);
    if (path === "index.json" && source?.index) return source.index;
    const url = new URL("effect-lookup/" + path, source?.base ?? new URL("../../data/", import.meta.url));
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error("Skill snapshot HTTP " + response.status);
    return response.json();
});
