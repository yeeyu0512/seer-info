import { element as el, button, showActionDialog, confirmActions } from "../shared/action-dialog.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { skillIconUrl, appendSkillIcon, buildSkillCard, skillCategoryName } from "../lookup/skill-card.js";
import { createSkillEffectMode } from "../lookup/skill-effect-mode.js";
import { createTermRenderer } from "../lookup/glossary.js";
import { browseStones } from "./stone-picker.js";
import { appendGemEffects } from "./gems.js";
import { sameStone, STONE_TARGET, emptySlots, skillPool, skillRecords } from "./skill-loadout.js";

export function createSkillEditor(root, repository, traditional, changed, getGems = () => []) {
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
    const sidebar = el("div", "", "training-skill-sidebar");
    const tabs = el("div", "", "training-mode-tabs");
    const filters = el("div", "", "stone-filters");
    sidebar.append(tabs, filters, list);
    layout.append(sidebar, preview);
    dialog.append(heading, layout);
    root.append(dialog);

    let pet, awakened, pool = skillPool(), slots = emptySlots();
    let restoredNames = new Map();
    let records, pending = false, fifthChoice = "auto";
    const name = id => records?.has(id) ? traditional(records.get(id).name) : restoredNames.get(id) ?? "#" + id;

    function edit(next, index) {
        const previous = slots.find(row => row?.stoneChoice)?.stoneChoice;
        slots = next;
        changed(!!previous && !slots.some(row => sameStone(previous, row?.stoneChoice)));
        render();
        panel.querySelector(index === "fifth" ? "[data-fifth-slot]" : '[data-skill-slot="' + index + '"]').focus();
    }

    function displayedFifth() {
        if (fifthChoice !== "auto") return fifthChoice;
        return pool.fifth.size === 1 ? pool.fifth.keys().next().value : undefined;
    }

    let browser;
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
        const normalTab = button("一般技能", () => switchTab(false));
        const stoneTab = button("技能石", () => switchTab(true));
        tabs.replaceChildren(...(fifth ? [] : [normalTab, stoneTab]));
        function equipStone(record) {
            const other = slots.findIndex(value => value?.stoneChoice);
            const commit = () => {
                closeDialog(dialog);
                const next = slots.with(index, record);
                if (other >= 0 && other !== index) next[other] = null;
                edit(next, index);
            };
            if (other < 0 || other === index) return commit();
            const {body,close} = showActionDialog("replace-skill-stone", "替換技能石？");
            const target = selected ? "，並替換「" + name(selected) + "」" : "";
            body.append(el("p", "只能攜帶一顆技能石。將卸下欄位 " + (other + 1) + " 的「" +
                traditional(slots[other].name) + "」，在欄位 " + (index + 1) + " 裝備「" +
                traditional(record.name) + "」" + target + "。"),
                confirmActions(button("取消", close), button("確認替換", () => {
                    close();
                    if (dialog.open && browser === stoneTab) commit();
                })));
        }
        let request = 0;
        function switchTab(stone) {
            const version = ++request;
            browser = stone ? stoneTab : normalTab;
            for (const tab of tabs.children) {
                tab.classList.toggle("is-active", browser === tab);
                tab.setAttribute("aria-pressed", String(browser === tab));
            }
            list.replaceChildren();
            filters.replaceChildren();
            modes.replaceChildren();
            detail.replaceChildren();
            layout.classList.remove("show-detail");
            if (stone) return browseStones({filters,list,modes,detail,apply,selected,traditional,
                current:() => version === request && browser === stoneTab && dialog.open,
                summary:appendSummary, card:record => createCard({}, record, renderTerms),
                enter:enterDetail, equip:equipStone});
            normalRows();
        }
        function enterDetail() {
            layout.classList.add("show-detail");
            if (back.offsetWidth) back.focus({preventScroll:true});
        }
        openDialog(dialog);
        switchTab(!!selected?.stoneChoice || (!fifth && !candidates.size));
        function normalRows() {
            if (!fifth && !candidates.size) {
                apply.disabled = true;
                apply.textContent = "選用";
                return list.append(el("p","無一般技能。","training-hint"));
            }
            let initial, available;
            const ids = fifth ? [...candidates.keys(), null] : [...candidates.keys()].reverse();
            const rows = new Map();
            for (const id of ids) {
                const row = button("", () => {
                    show(row, id);
                    enterDetail();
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
            list.scrollTop = 0;
            initial.scrollIntoView({block:"nearest"});
        }
    }

    function appendSummary(row, id, record = records.get(id)) {
        appendSkillIcon(row, record);
        const info = el("span", "", "training-skill-info");
        const summary = el("span", "", "training-skill-summary");
        summary.append(el("span", skillCategoryName(record)), el("span", "PP " + (record.max_pp ?? "—")),
            el("span", "威力 " + (record.power ?? "—")));
        info.append(el("strong", traditional(record.name)), summary);
        row.append(info);
        return info;
    }

    function createCard(ref, record, renderTerms, effectMode) {
        const card = buildSkillCard(ref, record, { convertToTraditionalChinese: traditional, renderTerms, effectMode });
        if (record.stoneChoice) {
            card.querySelector(".seer-pet-skill-level")?.remove();
            if (slots.some(row => sameStone(record.stoneChoice, row?.stoneChoice)))
                appendGemEffects(card, getGems(), record, traditional);
        }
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
            pick.disabled = !records;
            pick.append(el("small", String(i + 1)));
            const record = id?.stoneChoice ? id : records?.get(id);
            if (record) appendSkillIcon(pick, record);
            pick.append(el("strong", id?.stoneChoice ? traditional(id.name) : id ? name(id) : "選擇技能"));
            if (id?.stoneChoice) {
                pick.classList.add("stone-equipped");
                pick.append(el("small", id.stoneChoice.attackType === "special" ? "特攻" : "物攻"));
            }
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
            appendGemEffects(row,getGems(),id,traditional);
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

    function sync(next, advanced, restored, resolved) {
        if (pet === next && awakened === advanced && !restored) return;
        browser = null;
        if (dialog.open) closeDialog(dialog);
        const changedPet = pet?.id !== next?.id;
        pet = next;
        awakened = advanced;
        pool = skillPool(pet, awakened);
        if (restored) fifthChoice = restored.v >= 3 ? restored.fifthSkill : "auto";
        else if (changedPet || (Number.isInteger(fifthChoice) && !pool.fifth.has(fifthChoice))) fifthChoice = "auto";
        if (restored) {
            slots = restored.skills?.slice() ?? emptySlots();
            const slot = restored.skillStone?.slot;
            if (slot != null) slots[slot] = resolved.slots[slot];
        }
        else slots = changedPet ? emptySlots() : slots.map(id => id?.stoneChoice || pool.normal.has(id) ? id : null);
        if (changedPet || restored) {
            restoredNames = new Map((resolved?.slots ?? []).filter(row => row?.name && !row.stoneChoice)
                .map(row => [row.id, traditional(row.name)]));
        }
        else if (records) {
            for (const id of slots.filter(Number.isInteger)) restoredNames.set(id,name(id));
        }
        records = null;
        pending = false;
        render();
        if (!panel.hidden) load();
    }

    function capture() {
        const slot = slots.findIndex(value => value?.stoneChoice);
        const skillStone = slot < 0 ? null : {slot, ...slots[slot].stoneChoice};
        return {skills:slots.map(value => value?.stoneChoice ? null : value), fifthSkill:fifthChoice, skillStone};
    }
    async function exportLoadout() {
        const selected = slots.slice();
        const fifth = displayedFifth();
        const fallback = fifth === null ? "不攜帶" : pool.fifth.size ? "未指定" : "無第五技能";
        const refs = selected.filter(Number.isInteger).map(id => pool.normal.get(id));
        if (fifth) refs.push(pool.fifth.get(fifth));
        const rows = records ?? await skillRecords(repository, refs);
        function describe(value) {
            if (!value) return null;
            const stone = value.stoneChoice;
            const row = stone ? value : rows.get(value);
            return {
                id: stone ? null : row.id, stoneChoice: stone, name: traditional(row.name), icon: skillIconUrl(row),
                category: skillCategoryName(row),
                power: row.power ?? "—", pp: row.max_pp ?? "—"
            };
        }
        return { fifth: describe(fifth) ?? {name: fallback}, slots: selected.map(describe) };
    }
    return { sync, load, render, capture, exportLoadout,
        name: id => id === STONE_TARGET ? traditional(slots.find(row => row?.stoneChoice).name) : name(id),
        current:() => ({slots:slots.map(id => Number.isInteger(id) ? {id,name:name(id)} : id)}),
        restore: (pet, config, resolved) => sync(pet, config.awakened, config, resolved) };
}
