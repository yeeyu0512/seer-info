import { resolveTrait, validateTrait } from "../data/training-traits.js";
import { loadGems } from "../data/training-snapshot.js";
import { gemTargets, resolveSkills } from "./skill-loadout.js";
import { hasAdvanceStats } from "../data/pet-advance.js";
import { petSkinOwnerId } from "../lookup/pet-forms.js";
import { TRAINING_STATS, calculateTraining, trainingModes } from "../seer-training-core.js";
import { trainingSource, trainingDescription } from "./model.js";
import { mintmarkFinalStats } from "../seer-mintmark-stats.js";
import { teamLimits } from "./template.js";
import { canEquipMintmark } from "./mintmark-limit.js";

export const MAX_BUILD_LENGTH = 2048;
const keys = TRAINING_STATS.map(([key]) => key);
const fail = message => { throw new Error(message); };
export function validateShareConfig(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || ![1,2,3,4,5,6,7].includes(value.v)) fail("分享配置版本不支援。");
    const fields = ["v","pet","skin","nature","iv","ev","team","hp","year","mint","suit","eye","title","mode","awakened"];
    if (value.v >= 2) fields.push("skills");
    if (value.v >= 3) fields.push("fifthSkill");
    if (value.v >= 4) fields.push("skillStone");
    if (value.v >= 5) fields.push("gems");
    if (value.v >= 6) fields.push("trait");
    if (Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value,key))) fail("分享配置格式不完整。");
    if (value.v >= 6) validateTrait(value.trait);
    const integer = (n,max,min = 0) => Number.isSafeInteger(n) && n >= min && n <= max;
    if (value.v >= 2) {
        const { skills } = value;
        if (!Array.isArray(skills) || skills.length !== 4 ||
            [...skills].some(id => id !== null && !integer(id,99999999,1))) fail("技能欄位無效。");
        if (value.v >= 4 && value.skillStone !== null) {
            const stone = value.skillStone;
            if (!stone || typeof stone !== "object" || Array.isArray(stone)
                || Object.keys(stone).length !== 4
                || !["slot","id","attackType","effectId"].every(key => Object.hasOwn(stone,key))
                || !integer(stone.slot,3) || skills[stone.slot] !== null || !integer(stone.id,99999999,1)
                || !["physical","special"].includes(stone.attackType)
                || (stone.effectId !== null && !integer(stone.effectId,99999999,1))) fail("技能石配置無效。");
        }
        const ids = skills.filter(id => id !== null);
        if (value.v >= 3 && value.fifthSkill !== "auto" && value.fifthSkill !== null) {
            if (!integer(value.fifthSkill,99999999,1)) fail("第五技能欄位無效。");
            ids.push(value.fifthSkill);
        }
        if (new Set(ids).size !== ids.length) fail("技能不可重複。");
    }
    if (!integer(value.pet,99999999,1) || !integer(value.nature,99999999)) fail("分享配置 ID 無效。");
    for (const key of ["skin","suit","eye","title"]) if (value[key] !== null && !integer(value[key],99999999,1)) fail("分享配置 ID 無效。");
    if (!integer(value.iv,31) || !integer(value.hp,20)) fail("培養數值超出範圍。");
    for (const field of ["ev","team"]) {
        const vector = value[field];
        if (!vector || Object.keys(vector).length !== 6 || keys.some(key => !integer(vector[key],field === "ev" ? 255 : teamLimits[key]))) fail("六項培養數值無效。");
    }
    if (keys.reduce((sum,key) => sum + value.ev[key],0) > 510) fail("學習力總和不能超過 510。");
    if (!Array.isArray(value.mint) || value.mint.length !== 3 || value.mint.some(id => id !== null && !integer(id,99999999,1))) fail("刻印欄位無效。");
    if (value.v >= 5) {
        const targets = gemTargets(value);
        if (!Array.isArray(value.gems) || value.gems.length !== 3 || [...value.gems].some((gem,i) =>
            gem !== null && (!value.mint[i] || !gem || typeof gem !== "object" || Array.isArray(gem)
                || Object.keys(gem).length !== 2 || !Object.hasOwn(gem,"id") || !Object.hasOwn(gem,"skillId")
                || !integer(gem.id,99999999,1) || (gem.skillId !== null && !targets.includes(gem.skillId)))))
            fail("寶石或綁定技能無效。");
        const bound = value.gems.map(gem => gem?.skillId).filter(Boolean);
        if (new Set(bound).size !== bound.length) fail("同一技能只能綁定一顆寶石。");
    }
    if (typeof value.year !== "boolean" || typeof value.awakened !== "boolean" || !["base","PVE","PVP"].includes(value.mode)) fail("分享配置模式無效。");
    checkConfigSize(value);
    return value;
}
// PostgreSQL jsonb::text inserts one space after separators. Key order does not affect size.
export function checkConfigSize(value) {
    const jsonb = JSON.stringify(value).replace(/"(?:[^"\\]|\\.)*"|[:,]/g,
        token => token.length === 1 ? token + " " : token);
    if (new TextEncoder().encode(jsonb).byteLength > 2048) fail("配置過長。");
}

export function toV7(config) {
    validateShareConfig(config);
    if (config.v === 7) return config;
    return validateShareConfig({skills:[null,null,null,null], fifthSkill:"auto", skillStone:null,
        gems:[null,null,null], trait:null, ...config, v:7});
}

export function encodeShareConfig(config) {
    const encoded = btoa(JSON.stringify(validateShareConfig(config))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
    if (encoded.length > MAX_BUILD_LENGTH) fail("分享配置過長。");
    return encoded;
}
export function decodeShareConfig(encoded) {
    if (typeof encoded !== "string" || !encoded.length || encoded.length > MAX_BUILD_LENGTH || !/^[A-Za-z0-9_-]+$/.test(encoded)) fail("分享連結格式無效或過長。");
    try { return validateShareConfig(JSON.parse(atob(encoded.replaceAll("-","+").replaceAll("_","/")))); }
    catch(error) { throw new Error(`無法解析分享配置：${error.message}`); }
}
export function createShareUrl(href,config) {
    const url = new URL(href);
    url.search = ""; url.hash = "";
    url.pathname = new URL("./training.html", url).pathname; url.searchParams.set("build",encodeShareConfig(toV7(config)));
    return url.href;
}

// Resolve and validate before touching the editor. API objects never enter the URL.
// Bound the consumer, leaving shared snapshot and API requests available to other callers.
export async function waitForRestore(work, signal, timeout = 20000) {
    let timer, cancel;
    const interrupted = new Promise((_,reject) => {
        cancel = () => reject(Error("已取消還原"));
        if (signal?.aborted) return cancel();
        signal?.addEventListener("abort",cancel,{once:true});
        timer = setTimeout(() => reject(Error("載入逾時，請稍後重試。")), timeout);
    });
    try { return await Promise.race([work, interrupted]); }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort",cancel);
    }
}

export async function resolveGems(choices) {
    if (!choices?.some(Boolean)) return [null,null,null];
    const {gems} = await loadGems();
    return choices.map(choice => {
        if (!choice) return null;
        const gem = gems.find(row => row.id === choice.id);
        if (!gem) fail("找不到寶石 #" + choice.id);
        return {...gem,skillId:choice.skillId};
    });
}

export async function resolveShareConfig(config,{fetchCached,suitHasEye,repository,loadNatures,mintmarks}) {
    validateShareConfig(config);
    const marks = mintmarks?.byIds(config.mint).catch(() => null);
    const get = async (resource,id) => {
        if (id === null) return null;
        let record;
        if (resource === "pet" && repository) record = await repository.fetchSeerPetInfo(id);
        if (resource === "pet_skin" && repository) record = (await repository.getPetCatalogSnapshot())?.skins?.find(skin => skin.id === id);
        if (resource === "mintmark") record = (await marks)?.get(id);
        if (resource === "nature") {
            record = (await loadNatures()).find(item => item.id === id);
            if (!record) fail("個性資料缺失");
        }
        record ??= await fetchCached(`https://api.seerapi.com/v1/${resource}/${id}`);
        if (record?.id !== id || typeof record.name !== "string" || !record.name.trim()) fail(`${resource} #${id} 資料不存在或不完整。`);
        return record;
    };
    const petRequest = get("pet",config.pet);
    const suitRequest = get("suit",config.suit);
    const [pet,skin,nature,suit,eye,title,includedEye,advance,skills,gems,trait,...mint] = await Promise.all([
        petRequest,get("pet_skin",config.skin),get("nature",config.nature),suitRequest,
        get("equip",config.eye),get("title",config.title),
        suitRequest.then(suit => suit ? suitHasEye(suit) : false),
        petRequest.then(({advance}) => {
            if (advance?.id == null) return null;
            return hasAdvanceStats(advance) ? advance : fetchCached(`https://api.seerapi.com/v1/pet_advance/${advance.id}`);
        }),
        petRequest.then(pet => resolveSkills(repository, pet, config)),
        resolveGems(config.gems),
        resolveTrait(config.trait ?? null),
        ...config.mint.map(id => get("mintmark",id))
    ]);
    if (!pet.base_stats || keys.some(key => !Number.isFinite(pet.base_stats[key]))) fail("精靈種族值不完整。");
    if (skin && String(skin.pet?.id) !== petSkinOwnerId(pet.id)) fail("皮膚不屬於此精靈。");
    if (eye && Number(eye.part_type?.id) !== 1) fail("所選裝備不是目鏡。");
    if (includedEye && eye) fail("套裝已包含目鏡，無法另外裝備目鏡。");
    const selected = new Map(mint.map((record,i) => [`mint${i}`,record]));
    for (const [slot,record] of selected) if (record) {
        if (!record.max_attr_value || !canEquipMintmark(selected,slot,record)) fail("刻印資料或同系列數量無效。");
        if (record.pet?.length && !record.pet.some(item => Number(item.id ?? item) === pet.id)) fail("專屬刻印不適用於此精靈。");
    }
    if (pet.advance?.id != null) {
        if (advance?.id !== pet.advance.id || keys.some(key => !Number.isFinite(advance.base_stats?.[key]))) fail("神諭覺醒資料不完整。");
    } else if (config.awakened) fail("此精靈不支援神諭覺醒。");
    const sources = mint.filter(Boolean).map(record => ({stats:mintmarkFinalStats(record),modes:["PVE","PVP"]}));
    for (const [kind,record] of [["eye",eye],["title",title]]) if (record) {
        if ((kind === "eye" ? record.bonus?.attribute : record.attr_bonus)?.percent) fail("此目鏡或稱號的百分比加成尚未支援。");
        const added = trainingSource(record,kind,item => item.name); if (added) sources.push(added);
    }
    sources.push({stats:config.team,modes:["PVE","PVP"]});
    if (config.year) sources.push({stats:Object.fromEntries(keys.map(key => [key,10])),modes:["PVE","PVP"]});
    for (const source of sources) if (!source.stats || keys.some(key => !Number.isInteger(source.stats[key]) || source.stats[key] < 0 || source.stats[key] > 9999)) fail("加成能力值需為 0～9999 的整數。");
    const eligible = !suit?.bonus?.effective_pets?.length || suit.bonus.effective_pets.some(item => Number(item.id ?? item) === pet.id);
    const stats = calculateTraining({race:config.awakened ? advance.base_stats : pet.base_stats,ev:config.ev,iv:config.iv,nature:nature.attributes || {},sources,suit:suit?.bonus?.attribute && eligible ? {stats:suit.bonus.attribute,modes:trainingModes(suit,trainingDescription(suit,"suit"))} : null,hpTraining:config.hp});
    return {pet,skin,nature,suit,eye,title,mint,advance,includedEye,stats,skills,gems,trait};
}

export function createShareRestorer({resolve,apply,onStatus}) {
    let version = 0, pending = false, notify = onStatus, controller;
    return {
        get pending() { return pending; },
        cancel() {
            version++;
            controller?.abort();
            if (pending) notify("已停止還原分享配置。", "cancelled");
            pending = false;
        },
        async restore(input, status = onStatus, active = () => true) {
            const request = ++version;
            controller?.abort();
            const requestController = controller = new AbortController();
            notify = status;
            pending = true;
            status("正在還原分享配置…", "loading");
            let signal = requestController.signal;
            try {
                if (typeof input === "function") {
                    const shared = await waitForRestore(input(signal),signal);
                    if (request !== version) return "cancelled";
                    input = shared.config;
                    signal = AbortSignal.any([signal,shared.lifetime]);
                    signal.throwIfAborted();
                }
                const config = typeof input === "string" ? decodeShareConfig(input) : validateShareConfig(input);
                const records = await waitForRestore(resolve(config),signal);
                signal.throwIfAborted();
                if (request !== version || !active()) return "cancelled";
                await apply(config,records,() => request === version && active());
                if (request !== version) return "cancelled";
                status("已開啟分享副本，\n修改或另存不影響原配置。", "success");
                return "success";
            } catch(error) {
                if (request !== version || !active()) return "cancelled";
                if (signal.aborted || error.name === "AbortError") {
                    status("已停止還原分享配置。","cancelled");
                    return "cancelled";
                }
                requestController.abort();
                status(error.kind === "unavailable"
                    ? "無法開啟分享配置。\n連結有誤，或配置已設為私人或刪除。"
                    : `分享配置還原失敗：${error.message}`, "error");
                return "error";
            } finally {
                if (request === version) pending = false;
            }
        }
    };
}
