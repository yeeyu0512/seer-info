import { note, reused } from './sync-summary.mjs';
import { readJson } from './sync-request.mjs';
import { readFile, rename, writeFile } from "node:fs/promises";
import { mapWithConcurrency } from "../js/shared/concurrency.js";

const size = 200;

async function getJson(url) {
    return readJson(url);
}

export async function readCatalog(resource, read) {
    function page(offset) {
        const url = new URL("https://api.seerapi.com/v1/" + resource);
        url.search = new URLSearchParams({ offset, limit: size, expand: true });
        return read(url);
    }
    const first = await page(0);
    if (!Number.isSafeInteger(first.count) || first.count <= 0) throw new Error("Missing catalog count");
    const offsets = Array.from({ length: Math.ceil(first.count / size) - 1 }, (_, i) => (i + 1) * size);
    const pages = [first, ...await mapWithConcurrency(offsets, 3, page)];
    if (pages.some(page => page.count !== first.count)) throw new Error("Catalog count changed");
    const records = pages.flatMap(page => page.results);
    if (records.length !== first.count || new Set(records.map(row => row.id)).size !== first.count) {
        throw new Error("Incomplete catalog");
    }
    return records;
}

export async function prepareDailyIndex({ published, valid, buildIndex, daily = false, read = getJson, path, now = Date.now() } = {}) {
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
            reused(error.message);
            console.warn(`Reusing previous index: ${error.message}`);
        }
    }
    const temp = new URL(path.href + ".tmp");
    await writeFile(temp, JSON.stringify(index) + "\n");
    await rename(temp, path);
    note(index.count + ' 筆，更新時間 ' + new Date(index.updatedAt).toISOString());
    console.log(`${path.pathname}: ${index.count} updated ${new Date(index.updatedAt).toISOString()}`);
    return index;
}

