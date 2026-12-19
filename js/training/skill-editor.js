import { element as el, button } from "../shared/action-dialog.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { skillLearningLabel } from "../shared/skill-learning.js";
import { emptySlots, skillPool, skillRecords } from "./skill-loadout.js";

export function createSkillEditor(root, repository, traditional, changed) {
    const panel = root.querySelector("#training-skills");
    const dialog = el("dialog", "", "training-mint-dialog training-skill-dialog");
    const heading = el("div", "", "training-dialog-heading");
    const title = el("h3"), list = el("div", "", "training-skill-list");
    const close = button("×", () => closeDialog(dialog), "seer-pet-info-close");
    close.setAttribute("aria-label", "關閉技能選擇");
    title.id = "training-skill-title";
    dialog.setAttribute("aria-labelledby", title.id);
    heading.append(title, close);
    dialog.append(heading, list);
    root.append(dialog);

    let pet, awakened, pool = skillPool(), slots = emptySlots();
    let records, pending = false;
    const name = id => records?.has(id) ? traditional(records.get(id).name) : "#" + id;

    function edit(next, index) {
        slots = next;
        render();
        changed();
        panel.querySelectorAll("[data-skill-slot]")[index].focus();
    }

    function choose(index) {
        title.textContent = "選擇技能 " + (index + 1);
        list.replaceChildren();
        for (const [id, ref] of [...pool.normal].reverse()) {
            const record = records.get(id);
            const used = slots.indexOf(id);
            const option = button("", () => {
                closeDialog(dialog);
                edit(slots.with(index, id), index);
            }, "secondary-button");
            option.dataset.skillId = id;
            option.disabled = used !== -1;
            const label = used === index ? "目前選用" : used !== -1 ? "已裝備於欄位 " + (used + 1)
                : skillLearningLabel({advanced:ref.is_advanced, special:ref.is_special,
                    item:ref.skill_activation_item?.id, level:ref.learning_level});
            option.append(el("strong", name(id)), el("small", label), ...details(record));
            list.append(option);
        }
        openDialog(dialog);
        list.scrollTop = 0;
    }

    function details(record) {
        const category = ["", "物理攻擊", "特殊攻擊", "", "屬性技能"][record.category?.id] || "";
        const stats = ["#" + record.id, category, "威力 " + (record.power ?? "—"), "PP " + (record.max_pp ?? "—"),
            record.must_hit ? "必中" : "命中 " + (record.accuracy ?? "—"), "先制 " + (record.priority ?? 0)];
        const effects = (record.skill_effect ?? []).map(effect => effect.info || effect.analyze_info);
        const text = [...new Set([record.info, ...effects].filter(Boolean))].join("\n");
        return [el("small", stats.map(stat => stat.replaceAll(" ", "\u00a0")).join("　")), ...(text ? [el("span", traditional(text))] : [])];
    }

    function render() {
        panel.replaceChildren();
        if (!pet) return panel.append(el("p", "請先選擇精靈。", "training-hint"));
        slots.forEach((id, i) => {
            const row = el("div", "", "training-skill-row");
            const pick = button("", () => choose(i), "secondary-button");
            pick.dataset.skillSlot = i;
            pick.disabled = !records || !pool.normal.size;
            pick.append(el("small", String(i + 1)), el("strong", id ? name(id) : "選擇技能"));
            row.append(pick);
            for (const offset of [-1, 1]) {
                const target = i + offset;
                const move = button(offset < 0 ? "↑" : "↓", () =>
                    edit(slots.with(i, slots[target]).with(target, id), target), "secondary-button");
                move.disabled = !id || target < 0 || target > 3;
                move.setAttribute("aria-label", (offset < 0 ? "上移" : "下移") + "技能 " + (i + 1));
                row.append(move);
            }
            const remove = button("卸下", () => edit(slots.with(i, null), i), "secondary-button");
            remove.disabled = !id;
            remove.setAttribute("aria-label", "卸下技能 " + (i + 1));
            row.append(remove);
            panel.append(row);
        });
        if (!records) {
            panel.append(el("p", pending ? "載入技能中…" : "技能資料不完整，已保留配招。", "training-hint"));
            if (!pending) panel.append(button("重試", load, "secondary-button"));
            return;
        }
        panel.append(el("h4", "第五技能" + (pool.fifth.size > 1 ? "（擇一使用）" : "")));
        if (!pool.fifth.size) panel.append(el("p", "無第五技能", "training-hint"));
        for (const [id, ref] of pool.fifth) {
            const item = el("details");
            const label = skillLearningLabel({fifth:true, advanced:ref.is_advanced,
                special:ref.is_special, item:ref.skill_activation_item?.id});
            item.append(el("summary", name(id) + " #" + id + (label ? "（" + label + "）" : "")), ...details(records.get(id)));
            panel.append(item);
        }
    }

    async function load() {
        if (!pet || records || pending) return;
        const current = pool;
        pending = true;
        render();
        try {
            if (!Array.isArray(pet.skill)) throw Error("缺少技能清單");
            const result = await skillRecords(repository, [...pool.normal.values(), ...pool.fifth.values()]);
            if (pool === current) records = result;
        } catch {
            // Keep the IDs intact. A retry can reuse successful repository reads.
        } finally {
            if (pool === current) {
                pending = false;
                render();
            }
        }
    }

    function sync(next, advanced, restored) {
        if (pet === next && awakened === advanced && !restored) return;
        if (dialog.open) closeDialog(dialog);
        const changedPet = pet?.id !== next?.id;
        pet = next;
        awakened = advanced;
        pool = skillPool(pet, awakened);
        slots = restored ?? (changedPet ? emptySlots() : slots.map(id => pool.normal.has(id) ? id : null));
        records = null;
        pending = false;
        render();
        if (!panel.hidden) load();
    }

    return { sync, load, capture: () => [...slots],
        restore: (pet, config) => sync(pet, config.awakened, config.skills?.slice() ?? emptySlots()) };
}
