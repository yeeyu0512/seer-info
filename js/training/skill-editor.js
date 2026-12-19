import { element as el, button } from "../shared/action-dialog.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { appendSkillIcon, buildSkillCard, skillCategoryName } from "../lookup/skill-card.js";
import { createSkillEffectMode } from "../lookup/skill-effect-mode.js";
import { createTermRenderer } from "../lookup/glossary.js";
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
    const layout = el("div", "", "training-skill-browser");
    const preview = el("div", "", "training-skill-preview");
    const detail = el("div", "", "training-skill-detail");
    const modes = el("div");
    const back = button("← 返回清單", () => {
        layout.classList.remove("show-detail");
        list.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
    }, "secondary-button");
    const apply = button("選用", null);
    apply.dataset.skillApply = "";
    const actions = el("div", "", "training-skill-actions");
    actions.append(back, apply);
    preview.append(modes, detail, actions);
    layout.append(list, preview);
    dialog.append(heading, layout);
    root.append(dialog);

    let pet, awakened, pool = skillPool(), slots = emptySlots();
    let records, pending = false, fifthChoice = "auto";
    const name = id => records?.has(id) ? traditional(records.get(id).name) : "#" + id;

    function edit(next, index) {
        slots = next;
        render();
        changed();
        panel.querySelector(index === "fifth" ? "[data-fifth-slot]" : '[data-skill-slot="' + index + '"]').focus();
    }

    function displayedFifth() {
        if (fifthChoice !== "auto") return fifthChoice;
        return pool.fifth.size === 1 ? pool.fifth.keys().next().value : undefined;
    }

    function choose(index) {
        const fifth = index === "fifth";
        const candidates = fifth ? pool.fifth : pool.normal;
        const selected = fifth ? displayedFifth() : slots[index];
        title.textContent = fifth ? "選擇第五技能" : "選擇技能 " + (index + 1);
        const renderTerms = createTermRenderer(pet.id, traditional);
        list.replaceChildren();
        layout.classList.remove("show-detail");
        let active, pve = false;
        function show(row, id) {
            if (active && modes.querySelector(".seer-skill-mode"))
                pve = !!modes.querySelector('button:last-child[aria-pressed="true"]');
            active?.setAttribute("aria-pressed", "false");
            active = row;
            row.setAttribute("aria-pressed", "true");
            if (id === null) {
                modes.replaceChildren(el("strong", "不攜帶"));
                detail.replaceChildren(el("p", "保留一般技能，空出第五技能欄位。", "training-hint"));
            } else {
                const effectMode = createSkillEffectMode(el("strong", "技能效果"));
                modes.replaceChildren(effectMode.header);
                detail.replaceChildren(createCard(candidates.get(id), records.get(id), renderTerms, effectMode));
                if (pve) modes.querySelector("button:last-child").click();
            }
            detail.scrollTop = 0;
            const used = fifth ? -1 : slots.indexOf(id);
            const current = fifth ? fifthChoice === id : selected === id;
            apply.disabled = current || used !== -1;
            apply.textContent = current ? "目前選用" : used !== -1 ? "已裝備於欄位 " + (used + 1) : "選用";
            apply.onclick = () => {
                closeDialog(dialog);
                if (fifth) fifthChoice = id;
                edit(fifth ? slots : slots.with(index, id), index);
            };
        }
        let initial, available;
        const ids = fifth ? [...candidates.keys(), null] : [...candidates.keys()].reverse();
        const rows = new Map();
        for (const id of ids) {
            const row = button("", () => {
                show(row, id);
                layout.classList.add("show-detail");
                if (back.offsetWidth) back.focus({preventScroll:true});
            });
            row.dataset.skillId = id ?? "none";
            row.setAttribute("aria-pressed", "false");
            const used = fifth ? -1 : slots.indexOf(id);
            if (id === null) row.append(el("strong", "不攜帶"));
            else {
                const info = appendSummary(row, id);
                if (fifth) info.append(el("small", "#" + id));
                else if (used !== -1) info.append(el("small", "欄位 " + (used + 1)));
            }
            if (id === selected) initial = row;
            if (used === -1) available ??= row;
            rows.set(row, id);
            list.append(row);
        }
        initial ??= available ?? list.firstElementChild;
        show(initial, rows.get(initial));
        openDialog(dialog);
        list.scrollTop = 0;
        initial.scrollIntoView({block:"nearest"});
    }

    function appendSummary(row, id) {
        const record = records.get(id);
        appendSkillIcon(row, record);
        const info = el("span", "", "training-skill-info");
        const summary = el("span", "", "training-skill-summary");
        summary.append(el("span", skillCategoryName(record)), el("span", "PP " + (record.max_pp ?? "—")),
            el("span", "威力 " + (record.power ?? "—")));
        info.append(el("strong", name(id)), summary);
        row.append(info);
        return info;
    }

    function createCard(ref, record, renderTerms, effectMode) {
        const card = buildSkillCard(ref, record, { convertToTraditionalChinese: traditional, renderTerms, effectMode });
        card.querySelector(".seer-pet-skill-meta").append(el("span", "#" + record.id));
        for (const link of card.querySelectorAll("a")) {
            link.target = "_blank";
            link.rel = "noopener";
        }
        return card;
    }

    function render() {
        panel.replaceChildren();
        if (!pet) return panel.append(el("p", "請先選擇精靈。", "training-hint"));
        slots.forEach((id, i) => {
            const row = el("div", "", "training-skill-row");
            const pick = button("", () => choose(i), "secondary-button");
            pick.dataset.skillSlot = i;
            pick.disabled = !records || !pool.normal.size;
            pick.append(el("small", String(i + 1)));
            if (records?.has(id)) appendSkillIcon(pick, records.get(id));
            pick.append(el("strong", id ? name(id) : "選擇技能"));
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
        panel.append(el("h4", "第五技能"));
        if (!pool.fifth.size) return panel.append(el("p", "無第五技能", "training-hint"));
        const row = el("div", "", "training-skill-row training-fifth-row");
        const pick = button("", () => choose("fifth"), "secondary-button");
        pick.dataset.fifthSlot = "";
        pick.setAttribute("aria-haspopup", "dialog");
        const id = displayedFifth();
        pick.append(el("small", "5"));
        if (id) appendSkillIcon(pick, records.get(id));
        pick.append(el("strong", id ? name(id) : id === null ? "不攜帶" : "選擇第五技能"));
        if (id && pool.fifth.size > 1) pick.append(el("small", "#" + id));
        row.append(pick);
        panel.append(row);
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
        if (restored) fifthChoice = restored.v === 3 ? restored.fifthSkill : "auto";
        else if (changedPet || (Number.isInteger(fifthChoice) && !pool.fifth.has(fifthChoice))) fifthChoice = "auto";
        if (restored) slots = restored.skills?.slice() ?? emptySlots();
        else slots = changedPet ? emptySlots() : slots.map(id => pool.normal.has(id) ? id : null);
        records = null;
        pending = false;
        render();
        if (!panel.hidden) load();
    }

    return { sync, load, capture: () => ({skills:[...slots], fifthSkill:fifthChoice}),
        restore: (pet, config) => sync(pet, config.awakened, config) };
}
