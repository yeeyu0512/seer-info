import { typeIconUrl } from "./assets.js";
import { loadPublishedPetCatalog } from "../data/pet-catalog-snapshot.js";

export function createPetTypeIcons({
    fetchSeerJson, loadCatalog = loadPublishedPetCatalog
}) {

    const characterTypeIconCache = new Map();

    let catalogIndex;
    function getTypeIndex() {
        if (!catalogIndex) {
            catalogIndex = loadCatalog().then(({ pets }) =>
                new Map(pets.map(pet => [String(pet.id), pet.typeId]))
            ).catch(() => null);
        }
        return catalogIndex;
    }

    const characterTypeIconQueue = [];

    const observedTypeIconElements = new Set();

    let activeTypeIconRequests = 0;

    const TYPE_ICON_REQUEST_LIMIT = 4;

    const typeIconObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            const icon = entry.target;
            icon.dataset.visible = String(entry.isIntersecting);
            if (entry.isIntersecting) {
                loadCharacterTypeIcon(icon.dataset.characterId, icon);
            }
        });
    });

    function createCharacterTypeIcon(characterId) {
        const icon = document.createElement("img");
        icon.className = "character-type-icon";
        icon.alt = "";
        icon.setAttribute("aria-hidden", "true");
        icon.title = "精靈屬性";
        icon.dataset.characterId = String(characterId);
        observeCharacterTypeIcon(icon);
        return icon;
    }

    function observeCharacterTypeIcon(icon) {
        // CSS keeps unloaded icons invisible while preserving a box for observation.
        icon.hidden = false;
        icon.addEventListener("error", () => {
            icon.classList.remove("is-loaded");
            const url = icon.src;
            setTimeout(() => {
                if (icon.isConnected && observedTypeIconElements.has(icon)) icon.src = url;
            }, 350);
        }, { once: true });
        icon.addEventListener("load", () => icon.classList.add("is-loaded"));
        observedTypeIconElements.add(icon);
        typeIconObserver.observe(icon);
    }

    function clearObservedTypeIcons(container = document) {
        Array.from(observedTypeIconElements)
            .filter((icon) => container.contains(icon))
            .forEach((icon) => {
                icon.dataset.visible = "false";
                typeIconObserver.unobserve(icon);
                observedTypeIconElements.delete(icon);
            });
    }

    async function loadCharacterTypeIcon(characterId, icon) {
        const cacheKey = String(characterId);
        const typeId = (await getTypeIndex())?.get(cacheKey);
        if (!icon.isConnected || !observedTypeIconElements.has(icon) || icon.dataset.visible !== "true") return;
        if (typeId) {
            if (!icon.src) icon.src = typeIconUrl(typeId);
            return;
        }
        let iconPromise = characterTypeIconCache.get(cacheKey);
        if (!iconPromise) {
            iconPromise = new Promise((resolve) => {
                characterTypeIconQueue.push({ characterId: cacheKey, resolve });
            });
            characterTypeIconCache.set(cacheKey, iconPromise);
        }
        iconPromise.then((url) => {
            if (!url || !icon.isConnected || !observedTypeIconElements.has(icon)) return;
            icon.src = url;
        });
        processCharacterTypeIconQueue();
    }

    function processCharacterTypeIconQueue() {
        while (activeTypeIconRequests < TYPE_ICON_REQUEST_LIMIT && characterTypeIconQueue.length > 0) {
            const job = characterTypeIconQueue.shift();
            const hasVisibleIcon = Array.from(observedTypeIconElements).some((icon) =>
                icon.dataset.characterId === job.characterId &&
                icon.dataset.visible === "true" &&
                icon.isConnected
            );
            if (!hasVisibleIcon) {
                characterTypeIconCache.delete(job.characterId);
                job.resolve(null);
                continue;
            }

            activeTypeIconRequests += 1;
            fetchCharacterTypeIconUrl(job.characterId)
                .catch((error) => {
                    characterTypeIconCache.delete(job.characterId);
                    console.warn(`Failed to load Seer type for pet ${job.characterId}:`, error);
                    return null;
                })
                .then((url) => {
                    job.resolve(url);
                })
                .finally(() => {
                    activeTypeIconRequests -= 1;
                    processCharacterTypeIconQueue();
                });
        }
    }

    async function fetchCharacterTypeIconUrl(characterId) {
        const pet = await fetchSeerJson(
            `https://api.seerapi.com/v1/pet/${encodeURIComponent(characterId)}`,
            { signal: AbortSignal.timeout(8000) }
        );
        const typeId = Number(pet?.type?.id);
        if (!Number.isSafeInteger(typeId) || typeId <= 0) throw new Error("SeerAPI 回傳的屬性 ID 無效。");
        return typeIconUrl(typeId);
    }
    return { createCharacterTypeIcon, observeCharacterTypeIcon, clearObservedTypeIcons, loadCharacterTypeIcon, processCharacterTypeIconQueue, fetchCharacterTypeIconUrl };
}
