import { appendSkillIcon, skillCategoryName } from "../lookup/skill-card.js";
import { element as el, button, actions } from "../shared/action-dialog.js";
import { appearance, modeName } from "./build-summary.js";
import { skillRecords } from "./skill-loadout.js";
import { waitForRestore } from "./share-config.js";
import { observeMintmarkImage } from "../seer-mintmark-images.js";
import { createSuitImageService } from "../seer-suit-images.js";
import { TRAINING_STATS } from "../seer-training-core.js";

// Slot symbols remain visible when a thumbnail is unavailable.
const gearIcons = {
    suit: "M8 3 2 6l2 6 2-1v10h12V11l2 1 2-6-6-3a4 4 0 0 1-8 0Z",
    eye: "M2 14 5 6l2-1m15 9-3-8-2-1M10 15q2-3 4 0M2 15a4 4 0 1 0 8 0 4 4 0 1 0-8 0m12 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0",
    title: "M6 8a6 6 0 1 0 12 0A6 6 0 1 0 6 8m2 5-2 9 6-3 6 3-2-9"
};

export function createBuildPreview(resources, options) {
    const { repository, images, fetchCached } = resources;
    const suits = createSuitImageService(fetchCached);
    const name = item => item ? options.convertToTraditionalChinese(item.name) : "未裝備";
    return function renderPreview(content, config, data, loadBuild) {
        const { pet, skin, mint, stats } = data;
        const stage = el("section", "", "training-card");
        const identity = el("div", "", "training-section-heading");
        identity.append(el("h3", name(pet)), el("small", "#" + pet.id));
        const frame = el("div", "", "training-art"), art = el("img");
        art.alt = name(skin || pet);
        frame.append(art);
        const slots = el("div", "", "training-mintmarks");
        stage.classList.add("build-identity");
        stage.append(identity, el("p", skin ? name(skin) : "原始外觀"), frame);
        mint.forEach((item, index) => {
            const slot = el("div", "", "training-mint-slot");
            const icon = el("span", item ? "" : "—", "training-mint-icon");
            slot.append(icon, el("strong", name(item)), el("small", "刻印 " + (index + 1)));
            slots.append(slot);
            if (item) observeMintmarkImage(icon, item.id);
        });

        const results = el("section", "", "training-card build-results");
        const overview = el("div"), skills = el("div"), equipment = el("div");
        const tabs = el("div", "", "build-tabs");
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", "配置詳情");
        const panels = [overview, skills, equipment];
        let loadFifth;
        function activate(index) {
            if (index === 1) loadFifth?.();
            panels.forEach((panel, i) => {
                panel.hidden = i !== index;
                tabs.children[i].tabIndex = i === index ? 0 : -1;
                tabs.children[i].setAttribute("aria-selected", String(i === index));
            });
        }
        ["培養總覽", "技能配置", "裝備刻印"].forEach((label, i) => {
            const tab = button(label, () => activate(i));
            const panel = panels[i];
            tab.id = "build-tab-" + i;
            panel.id = "build-panel-" + i;
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-controls", panel.id);
            panel.setAttribute("role", "tabpanel");
            panel.setAttribute("aria-labelledby", tab.id);
            panel.tabIndex = 0;
            tab.onkeydown = event => {
                const last = panels.length - 1;
                const next = {ArrowLeft:i ? i-1 : last, ArrowRight:i === last ? 0 : i+1, Home:0, End:last}[event.key];
                if (next === undefined) return;
                event.preventDefault();
                activate(next);
                tabs.children[next].focus();
            };
            tabs.append(tab);
        });
        results.append(tabs, ...panels);
        activate(0);

        const table = el("table", "", "build-stats");
        const head = table.createTHead().insertRow();
        for (const text of ["能力", "能力值", "學習力", "戰隊加成"]) head.append(el("th", text));
        head.cells[1].prepend(el("span", modeName(config.mode), "build-mode"));
        const body = table.createTBody();
        for (const [key, label] of TRAINING_STATS) {
            const row = body.insertRow();
            row.append(el("th", label));
            row.insertCell().append(el("output", String(stats[config.mode][key])));
            row.insertCell().textContent = config.ev[key];
            row.insertCell().textContent = "+" + config.team[key];
        }
        const fields = el("div", "", "build-fields");
        for (const [label, value] of [["個性", name(data.nature)], ["天賦", config.iv], ["覺醒", config.awakened ? "已覺醒" : "未覺醒"],
            ["體力培養", "+" + config.hp], ["年費加成", config.year ? "開啟" : "關閉"]]) {
            const field = el("div");
            field.append(el("small", label), el("strong", String(value)));
            fields.append(field);
        }
        overview.append(table, fields);

        function skillRow(label, skill, fallback) {
            const row = el("div", "", "build-skill");
            row.append(el("small", label));
            if (skill) {
                appendSkillIcon(row, skill);
                const info = el("div");
                info.append(el("strong", name(skill) + " #" + skill.id),
                    el("small", [skillCategoryName(skill), "PP " + (skill.max_pp ?? "—"), "威力 " + (skill.power ?? "—")].join("　")));
                if (skill.stoneChoice) info.append(el("small", options.convertToTraditionalChinese(skill.info)));
                row.append(info);
            } else row.append(el("span", fallback));
            skills.append(row);
        }
        data.skills.slots.forEach((skill, i) => skillRow("技能 " + (i + 1), skill, "未選擇"));
        const { choice, selectedFifth, fifth } = data.skills;
        skills.append(el("h4", choice === "auto" && fifth.size > 1 ? "第五技能（未指定）" : "第五技能"));
        if (choice === "auto" && fifth.size) {
            loadFifth = async () => {
                loadFifth = null;
                const loading = el("p", "載入第五技能中…", "training-hint");
                skills.append(loading);
                const records = await waitForRestore(skillRecords(repository, [...fifth.values()])).catch(() => null);
                if (!loading.isConnected) return;
                loading.remove();
                for (const id of fifth.keys()) skillRow("自動", records?.get(id), "#" + id);
            };
        } else skillRow("技能 5", selectedFifth, choice === null ? "不攜帶" : pet.skill ? "無第五技能" : "資料不足");

        const gear = el("div", "", "build-gear");
        equipment.append(el("h4", "裝備與稱號"), gear, el("h4", "刻印"), slots);
        stage.append(actions(loadBuild));
        content.replaceChildren(stage, results);
        images.set(art, {...appearance(pet.id, skin), kind:"body", onUnavailable: () => frame.replaceChildren("暫無立繪")});
        for (const [key, label] of [["suit", "套裝"], ["eye", "目鏡"], ["title", "稱號"]]) {
            const item = data[key];
            const entry = el("div"), icon = el("span");
            icon.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' + gearIcons[key] + '"/></svg>';
            icon.setAttribute("aria-hidden", "true");
            const included = key === "eye" && data.includedEye;
            entry.append(icon, el("small", label), el("strong", included ? "套裝內含" : name(item)));
            gear.append(entry);
            if (!item || key === "title") continue;
            // Separate cache keys for standalone eye pieces and complete suits.
            const record = key === "eye" ? { id: -item.id, equips: [item] } : item;
            suits.image(record, () => icon.isConnected).then(src => {
                if (src && icon.isConnected) icon.replaceChildren(Object.assign(new Image(), { src, alt: "" }));
            }).catch(() => {}); // Keep the slot label when a preview is unavailable.
        }
    };
}
