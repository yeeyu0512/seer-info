import { pathToFileURL } from "node:url";
import { prepareDailyIndex, readCatalog } from "./daily-index.mjs";

function valid(index, now) {
    return Number.isSafeInteger(index?.updatedAt) && index.updatedAt <= now &&
        Array.isArray(index.entries) && index.entries.length === index.count && index.count > 0 &&
        index.entries.every(entry => Number.isSafeInteger(entry.id) && typeof entry.name === "string" &&
            typeof entry.desc === "string" && Array.isArray(entry.pets) && entry.pets.every(Number.isSafeInteger));
}

async function buildIndex(read, now) {
    const records = await readCatalog("glossary_entry", read);
    const entries = records.map(({ id, name, desc, kind, pet }) => ({
        id, name, desc, kind, pets: (pet || []).map(item => item.id)
    }));
    const index = { updatedAt: now, count: entries.length, entries };
    if (!valid(index, now)) throw new Error("Invalid glossary");
    return index;
}

export function prepareGlossary(options = {}) {
    return prepareDailyIndex({
        published: "https://seerinfo.app/data/glossary.json",
        path: new URL("../data/glossary.json", import.meta.url),
        valid, buildIndex, ...options
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await prepareGlossary({ daily: process.argv.includes("--daily") });
}
