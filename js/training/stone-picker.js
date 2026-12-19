import { element as el, button } from "../shared/action-dialog.js";
import { loadStones } from "../data/training-snapshot.js";
import { stoneRecord, stoneType } from "./skill-loadout.js";

function field(parent, label, options, value, change) {
    const select = el("select");
    select.setAttribute("aria-label", label);
    for (const [key,text] of options) select.add(new Option(text, key));
    select.value = value;
    select.onchange = () => change(select.value);
    parent.append(select);
    return select;
}

export async function browseStones(context) {
    const {filters,list,modes,detail,apply,selected,traditional,current,summary,card,enter,equip} = context;
    apply.disabled = true;
    apply.textContent = "選用";
    apply.onclick = null;
    list.replaceChildren(el("p","載入技能石中…","training-hint"));
    let stones;
    try {
        ({stones} = await loadStones());
    } catch {
        if (current()) list.replaceChildren(el("p","無法載入技能石。","training-hint"),
            button("重試", () => browseStones(context), "secondary-button"));
        return;
    }
    if (!current()) return;
    const original = selected?.stoneChoice;
    const types = new Map(stones.map(row => [row.type.id,traditional(stoneType(row)) + "系"]));
    const type = field(filters,"屬性",[["","全部屬性"], ...types],selected?.type?.id ?? "",refresh);
    const rank = field(filters,"等級",["S","A","B","C","D"].map((text,i) => [5-i,text + " 級"]),selected?.rank ?? 5,refresh);
    let active;
    function refresh() {
        active = null;
        list.replaceChildren();
        modes.replaceChildren();
        detail.replaceChildren();
        apply.disabled = true;
        apply.textContent = "選用";
        apply.onclick = null;
        let initial;
        for (const stone of stones) {
            if (stone.rank !== Number(rank.value) || (type.value && stone.type.id !== Number(type.value))) continue;
            const choice = original?.id === stone.id ? {...original} : {attackType:"physical",effectId:null};
            const record = stoneRecord(stone,choice);
            const row = button("", () => { show(row,stone,choice); enter(); });
            row.dataset.skillId = "stone-" + stone.id;
            row.setAttribute("aria-pressed","false");
            summary(row, null, record);
            list.append(row);
            if (!initial || stone.id === original?.id) initial = {row,stone,choice};
        }
        if (!initial) return list.append(el("p","沒有符合條件的技能石。","training-hint"));
        show(initial.row,initial.stone,initial.choice);
        list.scrollTop = 0;
        initial.row.scrollIntoView({block:"nearest"});
    }

    function show(row,record,selection) {
        if (active === row) return;
        active?.setAttribute("aria-pressed","false");
        active = row;
        row.setAttribute("aria-pressed","true");
        modes.replaceChildren(el("strong","技能效果"));
        const controls = el("div","","stone-controls");
        const display = el("div");
        detail.replaceChildren(display,controls);
        detail.scrollTop = 0;
        const {attackType,effectId} = selection;
        controls.append(el("strong","攻擊類型"));
        const attack = field(controls,"攻擊類型",[["physical","物理攻擊"],["special","特殊攻擊"]],attackType,update);
        controls.append(el("strong","額外效果"));
        const effect = field(controls,"額外效果",[["","無額外效果"],
            ...record.effects.map(option => [option.id,traditional(option.info)])],effectId ?? "",update);
        function update() {
            const choice = {attackType:attack.value,effectId:Number(effect.value) || null};
            Object.assign(selection,choice);
            const next = stoneRecord(record,choice);
            display.replaceChildren(card(next));
            row.replaceChildren();
            summary(row, null, next);
            apply.disabled = original?.id === record.id && original.attackType === choice.attackType
                && original.effectId === choice.effectId;
            apply.textContent = apply.disabled ? "目前選用" : "選用";
            apply.onclick = () => equip(next);
        }
        update();
    }
    refresh();
}
