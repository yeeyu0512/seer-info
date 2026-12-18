import { createWeeklyBadgeMarker } from "../shared/weekly-badge.js";
import { skillLearningLabel } from "../shared/skill-learning.js";
import { createTermRenderer } from "../lookup/glossary.js";
import { skillSnapshot as sharedSnapshot } from "../data/skill-snapshot.js";
import { loadPublishedPetCatalog } from "../data/pet-catalog-snapshot.js";
import { ASSETS, typeIconUrl } from "../shared/assets.js";
import { monsterImageUrl } from "../lookup/skin-image.js";

function element(tag, className, text = "") {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

export function groupPets(skills) {
    const pets = new Map();
    for (const skill of skills) {
        for (const owner of skill.owners) {
            if (!pets.has(owner.pet)) pets.set(owner.pet, new Map());
            pets.get(owner.pet).set(skill.id, { skill, owner });
        }
    }
    return [...pets].sort(([a], [b]) => b - a);
}

function learn(owner) {
    return [owner.fifth && "第五技能", owner.item && owner.advanced && "神諭覺醒",
        owner.item ? "道具 #" + owner.item : skillLearningLabel(owner)].filter(Boolean).join(" · ");
}

export function decodeSkill([id, name, category, type, power, priority, hit, effects, refs]) {
    const owners = refs.map(([pet, level, flags, item]) => ({
        pet, level, item, fifth: !!(flags & 1), advanced: !!(flags & 2), special: !!(flags & 4)
    }));
    return { id, name: name || "未知技能", category, type, power, priority, hit, effects, owners };
}

export function matchSkill(skill, filters, effectIds, petIds, effects) {
    if ((filters.category && skill.category !== Number(filters.category)) ||
        (filters.type && skill.type !== Number(filters.type)) || (filters.hit && !skill.hit)) return null;
    for (const field of ["power", "priority"]) {
        const min = filters[field + "Min"], max = filters[field + "Max"];
        if ((min && skill[field] < Number(min)) || (max && skill[field] > Number(max))) return null;
    }
    if ((effectIds || filters.boss) && !skill.effects.some(id =>
        (!effectIds || effectIds.has(id)) && (!filters.boss || effects.get(id)?.pve === true))) return null;
    if (!filters.method && !petIds) return skill;
    const owners = skill.owners.filter(o => (!petIds || petIds.has(o.pet)) && (!filters.method || o[filters.method]));
    return owners.length ? { ...skill, owners } : null;
}


export function initEffectLookup({ convertToTraditionalChinese: tw = String, convertToSimplifiedChinese: simplify = String, openPetInfo }) {
    const get = id => document.getElementById(id);
    const input = get("effect-id"), filter = get("effect-filter"), grid = get("effect-grid");
    const results = get("effect-results"), status = get("effect-status"), more = get("effect-more");
    const skillTab = get("by-skill"), petTab = get("by-pet");
    const params = new URLSearchParams(location.search);
    let byPet = params.get("view") === "pets", names;
    let skills = [], rows = [], shown = 0;
    const markNewSkill = createWeeklyBadgeMarker("skills");

    function petLink(id, subtitle) {
        const button = element("button", "effect-pet");
        const image = element("img", "");
        image.alt = "";
        image.loading = "lazy";
        image.src = monsterImageUrl(id);
        image.onerror = () => image.remove();
        const label = element("span", "", petNames.get(id) + " #" + id);
        if (subtitle) label.append(element("small", "", subtitle));
        button.append(image, label, element("span", "effect-arrow", "›"));
        button.onclick = () => openPetInfo(id);
        return button;
    }

    const learned = get("effect-learned");
    learned.checked = params.get("all") !== "1";
    learned.onchange = () => { updateUrl(); render(); };
    const sortBar = get("effect-sort");
    let sort = "id", direction = -1;
    const normalize = text => text.normalize("NFKC").toLowerCase().trim().replace(/^#/, "");
    const petMatches = (id, term) => String(id) === term || names.get(id)?.includes(term) ||
        petNames.get(id)?.includes(term);
    const petNames = new Map();

    function ownerList(owners) {
        const box = element("div", "owner-list");
        if (!owners.length) return element("small", "", "尚無精靈習得資料");
        const list = element("div", "effect-owners");
        const field = element("input", "");
        field.type = "search";
        field.placeholder = "在 " + owners.length + " 隻精靈中搜尋名稱或編號";
        field.setAttribute("aria-label", field.placeholder);
        const next = element("button", "owner-more");
        let matches, start;
        function append() {
            for (const owner of matches.slice(start, start + 12)) list.append(petLink(owner.pet, learn(owner)));
            start += 12;
            next.hidden = start >= matches.length;
            next.textContent = "顯示更多精靈（剩餘 " + Math.max(0, matches.length - start) + " 隻）";
        }
        function refresh() {
            const term = normalize(field.value);
            matches = term ? owners.filter(o => petMatches(o.pet, term)) : owners;
            start = 0;
            list.replaceChildren();
            if (!matches.length) list.append(element("small", "", "沒有符合的精靈"));
            append();
        }
        field.oninput = refresh;
        next.onclick = append;
        if (owners.length > 6) box.append(field);
        box.append(list, next);
        refresh();
        return box;
    }

    function skillRow(skill, owner) {
        const row = element("details", "effect-card");
        const head = element("summary", "skill-head");
        const icon = element("img", "");
        icon.alt = "";
        icon.src = skill.category === 4 ? ASSETS.attributeSkill : typeIconUrl(skill.type);
        icon.onerror = () => { icon.style.visibility = "hidden"; };
        const title = element("strong", "", tw(skill.name));
        title.append(element("small", "", "#" + skill.id));
        markNewSkill(title, skill.id, { corner: false });
        const category = { 1: "物理攻擊", 2: "特殊攻擊", 4: "屬性技能" }[skill.category];
        const stats = element("span", "skill-stats");
        for (const [label, value] of [["威力", skill.power], ["先制", skill.priority > 0 ? "+" + skill.priority : skill.priority]]) {
            const stat = element("span", "");
            stat.append(element("span", "stat-label", label + " "));
            stat.append(element("b", "", value ?? "—"));
            stats.append(stat);
        }
        const count = skill.owners.length;
        const who = owner ? learn(owner) : count === 1 ? petNames.get(skill.owners[0].pet) :
            count ? count + " 隻精靈" : "尚無資料";
        const holder = element("span", "skill-who");
        if (!owner && count) {
            const portraits = element("span", "skill-portraits");
            for (const { pet } of skill.owners.slice(0, 3)) {
                const image = element("img", "");
                image.alt = "";
                image.loading = "lazy";
                image.src = monsterImageUrl(pet);
                image.onerror = () => image.remove();
                portraits.append(image);
            }
            holder.append(portraits);
        }
        holder.append(who);
        head.append(icon, title, element("span", "skill-kind", category), stats,
            holder, element("i", "chevron"));
        row.append(head);
        row.ontoggle = () => {
            if (!row.open || row.children.length > 1) return;
            const body = element("div", "skill-body");
            const info = element("div", "skill-detail");
            body.append(info);
            showDetails(skill, info, owner);
            if (!owner) body.append(ownerList(skill.owners));
            row.append(body);
        };
        return row;
    }

    function appendCards() {
        for (const row of rows.slice(shown, shown + 24)) {
            if (byPet) {
                const [id, matches] = row;
                const group = element("article", "pet-group");
                group.append(petLink(id));
                for (const { skill, owner } of matches.values()) group.append(skillRow(skill, owner));
                grid.append(group);
            } else grid.append(skillRow(row));
            shown++;
        }
        more.hidden = shown >= rows.length;
        more.textContent = "顯示更多（" + shown + " / " + rows.length + "）";
    }

    function render() {
        const terms = normalize(filter.value).split(/\s+/).filter(Boolean).map(simplify);
        const filtered = [];
        for (const skill of skills) {
            if (learned.checked && !skill.owners.length) continue;
            const other = terms.filter(t => /^\d+$/.test(t) ? String(skill.id) !== t :
                !normalize(skill.name).includes(t) && !skill.effects.some(id => effects.get(id)?.key.includes(t)));
            if (!other.length) filtered.push(skill);
            else {
                const owners = skill.owners.filter(o => other.every(t => petMatches(o.pet, t)));
                if (owners.length) filtered.push({ ...skill, owners });
            }
        }
        const score = skill => sort === "owners" ? skill.owners.length : skill[sort] ?? 0;
        const exactName = mode === "skill" && sort === "id" ? simplify(query) : "";
        const exact = skill => Number(terms.includes(String(skill.id)) || terms.includes(skill.name) ||
            skill.name === exactName);
        filtered.sort((a,b) => exact(b) - exact(a) || direction * (score(a) - score(b)) || b.id - a.id);
        const pets = groupPets(filtered);
        sortBar.hidden = byPet;
        learned.parentElement.hidden = byPet;
        for (const button of sortBar.querySelectorAll("button")) {
            button.setAttribute("aria-pressed", String(button.dataset.sort === sort));
            button.querySelector(".sort-arrow").textContent = button.dataset.sort === sort ? direction === -1 ? " ↓" : " ↑" : "";
        }
        skillTab.textContent = "按技能（" + filtered.length + "）";
        petTab.textContent = "按精靈（" + pets.length + "）";
        skillTab.setAttribute("aria-pressed", String(!byPet));
        petTab.setAttribute("aria-pressed", String(byPet));
        rows = byPet ? pets : filtered;
        shown = 0;
        grid.replaceChildren();
        if (!rows.length) {
            const message = !byPet && learned.checked && skills.some(s => !s.owners.length)
                ? "沒有符合的技能。關閉「僅顯示有精靈習得的技能」可查看尚無習得紀錄的技能。"
                : filtered.length ? "尚無精靈習得資料" : "沒有符合篩選條件的結果。";
            grid.append(element("p", "", message));
        }
        appendCards();
        if (rows.length === 1 && !byPet) grid.firstElementChild.open = true;
    }

    for (const button of sortBar.querySelectorAll("button")) {
        if (button.dataset.sort === "owners") {
            button.replaceChildren(element("span", "sort-long", button.textContent), element("span", "sort-short", "精靈數"));
        }
        button.append(element("span", "sort-arrow"));
        button.onclick = () => {
            direction = sort === button.dataset.sort ? -direction : -1;
            sort = button.dataset.sort;
            render();
        };
    }

    const modes = get("skill-modes"), form = get("skill-filters");
    const effects = new Map();
    let mode = params.has("id") ? "effect" : params.get("mode") || "skill";
    let query = params.get("id") ?? params.get("q") ?? "";
    let catalog = [], matchesEffect = null;
    const placeholders = { skill: "技能名稱或 ID，例如地震", effect: "效果 ID 或關鍵字，例如 695、害怕", pet: "精靈名稱或 ID，例如布布花" };
    if (!Object.hasOwn(placeholders, mode)) mode = "skill";

    function updateUrl() {
        const url = new URL(location.href);
        for (const key of ["id", "mode", "q", "all", "view"]) url.searchParams.delete(key);
        if (mode === "effect" && /^\d+$/.test(query)) url.searchParams.set("id", query);
        else {
            if (mode !== "skill") url.searchParams.set("mode", mode);
            if (query) url.searchParams.set("q", query);
        }
        if (byPet) url.searchParams.set("view", "pets");
        if (!learned.checked) url.searchParams.set("all", "1");
        history.replaceState(history.state, "", url);
    }

    const renderGenericTerms = createTermRenderer(null, tw);
    async function showDetails(skill, body, owner) {
        body.replaceChildren(element("small", "", "正在載入技能…"));
        try {
            const { max_pp: pp, accuracy, info, lines } = await skillSnapshot.detail(skill.id);
            if (!body.isConnected) return;
            const petId = owner?.pet ?? (skill.owners.length === 1 ? skill.owners[0].pet : null);
            const renderTerms = petId ? createTermRenderer(petId, tw) : renderGenericTerms;
            const stats = element("p", "detail-stats", "PP " + (pp ?? "—") + "　");
            if (skill.hit) stats.append(element("b", "skill-stat-must-hit", "必中"));
            else stats.append("命中 ", element("b", "", accuracy == null ? "—" : accuracy + "%"));
            body.replaceChildren(stats);
            for (const [id, text, friend] of lines) {
                const effect = effects.get(id);
                const p = element("p", "skill-line");
                const link = element("a", "", "效果 ID " + id);
                link.href = "./effect.html?id=" + id;
                if (matchesEffect?.has(id)) p.classList.add("is-match");
                const description = element("span", "");
                renderTerms(description, (friend ? "友方 · " : "") + tw(text || effect.description));
                p.append(link, description,
                    element("small", "", effect.pve == null ? "未標示" : effect.pve ? "BOSS 有效" : "BOSS 無效"));
                body.append(p);
            }
            if (info) {
                const note = element("p", "");
                renderTerms(note, tw(info));
                body.append(note);
            }
            if (!lines.length && !info) body.append(element("small", "", "無附加效果"));
        } catch {
            const retry = element("button", "", "載入失敗，重新載入技能");
            retry.onclick = () => showDetails(skill, body, owner);
            body.replaceChildren(retry);
        }
    }

    const advanced = get("skill-advanced");
    advanced.onclick = () => {
        form.hidden = !form.hidden;
        advanced.setAttribute("aria-expanded", String(!form.hidden));
    };

    let searchTimer;
    let composing = false;
    function search() {
        clearTimeout(searchTimer);
        if (composing || !catalog.length) return;
        if (query !== normalize(input.value)) {
            filter.value = "";
            syncFilter();
        }
        query = normalize(input.value);
        const numeric = /^\d+$/.test(query);
        const term = simplify(query);
        const matches = (id, name) => numeric ? id === Number(query) : normalize(name).includes(term) || (term !== query && normalize(name).includes(query));
        const filters = Object.fromEntries(new FormData(form));
        const count = Object.values(filters).filter(Boolean).length;
        get("skill-filter-count").hidden = !count;
        get("skill-filter-count").textContent = String(count);
        matchesEffect = mode === "effect" && query ? new Set([...effects].filter(([id, e]) =>
            matches(id, e.description)).map(([id]) => id)) : null;
        const petIds = mode === "pet" && query ? new Set([...names].filter(([id, name]) =>
            matches(id, name)).map(([id]) => id)) : null;
        const entry = mode === "effect" && numeric ? effects.get(Number(query)) : null;
        get("effect-label").parentElement.hidden = !entry;
        if (entry) {
            get("effect-label").textContent = "效果 ID " + Number(query);
            renderGenericTerms(get("effect-description"), tw(entry.description).replace(/\{(\d+)\}/g, (_, i) => "XYZ"[i] || "N"));
        }
        skills = [];
        for (const skill of catalog) {
            if (mode === "skill" && query && !matches(skill.id, skill.name)) continue;
            const result = matchSkill(skill, filters, matchesEffect, petIds, effects);
            if (result) skills.push(result);
        }
        status.textContent = "";
        results.hidden = false;
        updateUrl();
        render();
    }

    const mobile = matchMedia("(max-width: 850px)");
    const toggle = get("effect-filter-toggle");
    function syncFilter() {
        toggle.setAttribute("aria-expanded", String(Boolean(filter.value)));
        input.placeholder = mobile.matches ? placeholders[mode].split("，")[0] : placeholders[mode];
    }
    mobile.addEventListener("change", syncFilter);
    toggle.onclick = () => {
        const open = toggle.getAttribute("aria-expanded") !== "true";
        toggle.setAttribute("aria-expanded", String(open));
        if (open) filter.focus();
        else if (filter.value) {
            filter.value = "";
            render();
        }
    };
    function setMode(next) {
        mode = next;
        for (const button of modes.children) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
        syncFilter();
        input.setAttribute("aria-label", placeholders[mode]);
    }
    for (const button of modes.children) button.onclick = () => {
        if (mode === button.dataset.mode) return;
        input.value = filter.value = "";
        setMode(button.dataset.mode);
        input.focus();
        search();
    };
    function scheduleSearch() {
        clearTimeout(searchTimer);
        if (composing) return;
        if (!input.value) search();
        else searchTimer = setTimeout(search, 180);
    }
    input.addEventListener("compositionstart", () => {
        composing = true;
        clearTimeout(searchTimer);
    });
    input.addEventListener("compositionend", () => {
        composing = false;
        scheduleSearch();
    });
    input.oninput = event => {
        if (!event.isComposing) scheduleSearch();
    };
    get("effect-search").onsubmit = event => { event.preventDefault(); search(); };
    form.onsubmit = event => { event.preventDefault(); search(); };
    form.onchange = search;
    form.onreset = () => setTimeout(() => {
        for (const select of form.querySelectorAll("select")) select.value = "";
        search();
    });
    skillTab.onclick = () => { byPet = false; updateUrl(); render(); };
    petTab.onclick = () => { byPet = true; updateUrl(); render(); };
    filter.oninput = render;
    more.onclick = appendCards;
    setMode(mode);
    input.value = query;

    // A cached HTML shell can predate the snapshot import map.
    let skillSnapshot = sharedSnapshot;
    async function load(retryOnce = true) {
        status.textContent = "正在載入技能圖鑑…";
        try {
            if (!skillSnapshot.catalog || !skillSnapshot.refresh) {
                const url = new URL("../data/skill-snapshot.js", import.meta.url);
                url.searchParams.set("v", "20261218_catalog");
                skillSnapshot = (await import(url.href)).skillSnapshot;
            }
            const [pets] = await Promise.all([loadPublishedPetCatalog(undefined, !retryOnce), skillSnapshot.manifest()]);
            const { effects: effectRows, skills: records } = await skillSnapshot.catalog(pets);
            names = new Map(pets.pets.map(p => [p.id, p.name]));
            for (const [id, name] of names) petNames.set(id, tw(name));
            for (const [id, description, pve] of effectRows) effects.set(id, { description, pve, key: normalize(description) });
            catalog = records.map(decodeSkill);
            const types = new Set(catalog.map(s => s.type));
            for (const type of pets.types) if (types.has(type.id)) form.elements.type.add(new Option(tw(type.name), type.id));
            search();
        } catch (error) {
            if (retryOnce) {
                skillSnapshot.refresh?.();
                return load(false);
            }
            console.error(error);
            const retry = element("button", "", "圖鑑載入失敗，點此重試");
            retry.onclick = () => { skillSnapshot.refresh?.(); load(false); };
            status.replaceChildren(retry);
        }
    }
    load();
}
