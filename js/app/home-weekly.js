import { ASSETS, typeIconUrl } from "../shared/assets.js";
import { skillSnapshot } from "../data/skill-snapshot.js";
import { skinImageResourceId, findExactSkinThumbnailPet } from "../lookup/skin-thumbnail.js";
import { readWeeklyReport } from "../data/weekly-updates.js";
import { loadPublishedPetCatalog } from "../data/pet-catalog-snapshot.js";
import { loadChineseConverters } from "../shared/chinese.js";
import { loadMonsterImage, monsterImageUrl } from "../lookup/skin-image.js";

export function weeklySkinFallback(skin, pets, simplify = value => value) {
    const name = skin?.name?.trim();
    if (!name || !pets) return null;
    for (const term of new Set([name, simplify(name)])) {
        const match = findExactSkinThumbnailPet(pets, term, skin.pet?.id);
        if (match) return monsterImageUrl(match.id);
    }
    return null;
}

export function weeklyItems(report, catalog, marks) {
    const items = [];
    for (const [key, label, records] of [
        ["pets", "精靈", catalog?.pets], ["skins", "皮膚", catalog?.skins], ["mintmarks", "刻印", marks]
    ]) {
        const byId = new Map(records?.map(row => [row.id, row]));
        for (const id of report[key]) items.push({ id, label, key, row: byId.get(id) });
    }
    return items;
}

async function readMarks() {
    const { mintmarkSnapshot, mintmarkCategories } = await import("../data/mintmark-snapshot.js");
    return (await mintmarkSnapshot.lists(mintmarkCategories("all", true))).records;
}

const observers = new WeakMap();

function createPortraitRail(grid) {
    const rail = document.createElement("div");
    rail.className = "weekly-rail weekly-portraits";
    const track = document.createElement("div");
    track.className = "weekly-track";
    track.setAttribute("role", "group");
    const label = "精靈、皮膚與刻印";
    track.setAttribute("aria-label", label);
    function arrow(direction) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "weekly-arrow";
        button.textContent = direction < 0 ? "‹" : "›";
        button.setAttribute("aria-label", (direction < 0 ? "向左滑動" : "向右滑動") + label);
        button.onclick = () => track.scrollBy({
            left: direction * track.clientWidth,
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
        });
        return button;
    }
    const prev = arrow(-1), next = arrow(1);
    rail.append(prev, track, next);
    grid.append(rail);
    function sync() {
        prev.disabled = track.scrollLeft <= 1;
        next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 1;
    }
    track.addEventListener("scroll", sync);
    const observer = new ResizeObserver(sync);
    observer.observe(track);
    observers.set(grid, observer);
    return track;
}

function renderSkills(grid, report, converters) {
    const list = document.createElement("ul");
    list.className = "weekly-skills";
    list.setAttribute("aria-label", "本週新技能");
    list.tabIndex = 0;
    grid.append(list);
    const ready = skillSnapshot.manifest().then(index => index.sourceCommit === report.sourceCommit)
        .catch(() => false);
    for (const id of report.skills) {
        const link = document.createElement("a");
        link.href = "./effect.html?q=" + id + "&all=1";
        const number = document.createElement("span");
        number.textContent = "#" + id;
        link.append(number);
        link.title = "新技能 #" + id;
        const row = document.createElement("li");
        row.append(link);
        list.append(row);
        void ready.then(async matches => {
            if (!matches) return;
            const skill = await skillSnapshot.detail(id);
            if (!skill || !link.isConnected) return;
            const icon = document.createElement("img");
            icon.alt = "";
            icon.src = skill.category.id === 4 ? ASSETS.attributeSkill : typeIconUrl(skill.type.id);
            icon.onerror = () => icon.remove();
            const name = converters?.convertToTraditionalChinese(skill.name) || skill.name;
            link.title = name + " (#" + id + ")";
            link.replaceChildren(icon, name, number);
        }).catch(() => { /* The ID still opens the skill catalog. */ });
    }
}

export function weeklySummary({ pets, skins, mintmarks, skills }) {
    return `本週更新了 ${pets.length}隻精靈、${skins.length}款皮膚、${mintmarks.length}個刻印、${skills.length}個技能。`;
}

export async function renderWeekly(grid, summary, lookup, date) {
    const now = new Date();
    observers.get(grid)?.disconnect();
    const report = await readWeeklyReport(now);
    if (!report) {
        summary.textContent = grid.textContent = "本週更新資料尚未取得，請切回陸服重試。";
        return;
    }
    date.dateTime = report.start;
    date.textContent = report.start.slice(5, 10).replace("-", "/");
    summary.textContent = weeklySummary(report);
    if (!report.pets.length && !report.skins.length && !report.mintmarks.length && !report.skills.length) {
        grid.textContent = "本週沒有新增精靈、皮膚、刻印或技能。";
        return;
    }
    const [catalog, marks, converters] = await Promise.all([
        report.pets.length || report.skins.length ? loadPublishedPetCatalog().catch(() => null) : null,
        report.mintmarks.length ? readMarks().catch(() => null) : null,
        loadChineseConverters().catch(() => null)
    ]);
    grid.dataset.refreshAt = Date.now() + 60000;
    grid.replaceChildren();
    const items = weeklyItems(report, catalog, marks);
    const track = items.length ? createPortraitRail(grid) : null;
    for (const { id, label, key, row } of items) {
        const name = converters?.convertToTraditionalChinese(row?.name) || row?.name || "#" + id;
        const item = document.createElement(key === "pets" ? "button" : "a");
        item.className = "weekly-item";
        item.title = label + " " + name + " (#" + id + ")";
        item.setAttribute("aria-label", item.title);
        if (key === "pets") {
            item.type = "button";
            item.onclick = () => lookup.openPetInfo(id);
        } else {
            item.href = (key === "skins" ? "./skin.html?id=" : "./mintmark.html?id=") + id;
        }
        const slot = document.createElement("span");
        slot.className = "home-recommendation-slot";
        const tag = document.createElement("span");
        tag.className = "home-recommendation-tag";
        tag.textContent = label;
        const visual = document.createElement("span");
        visual.textContent = "#" + id;
        slot.append(visual, tag);
        item.append(slot);
        track.append(item);
        if (key === "mintmarks") {
            void import("../seer-mintmark-images.js").then(module => module.observeMintmarkImage(visual, id))
                .catch(() => { /* Keep the ID when the renderer is unavailable. */ });
        } else {
            const image = document.createElement("img");
            image.alt = "";
            visual.append(image);
            loadMonsterImage(image, key === "pets" ? id : skinImageResourceId(row ?? { id }), {
                fallback: key === "skins" ? () => weeklySkinFallback(row, catalog?.pets, converters?.convertToSimplifiedChinese) : undefined,
                onLoaded: () => visual.replaceChildren(image),
                onUnavailable() {
                    image.remove();
                    tag.textContent = "待補";
                    visual.className = "weekly-missing";
                    visual.setAttribute("aria-hidden", "true");
                    item.title += "（圖片待補）";
                    item.setAttribute("aria-label", item.title);
                }
            });
        }
    }
    if (report.skills.length) {
        renderSkills(grid, report, converters);
    }
}
