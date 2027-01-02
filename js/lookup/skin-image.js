import { getWeeklyNewIds } from "../data/weekly-updates.js";

const loads = new WeakMap();
const placeholder = new URL("../../assets/icons/pet-placeholder.svg", import.meta.url).href;

function clearImagePresentation(image) {
    if (image.hasAttribute?.("data-seer-image-loading")) image.removeAttribute("data-seer-image-loading");
}

export function showImageLoading(image) {
    image.hidden = false;
    image.setAttribute("data-seer-image-loading", "");
}

export function cancelSkinImage(image) {
    loads.get(image)?.cancel();
    if (image.getAttribute("src") === placeholder) image.removeAttribute("title");
    clearImagePresentation(image);
}

export function monsterImageUrl(id, kind = 'head') {
    return `https://newseer.61.com/web/monster/${kind}/${encodeURIComponent(id)}.png`;
}

export function skinThumbnailPetId(skin) {
    return Number(skin?.id) === 702 ? 164 : null;
}

export function loadMonsterImage(image, id, { kind = "head", ...options } = {}) {
    if (options.placeholder && !options.onUnavailable && kind !== "body") {
        options.onUnavailable = () => {
            image.title = "圖片暫時無法載入";
            image.src = placeholder;
        };
    }
    loadSkinImage(image, monsterImageUrl(id, kind), options);
}

export function showMissingPetArt(image, id, show) {
    const request = loads.get(image);
    image.hidden = true;
    show("立繪暫時無法載入");
    getWeeklyNewIds().then(({ pets }) => {
        if (request && loads.get(image) === request && image.hidden && pets.has(Number(id))) {
            show("本週新精靈，立繪待補");
        }
    });
}

// Each image owns its retry and fallback; a failed head must not replace a valid body.
export function loadSkinImage(image, url, { fallback, onLoaded, onUnavailable,
    isCurrent = () => true, retryDelay = 300, loadingIndicator = Boolean(fallback) } = {}) {
    cancelSkinImage(image);
    let timer;
    let retried = false;
    let findingFallback = false;
    let usingFallback = false;
    let source = url;
    const state = { cancel() {
        clearTimeout(timer);
        image.removeEventListener('load', loaded);
        image.removeEventListener('error', failed);
        if (loads.get(image) === state) loads.delete(image);
    } };
    const current = () => loads.get(image) === state && image.isConnected
        && isCurrent() && image.getAttribute('src') === source;
    function assign(next) {
        source = next;
        image.hidden = false;
        image.src = next;
    }
    function loaded() {
        if (!current() || !image.complete || image.naturalWidth === 0) return;
        clearImagePresentation(image);
        image.hidden = false;
        onLoaded?.();
    }
    async function failed() {
        // An event queued for the previous source must not affect a pending/new image.
        if (!current() || !image.complete || image.naturalWidth > 0 || timer || findingFallback) return;
        if (!retried) {
            retried = true;
            timer = setTimeout(() => {
                timer = null;
                if (!current()) return;
                const retry = new URL(source);
                retry.searchParams.set('skin_retry', '1');
                assign(retry.href);
            }, retryDelay);
            return;
        }
        if (!usingFallback && fallback) {
            findingFallback = true;
            try {
                const next = await fallback();
                if (!current()) return;
                if (next && next !== url) {
                    usingFallback = true;
                    retried = false;
                    assign(next);
                    return;
                }
            } catch (error) {
                console.error('Load skin image fallback error:', error);
            } finally {
                findingFallback = false;
            }
        }
        if (!current()) return;
        clearImagePresentation(image);
        if (onUnavailable) {
            onUnavailable();
        } else {
            image.hidden = true;
        }
    }
    loads.set(image, state);
    image.addEventListener('load', loaded);
    image.addEventListener('error', failed);
    if (loadingIndicator) showImageLoading(image);
    assign(url);
}
