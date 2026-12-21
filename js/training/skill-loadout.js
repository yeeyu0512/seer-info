import { loadStones } from "../data/training-snapshot.js";

export const STONE_TARGET = "stone";
export const gemTarget = skill => skill?.stoneChoice ? STONE_TARGET : skill?.id ?? skill;

export function gemTargets({skills, skillStone, v = 7}) {
    return skills.map((id, slot) => v === 7 && skillStone?.slot === slot ? STONE_TARGET : id).filter(Boolean);
}

// Slot changes alone preserve the binding.
export function sameStone(a, b) {
    return !!a && a.id === b?.id && a.attackType === b.attackType && a.effectId === b.effectId;
}

export const emptySlots = () => [null, null, null, null];

export function skillPool(pet, awakened) {
    const normal = new Map(), fifth = new Map();
    for (const ref of pet?.skill ?? []) {
        if (ref.is_advanced && !awakened) continue;
        const id = (ref.skill ?? ref).id;
        if (Number.isSafeInteger(id) && id > 0 && id <= 99999999)
            (ref.is_fifth ? fifth : normal).set(id, ref);
    }
    for (const id of fifth.keys()) normal.delete(id);
    return { normal, fifth };
}

export async function skillRecords(repository, refs) {
    if (!refs.length) return new Map();
    const rows = await repository.fetchSeerPetRelatedRecords(refs, "skill");
    const records = new Map(rows.map(({record}) => [record?.id, record]));
    if (refs.some(ref => !records.get((ref.skill ?? ref).id)?.name?.trim()))
        throw Error("技能資料不完整，請稍後重試。");
    return records;
}

export const stoneType = stone => stone.name.replace(/^.*?级|系技能石$/g, "");

export function stoneRecord(stone, {attackType,effectId}) {
    const option = stone?.effects.find(effect => effect.id === effectId);
    if (!stone || (effectId !== null && !option)) throw Error("技能石或額外效果不適用。");
    const name = stoneType(stone) + "石之力-" + "DCBAS"[stone.rank - 1];
    return {...stone, name, category:{id:attackType === "special" ? 2 : 1},
        info:option?.info ?? "無額外效果", stoneChoice:{id:stone.id,attackType,effectId}};
}

export async function resolveStone(choice) {
    const {stones} = await loadStones();
    return stoneRecord(stones.find(row => row.id === choice.id), choice);
}

export async function resolveSkills(repository, pet, config) {
    const ids = config.skills ?? emptySlots();
    const { normal, fifth } = skillPool(pet, config.awakened);
    const refs = ids.filter(id => id !== null).map(id => {
        if (!normal.has(id)) throw Error("此精靈目前無法使用技能 #" + id + "，或技能資料不完整。");
        return normal.get(id);
    });
    const choice = config.v >= 3 ? config.fifthSkill : "auto";
    if (Number.isInteger(choice)) {
        if (!fifth.has(choice)) throw Error("第五技能不適用於此精靈或目前的覺醒狀態。");
        refs.push(fifth.get(choice));
    }
    const records = await skillRecords(repository, refs);
    const slots = ids.map(id => records.get(id) ?? null);
    if (config.skillStone) slots[config.skillStone.slot] = await resolveStone(config.skillStone);
    return { slots, fifth, choice, selectedFifth: records.get(choice) };
}
