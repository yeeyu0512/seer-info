import { weekStart } from './weekly-updates.js';

export const PET_CATALOG_SNAPSHOT_URL = new URL("../../data/pet-catalog.json", import.meta.url).href;

const validId = value => Number.isSafeInteger(value) && value > 0;
const validName = value => typeof value === "string" && value.trim().length > 0;
const validHash = value => typeof value === "string" && /^[a-f0-9]{7,64}$/i.test(value);
const validCommit = value => typeof value === "string" && /^[a-f0-9]{40}$/i.test(value);

export function validatePetCatalogSnapshot(value) {
    const invalid = () => new Error("精靈圖鑑快照格式或筆數不完整。");
    if (![1, 2].includes(value?.schema) || !validCommit(value.sourceCommit)
        || !Number.isFinite(Date.parse(value.sourceUpdatedAt))
        || !validHash(value.petHash) || !validHash(value.typeHash)
        || !Array.isArray(value.pets) || !Array.isArray(value.types)
        || value.pets.length !== value.petCount || value.types.length !== value.typeCount
        || value.pets.length < 1 || value.pets.length > 20000 || value.types.length < 1 || value.types.length > 2000) throw invalid();
    const typeIds = new Set();
    for (const type of value.types) {
        if (!validId(type?.id) || !validName(type.name) || typeof type.isDouble !== "boolean" || typeIds.has(type.id)) throw invalid();
        typeIds.add(type.id);
    }
    const petIds = new Set();
    for (const pet of value.pets) {
        if (!validId(pet?.id) || !validName(pet.name) || petIds.has(pet.id)
            || (pet.typeId !== null && !typeIds.has(pet.typeId))
            || (pet.advance !== undefined && !validId(pet.advance?.id))) throw invalid();
        petIds.add(pet.id);
    }
    if (value.schema === 2) {
        const { skins, skinCategoryIds } = value;
        if (!validHash(value.skinHash) || !validHash(value.skinCategoryHash)
            || !Array.isArray(skins) || !Array.isArray(skinCategoryIds)
            || skins.length !== value.skinCount || skinCategoryIds.length !== value.skinCategoryCount
            || skins.length < 1 || skins.length > 5000 || skinCategoryIds.length < 1 || skinCategoryIds.length > 200) throw invalid();
        const categories = new Set(skinCategoryIds);
        if (categories.size !== skinCategoryIds.length
            || skinCategoryIds.some(id => !Number.isSafeInteger(id) || id < 0)) throw invalid();
        const skinIds = new Set();
        for (const skin of skins) {
            if (!validId(skin?.id) || !validName(skin.name) || skinIds.has(skin.id)
                || !petIds.has(skin.pet?.id)
                || (skin.resource_id !== null && !validId(skin.resource_id))
                || (skin.category !== null && !categories.has(skin.category?.id))) throw invalid();
            skinIds.add(skin.id);
        }
    }
    return value;
}

const localBase = new URL('./', PET_CATALOG_SNAPSHOT_URL);
const publishedBase = new URL('https://seerinfo.app/data/');
const preview = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(localBase.hostname);
let pending;

function previewTimeout(ms) {
    if (AbortSignal.timeout) return AbortSignal.timeout(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
}

async function readCatalog(base, signal, cache = 'no-cache') {
    const response = await fetch(new URL('pet-catalog.json', base).href, { signal, cache });
    if (!response.ok) throw new Error(`精靈圖鑑快照載入失敗（${response.status}）。`);
    return { base, catalog: validatePetCatalogSnapshot(await response.json()),
        managed: response.headers?.get('X-Pet-Data') === 'managed' };
}

async function readGeneration(base) {
    const signal = previewTimeout(4000);
    const [source, response] = await Promise.all([
        readCatalog(base, signal),
        fetch(new URL('effect-lookup/index.json', base), { signal, cache: 'no-cache' })
    ]);
    if (!response.ok) throw Error('Missing snapshot index');
    const index = await response.json();
    if (index.sourceCommit !== source.catalog.sourceCommit || index.schema !== 3 ||
        !['catalog', 'effects', 'details', 'pets', 'soulmarks'].every(key =>
            Array.isArray(index[key]) && index[key].length)) throw Error('Incomplete snapshot');
    return { ...source, index };
}

async function readLocalGeneration() {
    const root = new URL('../tmp/pet-data/', localBase);
    const response = await fetch(new URL('active', root), { cache: 'no-store', signal: previewTimeout(1500) });
    const slot = response.ok && await response.text();
    if (slot !== 'a' && slot !== 'b') return null;
    return readGeneration(new URL(slot + '/', root));
}

async function selectPreview() {
    const local = await readCatalog(localBase, previewTimeout(4000)).catch(() => null);
    if (local?.managed) {
        if (Date.parse(local.catalog.sourceUpdatedAt) >= Date.parse(weekStart())) return local;
        const live = await readGeneration(publishedBase).catch(() => null);
        return live && Date.parse(live.catalog.sourceUpdatedAt) > Date.parse(local.catalog.sourceUpdatedAt)
            ? live : local;
    }
    const [saved, published] = await Promise.all([
        readLocalGeneration().catch(() => null), readGeneration(publishedBase).catch(() => null)
    ]);
    // Pin the catalog and all detail shards to one origin for the page lifetime.
    const selected = [saved, published, local].filter(Boolean).sort((a, b) =>
        Date.parse(b.catalog.sourceUpdatedAt) - Date.parse(a.catalog.sourceUpdatedAt))[0];
    if (!selected) throw Error('沒有可用的精靈快照');
    return selected;
}

export function previewPetData() {
    if (!preview) return null;
    return pending ??= selectPreview().catch(error => { pending = null; throw error; });
}

export async function loadPublishedPetCatalog(signal, reload = false) {
    if (preview && reload) pending = undefined;
    const [{ catalog }, aliases] = await Promise.all([
        preview ? previewPetData() : readCatalog(localBase, signal ?? AbortSignal.timeout(8000), reload ? 'reload' : 'no-cache'),
        loadPetAliases()
    ]);
    return withPetAliases(catalog, aliases);
}

let aliasRequest;
export function loadPetAliases() {
    return aliasRequest ??= fetch(new URL('pet-aliases.json', localBase), {
        cache: 'no-cache', signal: previewTimeout(3000)
    }).then(response => {
        if (!response.ok) throw Error(String(response.status));
        return response.json();
    }).catch(error => {
        aliasRequest = undefined;
        console.warn('精靈別名載入失敗，仍可搜尋正式名稱與編號。', error);
        return null;
    });
}

export function withPetAliases(catalog, aliases) {
    if (!aliases) return catalog;
    const pets = catalog.pets.map(pet => {
        const names = aliases[pet.id]?.aliases;
        if (!Array.isArray(names)) return pet;
        return { ...pet, searchAliases: [...new Set([...(pet.searchAliases ?? []), ...names.filter(validName)])] };
    });
    return { ...catalog, pets };
}
