import { openDialog, closeDialog, getDialogSession } from "../shared/dialog-motion.js";
import {getSharedLookupRepository} from "../lookup/repository.js";
import { matchesPetTypeFilter, sortPetResults } from "../lookup/pet-filters.js";
import {getSeerServerSettings} from "../seer-server-settings.js";
import {matchesEditionPetProgress} from "../shared/catalog-availability.js";
import {getRelatedTypeOptions} from "../shared/type-options.js";
import {typeIconUrl} from "../shared/assets.js";
import {SEER_TYPE_DATA} from "../seer-type-data.js";
import {searchTrainingPets, createTrainingPetIndex} from "./pet-search.js";
import {createPetResultButton} from "../lookup/pet-result.js";

export function initTrainingPetPicker(dialog,{fetchSeerJson,fetchCached,traditional,simplified,bindEditionProgressToggle,onChoose}) {
    const repository = getSharedLookupRepository({fetchSeerJson,convertToTraditionalChinese:traditional,convertToSimplifiedChinese:simplified});
    const host = dialog.querySelector("[data-training-pet-picker]");
    host.innerHTML = `
        <form class="training-search">
            <input type="search" aria-label="精靈 ID／名稱" placeholder="搜尋精靈名稱或編號" autocomplete="off">
            <button type="submit">搜尋</button>
        </form>
        <div class="training-pet-picker-toolbar">
            <div class="training-filter-type">
                <button type="button" data-type-open aria-haspopup="dialog">
                    <img id="training-pet-type-current-icon" width="20" height="20" alt="" hidden>
                    <span id="training-pet-type-current-name">全部屬性</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </button>
                <button type="button" data-type-clear aria-label="清除屬性" hidden>×</button>
            </div>
            <select aria-label="精靈排序" data-pet-sort>
                <option value="match">最佳符合</option>
                <option value="id-desc">編號由大到小</option>
                <option value="id-asc">編號由小到大</option>
                <option value="name">名稱排序</option>
            </select>
            <label class="seer-edition-progress-filter"><input type="checkbox" role="switch" data-progress>僅顯示至最新台服進度</label>
        </div>
        <p class="training-search-status" role="status"></p>
        <div class="training-options seer-lookup-results"></div>`;
    const query = selector => host.querySelector(selector);
    const input = query("input[type=search]"), results = query(".training-options"), status = query("[role=status]");
    const progress = query("[data-progress]"), sort = query("[data-pet-sort]");
    let version = 0, category = "all", typeId = null, composing = false, settingsPromise, baseType = "", catalog = [];
    let index, types, matches = [], shown = 0;
    function updateTypeTrigger() {
        const type = catalog.find(item => item.id === typeId);
        query("#training-pet-type-current-name").textContent = type ? traditional(type.name) : category === "all" ? "全部屬性" : category === "single" ? "全部單屬性" : "全部雙屬性";
        query("[data-type-clear]").hidden = category === "all" && typeId === null;
        const icon = query("#training-pet-type-current-icon"); icon.hidden = !type;
        if (type) icon.src = typeIconUrl(type.id); else icon.removeAttribute("src");
    }
    updateTypeTrigger();
    query("[data-type-open]").disabled = true;

    const settings = () => {
        if (!progress.checked) return Promise.resolve(null);
        if (!settingsPromise) settingsPromise = getSeerServerSettings().then(value => {
            if (!Number.isSafeInteger(value.latestPetId) || value.latestPetId < 1) throw new Error("管理後台尚未設定台服最新精靈編號。");
            return value;
        }).catch(error => {settingsPromise = null; throw error;});
        return settingsPromise;
    };

    function render(pets,types,append = false) {
        if (!append) results.replaceChildren();
        for (const pet of pets) {
            const button = createPetResultButton(pet,types,traditional,{showAdvance:true});
            results.append(button);
            button.addEventListener("click",async () => {
                const session = getDialogSession(dialog);
                if (!session) return;
                const request = ++version; button.disabled = true; status.textContent = "正在載入精靈資料…";
                const isCurrent = () => request === version && session === getDialogSession(dialog);

                try {
                    const record = await repository.fetchSeerPetDetails(pet.id);
                    if (!isCurrent()) return;
                    onChoose(record);
                    closeDialog(dialog);
                } catch {
                    if (isCurrent()) status.textContent = "精靈資料載入失敗，請重新選擇。";
                } finally {
                    button.disabled = false;
                }
            });
        }
    }
    // Reuse the atlas type-picker markup, with separate IDs and selection state.
    const typeDialog = document.createElement("dialog"); typeDialog.className = "training-mint-dialog training-type-dialog seer-pet-type-dialog type-related-picker";
    const atlas = document.querySelector("#seer-pet-type-modal .seer-pet-type-dialog");
    typeDialog.innerHTML = atlas.innerHTML.replace(/(id|for|aria-labelledby)="([^"]+)"/g,(_,attribute,value) => `${attribute}="${value.replaceAll("seer-pet-type-","training-pet-type-")}"`);

    dialog.append(typeDialog);
    typeDialog.setAttribute("aria-labelledby","training-pet-type-modal-title");
    const typeSearch = typeDialog.querySelector("#training-pet-type-search"), bases = typeDialog.querySelector("#training-pet-type-bases"), options = typeDialog.querySelector("#training-pet-type-options");
    function typeButton(type, action) {
        const button = document.createElement("button"); button.type = "button"; button.className = "seer-pet-type-option";
        const icon = document.createElement("img"); icon.src = typeIconUrl(type.id); icon.alt = ""; icon.loading = "lazy";
        const label = document.createElement("span"); label.textContent = traditional(type.name); button.append(icon,label); button.addEventListener("click",action); return button;
    }
    function renderTypes() {
        const types = catalog.map(type => ({...type,name:traditional(type.name),types:SEER_TYPE_DATA.combinations.find(local => local.id === type.id)?.types || [traditional(type.name)]}));
        bases.replaceChildren(); options.replaceChildren();
        for (const type of types.filter(type => !type.isDouble)) {
            const button = typeButton(type,() => {baseType = type.name; typeSearch.value = ""; renderTypes();});
            const label = document.createElement("span"); label.className = "type-vs-inline-type"; label.append(...button.childNodes); button.append(label);
            button.classList.toggle("is-active",baseType === type.name); bases.append(button);
        }
        for (const type of getRelatedTypeOptions(baseType,traditional(typeSearch.value),types)) {
            const button = typeButton(type,() => {typeId = type.id; category = type.isDouble ? "double" : "single"; updateTypeTrigger(); closeDialog(typeDialog); refresh();});
            button.classList.toggle("is-active",typeId === type.id); options.append(button);
        }
        typeDialog.querySelector("#training-pet-type-options-title").textContent = typeSearch.value ? "搜尋結果" : baseType ? `${baseType}系相關屬性` : "請選擇單屬性";
    }
    query("[data-type-open]").addEventListener("click", () => {
        for (const button of typeDialog.querySelectorAll("[data-pet-type-category]")) {
            const active = !typeId && category === button.dataset.petTypeCategory;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", String(active));
        }
        renderTypes();
        openDialog(typeDialog);
        typeSearch.focus();
    });
    query("[data-type-clear]").addEventListener("click", () => {
        category = "all";
        typeId = null;
        baseType = typeSearch.value = "";
        updateTypeTrigger();
        query("[data-type-open]").focus();
        refresh();
    });
    typeDialog.querySelector("#training-pet-type-close").addEventListener("click",() => closeDialog(typeDialog));
    typeDialog.addEventListener("close",() => {if (dialog.open) query("[data-type-open]").focus();});
    typeSearch.addEventListener("input",renderTypes);
    for (const button of typeDialog.querySelectorAll("[data-pet-type-category]")) button.addEventListener("click",() => {typeId = null; category = button.dataset.petTypeCategory; updateTypeTrigger(); closeDialog(typeDialog); refresh();});
    const more = document.createElement("button");
    more.type = "button";
    more.className = "seer-lookup-browse-sentinel";
    more.textContent = "載入更多精靈";
    const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting) && more.isConnected && dialog.open) showMore();
    }, { root: results, rootMargin: "100px" });
    function showMore() {
        observer.disconnect();
        more.remove();
        const page = matches.slice(shown, shown + 24);
        render(page, types, shown > 0);
        shown += page.length;
        if (shown < matches.length) {
            results.append(more);
            observer.observe(more);
        }
        status.textContent = matches.length ? `共 ${matches.length} 隻精靈 · 已顯示 ${shown} 隻` : "找不到符合條件的精靈，請調整搜尋或篩選條件。";
    }
    more.addEventListener("click", showMore);
    async function refresh(submit = false) {
        const request = ++version, term = input.value.trim();
        const current = () => request === version && getDialogSession(dialog);
        observer.disconnect();
        if (!index) status.textContent = "正在載入精靈目錄…";
        try {
            if (!index) {
                const [pets, combinations] = await Promise.all([
                    repository.fetchSeerPetCatalog(), repository.fetchSeerElementTypeCombinations()
                ]);
                if (!current()) return;
                catalog = combinations;
                query("[data-type-open]").disabled = false;
                types = new Map(catalog.map(type => [String(type.id), type]));
                index = createTrainingPetIndex(sortPetResults(pets, "id-desc"), simplified);
                updateTypeTrigger();
            }
            let pets = index(term);
            // Allow a newly released pet to be found before the snapshot updates.
            if (submit && term && !pets.length) {
                status.textContent = "正在查詢最新精靈…";
                pets = (await searchTrainingPets(term, {fetchCached, simplified})).records;
            }
            const value = await settings();
            if (!current()) return;
            const filter = {category, typeId};
            matches = pets.filter(pet => matchesPetTypeFilter(pet, filter, catalog)
                && matchesEditionPetProgress(pet, value));
            if (sort.value !== "match") matches = sortPetResults(matches, sort.value, traditional);
            shown = results.scrollTop = 0;
            results.hidden = !matches.length;
            showMore();
        } catch (error) {
            if (!current()) return;
            results.replaceChildren();
            status.textContent = /404/.test(error.message) ? "找不到此編號的精靈。" : "精靈資料載入失敗，請按搜尋重試。";
        }
    }
    bindEditionProgressToggle(progress, () => { if (getDialogSession(dialog)) refresh(); });
    sort.addEventListener("change", () => refresh());
    input.addEventListener("input", () => { if (!composing) refresh(); });
    input.addEventListener("compositionstart", () => { composing = true; version++; });
    input.addEventListener("compositionend", () => { composing = false; refresh(); });
    host.querySelector("form").addEventListener("submit", event => {
        event.preventDefault();
        if (!composing) refresh(true);
    });
    dialog.addEventListener("close", () => {
        if (dialog.open) return;
        version++;
        composing = false;
        observer.disconnect();
        if (typeDialog.open) closeDialog(typeDialog);
    });
    return {open: () => refresh()};
}
