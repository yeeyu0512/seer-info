export const PET_CATALOG_SNAPSHOT_URL = new URL("../../data/pet-catalog.json", import.meta.url).href;

const validId = value => Number.isSafeInteger(value) && value > 0;
const validName = value => typeof value === "string" && value.trim().length > 0;
const validHash = value => typeof value === "string" && /^[a-f0-9]{7,64}$/i.test(value);
const validCommit = value => typeof value === "string" && /^[a-f0-9]{40}$/i.test(value);

export function validatePetCatalogSnapshot(value) {
    const invalid = () => new Error("精靈圖鑑快照格式或筆數不完整。");
    if (value?.schema !== 1 || !validCommit(value.sourceCommit)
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
    return value;
}

export async function loadPublishedPetCatalog() {
    const response = await fetch(PET_CATALOG_SNAPSHOT_URL, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`精靈圖鑑快照載入失敗（${response.status}）。`);
    return validatePetCatalogSnapshot(await response.json());
}
