import { loadNatures, loadEquipment, loadSuits } from "../data/training-snapshot.js";
import { mintmarkSnapshot } from "../data/mintmark-snapshot.js";
import { createConcurrencyLimiter } from "../shared/concurrency.js";
import { getSharedLookupRepository } from "../lookup/repository.js";
import { createTrainingImages } from "./images.js";
import { createSuitEyeDetector } from "./suit-equipment.js";

export function trainingResources(options) {
    const { fetchSeerJson, convertToSimplifiedChinese: simplified } = options;
    const cache = new Map();
    const schedule = createConcurrencyLimiter(6);
    async function fetchCached(url) {
        const { pathname, searchParams, origin } = new URL(url);
        const [, , kind, id] = pathname.split("/");
        if (kind === "equip" || kind === "title" || kind === "suit") {
            if (id) url = origin + pathname;
            if (cache.has(url)) return cache.get(url);
            const load = kind === "suit" ? loadSuits : loadEquipment;
            const data = await load().catch(() => null);
            if (data && kind === "suit" && !id && !searchParams.has("offset")) {
                return {count:data.suit.length, results:data.suit, next:null};
            }
            if (data && id) {
                const record = data[kind].find(item => item.id === Number(id));
                if (record) return record;
            } else if (data && searchParams.has("name")) {
                const matches = data[kind].filter(item => item.name.includes(searchParams.get("name")));
                if (matches.length) return {count:matches.length, results:matches.slice(0,20)};
            }
        }
        return fetchRemote(url);
    }
    function fetchRemote(url) {
        if (!cache.has(url)) {
            const request = schedule(() => fetchSeerJson(url, {signal: AbortSignal.timeout(20000)}));
            cache.set(url, request.catch(error => {
                cache.delete(url);
                throw error;
            }));
        }
        return cache.get(url);
    }
    const repository = getSharedLookupRepository(options);
    const images = createTrainingImages({fetchCached, simplified, getSnapshot:repository.getPetCatalogSnapshot});
    return { repository, images, fetchCached, loadNatures, mintmarks:mintmarkSnapshot, suitHasEye:createSuitEyeDetector(fetchCached) };
}
