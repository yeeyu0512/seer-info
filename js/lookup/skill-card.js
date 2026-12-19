import { pageFile } from "../app/pages.js";
import { skillLearningLabel } from "../shared/skill-learning.js";
import { typeIconUrl, ASSETS } from "../shared/assets.js";

const skillCategoryNames = { 1: "物理攻擊", 2: "特殊攻擊", 4: "屬性技能" };

export const skillCategoryName = record => skillCategoryNames[record?.category?.id] || "分類未知";

export function skillIconUrl(record) {
    const typeId = Number(record && record.type && record.type.id);
    const categoryId = Number(record?.category?.id);
    if (!Number.isSafeInteger(typeId) || typeId <= 0) return "";
    return categoryId === 4 ? ASSETS.attributeSkill : typeIconUrl(typeId);
}

export function appendSkillIcon(heading, record) {
    const url = skillIconUrl(record);
    if (url) {
        const typeIcon = document.createElement("img");
        typeIcon.className = "seer-pet-skill-type-icon";
        typeIcon.src = url;
        typeIcon.alt = "";
        typeIcon.setAttribute("aria-hidden", "true");
        typeIcon.loading = "lazy";
        typeIcon.addEventListener("error", () => typeIcon.remove(), { once: true });
        heading.append(typeIcon);
    }
}

export function buildSkillCard(reference, record, { convertToTraditionalChinese, renderTerms, effectMode, itemSlots }) {
    const item = document.createElement("article");
    item.className = "seer-pet-skill";
    const heading = document.createElement("div");
    heading.className = "seer-pet-skill-heading";
    const nameGroup = document.createElement("div");
    nameGroup.className = "seer-pet-skill-name";
    appendSkillIcon(heading, record);
    const name = document.createElement("strong");
    name.textContent = convertToTraditionalChinese(record && record.name || "技能資料未提供");
    nameGroup.append(name);
    heading.append(nameGroup);
    if (reference.is_fifth) {
        const fifth = document.createElement("span");
        fifth.className = "seer-pet-skill-badge";
        fifth.textContent = "第五技能";
        heading.append(fifth);
    }
    const activationItemId = reference.skill_activation_item?.id;
    const learningLevelText = skillLearningLabel({
        advanced: reference.is_advanced, special: reference.is_special, fifth: reference.is_fifth,
        item: activationItemId, level: reference.learning_level
    });
    const categoryLabel = document.createElement("span");
    categoryLabel.className = "seer-pet-skill-category";
    categoryLabel.textContent = skillCategoryName(record);
    const meta = document.createElement("div");
    meta.className = "seer-pet-skill-meta";
    meta.append(categoryLabel);
    if (learningLevelText) {
        const level = document.createElement("span");
        level.className = "seer-pet-skill-level";
        level.textContent = learningLevelText;
        meta.append(level);
    }
    nameGroup.append(meta);
    const statsText = document.createElement("dl");
    const power = record && record.power !== null && record.power !== undefined ? record.power : "—";
    const pp = record && record.max_pp !== null && record.max_pp !== undefined ? record.max_pp : "—";
    const accuracy = record && record.accuracy !== null && record.accuracy !== undefined ? `${record.accuracy}%` : "—";
    const priority = record?.priority;
    const priorityText = priority > 0 ? `+${priority}` : priority ?? "—";
    for (const [label, value] of [["威力", power], ["先制", priorityText], ["PP", pp], ["命中", accuracy]]) {
        const stat = document.createElement("div");
        const term = document.createElement("dt");
        const number = document.createElement("dd");
        term.textContent = label;
        number.textContent = value;
        if (label === "命中" && record?.must_hit === true) {
            term.hidden = true;
            number.textContent = "必中";
            number.className = "skill-stat-must-hit";
        }
        if (label === "威力" || label === "先制") {
            number.className = Number(value) ? "skill-stat-highlight" : "skill-stat-muted";
        }
        stat.append(term, number);
        statsText.append(stat);
    }
    statsText.className = "seer-pet-skill-stats";
    item.append(heading, statsText);
    const skillEffects = Array.isArray(record && record.skill_effect)
        ? record.skill_effect
        : [];
    const effects = document.createElement("ul");
    effects.className = "seer-pet-skill-effects";
    const rows = [];
    for (const entry of skillEffects) {
        const id = entry?.effect?.id;
        const info = typeof entry?.info === "string" ? entry.info.trim() : "";
        const analysis = typeof entry?.analyze_info === "string" ? entry.analyze_info : "";
        const text = info || analysis.replace(/\[(?:sprite\s+[^\]]+|\/?color(?:=[^\]]*)?)\]/gi, "").trim();
        const row = document.createElement("li");
        if (/^\d+$/.test(id)) {
            const badge = document.createElement("a");
            badge.className = "seer-pet-effect-id";
            badge.href = pageFile("effect") + "?id=" + id;
            badge.title = "在技能圖鑑查看此效果";
            badge.textContent = `效果 ID ${id}`;
            row.append(badge);
        }
        if (text) {
            const description = document.createElement("span");
            renderTerms(description, convertToTraditionalChinese(text));
            row.append(description);
        }
        if (row.children.length) {
            effects.append(row);
            rows.push({ element: row, id });
        }
    }
    if (rows.length) effectMode.add(item, effects, rows);
    if (record && record.info) {
        const description = document.createElement("p");
        description.className = "seer-pet-skill-description";
        renderTerms(description, convertToTraditionalChinese(String(record.info)));
        item.append(description);
    }
    if (activationItemId != null) {
        const label = document.createElement("p");
        label.className = "seer-pet-skill-activation-item";
        label.textContent = `學習道具：#${activationItemId}`;
        item.append(label);
        itemSlots?.push({ id: String(activationItemId), label });
    }
    return item;
}
