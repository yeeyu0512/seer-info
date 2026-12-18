import { openDialog, closeDialog } from "./shared/dialog-motion.js";
import { enableDialogBackdropClose } from "./shared/dialog-backdrop.js";
import { petSkinOwnerId } from "./lookup/pet-forms.js";
const API = "https://api.seerapi.com/v1/";
import { COMMON_SUIT_IDS as COMMON_SUITS } from "./data/suit-catalog.js";

export function skinImageId(skin) {
    return Number(skin.id) === 840 ? 1400812 : Number(skin.resource_id) || Number(`1400${skin.id}`);
}

export async function fetchTrainingChoices(resource, fetchJson) {
    if (!["suit","pet_skin"].includes(resource)) throw new Error("選擇資料類型無效");
    const records = new Map(), seen = new Set();
    let next = `${API}${resource}?limit=200&expand=true`;
    while (next) {
        const url = new URL(next);
        if (url.origin !== "https://api.seerapi.com" || url.pathname !== `/v1/${resource}` || seen.has(url.href)) throw new Error("選擇資料分頁無效");
        seen.add(url.href);
        const page = await fetchJson(url.href);
        if (!Array.isArray(page.results)) throw new Error("選擇資料格式無效");
        for (const record of page.results) if (Number.isSafeInteger(record.id) && typeof record.name === "string") records.set(record.id,record);
        if (records.size > 10000 || seen.size > 50) throw new Error("選擇資料超出範圍");
        next = page.next;
    }
    return [...records.values()];
}

export function initTrainingSelectors(root,{fetchJson,fetchSkins,traditional,simplified,getPet,getSkin,onSuit,onSkin,images,avatar}) {
    const dialog = document.createElement("dialog"); dialog.className = "training-mint-dialog training-choice-dialog";
    dialog.setAttribute("aria-labelledby","training-choice-title");
    dialog.innerHTML = `<div class="training-dialog-heading"><div><h3 id="training-choice-title"></h3><p data-choice-caption></p></div><button type="button" class="seer-pet-info-close" data-choice-close aria-label="關閉選擇視窗">×</button></div><div class="training-choice-filters"><div class="training-picker-searchbox"><svg class="training-picker-search-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.25"/><path d="m15.2 15.2 4.2 4.2"/></svg><input type="search" aria-label="搜尋選項" placeholder="名稱或 ID…" autocomplete="off"><button type="button" class="training-picker-clear" aria-label="清除搜尋" hidden>×</button></div><select aria-label="套裝類型"><option value="all">全部套裝</option><option value="common">常用套裝</option><option value="bonus">能力套裝</option><option value="appearance">炫酷套裝</option></select></div><p data-choice-status role="status"></p><button type="button" data-choice-retry hidden>重新載入</button><div class="training-choice-grid"></div><nav class="training-dialog-pagination" aria-label="選擇分頁"><button type="button" data-choice-prev>上一頁</button><span></span><button type="button" data-choice-next>下一頁</button></nav>`;
    if (avatar) {
        dialog.querySelector("h3").id = "avatar-choice-title";
        dialog.setAttribute("aria-labelledby", "avatar-choice-title");
        enableDialogBackdropClose(dialog);
    }
    root.append(dialog);
    const query = selector => dialog.querySelector(selector), search = query("input"), type = query("select"), grid = query(".training-choice-grid");
    const catalogs = new Map(), loaded = new Map();
    const status = query("[data-choice-status]"), pagination = query("nav"), clear = query(".training-picker-clear");
    let kind, page = 1, invoker, version = 0, composing = false;
    function setStatus(message, state = "results") { status.textContent = message; status.dataset.pickerState = state; }
    function syncSearch() { clear.hidden = kind !== "skin" || !search.value; }
    function markCurrent(button) {
        button.setAttribute("aria-current", "true");
        const marker = document.createElement("small");
        marker.className = "training-picker-current";
        marker.textContent = "使用中";
        marker.setAttribute("aria-hidden", "true");
        button.append(marker);
    }
    function clearGrid() {
        for (const image of grid.querySelectorAll("img")) (avatar ?? images).clear(image);
        grid.replaceChildren();
    }
    function render(records) {
        const term = simplified(search.value.trim()).toLocaleLowerCase();
        const owner = kind === "skin" ? petSkinOwnerId(getPet()?.id) : null;
        const filtered = records.filter(record => kind !== "skin" || String(record.pet?.id) === owner)
            .filter(record => !term || String(record.id).includes(term) || record.name.toLocaleLowerCase().includes(term))
            .filter(record => kind !== "suit" || type.value === "all" || (type.value === "common" ? COMMON_SUITS.has(record.id) : type.value === "bonus" ? !!record.bonus : !record.bonus))
            .sort((a,b) => b.id-a.id);
        renderPage(filtered, term);
    }
    function renderPage(filtered, term) {
        const pages = Math.max(1,Math.ceil(filtered.length/8)); page = Math.min(page,pages);
        if (avatar) {
            setStatus(filtered.length ? "共 " + filtered.length.toLocaleString("zh-Hant") + " 筆結果" : "查無結果，請試試其他名稱或編號。", filtered.length ? "results" : "empty");
        } else if (kind === "skin") {
            setStatus(filtered.length ? `${filtered.length} 款${term ? "符合的皮膚" : "關聯皮膚"}`
                : term ? "沒有符合的皮膚，請試試其他關鍵字。" : "這隻精靈目前沒有關聯皮膚。",
                filtered.length ? "results" : "empty");
        } else setStatus(`${filtered.length} 套套裝 · 按編號由新到舊`);
        clearGrid();
        grid.scrollTop = 0;
        if (!avatar && kind === "skin" && page === 1) {
            const original = document.createElement("button");
            original.type = "button";
            original.className = "training-choice-card training-original-skin";
            original.innerHTML = `<span class="training-picker-art-placeholder"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-4.5-4.5a1.4 1.4 0 0 0-2 0L7 18"/></svg></span><span class="training-picker-skin-info"><strong>原始外觀</strong><small>使用精靈原本的立繪</small></span>`;
            if (!getSkin?.()) markCurrent(original);
            original.addEventListener("click",() => { onSkin(null); closeDialog(dialog); }); grid.append(original);
        }
        for (const record of filtered.slice((page-1)*8,page*8)) {
            const button = document.createElement("button"); button.type = "button"; button.className = "training-choice-card";
            const info = document.createElement("span"), title = document.createElement("strong"), meta = document.createElement("small"), detail = document.createElement("p");
            title.textContent = traditional(record.name); meta.textContent = `#${record.id}${kind === "suit" ? ` · ${record.bonus ? "能力套裝" : "炫酷套裝"}` : ""}`;
            info.append(title,meta);
            if (kind === "suit") { detail.textContent = traditional(record.bonus?.desc || "無能力加成"); info.append(detail); }
            else {
                button.title = title.textContent;
                const frame = document.createElement("span"), image = document.createElement("img");
                frame.className = "training-picker-skin-thumb";
                image.width = image.height = 48; image.loading = "lazy"; image.alt = "";
                frame.append(image);
                button.append(frame);
                info.className = "training-picker-skin-info";
            }
            button.append(info);
            if (kind === "skin" && Number(getSkin?.()?.id) === record.id) markCurrent(button);
            grid.append(button);
            if (avatar) avatar.thumbnail(button.querySelector("img"), record);
            else if (kind === "skin") images.set(button.querySelector("img"), {id:skinImageId(record), skin:record});
            button.addEventListener("click",() => { if (kind === "suit") onSuit(record); else onSkin(record); closeDialog(dialog); });
        }
        pagination.hidden = kind === "skin" && pages === 1;
        pagination.querySelector("span").textContent = `${page} / ${pages}`;
        query("[data-choice-prev]").disabled = page === 1; query("[data-choice-next]").disabled = page === pages;
    }
    async function load() {
        const request = ++version, resource = kind === "skin" ? "pet_skin" : "suit";
        query("[data-choice-retry]").hidden = true;
        if (avatar) { renderPage(avatar.search(search.value)); return; }
        if (kind === "skin" && loaded.has(resource)) { render(loaded.get(resource)); return; }
        if (kind === "skin") pagination.hidden = true;
        setStatus(kind === "skin" ? "正在載入皮膚…" : "正在載入選項…", "loading");
        query("[data-choice-prev]").disabled = query("[data-choice-next]").disabled = true;
        if (!catalogs.has(resource)) {
            const pending = resource === "pet_skin" && fetchSkins ? fetchSkins() : fetchTrainingChoices(resource,fetchJson);
            catalogs.set(resource,pending.catch(error => { catalogs.delete(resource); throw error; }));
        }
        try {
            const records = await catalogs.get(resource);
            if (resource === "pet_skin") loaded.set(resource, records);
            if (request === version && dialog.open && !dialog.classList.contains("is-closing")) render(records);
        } catch {
            if (request === version && dialog.open && !dialog.classList.contains("is-closing")) {
                setStatus(kind === "skin" ? "皮膚資料載入失敗，請重試。" : "資料載入失敗，請重試。", "error");
                query("[data-choice-retry]").hidden = false;
            }
        }
    }
    query("[data-choice-close]").addEventListener("click",() => closeDialog(dialog));
    dialog.addEventListener("close",() => {
        if (dialog.open) return;
        version++; composing = false; clearGrid(); invoker?.focus({preventScroll:true});
    });
    function searchChanged() { page = 1; syncSearch(); load(); }
    search.addEventListener("input",() => { syncSearch(); if (!composing) searchChanged(); });
    search.addEventListener("keydown", event => {
        if (kind !== "skin" || event.key !== "Escape" || composing || event.isComposing) return;
        event.preventDefault(); closeDialog(dialog);
    });
    search.addEventListener("compositionstart",() => { if (kind === "skin") composing = true; });
    search.addEventListener("compositionend",() => { if (kind === "skin") { composing = false; searchChanged(); } });
    clear.addEventListener("click",() => { search.value = ""; search.focus(); searchChanged(); });
    type.addEventListener("change",() => { page = 1; load(); });
    query("[data-choice-prev]").addEventListener("click",() => { page--; load(); }); query("[data-choice-next]").addEventListener("click",() => { page++; load(); }); query("[data-choice-retry]").addEventListener("click",load);
    return { dialog, open(nextKind,button) {
        if (!avatar && nextKind === "skin" && !getPet()) return;
        kind = avatar ? "skin" : nextKind; dialog.dataset.choiceKind = kind; invoker = button; page = 1;
        search.value = ""; type.hidden = kind !== "suit"; syncSearch();
        search.setAttribute("aria-label", kind === "skin" ? "皮膚名稱或編號" : "搜尋選項");
        search.placeholder = kind === "skin" ? "搜尋皮膚名稱或編號" : "名稱或 ID…";
        if (avatar) {
            const label = nextKind === "pet" ? "精靈" : "皮膚";
            search.placeholder = "搜尋" + label + "名稱、別名或編號";
            search.setAttribute("aria-label", search.placeholder);
            query("h3").textContent = "選擇" + label + "頭像";
            query("[data-choice-caption]").textContent = "選擇後可在個人設定預覽，儲存後生效。";
        } else {
            query("#training-choice-title").textContent = kind === "skin" ? "選擇皮膚" : "選擇套裝";
            query("[data-choice-caption]").textContent = kind === "skin" ? `${traditional(getPet().name)}：更換外觀不會影響培養設定。` : "選擇套裝，查看效果並套用能力加成。";
        }
        clearGrid(); openDialog(dialog);
        if (kind !== "skin" || !matchMedia("(pointer: coarse)").matches) search.focus();
        load();
    } };
}
