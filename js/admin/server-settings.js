import { CATALOG_CONTENT_KINDS, parseCatalogExclusions } from "../shared/catalog-availability.js";

export function createAdminServerSettings({
    getSeerServerSettings,
    getAdminErrorMessage,
    updateSeerServerSettings
}) {
    const editionSeerSettingsForm = document.getElementById("edition-seer-settings-form");
    const editionLatestPetIdInput = document.getElementById("edition-latest-pet-id");
    const editionLatestSkinIdInput = document.getElementById("edition-latest-skin-id");
    const editionLatestMintmarkIdInput = document.getElementById("edition-latest-mintmark-id");
    const editionLatestSuitIdInput = document.getElementById("edition-latest-suit-id");
    const saveEditionSeerSettingsButton = document.getElementById("save-edition-seer-settings-button");
    const editionSeerSettingsMessage = document.getElementById("edition-seer-settings-message");
    const exclusionsFields = document.getElementById("edition-exclusions-fields");
    const exclusionsSchema = document.getElementById("edition-exclusions-schema");
    const exclusionInputs = Object.fromEntries(CATALOG_CONTENT_KINDS.map(kind => [kind, document.getElementById(`edition-exclusions-${kind}`)]));
    const kindLabels = { pet: "精靈", skin: "皮膚", mintmark: "刻印", suit: "套裝" };
    let ready = false;
    saveEditionSeerSettingsButton.disabled = true;

    function validateExclusions(kind) {
        const input = exclusionInputs[kind];
        const summary = document.querySelector(`[data-exclusions-summary="${kind}"]`);
        try {
            const ranges = parseCatalogExclusions(input.value);
            input.setCustomValidity("");
            input.removeAttribute("aria-invalid");
            summary.textContent = ranges.length ? `已辨識 ${ranges.length} 筆排除規則（範圍含起訖）。` : "未設定額外排除。";
            return true;
        } catch (error) {
            input.setCustomValidity(error.message);
            input.setAttribute("aria-invalid", "true");
            summary.textContent = error.message;
            return false;
        }
    }
    for (const kind of CATALOG_CONTENT_KINDS) exclusionInputs[kind].addEventListener("input", () => validateExclusions(kind));

    editionSeerSettingsForm.addEventListener("submit", saveEditionSeerSettings);

    async function loadEditionSeerSettings() {
        ready = false;
        saveEditionSeerSettingsButton.disabled = true;
        exclusionsFields.disabled = true;
        editionSeerSettingsMessage.textContent = "正在載入台服設定…";
        try {
            const settings = await getSeerServerSettings();
            editionLatestPetIdInput.value = settings.latestPetId ?? "";
            editionLatestSkinIdInput.value = settings.latestSkinId ?? "";
            editionLatestMintmarkIdInput.value = settings.latestMintmarkId ?? "";
            editionLatestMintmarkIdInput.disabled = !settings.hasMintmarkProgressField;
            editionLatestSuitIdInput.value = settings.latestSuitId ?? "";
            editionLatestSuitIdInput.disabled = !settings.hasExclusionsField;
            exclusionsFields.disabled = !settings.hasExclusionsField;
            exclusionsSchema.textContent = settings.hasExclusionsField ? "" : "排除清單尚未啟用，請先套用 sql/add_catalog_exclusions.sql，再重新整理。原有進度仍可儲存。";
            for (const kind of CATALOG_CONTENT_KINDS) {
                exclusionInputs[kind].value = settings.exclusions?.[kind] ?? "";
                validateExclusions(kind);
            }
            ready = true;
            saveEditionSeerSettingsButton.disabled = false;
            editionSeerSettingsMessage.textContent = settings.latestPetId && settings.latestSkinId
                ? settings.latestMintmarkId ? "台服設定已載入。" : "精靈與皮膚設定已載入，刻印進度尚未設定。"
                : "請填寫台服目前最新的精靈與皮膚編號。";
            if (!settings.hasMintmarkProgressField) editionSeerSettingsMessage.textContent += " 請先執行 sql/add_mintmark_server_progress.sql，再重新整理以設定刻印進度。";
        } catch (error) {
            console.error("Load catalog progress settings error:", error);
            editionSeerSettingsMessage.textContent = `載入台服設定失敗：${getAdminErrorMessage(error)}`;
        }
    }

    async function saveEditionSeerSettings(event) {
        event.preventDefault();
        if (!ready || saveEditionSeerSettingsButton.disabled) return;
        if (!exclusionsFields.disabled) {
            for (const kind of CATALOG_CONTENT_KINDS) {
                if (!validateExclusions(kind)) {
                    editionSeerSettingsMessage.textContent = `${kindLabels[kind]}排除清單格式有誤，請修正後儲存。`;
                    exclusionInputs[kind].reportValidity();
                    return;
                }
            }
        }
        const latestPetId = Number(editionLatestPetIdInput.value);
        const latestSkinId = Number(editionLatestSkinIdInput.value);
        const latestMintmarkId = editionLatestMintmarkIdInput.value.trim() === "" ? null : Number(editionLatestMintmarkIdInput.value);
        const latestSuitId = editionLatestSuitIdInput.value.trim() === "" ? null : Number(editionLatestSuitIdInput.value);
        if (
            !Number.isSafeInteger(latestPetId) || latestPetId < 1
            || !Number.isSafeInteger(latestSkinId) || latestSkinId < 1
            || (latestMintmarkId !== null && (!Number.isSafeInteger(latestMintmarkId) || latestMintmarkId < 1))
            || (!editionLatestSuitIdInput.disabled && latestSuitId !== null && (!Number.isSafeInteger(latestSuitId) || latestSuitId < 1))
        ) {
            editionSeerSettingsMessage.textContent = "請輸入有效的正整數編號。";
            return;
        }

        saveEditionSeerSettingsButton.disabled = true;
        editionSeerSettingsMessage.textContent = "正在儲存台服設定…";
        try {
            const exclusions = exclusionsFields.disabled ? undefined : { ...Object.fromEntries(CATALOG_CONTENT_KINDS.map(kind => [kind, exclusionInputs[kind].value])), latestSuitId };
            await updateSeerServerSettings(latestPetId, latestSkinId, editionLatestMintmarkIdInput.disabled ? undefined : latestMintmarkId, exclusions);
            editionSeerSettingsMessage.textContent = "台服設定已儲存。";
        } catch (error) {
            console.error("Save catalog progress settings error:", error);
            editionSeerSettingsMessage.textContent = `儲存台服設定失敗：${getAdminErrorMessage(error)}`;
        } finally {
            saveEditionSeerSettingsButton.disabled = false;
        }
    }
    return { loadEditionSeerSettings, saveEditionSeerSettings };
}
