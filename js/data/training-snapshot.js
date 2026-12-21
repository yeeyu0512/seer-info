const stats = ["atk","def","sp_atk","sp_def","spd","hp"];
const validStats = value => typeof value?.percent === "boolean" && stats.every(key => Number.isSafeInteger(value[key]));
const named = item => Number.isSafeInteger(item?.id) && item.id >= 0 && typeof item.name === "string" && item.name.trim();
const description = value => value === null || typeof value === "string";

export function validateNatures(rows) {
    if (!Array.isArray(rows) || rows.length !== 25 || !rows.every((item,index) =>
        named(item) && item.id === index && typeof item.des === "string" && typeof item.des2 === "string"
        && validStats(item.attributes) && item.attributes.percent && item.attributes.hp === 0
        && stats.map(key => item.attributes[key]).sort((a,b) => a-b).join() ===
            (index < 20 ? "-10,0,0,0,0,10" : "0,0,0,0,0,0"))) throw Error("個性資料不完整");
    return rows;
}

export function validateEquipment(data) {
    if (data?.schema !== 1 || !/^[a-f0-9]{40}$/.test(data.sourceCommit)) throw Error("裝備快照版本無效");
    for (const kind of ["title","equip"]) {
        const rows = data[kind];
        if (!Array.isArray(rows) || !rows.length || rows.length !== data.counts?.[kind]
            || new Set(rows.map(row => row.id)).size !== rows.length || !rows.every(row => {
                if (!named(row) || !row.id) return false;
                if (kind === "title") return description(row.ability_desc)
                    && (row.attr_bonus === null || validStats(row.attr_bonus));
                return row.part_type?.id === 1 && (row.occasion === null || [0,1,2].includes(row.occasion?.id))
                    && (row.bonus === null || (description(row.bonus?.desc)
                        && (row.bonus.attribute === null || validStats(row.bonus.attribute))));
            })) throw Error("稱號或目鏡資料不完整");
    }
    return data;
}

const positiveId = id => Number.isSafeInteger(id) && id > 0;

export function validateSuits(data) {
    const rows = data?.suit;
    if (data?.schema !== 1 || !/^[a-f0-9]{40}$/.test(data.sourceCommit)
        || !Array.isArray(rows) || !rows.length || rows.length !== data.counts?.suit
        || new Set(rows.map(row => row.id)).size !== rows.length) throw Error("套裝快照格式無效");
    for (const row of rows) {
        const {equips,bonus,occasion} = row;
        if (!named(row) || !row.id || !description(row.suit_desc)
            || typeof row.transform !== "boolean" || !Number.isFinite(row.tran_speed)
            || !Array.isArray(equips) || !equips.length
            || new Set(equips.map(part => part.id)).size !== equips.length
            || !equips.every(part => named(part) && positiveId(part.id) && [0,1,2,3,4,5,6].includes(part.part_type?.id))
            || (occasion !== undefined && ![0,1,2].includes(occasion?.id))
            || (bonus !== null && (typeof bonus?.desc !== "string"
                || !Array.isArray(bonus.effective_pets) || !bonus.effective_pets.every(positiveId)
                || (bonus.attribute !== null && !validStats(bonus.attribute))))) throw Error("套裝資料不完整 #" + row.id);
    }
    return data;
}

export function snapshot(file, validate) {
    let pending;
    return () => pending ??= fetch(new URL("../../data/" + file, import.meta.url), {
        cache:"no-cache", signal:AbortSignal.timeout(8000)
    }).then(response => {
        if (!response.ok) throw Error("快照載入失敗 " + response.status);
        return response.json();
    }).then(validate).catch(error => { pending = null; throw error; });
}

export const loadNatures = snapshot("training-natures.json", validateNatures);
export const loadEquipment = snapshot("training-equipment.json", validateEquipment);
export const loadSuits = snapshot("training-suits.json", validateSuits);

export function validateStones(data) {
    const rows = data?.stones;
    if (data?.schema !== 1 || !/^[a-f0-9]{40}$/.test(data.sourceCommit)
        || !Array.isArray(rows) || !rows.length || rows.length !== data.counts?.stones
        || new Set(rows.map(row => row.id)).size !== rows.length
        || new Set(rows.map(row => row.type.id)).size !== data.counts.types
        || new Set(rows.map(row => [row.type.id,row.rank].join("/"))).size !== rows.length
        || !rows.every(row => named(row) && row.id && positiveId(row.type.id)
            && row.name.startsWith("DCBAS"[row.rank - 1] + "级") && row.name.endsWith("系技能石")
            && positiveId(row.rank) && row.rank <= 5 && [row.power,row.max_pp,row.accuracy].every(Number.isFinite)
            && Array.isArray(row.effects) && new Set(row.effects.map(e => e.id)).size === row.effects.length
            && row.effects.every(e => positiveId(e.id) && typeof e.info === "string" && e.info.trim())))
        throw Error("技能石快照不完整");
    return data;
}

export const loadStones = snapshot("training-stones.json", validateStones);

export function validateGems(data) {
    const rows = data?.gems;
    const invalid = () => { throw Error("寶石資料不完整"); };
    if (data?.schema !== 1 || !/^[a-f0-9]{40}$/.test(data.sourceCommit)
        || !Array.isArray(rows) || rows.length !== data.counts?.gems
        || new Set(rows.map(row => row.id)).size !== rows.length) invalid();
    const groups = new Map();
    for (const row of rows) {
        const {generation,category,level,effects} = row;
        if (!named(row) || !positiveId(row.id) || !named(category) || !positiveId(category.id)
            || ![1,2].includes(generation) || !positiveId(level) || level > (generation === 1 ? 10 : 5)
            || !Array.isArray(effects) || !effects.length || !effects.every(e => positiveId(e.id)
                && typeof e.info === "string" && e.info.trim() && Array.isArray(e.args) && e.args.every(Number.isFinite))) invalid();
        if (!groups.has(category.id)) groups.set(category.id,{generation,name:category.name,levels:new Set()});
        const group = groups.get(category.id);
        if (group.name !== category.name || group.generation !== generation || group.levels.has(level)) invalid();
        group.levels.add(level);
    }
    if (groups.size !== data.counts.categories) invalid();
    for (const gen of [1,2]) {
        const list = [...groups.values()].filter(group => group.generation === gen);
        if (list.length < (gen === 1 ? 13 : 23) || list.some(group => group.levels.size !== (gen === 1 ? 10 : 5))) invalid();
    }
    return data;
}
export const loadGems = snapshot("training-gems.json", validateGems);
