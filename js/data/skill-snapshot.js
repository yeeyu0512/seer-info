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
    return { manifest, shard, detail };
}

export const skillSnapshot = createSkillSnapshot(async path => {
    const url = new URL("../../data/effect-lookup/" + path, import.meta.url);
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error("Skill snapshot HTTP " + response.status);
    return response.json();
});
