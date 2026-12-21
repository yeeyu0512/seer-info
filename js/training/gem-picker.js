import { gemTargets, STONE_TARGET } from "./skill-loadout.js";
import { loadGems } from "../data/training-snapshot.js";
import { button, element as el, actions } from "../shared/action-dialog.js";
import { openDialog, closeDialog, getDialogSession } from "../shared/dialog-motion.js";
import { gemIcon, gemEffect, gemLabel } from "./gems.js";

export function createGemPicker({root, selected, traditional, simplified, skills, changed}) {
    const dialog = el("dialog", "", "training-mint-dialog gem-picker");
    const heading = el("div", "", "training-dialog-heading");
    const title = el("h3");
    const close = () => closeDialog(dialog);
    const dismiss = button("×", close, "seer-pet-info-close");
    dismiss.setAttribute("aria-label","關閉");
    heading.append(title,dismiss);
    dialog.setAttribute("aria-label","刻印寶石");
    const filters = el("div", "", "training-choice-filters");
    const search = el("input");
    search.type = "search";
    search.placeholder = "寶石名稱或 ID";
    search.setAttribute("aria-label","搜尋寶石");
    const list = el("div", "", "gem-categories");
    const levels = el("div", "", "gem-levels");
    const detail = el("div", "", "gem-detail");
    detail.setAttribute("aria-live","polite");
    const bindings = el("div", "", "gem-bindings");
    const remove = button("移除寶石", () => apply(null), "dialog-danger");
    const save = button("套用", () => apply({...choice,skillId}), "dialog-primary");
    const next = button("下一步", () => step(true), "dialog-primary");
    const back = button("上一步", () => step(false), "secondary-button");
    const cancel = button("取消",close,"secondary-button");
    const footer = actions(remove,cancel,back,next,save);
    function step(second) {
        title.textContent = "刻印 " + (slot+1) + (second ? "　2/2 綁定技能" : "　1/2 選擇寶石");
        filters.hidden = list.hidden = levels.hidden = next.hidden = second;
        bindings.hidden = back.hidden = save.hidden = !second;
        remove.hidden = second || !gems[slot];
        if (second) bindings.querySelector('[aria-pressed="true"]').focus();
        else if (dialog.open) next.focus();
    }
    dialog.append(heading, filters, list, levels, detail, bindings, footer);
    root.append(dialog);

    let gems = [null,null,null], marks = [], rows, slot, choice, skillId, generation;
    const triggers = [...root.querySelectorAll("[data-gem-slot]")];
    const rendered = [];
    const binding = gem => gem.skillId ? skills.name(gem.skillId) : "未綁定";
    function sync(stoneChanged = false) {
        const ids = gemTargets(skills.capture());
        let removed = false;
        triggers.forEach((trigger,i) => {
            const mark = selected.get("mint" + i)?.id;
            if (gems[i] && (!mark || marks[i] !== mark)) {
                gems[i] = null;
                removed = true;
            }
            marks[i] = mark;
            let gem = gems[i];
            if (gem?.skillId && (!ids.includes(gem.skillId) || (stoneChanged && gem.skillId === STONE_TARGET))) gem = gems[i] = {...gem,skillId:null};
            if (trigger.disabled === !mark && rendered[i] === gem) return;
            rendered[i] = gem;
            trigger.disabled = !mark;
            trigger.replaceChildren(gem ? gemLabel(gem,traditional,binding(gem)) : "＋ 寶石");
            trigger.setAttribute("aria-label","刻印 " + (i+1) + " " + trigger.textContent);
        });
        if (removed) skills.render();
    }
    function apply(gem) {
        if (!getDialogSession(dialog)) return;
        gems[slot] = gem;
        sync();
        skills.render();
        changed();
        close();
    }
    function option(text, active, select) {
        const item = button(text, select, "secondary-button");
        item.setAttribute("aria-pressed",String(active));
        return item;
    }
    function renderDetail() {
        next.disabled = !choice;
        detail.replaceChildren();
        if (!choice) return;
        const info = el("div");
        info.append(el("strong",traditional(choice.name) + " #" + choice.id),
            el("div",traditional(gemEffect(choice))));
        detail.append(gemIcon(choice.id),info);
        for (const item of levels.children) item.setAttribute("aria-pressed",String(+item.value === choice.id));
        for (const item of list.children) {
            const active = +item.value === choice.category.id;
            item.setAttribute("aria-pressed",String(active));
            if (active) item.querySelector("img").replaceWith(gemIcon(choice.id));
        }
    }
    function selectCategory(row) {
        choice = row;
        levels.replaceChildren();
        for (const gem of rows.filter(g => g.category.id === row.category.id).sort((a,b) => a.level-b.level)) {
            const label = generation === 1 ? "Lv" + gem.level : "ⅠⅡⅢⅣⅤ"[gem.level-1];
            const item = option(label, gem.id === row.id, () => { choice = gem; renderDetail(); });
            item.value = gem.id;
            levels.append(item);
        }
        renderDetail();
    }
    function filter() {
        const key = simplified(search.value.trim()).toLowerCase();
        const groups = new Map();
        for (const gem of rows) {
            if (gem.generation !== generation || ![gem.name,gem.category.name,String(gem.id)]
                .some(value => simplified(value).toLowerCase().includes(key))) continue;
            const previous = groups.get(gem.category.id);
            if (!previous || gem.level < previous.level) groups.set(gem.category.id,gem);
        }
        list.replaceChildren();
        for (const row of groups.values()) {
            const item = option(traditional(row.category.name),false,() => selectCategory(row));
            item.value = row.category.id;
            item.prepend(gemIcon(row.id));
            list.append(item);
        }
        if (!groups.size) list.textContent = "此世代找不到符合的寶石";
        if (choice && !key && groups.has(choice.category.id)) selectCategory(choice);
        else if (groups.size === 1) selectCategory(groups.values().next().value);
        else {
            choice = null;
            levels.replaceChildren();
            renderDetail();
        }
        list.scrollTop = 0;
    }
    function switchGeneration(gen) {
        generation = gen;
        for (const item of filters.querySelectorAll("button")) item.setAttribute("aria-pressed",String(+item.value === gen));
        choice = gems[slot]?.generation === gen ? gems[slot] : null;
        filter();
        list.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest"});
    }
    for (const gen of [1,2]) {
        const item = option(gen === 1 ? "一代" : "二代",false,() => switchGeneration(gen));
        item.value = gen;
        filters.append(item);
    }
    filters.append(search);
    search.oninput = () => {
        const exact = rows.find(gem => String(gem.id) === search.value.trim());
        if (exact && generation !== exact.generation) switchGeneration(exact.generation);
        else filter();
    };
    async function open(i) {
        slot = i;
        step(false);
        search.value = "";
        list.textContent = "正在載入寶石…";
        filters.hidden = next.disabled = true;
        for (const node of [levels,detail,bindings]) node.replaceChildren();
        openDialog(dialog);
        const session = getDialogSession(dialog);
        try {
            const data = await loadGems();
            if (session !== getDialogSession(dialog)) return;
            rows = data.gems;
        } catch {
            if (session === getDialogSession(dialog)) list.textContent = "寶石載入失敗，請關閉後重試。";
            return;
        }
        filters.hidden = false;
        skillId = gems[i]?.skillId ?? null;
        const ids = gemTargets(skills.capture());
        if (!ids.length) bindings.append(el("span","尚未配置技能，可先保留寶石。","training-hint"));
        for (const id of [null,...ids]) {
            const owner = id ? gems.findIndex((gem,index) => index !== slot && gem?.skillId === id) : -1;
            const label = id ? skills.name(id) : "未綁定";
            const item = option("",skillId === id,event => {
                skillId = id;
                for (const item of bindings.querySelectorAll("button"))
                    item.setAttribute("aria-pressed",String(item === event.currentTarget));
            });
            const text = el("span",label);
            if (owner >= 0) text.append(el("small","刻印 " + (owner+1) + " 已綁定"));
            item.append(text);
            item.disabled = owner >= 0;
            bindings.append(item);
        }
        switchGeneration(gems[i]?.generation ?? 1);
    }
    triggers.forEach((trigger,i) => trigger.onclick = () => open(i));
    dialog.addEventListener("close",() => { if (!dialog.open) triggers[slot]?.focus({preventScroll:true}); });
    return {
        sync,
        current:() => gems.slice(),
        capture:() => gems.map(gem => gem && ({id:gem.id,skillId:gem.skillId})),
        export:() => gems.map(gem => gem && ({id:gem.id,name:traditional(gem.name),skillId:gem.skillId})),
        restore(records) {
            marks = triggers.map((_,i) => selected.get("mint" + i)?.id);
            gems = records?.slice() ?? [null,null,null];
            sync();
        }
    };
}
