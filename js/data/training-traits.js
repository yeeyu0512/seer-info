import { traitNote } from "./training-trait-notes.js";
import { snapshot } from "./training-snapshot.js";

// Stable identity registry for synchronous URL validation and snapshot checks.
// Append only. Keep retired IDs for historical builds.
const names = "叶绿 流水 炎火 飞空 蓄电 机能 碎裂 平衡 冰霜 魔幻 战意 光环 黑夜 奇异 威严 精准 会心 坚硬 回避 顽强 瞬杀 回神 带电 高热 冰冷 阴森 反抗 反驳 忽略 草率 慌张 反击 抵抗 反攻 坚韧 借风 吸收 虚无 强攻 强念 免爆 乱舞 强袭 精神 火热 极寒 颤栗 静电 反弹 吸血".split(" ");
const allStars = [0,1,2,3,4,5];
const allowed = new Map([[49,[0,1,2,3,4,5]],[50,[0,1,2,3,4,5]]]);
const permitted = id => allowed.get(id) ?? allStars;

export function availableStars(trait) {
    return trait.levels.map(level => level.stars).filter(star => permitted(trait.id).includes(star));
}

export function validateTrait(value) {
    if (value === null) return;
    if (!value || typeof value !== "object" || Array.isArray(value)
        || Object.keys(value).length !== 2 || !Object.hasOwn(value,"id") || !Object.hasOwn(value,"star")
        || !Number.isSafeInteger(value.id) || value.id < 0 || value.id > 99999999
        || !Number.isInteger(value.star) || value.star < 0 || value.star > 5)
        throw Error("通用特性配置格式無效。");
    if (!names[value.id-1] || !permitted(value.id).includes(value.star))
        throw Error("找不到通用特性 #" + value.id + " 或該星級未開放。");
}

export function validateTraitSnapshot(data) {
    const ids = new Set(), effects = new Set();
    const fail = () => { throw Error("通用特性資料不完整，請稍後重試。"); };
    if (data?.schema !== 1 || !Array.isArray(data.traits) || data.traits.length !== names.length) fail();
    for (const {id,name,kind,levels} of data.traits) {
        if (!Number.isInteger(id) || !name || names[id-1] !== name || ids.has(id)
            || kind !== ([49,50].includes(id) ? "chipOnly" : "standard") || !Array.isArray(levels)) fail();
        ids.add(id);
        const stars = new Set();
        for (const level of levels) {
            if (!allStars.includes(level.stars) || stars.has(level.stars)
                || !Number.isSafeInteger(level.effectId) || level.effectId <= 0 || effects.has(level.effectId)
                || typeof level.description !== "string" || !level.description.trim()) fail();
            stars.add(level.stars);
            effects.add(level.effectId);
        }
        if (!permitted(id).every(star => stars.has(star))) fail();
    }
    return data.traits;
}

const read = snapshot("training-traits.json", validateTraitSnapshot);
export async function loadTraits() {
    try { return await read(); }
    catch (cause) { throw Error("通用特性資料載入失敗，請稍後重試。",{cause}); }
}

export async function resolveTrait(choice) {
    validateTrait(choice);
    if (choice === null) return null;
    const {id,star} = choice;
    const trait = (await loadTraits()).find(item => item.id === id);
    const level = trait?.levels.find(item => item.stars === star);
    if (!level) throw Error("找不到通用特性 #" + id + " 的 " + star + " 星效果。");
    return {id,star,name:trait.name,description:level.description,stars:availableStars(trait),
        special:trait.kind === "chipOnly",note:traitNote(id,star)};
}
