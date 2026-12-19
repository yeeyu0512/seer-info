import { createConcurrencyLimiter, mapWithConcurrency } from "../shared/concurrency.js";
import { loadPublishedPetCatalog } from "../data/pet-catalog-snapshot.js";
import { loadSkill } from "./skill-cache.js";
import { skillSnapshot } from "../data/skill-snapshot.js";

const sharedRepositories = new WeakMap();
export function getSharedLookupRepository(dependencies) {
    const key = dependencies.fetchSeerJson;
    if (!sharedRepositories.has(key)) sharedRepositories.set(key,createLookupRepository({loadPetCatalogSnapshot: loadPublishedPetCatalog, ...dependencies}));
    return sharedRepositories.get(key);
}

// Data caches belong to this instance; no UI or DOM dependency.
export function createLookupRepository({ fetchSeerJson, convertToTraditionalChinese, convertToSimplifiedChinese, loadPetCatalogSnapshot, snapshot = skillSnapshot }) {
    const elementTypeDetailsCache = new Map();
    const seerPetDetailsCache = new Map();
    const seerSkillDetailsCache = new Map();
    const seerSkillActivationItemCache = new Map();
    const seerSoulmarkDetailsCache = new Map();
    const seerPetAdvanceCache = new Map();
    let seerSkinCatalogPromise = null;
    let seerPetCatalogPromise = null;
    let petCatalogSnapshotPromise = null;
    let previewPets = [];
    let seerSkinEntriesPromise = null;
    let cachedSkinEntries = [];
    let seerElementTypeCombinationsPromise = null;
    let seerElementTypeCombinations = [];
    // Details are split into sections, but share a single small upstream request budget.
    const relatedConcurrency = 8;
    const runRelatedRequest = createConcurrencyLimiter(relatedConcurrency);
    const relatedCaches = { skill: seerSkillDetailsCache, skill_activation_item: seerSkillActivationItemCache, soulmark: seerSoulmarkDetailsCache, pet_advance: seerPetAdvanceCache };

    async function fetchCatalogPage(url) {
        for (let attempt = 0; ; attempt++) {
            try {
                return await fetchSeerJson(url);
            } catch (error) {
                if (attempt >= 2 || !(error instanceof TypeError || [429, 500, 502, 503, 504].includes(error.status))) throw error;
                await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
            }
        }
    }

    function getPetCatalogSnapshot() {
        if (!loadPetCatalogSnapshot) return Promise.resolve(null);
        if (!petCatalogSnapshotPromise) {
            petCatalogSnapshotPromise = loadPetCatalogSnapshot().then(snapshot => {
                previewPets = snapshot?.pets ?? [];
                if (snapshot?.types && !seerElementTypeCombinations.length) {
                    seerElementTypeCombinations = snapshot.types;
                }
                return snapshot;
            }).catch(() => {
                petCatalogSnapshotPromise = null;
                return null;
            });
        }
        return petCatalogSnapshotPromise;
    }

    function fetchSeerElementTypeCombinations() {
        if (!seerElementTypeCombinationsPromise) {
            seerElementTypeCombinationsPromise = getPetCatalogSnapshot().then(async snapshot => {
                if (snapshot) {
                    seerElementTypeCombinations = snapshot.types;
                    return snapshot.types;
                }
                const page = await fetchSeerJson(
                    "https://api.seerapi.com/v1/element_type_combination?offset=0&limit=200&expand=true"
                );
                if (!Array.isArray(page.results)) throw new Error("SeerAPI 回傳的屬性清單格式無效。");
                const combinations = page.results.map((item) => {
                    const id = Number(item && item.id);
                    const name = String(item && item.name || "").trim();
                    if (
                        !Number.isSafeInteger(id) || id <= 0
                        || !name
                        || typeof (item && item.is_double) !== "boolean"
                    ) {
                        throw new Error("SeerAPI 回傳了不完整的屬性資料。");
                    }
                    return { id, name, isDouble: item.is_double };
                });
                const count = Number(page.count);
                if (!Number.isSafeInteger(count) || count !== combinations.length) {
                    throw new Error("SeerAPI 回傳的屬性清單筆數不完整。");
                }
                if (combinations.length === 0) throw new Error("SeerAPI 沒有提供可用的屬性資料。");
                seerElementTypeCombinations = combinations;
                return combinations;
            }).catch((error) => {
                seerElementTypeCombinationsPromise = null;
                seerElementTypeCombinations = [];
                throw error;
            });
        }
        return seerElementTypeCombinationsPromise;
    }

    function fetchSeerPetCatalog(onProgress = () => {}) {
        if (!seerPetCatalogPromise) {
            seerPetCatalogPromise = (async () => {
                const snapshot = await getPetCatalogSnapshot();
                if (snapshot) {
                    onProgress(snapshot.petCount, snapshot.petCount);
                    return snapshot.pets;
                }
                const firstPage = await fetchCatalogPage(
                    petPageUrl(0, true)
                );
                const count = readPetCatalogCount(firstPage);
                const offsets = Array.from({ length: Math.max(0, Math.ceil(count / 200) - 1) },
                    (_, i) => (i + 1) * 200);
                const first = readExpandedPetPage(firstPage, 0);
                let loaded = first.pets.length;
                onProgress(Math.min(loaded, count), count);
                const pages = [first, ...await mapWithConcurrency(offsets, 4, async offset => {
                    const page = readExpandedPetPage(await fetchCatalogPage(petPageUrl(offset, true)), offset);
                    loaded += page.pets.length;
                    onProgress(Math.min(loaded, count), count);
                    return page;
                })];

                const petsById = new Map();
                let needsFullIndex = false;
                for (const page of pages) {
                    if (page.count !== count || (first.hash && page.hash && first.hash !== page.hash)) needsFullIndex = true;
                    for (const pet of page.pets) {
                        if (petsById.has(pet.id)) needsFullIndex = true;
                        petsById.set(pet.id, pet);
                    }
                }
                const indexes = new Map();
                const missingIds = new Set();
                if (!needsFullIndex) {
                    for (const page of pages) {
                        const expected = Math.min(200, count - page.offset);
                        if (page.pets.length === expected) continue;

                        const index = await fetchCatalogPage(petPageUrl(page.offset));
                        indexes.set(page.offset, index);
                        const ids = readPetIndexPage(index, page.offset, count, first.hash);
                        const pageIds = new Set(page.pets.map(pet => pet.id));
                        const indexedIds = ids && new Set(ids);
                        if (!ids || page.pets.some(pet => !indexedIds.has(pet.id))
                            || ids.some(id => !pageIds.has(id) && (petsById.has(id) || missingIds.has(id)))) {
                            needsFullIndex = true;
                            break;
                        }
                        for (const id of ids) {
                            if (!petsById.has(id)) missingIds.add(id);
                        }
                    }
                }

                // A missing record or a newer API revision can shift later offsets.
                // Reconcile by ID across the whole index rather than trusting page boundaries.
                let pets;
                if (needsFullIndex) {
                    pets = await reconcilePetCatalog(petsById, indexes, onProgress);
                } else {
                    pets = [...petsById.values(), ...await fetchMissingPets([...missingIds])];
                    onProgress(pets.length, count);
                }
                return pets.sort((first, second) => second.id - first.id);
            })().catch((error) => {
                seerPetCatalogPromise = null;
                throw error;
            });
        }
        return seerPetCatalogPromise;
    }

    function petPageUrl(offset, expanded = false) {
        return `https://api.seerapi.com/v1/pet?offset=${offset}&limit=200${expanded ? "&expand=true" : ""}`;
    }

    function readPetCatalogCount(page) {
        const count = Number(page.count);
        if (!Number.isSafeInteger(count) || count < 0 || count > 20000) {
            throw new Error("SeerAPI 回傳的精靈筆數無效。");
        }
        return count;
    }

    function readExpandedPetPage(page, offset) {
        if (!Array.isArray(page.results)) throw new Error("SeerAPI 回傳的精靈分頁格式無效。");
        const pets = page.results.map(toSeerPetCatalogEntry);
        return { offset, pets, hash: page.hash, count: Number(page.count) };
    }

    function readPetIndexPage(page, offset, count, hash) {
        if (Number(page.count) !== count || (hash && page.hash && hash !== page.hash)
            || !Array.isArray(page.results) || page.results.length !== Math.min(200, count - offset)) return null;
        const ids = page.results.map(item => toSeerPetCatalogEntry(item).id);
        return new Set(ids).size === ids.length ? ids : null;
    }

    async function fetchMissingPets(ids) {
        if (ids.length > 200) throw new Error("SeerAPI 精靈資料缺漏超過 200 筆，請重試。");
        return mapWithConcurrency(ids, 4, async id => {
            const pet = toSeerPetCatalogEntry(await fetchCatalogPage(`https://api.seerapi.com/v1/pet/${id}`));
            if (pet.id !== id) throw new Error("SeerAPI 回傳的精靈 ID 不符。");
            return pet;
        });
    }

    async function reconcilePetCatalog(petsById, indexes, onProgress) {
        const first = indexes.get(0) ?? await fetchCatalogPage(petPageUrl(0));
        const count = readPetCatalogCount(first);
        const firstIds = readPetIndexPage(first, 0, count, first.hash);
        const badIndex = () => new Error("SeerAPI 精靈索引不完整或已變動，請重試。");
        if (!firstIds || (count === 0 && petsById.size > 0)) throw badIndex();
        const offsets = Array.from({ length: Math.max(0, Math.ceil(count / 200) - 1) }, (_, i) => (i + 1) * 200);
        const pages = await mapWithConcurrency(offsets, 4, async offset => {
            const cached = indexes.get(offset);
            const ids = (cached && readPetIndexPage(cached, offset, count, first.hash))
                || readPetIndexPage(await fetchCatalogPage(petPageUrl(offset)), offset, count, first.hash);
            if (!ids) throw badIndex();
            return ids;
        });
        const ids = firstIds.concat(...pages);
        if (ids.length !== count || new Set(ids).size !== count) throw badIndex();

        const missing = ids.filter(id => !petsById.has(id));
        // Do not turn an upstream outage into thousands of individual requests.
        for (const pet of await fetchMissingPets(missing)) petsById.set(pet.id, pet);
        onProgress(count, count);
        return ids.map(id => petsById.get(id));
    }

    function toSeerPetCatalogEntry(pet) {
        const id = Number(pet && pet.id);
        const typeId = Number(pet && pet.type && pet.type.id);
        if (!Number.isSafeInteger(id) || id < 1) throw new Error("SeerAPI 回傳了無效的精靈 ID。");
        return {
            id,
            name: String(pet && pet.name || ""),
            ...(pet.advance?.id != null ? {advance:pet.advance} : {}),
            typeId: Number.isSafeInteger(typeId) && typeId > 0 ? typeId : null
        };
    }

    function fetchSeerSkinCatalog() {
        if (!seerSkinCatalogPromise) {
            seerSkinCatalogPromise = (async () => {
                const snapshot = await getPetCatalogSnapshot();
                if (snapshot?.skins) return snapshot.skins;
                const skins = [];
                const seenIds = new Set();
                let expectedCount = null;
                let nextUrl = "https://api.seerapi.com/v1/pet_skin?offset=0&limit=200&expand=true";
                const visitedPageUrls = new Set();
                while (nextUrl) {
                    const parsedUrl = new URL(nextUrl);
                    if (parsedUrl.origin !== "https://api.seerapi.com") {
                        throw new Error("SeerAPI 回傳了無效的皮膚分頁網址。");
                    }
                    if (visitedPageUrls.has(parsedUrl.href)) {
                        throw new Error("SeerAPI 回傳重複的皮膚分頁網址。");
                    }
                    visitedPageUrls.add(parsedUrl.href);
                    const page = await fetchCatalogPage(parsedUrl.href);
                    if (!Array.isArray(page.results)) {
                        throw new Error("SeerAPI 回傳的皮膚清單格式無效。");
                    }
                    if (page.count !== undefined) {
                        if (!Number.isSafeInteger(page.count) || page.count < 0 || page.count > 5000
                            || (expectedCount !== null && expectedCount !== page.count)) {
                            throw new Error("SeerAPI 回傳的皮膚筆數無效或已變動，請重試。");
                        }
                        expectedCount = page.count;
                    }
                    for (const skin of page.results) {
                        if (!Number.isSafeInteger(Number(skin?.id)) || Number(skin.id) < 1
                            || !Number.isSafeInteger(Number(skin?.pet?.id)) || Number(skin.pet.id) < 1
                            || seenIds.has(String(skin.id))) {
                            throw new Error("SeerAPI 回傳了無效或重複的皮膚資料。");
                        }
                        seenIds.add(String(skin.id));
                        skins.push(skin);
                    }
                    if (skins.length > 5000) {
                        throw new Error("SeerAPI 皮膚清單超出可處理筆數。");
                    }
                    nextUrl = page.next || null;
                }
                if (expectedCount !== null && skins.length !== expectedCount) {
                    throw new Error(`SeerAPI 皮膚資料不完整（收到 ${skins.length}／${expectedCount} 筆）。`);
                }
                return skins;
            })().catch((error) => {
                seerSkinCatalogPromise = null;
                throw error;
            });
        }
        return seerSkinCatalogPromise;
    }

    async function fetchSeerSkinCategoryIds() {
        const snapshot = await getPetCatalogSnapshot();
        if (snapshot?.skinCategoryIds) return snapshot.skinCategoryIds;
        const page = await fetchCatalogPage("https://api.seerapi.com/v1/pet_skin_category?offset=0&limit=100");
        if (!Array.isArray(page.results)) throw new Error("SeerAPI 回傳的皮膚種類格式無效。");
        return [...new Set(page.results
            .map(category => Number(category?.id))
            .filter(id => Number.isSafeInteger(id) && id >= 0))].sort((first, second) => first - second);
    }

    function fetchSeerSkinEntries() {
        if (!seerSkinEntriesPromise) {
            seerSkinEntriesPromise = Promise.all([fetchSeerSkinCatalog(), fetchSeerPetCatalog()])
                .then(async ([skins, pets]) => {
                    const petsById = new Map(pets.map(pet => [String(pet.id), {
                        id: pet.id, name: pet.name, type: pet.typeId ? { id: pet.typeId } : null
                    }]));
                    // Only missing catalog references need an individual request.
                    const missingIds = [...new Set(skins.map(skin => String(skin.pet.id)))]
                        .filter(id => !petsById.get(id)?.name);
                    await mapWithConcurrency(missingIds, 4, async id => {
                        petsById.set(id, await fetchSeerPetDetails(id));
                    });
                    cachedSkinEntries = skins.map(skin => ({ skin, pet: petsById.get(String(skin.pet.id)) }));
                    return cachedSkinEntries;
                }).catch(error => {
                    seerSkinEntriesPromise = null;
                    throw error;
                });
        }
        return seerSkinEntriesPromise;
    }

    async function findCatalogSkinEntry(id) {
        const cached = cachedSkinEntries.find(entry => Number(entry.skin.id) === id);
        if (cached) return cached;
        const catalog = await getPetCatalogSnapshot();
        const skin = catalog?.skins?.find(item => item.id === id);
        if (!skin) return null;
        const pet = catalog.pets.find(item => item.id === skin.pet.id);
        return { skin, pet: pet && { id: pet.id, name: pet.name, type: pet.typeId ? { id: pet.typeId } : null } };
    }

    function fetchSeerPetDetails(petId) {
        const key = String(petId);
        let petPromise = seerPetDetailsCache.get(key);
        if (!petPromise) {
            petPromise = fetchSeerJson(`https://api.seerapi.com/v1/pet/${encodeURIComponent(key)}`, { cache: "no-cache", signal: AbortSignal.timeout(20000) })
                .catch(async error => {
                    if (error.status === 404 || error.status >= 500) {
                        const catalog = await getPetCatalogSnapshot();
                        if (catalog?.sourceCommit && catalog.pets.some(pet => pet.id === Number(key))) {
                            snapshot.refresh();
                            const record = await snapshot.pet(key, catalog.sourceCommit).catch(() => null);
                            if (record) return record;
                        }
                    }
                    throw error;
                })
                .catch((error) => {
                    seerPetDetailsCache.delete(key);
                    throw error;
                });
            seerPetDetailsCache.set(key, petPromise);
        }
        return petPromise;
    }

    async function fetchSeerPetsByName(query) {
        const searchTerms = [...new Set([query, convertToSimplifiedChinese(query)].filter(Boolean))];
        const responses = await Promise.all(searchTerms.map((term) => {
            const params = new URLSearchParams({ name: term, offset: "0", limit: "10", expand: "true" });
            return fetchSeerJson(`https://api.seerapi.com/v1/pet?${params}`);
        }));
        const petsById = new Map();
        responses.forEach((response) => {
            (response.results || []).forEach((pet) => {
                if (pet && pet.id !== undefined && !petsById.has(String(pet.id))) {
                    petsById.set(String(pet.id), pet);
                }
            });
        });
        return { pets: Array.from(petsById.values()), responses };
    }

    function fetchSeerElementTypeDetails(typeId) {
        const key = String(typeId);
        let detailsPromise = elementTypeDetailsCache.get(key);
        if (!detailsPromise) {
            detailsPromise = fetchSeerJson(
                `https://api.seerapi.com/v1/element_type_combination/${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(20000) }
            ).then((details) => {
                const resolvedId = Number(details && details.id ? details.id : typeId);
                if (!Number.isSafeInteger(resolvedId) || resolvedId <= 0) {
                    throw new Error("SeerAPI 回傳的屬性 ID 無效。");
                }
                return {
                    id: resolvedId,
                    name: convertToTraditionalChinese(details && details.name ? String(details.name).trim() : "")
                };
            }).catch((error) => {
                elementTypeDetailsCache.delete(key);
                throw error;
            });
            elementTypeDetailsCache.set(key, detailsPromise);
        }
        return detailsPromise;
    }

    async function fetchSeerPetInfo(petId) {
        const catalog = await petCatalogSnapshotPromise;
        const record = await snapshot.pet(petId, catalog?.sourceCommit).catch(() => null);
        return record ?? fetchSeerPetDetails(petId);
    }

    async function fetchPetFormPreview(petId) {
        // A catalog preview only needs the name and type. Leave full details to the dialog.
        return previewPets.find(pet => pet.id === Number(petId)) ?? fetchSeerPetInfo(petId);
    }

    async function fetchSeerPetRelatedRecords(references, resource, shouldContinue = () => true, onRecord) {
        const cache = relatedCaches[resource];
        if (!cache) throw new Error(`Unknown related resource: ${resource}`);
        const getRelatedReference = (item) => item && (item[resource] || item);
        const uniqueIds = [...new Set(references
            .map((item) => getRelatedReference(item) && getRelatedReference(item).id)
            .filter((id) => id !== undefined && id !== null)
            .map(String))];
        const pendingIds = uniqueIds.slice();
        const recordsById = new Map();
        let partialError;
        const workers = Array.from({ length: Math.min(relatedConcurrency, pendingIds.length) }, async () => {
            while (pendingIds.length && shouldContinue()) {
                const id = pendingIds.shift();
                let promise = cache.get(id);
                if (!promise) {
                    const reference = references.find((item) =>
                        getRelatedReference(item) && String(getRelatedReference(item).id) === id
                    );
                    const relatedUrl = reference && getRelatedReference(reference).url;
                    const endpoint = relatedUrl || `https://api.seerapi.com/v1/${resource}/${encodeURIComponent(id)}`;
                    const parsedUrl = new URL(endpoint);
                    if (parsedUrl.origin !== "https://api.seerapi.com") {
                        throw new Error(`SeerAPI 回傳了無效的 ${resource} 資料網址。`);
                    }
                    const request = () => runRelatedRequest(() => fetchSeerJson(parsedUrl.href, { signal: AbortSignal.timeout(20000) }));
                    const load = () => {
                        if (resource === "skill") return loadSkill(id, request, snapshot);
                        if (resource === "soulmark") {
                            return snapshot.soulmark(id).catch(() => null).then(record => record ?? request());
                        }
                        return request();
                    };
                    promise = load()
                        .catch((error) => {
                            cache.delete(id);
                            throw error;
                        });
                    cache.set(id, promise);
                }
                let record;
                try {
                    record = await promise;
                } catch (error) {
                    if (!onRecord) throw error;
                    partialError = error;
                    continue;
                }
                recordsById.set(id, record);
                if (onRecord && shouldContinue()) onRecord(id, record);
            }
        });
        await Promise.all(workers);
        if (!shouldContinue()) return [];
        if (partialError) throw partialError;
        return references.map((reference) => {
            const relatedReference = getRelatedReference(reference);
            const id = relatedReference && String(relatedReference.id);
            return { reference, record: id ? recordsById.get(id) : null };
        });
    }
    return { getPetCatalogSnapshot, fetchSeerElementTypeCombinations, fetchSeerPetCatalog, fetchSeerSkinCatalog, fetchSeerSkinEntries, fetchSeerSkinCategoryIds, fetchSeerPetDetails, fetchSeerPetsByName, fetchSeerElementTypeDetails, fetchSeerPetInfo, fetchSeerPetRelatedRecords,
        getElementTypeCombinations: () => seerElementTypeCombinations,
        findCatalogSkinEntry, fetchPetFormPreview,
        getCachedElementTypeDetails: id => elementTypeDetailsCache.get(String(id))
    };
}
