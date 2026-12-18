import { cancelSkinImage, loadSkinImage, monsterImageUrl } from "../lookup/skin-image.js";
import { findExactSkinThumbnailPet } from "../lookup/skin-thumbnail.js";
import { getSearchCatalog } from "../app/home-search-data.js";
import { homeSearchThumbnail } from "../app/home-search.js";
import { loadChineseConverters } from "../shared/chinese.js";

const identity = value => value;

export async function avatarCatalog() {
    const [catalog, converters] = await Promise.all([getSearchCatalog(), loadChineseConverters().catch(() => null)]);
    if (!catalog) throw new Error("圖鑑載入失敗");
    const simplified = converters?.convertToSimplifiedChinese ?? identity;
    const traditional = converters?.convertToTraditionalChinese ?? identity;
    function search(type, query) {
        const page = catalog.search(type, query, { simplified, offset: 0, limit: Infinity });
        if (!page) throw new Error("圖鑑資料缺失");
        return page.records;
    }
    function thumbnail(type, row) {
        const url = homeSearchThumbnail(type, row);
        const fallback = type === "skin" ? () => {
            const pet = findExactSkinThumbnailPet(catalog.pets, row.name.trim(), row.pet?.id);
            return pet ? monsterImageUrl(pet.id) : null;
        } : undefined;
        return { url, fallback };
    }
    function find(type, id) {
        const row = search(type, String(id)).find(row => row.id === id);
        return row && { id, name: traditional(row.name), ...thumbnail(type, row) };
    }
    return { search, find, traditional, thumbnail };
}

async function loadPickerStyles() {
    if (document.querySelector('link[href*="sections/12-training.css"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("../../css/sections/12-training.css", import.meta.url).href;
    await new Promise((resolve, reject) => {
        link.onload = resolve;
        link.onerror = () => { link.remove(); reject(new Error("選擇器樣式載入失敗")); };
        document.head.append(link);
    });
}

export async function createAvatarPicker() {
    const [{ initTrainingSelectors }, data] = await Promise.all([
        import("../seer-training-selectors.js"), avatarCatalog(), loadPickerStyles()
    ]);
    const host = document.createElement("div");
    host.id = "profile-avatar-picker";
    document.body.append(host);
    let type, current, choose;
    const picker = initTrainingSelectors(host, {
        traditional: data.traditional,
        getSkin: () => current,
        onSkin: record => choose(record.id, data),
        avatar: {
            search: term => data.search(type, term),
            clear: cancelSkinImage,
            thumbnail(img, row) {
                const { url, fallback } = data.thumbnail(type, row);
                loadSkinImage(img, url, {
                    loadingIndicator: true, fallback,
                    onUnavailable: () => img.replaceWith(document.querySelector("#member-profile .profile-photo svg").cloneNode(true))
                });
            }
        }
    });
    return {
        open(source, id, trigger, onChoose) {
            type = source;
            current = { id };
            choose = onChoose;
            picker.open(type, trigger);
        },
        reset() {
            current = choose = null;
            if (picker.dialog.open) picker.dialog.close();
        }
    };
}
