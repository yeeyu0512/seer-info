import { pageFile } from "../app/pages.js";
import { TRAINING_STATS } from "../seer-training-core.js";

export function parseTrainingPetId(value) {
    return /^[1-9][0-9]{0,7}$/.test(String(value)) ? Number(value) : null;
}

export function canTrainPet(pet) {
    return parseTrainingPetId(pet?.id) !== null && !pet.is_hidden
        && TRAINING_STATS.every(([key]) => Number.isSafeInteger(pet?.base_stats?.[key]) && pet.base_stats[key] >= 0);
}

export function trainingPetHref(pet) {
    if (!canTrainPet(pet)) return null;
    return `${pageFile("training")}?pet=${parseTrainingPetId(pet.id)}`;
}

export function createTrainingPetEntry({ fetchPet, selectPet, onStatus }) {
    let version = 0, pending = false;
    return {
        get pending() { return pending; },
        cancel() {
            version++;
            if (pending) onStatus("已停止帶入精靈。", "cancelled");
            pending = false;
        },
        async restore(rawId) {
            const request = ++version, id = parseTrainingPetId(rawId);
            pending = false;
            if (id === null) {
                onStatus("精靈編號無效，請重新選擇精靈。", "error");
                return;
            }
            pending = true;
            onStatus("正在帶入精靈…", "loading");
            try {
                const pet = await fetchPet(id);
                if (version !== request) return;
                if (parseTrainingPetId(pet?.id) !== id || !canTrainPet(pet)) {
                    onStatus("這隻精靈沒有可用的培養資料。", "error");
                    return;
                }
                selectPet(pet);
                onStatus("已從圖鑑帶入精靈。", "success");
            } catch {
                if (version === request) onStatus("暫時無法帶入這隻精靈，請重新整理或手動選擇。", "error");
            } finally {
                if (version === request) pending = false;
            }
        }
    };
}
