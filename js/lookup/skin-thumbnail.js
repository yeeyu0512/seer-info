import { skinThumbnailPetId } from "./skin-image.js";

export function skinImageResourceId(skin, kind = 'head') {
    const thumbnailPetId = kind === 'head' ? skinThumbnailPetId(skin) : null;
    if (thumbnailPetId !== null) return String(thumbnailPetId);
    if (Number(skin?.id) === 840) return '1400812';
    const resourceId = Number(skin?.resource_id);
    if (Number.isSafeInteger(resourceId) && resourceId > 0) return String(resourceId);
    const skinId = Number(skin?.id);
    return Number.isSafeInteger(skinId) && skinId > 0 ? '1400' + skinId : '';
}

export function findExactSkinThumbnailPet(pets, name, linkedPetId) {
    const exact = pets.filter(pet => Number.isSafeInteger(Number(pet?.id)) && Number(pet.id) > 0
        && String(pet.name || '').trim() === name);
    return exact.find(pet => String(pet.id) === String(linkedPetId)) || exact[0] || null;
}
