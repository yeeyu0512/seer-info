import { prepareDailyIndex, readCatalog } from "./daily-index.mjs";
import { pathToFileURL } from "node:url";

const destination = new URL("../data/skill-effects.json", import.meta.url);
const published = "https://seerinfo.app/data/skill-effects.json";

async function buildIndex(read, now) {
    const records = await readCatalog("skill_effect_type", read);
    const flags = {};
    for (const { id, pve_effective } of records) {
        if (!Number.isSafeInteger(id) || id < 0 || typeof pve_effective !== "boolean") {
            throw new Error(`Invalid skill effect: ${id}`);
        }
        flags[id] = pve_effective;
    }
    return { ...flags, updatedAt: now, count: records.length };
}

function valid(index, now) {
    if (!index || !Number.isSafeInteger(index.updatedAt) || index.updatedAt > now) return false;
    const { count, updatedAt, ...flags } = index;
    return count > 0 && Object.keys(flags).length === count &&
        Object.entries(flags).every(([id, value]) => /^\d+$/.test(id) && typeof value === "boolean");
}

export function prepareSkillEffects(options = {}) {
    return prepareDailyIndex({ published, valid, buildIndex, path: destination, ...options });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await prepareSkillEffects({ daily: process.argv.includes("--daily") });
}
