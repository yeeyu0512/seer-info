import { skinImageId } from './seer-training-selectors.js';
import { createTrainingImages } from './training/images.js';
import { showImageLoading, skinThumbnailPetId } from './lookup/skin-image.js';
import { loadPublishedPetCatalog } from './data/pet-catalog-snapshot.js';

async function fetchImageData(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('無法取得皮膚圖片資料');
    return response.json();
}

// Reuse the site's skin resource overrides and original-appearance fallback.
// This cache contains public image metadata only, never player query results.
export function createPlayerPetImages({ fetchJson = fetchImageData, loadCatalog = loadPublishedPetCatalog } = {}) {
    const requests = new Map();
    let catalogRequest;
    const skins = new Map();
    function warmCatalog() {
        catalogRequest ??= loadCatalog().then(catalog => {
            for (const skin of catalog.skins || []) skins.set(Number(skin.id), skin);
        }).catch(() => { catalogRequest = undefined; });
        return catalogRequest;
    }
    function fetchCached(url) {
        if (!requests.has(url)) {
            const pending = Promise.resolve().then(() => fetchJson(url)).catch(error => {
                requests.delete(url);
                throw error;
            });
            requests.set(url, pending);
        }
        return requests.get(url);
    }
    const images = createTrainingImages({ fetchCached, simplified: value => value });

    return {
        warmCatalog,
        async set(image, pet, onSkin) {
            const id = Number(pet?.id);
            const skinId = pet?.skin_id;
            const hasSkin = Number.isSafeInteger(skinId) && skinId > 0 && skinId <= 0xffffffff;
            const token = {};
            image.playerPetImageToken = token;
            const current = () => image.playerPetImageToken === token && image.isConnected;
            const original = () => {
                if (current()) images.set(image, { id, loadingIndicator: hasSkin });
            };
            if (!hasSkin) return original();
            if (!current()) return;
            images.clear(image);
            showImageLoading(image);
            // Player queries encode 1500xxx appearances as 100000 + the skin catalog ID.
            const variantSkin = skinId > 100000 && skinId < 101000;
            const catalogSkinId = variantSkin ? skinId - 100000 : skinId;
            try {
                const local = skins.get(catalogSkinId);
                const skin = Number(local?.pet?.id) === id ? local
                    : await fetchCached(`https://api.seerapi.com/v1/pet_skin/${catalogSkinId}`);
                if (!current()) return;
                if (Number(skin?.id) !== catalogSkinId || Number(skin?.pet?.id) !== id) return original();
                onSkin?.(skin);
                const baseResource = String(skinThumbnailPetId(skin) ?? skinImageId(skin));
                const resource = variantSkin ? baseResource.replace(/^1400/, '1500') : baseResource;
                const corrected = resource.replace(/^1500(?=\d+$)/, '1400');
                if (corrected !== resource && Number(skin.category?.id) !== 0) {
                    images.set(image, { id: resource, loadingIndicator: true, onUnavailable: () => {
                        if (current()) images.set(image, { id: corrected, skin, onUnavailable: original });
                    } });
                } else images.set(image, { id: resource, skin, onUnavailable: original });
            } catch {
                original();
            }
        }
    };
}
