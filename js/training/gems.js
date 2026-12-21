import { gemTarget } from "./skill-loadout.js";
import { gemIconUrl } from "../shared/assets.js";
import { element as el } from "../shared/action-dialog.js";

export const gemEffect = gem => gem.effects.map(effect => effect.info).join("，");

export function gemIcon(id, label = "") {
    const image = el("img", "", "gem-icon");
    image.alt = label;
    image.onerror = () => { image.hidden = true; };
    image.src = gemIconUrl(id);
    return image;
}

export function gemLabel(gem, traditional, binding) {
    const line = el("span", "", "gem-label");
    const level = gem.generation === 1 ? "Lv" + gem.level : "ⅠⅡⅢⅣⅤ"[gem.level - 1];
    const name = gem.name.endsWith(level) ? gem.name.slice(0,-level.length) : gem.name;
    const badge = el("span","","gem-level");
    badge.append(gemIcon(gem.id),el("b",level));
    line.append(badge, el("span", traditional(name)), el("span", binding));
    line.title = traditional(gemEffect(gem));
    return line;
}

export function appendGemEffects(parent, gems, skill, traditional) {
    const id = gemTarget(skill);
    if (!id) return;
    for (const gem of gems) {
        if (gem?.skillId !== id) continue;
        const line = el("span", "", "gem-effect");
        const info = el("span");
        info.append(el("b",traditional(gem.name)), el("span",traditional(gemEffect(gem))));
        line.append(gemIcon(gem.id), info);
        parent.append(line);
    }
}

export function appendGemSummary(parent, choices) {
    parent.querySelector(".gem-summary")?.remove();
    if (!Array.isArray(choices) || choices.length !== 3 || !choices.some(Boolean)) return;
    const line = el("span", "", "gem-summary");
    choices.forEach((choice,i) => {
        if (!Number.isSafeInteger(choice?.id) || choice.id <= 0) return;
        const label = "刻印 " + (i+1) + " 寶石 #" + choice.id;
        const image = gemIcon(choice.id, label);
        image.title = label;
        image.loading = "lazy";
        line.append(image);
    });
    parent.append(line);
}
