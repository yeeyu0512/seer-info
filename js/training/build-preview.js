import { createTermRenderer } from "../lookup/glossary.js";
import { createSkillEffectMode } from "../lookup/skill-effect-mode.js";
import { createMintmarkDetail } from "../seer-mintmarks.js";
import { trainingDescription } from "./model.js";
import { appendGemEffects, gemEffect, gemIcon } from "./gems.js";
import { appendSkillIcon, buildSkillCard, skillCategoryName } from "../lookup/skill-card.js";
import { element as el, button, actions, showActionDialog } from "../shared/action-dialog.js";
import { appearance, modeName } from "./build-summary.js";
import { gemTarget, skillRecords } from "./skill-loadout.js";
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

function gemBadge(gem, index, traditional, context = "skill") {
    const label = traditional(gem.name);
    const wrap = el("span","","build-gem");
    const tip = el("span","","build-gem-tip");
    tip.popover = "auto";
    tip.id = "build-gem-tip-" + context + "-" + index;
    tip.setAttribute("role","tooltip");
    tip.append(el("b",label + "　刻印 " + (index+1)),el("span",traditional(gemEffect(gem))));
    let dismissTap = false;
    const trigger = button("",event => {
        if (event.pointerType === "touch" && dismissTap) tip.hidePopover();
        else show();
    });
    // Native light dismissal may close the popover before the second tap fires click.
    trigger.onpointerdown = () => { dismissTap = tip.matches(":popover-open"); };
    trigger.append(gemIcon(gem.id));
    trigger.setAttribute("aria-label",label);
    trigger.setAttribute("aria-describedby",tip.id);
    wrap.append(trigger,tip);
    function show() {
        if (tip.matches(":popover-open")) return;
        tip.showPopover();
        const controller = new AbortController();
        tip.onbeforetoggle = event => { if (event.newState === "closed") controller.abort(); };
        document.addEventListener("scroll",() => tip.hidePopover(),{capture:true,signal:controller.signal});
        const rect = trigger.getBoundingClientRect();
        const left = rect.left + (rect.width-tip.offsetWidth)/2;
        tip.style.left = Math.max(8,Math.min(left,innerWidth-tip.offsetWidth-8)) + "px";
        tip.style.top = (rect.top > tip.offsetHeight+12 ? rect.top-tip.offsetHeight-5 : rect.bottom+5) + "px";
    }
    trigger.onpointerenter = event => { if (event.pointerType === "mouse") show(); };
    trigger.onfocus = () => { if (trigger.matches(":focus-visible")) show(); };
    trigger.onblur = () => tip.hidePopover();
    wrap.onpointerleave = event => {
        if (event.pointerType === "mouse") tip.hidePopover();
    };
    return wrap;
}

export function createBuildPreview(resources, options) {
    const { repository, images, fetchCached } = resources;
    let openMark;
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
            const label = el("strong",name(item));
            if (item) {
                const open = button("",() => {
                    openMark ??= createMintmarkDetail(options.convertToTraditionalChinese);
                    openMark({...item,name:name(item)}, {complete:true});
                },"build-mark-open");
                open.setAttribute("aria-haspopup","dialog");
                open.setAttribute("aria-label","查看刻印 " + (index+1) + " " + name(item) + " 詳情");
                open.append(icon,label);
                slot.append(open);
            } else slot.append(icon,label);
            slot.setAttribute("aria-label","刻印 " + (index+1));
            const gem = data.gems[index];
            if (gem) {
                const skill = data.skills.slots.find(row => row && gemTarget(row) === gem.skillId);
                const summary = el("div","","build-mark-gem");
                summary.append(gemBadge(gem,index,options.convertToTraditionalChinese,"mark"),
                    el("b",name(gem)),el("small",skill ? name(skill) : "未綁定"));
                slot.append(summary);
            } else if (item) slot.append(el("small","未鑲嵌寶石","build-mark-gem empty-gem"));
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
            ["體力培養", "+" + config.hp], ["年費加成", config.year ? "開啟" : "關閉"],
            ["通用特性", data.trait ? name(data.trait) + " " + data.trait.star + " 星" : "無"]]) {
            const field = el("div");
            field.append(el("small", label), el("strong", String(value)));
            fields.append(field);
        }
        overview.append(table, fields);

        function showSkill(skill, isFifth) {
            const {body} = showActionDialog("build-skill-dialog","技能資訊");
            body.classList.add("training-skill-dialog");
            const effectMode = createSkillEffectMode(el("strong","技能效果"));
            const ref = skill.stoneChoice ? {} : pet.skill?.find(item =>
                (item.skill ?? item).id === skill.id && Boolean(item.is_fifth) === isFifth);
            const card = buildSkillCard(ref ?? {is_fifth:isFifth},skill,{
                ...options,effectMode,renderTerms:createTermRenderer(pet.id,options.convertToTraditionalChinese)
            });
            if (skill.stoneChoice) card.querySelector(".seer-pet-skill-level")?.remove();
            card.querySelector(".seer-pet-skill-meta").append(el("span","#" + skill.id));
            for (const link of card.querySelectorAll("a")) {
                link.target = "_blank";
                link.rel = "noopener";
            }
            body.append(effectMode.header,card);
            if (!isFifth) appendGemEffects(body, data.gems, skill, options.convertToTraditionalChinese);
        }

        const grid = el("div","","build-skill-grid");
        skills.append(grid);
        function skillRow(label, skill, fallback, isFifth = false) {
            const row = el("div", "", "build-skill");
            if (skill) {
                const open = button("",() => showSkill(skill,isFifth),"build-skill-open");
                open.setAttribute("aria-haspopup","dialog");
                open.setAttribute("aria-label",label + " " + name(skill) + " #" + skill.id);
                const heading = el("span","","build-skill-name");
                appendSkillIcon(heading,skill);
                heading.append(el("strong",name(skill)));
                const stats = el("span","","build-skill-stats");
                stats.append(el("span",skillCategoryName(skill),"build-skill-category"),el("span","威力 " + (skill.power ?? "—")),el("span","PP " + (skill.max_pp ?? "—")));
                open.append(heading,stats);
                row.append(open);
                const index = data.gems.findIndex(gem => gem?.skillId === gemTarget(skill));
                if (!isFifth && index >= 0)
                    row.append(gemBadge(data.gems[index],index,options.convertToTraditionalChinese));
            } else row.append(el("span",fallback,"build-skill-empty"));
            (isFifth ? skills : grid).append(row);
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
                for (const id of fifth.keys()) skillRow("第五技能", records?.get(id), "#" + id,true);
            };
        } else skillRow("技能 5", selectedFifth, choice === null ? "不攜帶" : pet.skill ? "無第五技能" : "資料不足",true);

        const gear = el("div", "", "build-gear");
        equipment.append(el("h4", "裝備與稱號"), gear, el("h4", "刻印"), slots);
        stage.append(actions(loadBuild));
        content.replaceChildren(stage, results);
        images.set(art, {...appearance(pet.id, skin), kind:"body", onUnavailable: () => frame.replaceChildren("暫無立繪")});
        for (const [key, label] of [["suit", "套裝"], ["eye", "目鏡"], ["title", "稱號"]]) {
            const item = data[key];
            const included = key === "eye" && data.includedEye;
            const source = included ? data.suit : item;
            const entry = source ? button("",() => {
                const {body} = showActionDialog("build-gear-dialog",label + "效果");
                body.append(el("strong",name(source)));
                if (included) body.append(el("small","此目鏡由套裝提供，以下為套裝整體效果。"));
                const effect = trainingDescription(source,included ? "suit" : key);
                body.append(el("p",options.convertToTraditionalChinese(effect)));
            }) : el("div");
            if (source) entry.setAttribute("aria-haspopup","dialog");
            const icon = el("span");
            icon.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' + gearIcons[key] + '"/></svg>';
            icon.setAttribute("aria-hidden", "true");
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
