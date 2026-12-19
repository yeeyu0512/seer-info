import { createConcurrencyLimiter } from "../shared/concurrency.js";
import { getSharedLookupRepository } from "../lookup/repository.js";
import { createTrainingImages } from "./images.js";
import { createSuitEyeDetector } from "./suit-equipment.js";

export function trainingResources(options) {
    const { fetchSeerJson, convertToSimplifiedChinese: simplified } = options;
    const cache = new Map();
    const schedule = createConcurrencyLimiter(6);
    function fetchCached(url) {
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
    return { repository, images, fetchCached, suitHasEye:createSuitEyeDetector(fetchCached) };
}
