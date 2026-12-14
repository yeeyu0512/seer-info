import { readFile, rename, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { mapWithConcurrency } from "../js/shared/concurrency.js";

const destination = new URL("../data/skill-effects.json", import.meta.url);
const published = "https://seerinfo.app/data/skill-effects.json";
const size = 200;

async function getJson(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`Skill effect data: HTTP ${response.status}`);
    return response.json();
}

async function buildIndex(read, now) {
    function page(offset) {
        const url = new URL("https://api.seerapi.com/v1/skill_effect_type");
        url.search = new URLSearchParams({ offset, limit: size, expand: true });
        return read(url);
    }
    const first = await page(0);
    if (!Number.isSafeInteger(first.count) || first.count <= 0) throw new Error("Missing effect count");
    const offsets = Array.from({ length: Math.ceil(first.count / size) - 1 }, (_, i) => (i + 1) * size);
    const pages = [first, ...await mapWithConcurrency(offsets, 3, page)];
    const flags = {};
    for (const { count, results } of pages) {
        if (count !== first.count) throw new Error("Skill effect count changed");
        for (const { id, pve_effective } of results) {
            if (!Number.isSafeInteger(id) || id < 0 || typeof pve_effective !== "boolean" || id in flags) {
                throw new Error(`Invalid or duplicate skill effect: ${id}`);
            }
            flags[id] = pve_effective;
        }
    }
    if (Object.keys(flags).length !== first.count) throw new Error("Incomplete skill effect index");
    // Keep direct ID lookups compatible with the original flat index.
    return { ...flags, updatedAt: now, count: first.count };
}

function valid(index, now) {
    if (!index || !Number.isSafeInteger(index.updatedAt) || index.updatedAt > now) return false;
    const { count, updatedAt, ...flags } = index;
    return count > 0 && Object.keys(flags).length === count &&
        Object.entries(flags).every(([id, value]) => /^\d+$/.test(id) && typeof value === "boolean");
}

export async function prepareSkillEffects({ daily = false, read = getJson, path = destination, now = Date.now() } = {}) {
    // 10:00 UTC is 18:00 UTC+8. A missed run is retried at the next deployment.
    const cutoff = new Date(now);
    cutoff.setUTCHours(10, 0, 0, 0);
    if (cutoff > now) cutoff.setUTCDate(cutoff.getUTCDate() - 1);
    let index;
    if (daily) {
        const candidates = await Promise.allSettled([read(published), readFile(path, "utf8").then(JSON.parse)]);
        index = candidates.map(result => result.value).filter(value => valid(value, now))
            .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    }
    if (!index || index.updatedAt < cutoff) {
        try {
            index = await buildIndex(read, now);
        } catch (error) {
            if (!index) throw error;
            console.warn(`Reusing previous skill effect index: ${error.message}`);
        }
    }
    const temp = new URL(path.href + ".tmp");
    await writeFile(temp, JSON.stringify(index) + "\n");
    await rename(temp, path);
    console.log(`Skill effects: ${index.count} updated ${new Date(index.updatedAt).toISOString()}`);
    return index;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await prepareSkillEffects({ daily: process.argv.includes("--daily") });
}
