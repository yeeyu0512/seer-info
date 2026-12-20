import { gemIconUrl } from "./shared/assets.js";
import { drawTrainingExport } from "./training/export-layout.js";
import { getMintmarkImage } from "./seer-mintmark-images.js";

function loadImage(url) {
    return new Promise((resolve,reject) => {
        const image = new Image(); image.crossOrigin="anonymous";
        const timeout = setTimeout(() => { image.src=""; reject(new Error("圖片載入逾時，請稍後重試。")); },15000);
        image.onload=()=>{clearTimeout(timeout);resolve(image);};
        image.onerror=()=>{clearTimeout(timeout);reject(new Error("圖片暫時無法取得，請稍後重試。"));};
        image.src=url;
    });
}

const portraits = new Map();
const backgroundImages = new Map();
let logoImage;
function loadExportLogo() {
    if (!logoImage) {
        logoImage = loadImage(new URL("../assets/site/export-logo.png", import.meta.url).href)
            .catch(error => { logoImage = null; throw error; });
    }
    return logoImage;
}
function loadExportBackground(choice = "none") {
    if (choice !== "original" && choice !== "cafe") return Promise.resolve(null);
    const selected = choice;
    if (!backgroundImages.has(selected)) {
        const path = selected === "cafe" ? "../assets/seer-infobg2.png" : "../assets/seer-infobg.png";
        const pending = loadImage(new URL(path, import.meta.url).href)
            .catch(() => { backgroundImages.delete(selected); throw new Error("匯出底圖載入失敗，請稍後重新產生圖片。"); });
        backgroundImages.set(selected, pending);
    }
    return backgroundImages.get(selected);
}
async function loadPortrait(url) {
    // Official character images do not provide CORS headers. Use a public image
    // proxy only on explicit export, restricted to official head/body paths.
    const source = new URL(url);
    if (source.origin !== "https://newseer.61.com" || !/^\/web\/monster\/(head|body)\/\d+\.png$/.test(source.pathname)) throw new Error("角色縮圖來源無效。");
    if (!portraits.has(url)) {
        const params=new URLSearchParams({url,w:source.pathname.includes("/body/") ? "1000" : "128",h:source.pathname.includes("/body/") ? "1000" : "128",fit:"inside",output:"png"});
        const pending=loadImage(url).catch(()=>loadImage(`https://wsrv.nl/?${params}`)).catch(error=>{portraits.delete(url);throw error;});
        portraits.set(url,pending);
        if (portraits.size>32) portraits.delete(portraits.keys().next().value);
    }
    return portraits.get(url);
}

export class ArtworkError extends Error {
    constructor() {
        super("立繪載入失敗，請稍後重新產生圖片。");
    }
}

async function loadArtwork(url) {
    if (!url || !/^https:\/\/newseer\.61\.com\/web\/monster\/body\/\d+\.png(?:\?|$)/.test(url)) throw new ArtworkError();
    try {
        return await loadPortrait(url);
    } catch {
        const retry = new URL(url);
        retry.searchParams.set("export_retry", "1");
        try {
            return await loadPortrait(retry.href);
        } catch {
            throw new ArtworkError();
        }
    }
}

// Draw a standalone card so controls and page scroll positions do not affect export.
export async function createTrainingImage(data, onProgress) {
    const skills = data.loadout ? [...data.loadout.slots, data.loadout.fifth] : [];
    const resources = [
        loadExportBackground(data.background),
        loadExportLogo(),
        loadPortrait(data.portrait),
        loadArtwork(data.art),
        Promise.all(skills.map(slot => slot?.icon ? loadImage(slot.icon).catch(() => null) : null)),
        Promise.all(data.mintmarks.map(mark => mark.gem ? loadImage(gemIconUrl(mark.gem.id)).catch(() => null) : null)),
        ...data.mintmarks.map(async mark => {
            if (!mark.id) return null;
            try {
                const url=mark.image || await getMintmarkImage(mark.id);
                return url ? await loadImage(url) : null;
            } catch {
                // The name and ID still identify an equipped mark without its icon.
                return null;
            }
        })
    ];
    // Estimate by completed resource groups, reserving the last 20% for drawing and encoding.
    let completed = 0;
    const [background, logo, portrait, art, icons, gems, ...marks] = await Promise.all(resources.map(async resource => {
        const result = await resource;
        onProgress?.(10 + Math.round(70 * ++completed / resources.length));
        return result;
    }));
    const canvas = document.createElement("canvas");
    drawTrainingExport(canvas,data,{portrait,art,marks,icons,gems,background,logo});
    onProgress?.(90);
    const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/png"));
    if (!blob) throw new Error("圖片產生失敗");
    return blob;
}

export async function copyTrainingImage(data, blob) {
    if (!globalThis.isSecureContext || !globalThis.navigator?.clipboard?.write || typeof ClipboardItem === "undefined" || (ClipboardItem.supports && !ClipboardItem.supports("image/png"))) {
        throw new Error("此瀏覽器目前無法複製圖片，請改用下載圖片，或以 HTTPS 開啟網站。");
    }
    // Start the clipboard write during the click gesture, before image loading finishes.
    const image = blob ? Promise.resolve(blob) : createTrainingImage(data);
    // The browser may reject access before it consumes the image promise.
    image.catch(() => {});
    await navigator.clipboard.write([new ClipboardItem({"image/png":image})]);
}

export async function downloadTrainingImage(data, image) {
    const blob = image || await createTrainingImage(data);
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href=url; link.download=`${data.petName.replace(/[<>:"/\\|?*]/g,"_")}-${data.mode}-培養.png`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
}
