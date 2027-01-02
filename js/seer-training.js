import { showMissingPetArt } from "./lookup/skin-image.js";
import { createTraitPicker } from "./training/trait-picker.js";
import { createGemPicker } from "./training/gem-picker.js";
import { createSkillEditor } from "./training/skill-editor.js";
import { trainingResources } from "./training/resources.js";
import { buildDialogs, initBuildDialogs } from "./training/build-dialogs.js";
import { hasAdvanceStats } from "./data/pet-advance.js";
import { createTrainingPetEntry } from "./training/pet-entry.js";
import { createArtworkProgress } from "./shared/art-progress.js";
import { openDialog, closeDialog } from "./shared/dialog-motion.js";
import { enableDialogBackdropClose } from "./shared/dialog-backdrop.js";
import { validateShareConfig, resolveShareConfig, createShareRestorer } from "./training/share-config.js";
import {trainingDescription as description, trainingSource} from "./training/model.js";
import { fillLearningEffort } from "./training/learning-effort.js";
import {initTrainingSearchPickers} from "./training/search-picker.js";
import {trainingTemplate, teamLimits} from "./training/template.js";
import {createTrainingMintmarkPicker} from "./training/mintmark-picker.js";
import { createEditionProgressToggle } from "./shared/edition-progress-toggle.js";
import {createTrainingResultView} from "./training/result-view.js";
import {createTrainingExportData} from "./training/export-data.js";
import { TRAINING_STATS as STATS } from "./seer-training-core.js";
import { initTrainingSelectors, skinImageId } from "./seer-training-selectors.js";
import { initTrainingExportPreview } from "./training/export-preview.js";
import { initTrainingPetPicker } from "./training/pet-picker.js";
import { initEquipmentPresets } from "./training/equipment-presets.js";

const API = "https://api.seerapi.com/v1/";

export function initSeerTraining(root, { fetchSeerJson, convertToTraditionalChinese: traditional, convertToSimplifiedChinese: simplified }) {
    const selected = new Map();
    let natures = [], naturePending, advancedStats = null, petVersion = 0, resultMode = "PVP", selectedSkin = null;
    root.innerHTML = trainingTemplate() + buildDialogs;
    const query = selector => root.querySelector(selector);
    const placeholderLabel = query('[data-art-placeholder] p');
    const emptyPetLabel = placeholderLabel.textContent;
    const artStatus = document.createElement("div");
    query(".training-art").append(artStatus);
    const trainingArtworkProgress = createArtworkProgress(artStatus, () => selected.has("pet"));
    const breakdown = query("#training-breakdown");
    query("[data-open-breakdown]").addEventListener("click", () => openDialog(breakdown));
    query("[data-close-breakdown]").addEventListener("click", () => closeDialog(breakdown));
    const help = query(".training-team-help");
    const tip = query("#training-team-tip");
    const helpButton = help.querySelector("button");
    help.addEventListener("pointerenter", event => {
        if (event.pointerType === "mouse") tip.hidden = false;
    });
    help.addEventListener("pointerleave", () => {
        if (!helpButton.matches(":focus-visible")) tip.hidden = true;
    });
    helpButton.addEventListener("focus", () => { tip.hidden = false; });
    helpButton.addEventListener("click", () => { tip.hidden = false; });
    helpButton.addEventListener("blur", () => { tip.hidden = true; });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") tip.hidden = true;
    });
    document.addEventListener("pointerdown", event => {
        if (!help.contains(event.target)) tip.hidden = true;
    });
    const switches = root.querySelectorAll(".training-switch button");
    for (const button of switches) {
        button.addEventListener("click", () => {
            if (button.getAttribute("aria-controls") === "training-skills") skillEditor.load();
            for (const option of switches) {
                option.setAttribute("aria-pressed", String(option === button));
                query("#" + option.getAttribute("aria-controls")).hidden = option !== button;
            }
        });
    }
    const vector = element => Object.fromEntries([...element.querySelectorAll("[data-stat]")].map(input => [input.dataset.stat, input.value === "" ? NaN : Number(input.value)]));
    const name = record => traditional(record.name);
    const source = (record, kind) => trainingSource(record, kind, name);
    const resources = trainingResources({fetchSeerJson, convertToTraditionalChinese:traditional, convertToSimplifiedChinese:simplified});
    let eyeState = "free", suitEyeVersion = 0, restoring = false;
    const {repository, images, fetchCached, suitHasEye} = resources;
    async function updateSuitEye(suit) {
        const request = ++suitEyeVersion; eyeState = "pending";
        equipmentPickers.setAvailability("eye",false,"正在檢查套裝是否含有目鏡…");
        recalculate();
        try {
            const included = await suitHasEye(suit);
            if (request !== suitEyeVersion || selected.get("suit") !== suit) return;
            eyeState = included ? "included" : "free";
            if (included) {selected.delete("eye"); query('[data-effect="eye"]').textContent = ""; equipmentPickers.sync("eye");}
            equipmentPickers.setAvailability("eye",!included,included ? "套裝已包含目鏡，無法另外裝備目鏡。" : "");
        } catch {
            if (request !== suitEyeVersion || selected.get("suit") !== suit) return;
            eyeState = "unknown"; equipmentPickers.setAvailability("eye",false,"無法確認套裝部件，請重新檢查。",() => updateSuitEye(suit));
        }
        recalculate();
    }
    function updateAppearance() {
        const pet = selected.get("pet"); if (!pet) return;
        const appearance = selectedSkin ? {id:skinImageId(selectedSkin),skin:selectedSkin} : {id:pet.id};
        const art = query("[data-training-art]"); art.hidden = false; art.alt = selectedSkin ? name(selectedSkin) : name(pet);
        trainingArtworkProgress.start();
        images.set(art,{...appearance,kind:"body",loadingIndicator:false,onLoaded:trainingArtworkProgress.hide,onUnavailable:() => {
            trainingArtworkProgress.hide();
            art.hidden = true;
            query("[data-art-placeholder]").hidden = false;
            if (appearance.skin) placeholderLabel.textContent = "立繪暫時無法取得";
            else showMissingPetArt(art, pet.id, message => { placeholderLabel.textContent = message; });
        }});
        query("[data-art-placeholder]").hidden = true;
        query("[data-appearance-name]").textContent = selectedSkin ? name(selectedSkin) : "原始外觀";
        images.set(query(".training-pet img"),{...appearance, placeholder:true});
    }

    function activeRace() {
        return query("[data-race-mode]").value === "advance" && advancedStats ? advancedStats : selected.get("pet")?.base_stats;
    }
    let autoOffense = false;
    function applyTeamDefaults(newPet = false) {
        const race = activeRace();
        if (!autoOffense || !race) return;
        const secondary = Number(race.sp_atk) > Number(race.atk) ? "atk" : "sp_atk";
        for (const input of root.querySelectorAll("[data-extra] input[data-stat]")) {
            const key = input.dataset.stat;
            if (newPet || key === "atk" || key === "sp_atk") {
                input.value = key === secondary ? 0 : teamLimits[key];
            }
        }
    }
    const skillEditor = createSkillEditor(root, repository, traditional, stoneChanged => {
        gemPicker.sync(stoneChanged);
        builds?.refresh();
    }, () => gemPicker.current());
    const traitPicker = createTraitPicker({root,traditional,simplified,changed:() => builds?.refresh()});
    const gemPicker = createGemPicker({root, selected, traditional, simplified, skills:skillEditor, changed:() => builds?.refresh()});
    function renderRace(newPet = false) {
        skillEditor.sync(selected.get("pet"), query("[data-race-mode]").value === "advance");
        applyTeamDefaults(newPet);
        const pet = selected.get("pet"), race = activeRace();
        query(".training-race-stats").replaceChildren();
        for (const [key,label] of STATS) {
            const item = document.createElement("span"), value = document.createElement("strong");
            item.dataset.raceStat = key; item.append(document.createTextNode(label));
            value.textContent = race?.[key] ?? "—"; item.append(value); query(".training-race-stats").append(item);
        }
        const toggle = query("[data-race-picker]");
        toggle.hidden = !advancedStats;
        toggle.textContent = query("[data-race-mode]").value === "advance" ? "切換為覺醒前" : "切換為覺醒後";
        if (!pet) return;
        query(".training-pet p").textContent = `#${pet.id} · 種族值總和 ${race?.total ?? "—"}${advancedStats ? ` · ${query("[data-race-mode]").value === "advance" ? "神諭覺醒" : "覺醒前"}` : ""}`;
    }
    async function loadAdvance(pet) {
        const version = ++petVersion;
        query("[data-race-retry]").hidden = true;
        query("[data-race-status]").textContent = "正在載入神諭覺醒種族值；目前以覺醒前計算。";
        try {
            const advance = hasAdvanceStats(pet.advance) ? pet.advance
                : await fetchCached(`${API}pet_advance/${encodeURIComponent(pet.advance.id)}`);
            if (version !== petVersion || selected.get("pet") !== pet) return;
            if (!STATS.every(([key]) => Number.isFinite(advance.base_stats?.[key]))) throw new Error("覺醒種族值不完整");
            advancedStats = advance.base_stats;
            query("[data-race-mode]").value = "advance";
            query("[data-race-picker]").hidden = false;
            query("[data-race-status]").textContent = "";
            renderRace(); recalculate();
        } catch(error) {
            if (version !== petVersion || selected.get("pet") !== pet) return;
            query("[data-race-status]").textContent = "神諭覺醒資料暫時無法取得，目前以覺醒前計算。";
            query("[data-race-retry]").hidden = false;
        }
    }
    let builds;
    function recalculate() { if (!restoring) { gemPicker.sync(); calculate(); builds?.refresh(); } }
    const {recalculate: calculate} = createTrainingResultView({query, vector, selected, name, source, description, activeRace, getNatures:() => natures, getAdvancedStats:() => advancedStats, getResultMode:() => resultMode,getEyeState:() => eyeState});
    function showPet(record, skin = null) {
        petVersion++; advancedStats = null;
        query(".training-race").hidden = false;
        query("[data-race-picker]").hidden = true;
        query("[data-race-mode]").value = "normal";
        query("[data-race-status]").textContent = "";
        query("[data-race-retry]").hidden = true;
        const preview = query(".training-pet"); preview.hidden = false; preview.querySelector("img").alt = name(record); preview.querySelector("strong").textContent = name(record); preview.querySelector("p").textContent = `#${record.id} · 種族值總和 ${record.base_stats?.total ?? "—"}`;
        selectedSkin = skin; query("[data-pet-select]").hidden = false; updateAppearance(); query("[data-skin-select]").disabled = false;
    }
    function choose(id, record) {
        if (id === "pet" && selected.has(id) && selected.get(id).id !== record.id) traitPicker.restore(null);
        selected.set(id, record);
        if (id === "pet") {
            showPet(record);
            autoOffense = true;
            renderRace(true);
            if (record.advance?.id != null) loadAdvance(record);
        } else if (id.startsWith("mint")) {
            renderMintSlot(Number(id.slice(4)));
        } else { query(`[data-effect="${id}"]`).textContent = traditional(description(record, id)); if (id === "suit") { query("[data-suit-select]").textContent = `${name(record)} · #${record.id} ›`; query("[data-suit-remove]").hidden = false; updateSuitEye(record); } else equipmentPickers.sync(id); }
        recalculate();
    }
    const petDialog = document.createElement("dialog");
    petDialog.className = "training-mint-dialog training-pet-dialog";
    petDialog.setAttribute("aria-labelledby","training-pet-dialog-title");
    petDialog.innerHTML = `<div class="training-dialog-heading"><div><h3 id="training-pet-dialog-title">選擇精靈</h3><p>搜尋名稱或 ID，選擇要培養的精靈。</p></div><button type="button" class="seer-pet-info-close" data-pet-dialog-close aria-label="關閉精靈選擇">×</button></div><div data-training-pet-picker></div>`;
    root.append(petDialog);
    let petInvoker;
    const openPet = event => { petInvoker = event.currentTarget; openDialog(petDialog); petPicker.open(); if (!matchMedia("(pointer: coarse)").matches) petDialog.querySelector("input[type=search]").focus(); };
    query("[data-art-placeholder]").addEventListener("click",openPet);
    query("[data-pet-select]").addEventListener("click",openPet);
    query("[data-pet-dialog-close]").addEventListener("click",() => closeDialog(petDialog));
    petDialog.addEventListener("close",() => { const target = petInvoker?.hidden ? query("[data-pet-select]") : petInvoker; target?.focus({preventScroll:true}); });
    const choiceWindows = initTrainingSelectors(root,{fetchJson:fetchCached,fetchSkins:repository.fetchSeerSkinCatalog,traditional,simplified,getPet:() => selected.get("pet"),getSkin:() => selectedSkin,onSuit:record => choose("suit",record),onSkin:skin => { selectedSkin = skin; updateAppearance(); builds?.refresh(); },images});
    query("[data-suit-select]").addEventListener("click",event => choiceWindows.open("suit",event.currentTarget));
    query("[data-skin-select]").addEventListener("click",event => choiceWindows.open("skin",event.currentTarget));
    query("[data-suit-remove]").addEventListener("click",() => { selected.delete("suit"); suitEyeVersion++; eyeState = "free"; equipmentPickers.setAvailability("eye",true,""); query("[data-suit-select]").textContent = "選擇套裝 ›"; query("[data-suit-remove]").hidden = true; query('[data-effect="suit"]').textContent = ""; recalculate(); });
    const {bindEditionProgressToggle} = createEditionProgressToggle();
    const {renderMintSlot} = createTrainingMintmarkPicker({root, query, selected, name, traditional, simplified, choose, recalculate, bindEditionProgressToggle, fetchSeerJson});
    const clearPet = () => { traitPicker.restore(null); query("[data-pet-select]").hidden = true; petVersion++; advancedStats = null; selectedSkin = null; query("[data-skin-select]").disabled = true; query("[data-appearance-name]").textContent = "原始外觀"; query(".training-pet").hidden = true; query("[data-race-picker]").hidden = true; query("[data-race-status]").textContent = ""; query("[data-race-retry]").hidden = true; query("[data-race-mode]").value = "normal"; trainingArtworkProgress.hide(); images.clear(query("[data-training-art]")); images.clear(query(".training-pet img")); query("[data-art-placeholder]").hidden = false; placeholderLabel.textContent = emptyPetLabel; renderRace(); };
    query("[data-pet-clear]").addEventListener("click",() => { selected.delete("pet"); clearPet(); recalculate(); });
    const petPicker = initTrainingPetPicker(petDialog,{repository,fetchCached,traditional,simplified,bindEditionProgressToggle,getPet:() => selected.get("pet"),onChoose:record => choose("pet",record)});
    const equipmentPickers = initTrainingSearchPickers({root, query, selected, name, simplified, fetchCached, choose, recalculate, description:(record,id) => traditional(description(record,id))});
    initEquipmentPresets(root,{fetchCached,apply:async (records,active) => {
        const suit = records.find(([id]) => id === "suit")?.[1];
        const included = suit ? await suitHasEye(suit) : false;
        if (!active()) return;
        for (const [id,record] of records) if (id !== "eye" || !included) choose(id,record);
    }});
    query("[data-ev-clear]").addEventListener("click", () => { query("[data-ev]").querySelectorAll("input").forEach(input => input.value = 0); recalculate(); });
    query("[data-team-fill-all]").addEventListener("click", () => {
        autoOffense = false;
        const inputs = [...query("[data-extra]").querySelectorAll("input[data-stat]")];
        const full = inputs.every(input => input.value !== "" && Number(input.value) === teamLimits[input.dataset.stat]);
        for (const input of inputs) input.value = full ? 0 : teamLimits[input.dataset.stat];
        recalculate();
    });
    for (const button of root.querySelectorAll("[data-basic-fill]")) button.addEventListener("click", () => {
        const input = button.closest(".training-bounded-input").querySelector("input");
        input.value = input.max;
        recalculate();
    });
    for (const button of root.querySelectorAll("[data-team-fill]")) button.addEventListener("click", () => {
        const key = button.dataset.teamFill;
        if (key === "atk" || key === "sp_atk") autoOffense = false;
        query(`[data-extra] input[data-stat="${key}"]`).value = teamLimits[key];
        recalculate();
    });
    for (const button of root.querySelectorAll("[data-ev-fill]")) button.addEventListener("click", () => {
        const key = button.dataset.evFill;
        query(`[data-ev] input[data-stat="${key}"]`).value = fillLearningEffort(vector(query("[data-ev]")), key);
        recalculate();
    });
    query("[data-race-picker]").addEventListener("click", () => {
        if (!advancedStats) return;
        query("[data-race-mode]").value = query("[data-race-mode]").value === "advance" ? "normal" : "advance";
        renderRace(); recalculate();
    });
    query("[data-race-mode]").addEventListener("change", () => { renderRace(); recalculate(); });
    query("[data-race-retry]").addEventListener("click", () => { const pet = selected.get("pet"); if (pet?.advance) loadAdvance(pet); });
    root.addEventListener("input", event => {
        const input = event.target;
        if (!input.matches('input[type="number"]')) return;
        if (input.closest("[data-extra]") && ["atk", "sp_atk"].includes(input.dataset.stat)) autoOffense = false;
        if (input.closest("[data-ev]")) input.value = Math.max(0,Math.min(255,Math.trunc(Number(input.value))));
        if (input.closest("[data-extra]") && input.value !== "") input.value = Math.max(0,Math.min(teamLimits[input.dataset.stat],Math.trunc(Number(input.value))));
        if (input.matches("[data-hp-training]") && input.value !== "") input.value = Math.max(0,Math.min(20,Math.trunc(Number(input.value))));
        recalculate();
    });
    const exportPreview = initTrainingExportPreview(root, skillEditor.exportLoadout);
    query("[data-export-image]").addEventListener("click", () => {
        const feedback = query("[data-export-status]");
        recalculate();
        const pet=selected.get("pet");
        if (!pet || STATS.some(([key])=>query(`[data-result="${key}"]`).textContent === "—")) {
            feedback.hidden=false; feedback.textContent="請先選擇精靈並完成有效的培養設定。"; return;
        }
        feedback.hidden=true;
        const trait = traitPicker.current();
        const data=createTrainingExportData({trait:trait && {name:traditional(trait.name),star:trait.star}, gems:gemPicker.export(), pet, selected, query, name, resultMode, selectedSkin, advancedStats, vector, natureAttributes:natures.find(item => String(item.id) === query("[data-nature]").value)?.attributes || {}});
        exportPreview.open(data);
    });
    query("[data-year-bonus]").addEventListener("change",recalculate);
    for (const tab of root.querySelectorAll("[data-result-mode]")) {
        tab.addEventListener("click",() => {
            resultMode = tab.dataset.resultMode; query(".training-results").dataset.mode = resultMode;
            root.querySelectorAll("[data-result-mode]").forEach(button => { button.classList.toggle("is-active",button === tab); button.setAttribute("aria-selected",String(button === tab)); });
            query("[data-mode-note]").textContent = resultMode === "base" ? "基礎模式：只含種族值、個體、個性與學習力。" : `${resultMode} 模式：包含${resultMode === "PVE" ? " BOSS " : "玩家"}對戰有效的加成與體力上限培養。`;
            recalculate();
        });
        tab.addEventListener("keydown",event => {
            if (!["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
            event.preventDefault(); const tabs = [...root.querySelectorAll("[data-result-mode]")], index = tabs.indexOf(tab);
            const next = tabs[event.key === "Home" ? 0 : event.key === "End" ? 2 : (index+(event.key === "ArrowRight" ? 1 : 2))%3]; next.click(); next.focus();
        });
    }
    query("[data-nature]").addEventListener("change", () => {
        const nature = natures.find(item => String(item.id) === query("[data-nature]").value);
        query(".training-nature-note").textContent = nature ? "（" + traditional(nature.des2 || nature.des).replace(/\s*[,，]\s*/g,"，") + "）" : "";
        recalculate();
    });
    renderRace();
    async function load() {
        if (!naturePending) naturePending = resources.loadNatures().then(data => {
            natures = data; const select = query("[data-nature]");
            const current = select.value;
            select.replaceChildren(...natures.map(item => new Option(`${name(item)}（${traditional(item.des).trim().replace(/\s+/g,"，")}）`,item.id)));
            select.value = current || "1";
            select.dispatchEvent(new Event("change"));
        }).catch(() => { naturePending = null; query(".training-nature-note").textContent = "（載入失敗，重新進入頁籤可重試）"; });
        await naturePending;
        return natures;
    }
    const feedback = (message, state = "notice") => {
        const status = query("[data-share-status]");
        status.dataset.state = state;
        status.classList.toggle("training-restore-loading", state === "loading");
        status.textContent = message;
        status.hidden = false;
    };
    function paint(config, records, validate) {
        selected.clear();
        suitEyeVersion++;
        autoOffense = false;
        for (const kind of ["pet","suit","eye","title"]) {
            if (records[kind]) selected.set(kind,records[kind]);
        }
        for (let i=0;i<3;i++) {
            if (records.mint[i]) selected.set("mint"+i,records.mint[i]);
            renderMintSlot(i);
        }
        if (records.pet) showPet(records.pet, records.skin);
        else clearPet();
        advancedStats = records.advance?.base_stats || null;
        const {suit,includedEye} = records;
        query("[data-suit-select]").textContent = suit ? name(suit) + " · #" + suit.id + " ›" : "選擇套裝 ›";
        query("[data-suit-remove]").hidden = !suit;
        for (const kind of ["suit","eye","title"]) {
            query(`[data-effect="${kind}"]`).textContent = records[kind] ? traditional(description(records[kind],kind)) : "";
            equipmentPickers.sync(kind);
        }
        eyeState = includedEye ? "included" : "free";
        equipmentPickers.setAvailability("eye",!includedEye,includedEye ? "套裝已包含目鏡，無法另外裝備目鏡。" : "");
        for (const [field,selector] of [["ev","[data-ev]"],["team","[data-extra]"]])
            for (const [key] of STATS) query(`${selector} [data-stat="${key}"]`).value = config[field][key];
        query("[data-iv]").value = config.iv; query("[data-hp-training]").value = config.hp;
        query("[data-year-bonus]").checked = config.year;
        query("[data-nature]").value = config.nature; query("[data-nature]").dispatchEvent(new Event("change"));
        query("[data-race-mode]").value = config.awakened ? "advance" : "normal";
        skillEditor.restore(records.pet, config, records.skills);
        gemPicker.restore(records.gems);
        traitPicker.restore(records.trait ?? null);
        skillEditor.render();
        renderRace(); query(`[data-result-mode="${config.mode}"]`).click();
        calculate();
        if (validate && query("[data-error]").textContent) throw new Error(query("[data-error]").textContent);
    }
    const restorer = createShareRestorer({
        resolve: config => resolveShareConfig(config,{...resources,loadNatures:load}),
        onStatus: feedback,
        apply: (config,records) => {
            restoring = true;
            try {
                // Close pending picker requests before replacing the current selections.
                for (const dialog of root.querySelectorAll("dialog[open]")) closeDialog(dialog);
                const previous = capture(), offense = autoOffense, eye = eyeState;
                const recordsBefore = {
                    trait:traitPicker.current(), skills:skillEditor.current(), gems:gemPicker.current(),
                    pet: selected.get("pet"), skin: selectedSkin, advance: { base_stats: advancedStats },
                    suit: selected.get("suit"), title: selected.get("title"), eye: selected.get("eye"),
                    includedEye: eyeState === "included", mint: [0,1,2].map(i => selected.get("mint" + i))
                };
                try { paint(config, records, true); }
                catch (error) {
                    paint(previous, recordsBefore, false);
                    autoOffense = offense;
                    eyeState = eye;
                    throw error;
                }
            } finally { restoring = false; }
        }
    });
    const petEntry = createTrainingPetEntry({
        fetchPet: repository.fetchSeerPetInfo,
        selectPet: pet => { if (Number(selected.get("pet")?.id) !== Number(pet.id)) choose("pet", pet); },
        onStatus: feedback
    });
    function cancelRestore() { petEntry.cancel(); restorer.cancel(); }
    // User edits supersede pending URL presets, including selections in dialogs.
    for (const type of ["input", "change", "click"]) {
        root.addEventListener(type, event => {
            if (restoring || !event.isTrusted || event.target.closest(".build-dialog")) return;
            builds?.cancelIncoming();
            cancelRestore();
        }, true);
    }
    function capture() {
        const id = kind => selected.get(kind)?.id ?? null;
        return {
            v: 7, trait:traitPicker.capture(), gems:gemPicker.capture(), ...skillEditor.capture(), pet: id("pet"), skin: selectedSkin?.id ?? null,
            nature: Number(query("[data-nature]").value), iv: query("[data-iv]").valueAsNumber,
            ev: vector(query("[data-ev]")), team: vector(query("[data-extra]")),
            hp: query("[data-hp-training]").valueAsNumber, year: query("[data-year-bonus]").checked,
            mint: [0,1,2].map(i => id(`mint${i}`)), suit: id("suit"), eye: id("eye"), title: id("title"),
            mode: resultMode, awakened: query("[data-race-mode]").value === "advance"
        };
    }
    function read() {
        recalculate();
        if (restoring || restorer.pending || petEntry.pending || !natures.length ||
            (selected.get("pet")?.advance?.id != null && !advancedStats) || ["pending","unknown"].includes(eyeState))
            throw new Error("資料檢查中，請稍後再試。");
        if (!selected.has("pet")) throw new Error("請先選擇精靈。");
        if (query("[data-error]").textContent) throw new Error(query("[data-error]").textContent);
        return validateShareConfig(capture());
    }
    const defaults = capture();
    builds = initBuildDialogs({
        query, read, capture, repository, images, name, selected, cancel: cancelRestore,
        restore: (config, active) => {
            petEntry.cancel();
            return restorer.restore(config, () => {}, active);
        },
        reset: () => {
            for (const dialog of root.querySelectorAll("dialog[open]")) closeDialog(dialog);
            restoring = true;
            try {
                paint(defaults, { mint: [] }, false);
                switches[0].click();
                query("[data-share-status]").hidden = true;
                query("[data-export-status]").hidden = true;
            }
            finally { restoring = false; }
        }
    });
    query("[data-share-config]").addEventListener("click",() => builds.share(feedback));
    root.querySelectorAll("dialog").forEach(dialog => enableDialogBackdropClose(dialog));
    function restoreBuild(input, short = false) {
        let source;
        const request = short ? async signal => {
            const shared = await builds.shared(input,signal);
            source = shared.source;
            return shared;
        } : input;
        builds.cancelIncoming();
        petEntry.cancel();
        return restorer.restore(request).then(result => {
            if (result === "success") builds.forget(true,source);
            return result;
        });
    }
    return {
        load,
        restoreShort: code => restoreBuild(code,true),
        restoreBuild,
        restorePet: id => { builds.cancelIncoming(); restorer.cancel(); return petEntry.restore(id); },
        cancelRestore
    };

}
