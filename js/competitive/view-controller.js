import { normalizeCompetitiveServer } from "./servers.js";
import { renderCompetitivePoolTitle } from "./pool-title.js";
import { createVotesView } from "./votes-view.js";
import { loadMonsterImage } from "../lookup/skin-image.js";

export function createCompetitiveView({
    getCurrentCompetitivePool,
    clearObservedTypeIcons,
    createCharacterTypeIcon,
    convertToTraditionalChinese,
    convertToSimplifiedChinese,
    seerLookup
}) {
    const competitivePoolPeriod = document.getElementById("competitive-pool-period");
    const competitivePoolMessage = document.getElementById("competitive-pool-message");
    const competitivePoolGroups = document.getElementById("competitive-pool-groups");
    const competitivePoolTypeTabs = document.getElementById("competitive-pool-type-tabs");
    const competitivePoolTypeTabButtons = Array.from(document.querySelectorAll(".competitive-pool-type-tab[data-pool-type]"));
    const refreshCompetitivePoolButton = document.getElementById("refresh-competitive-pool-button");
    const serverSelect = document.getElementById("competitive-pool-server");
    const contentTabs = document.getElementById("competitive-content-tabs");
    const listButton = document.getElementById("competitive-content-list");
    const votesButton = document.getElementById("competitive-content-votes");
    const votesView = createVotesView({ seerLookup, convertToTraditionalChinese, convertToSimplifiedChinese });

    function selectContent(votes) {
        const url = new URL(window.location.href);
        if (votes) url.searchParams.set("poolview", "votes");
        else url.searchParams.delete("poolview");
        window.history.pushState(null, "", url);
        return loadCurrentCompetitivePool();
    }
    listButton.addEventListener("click", () => selectContent(false));
    votesButton.addEventListener("click", () => selectContent(true));

    let competitivePoolRequestId = 0;

    let currentCompetitivePoolCharacters = [];

    refreshCompetitivePoolButton.addEventListener("click", () => loadCurrentCompetitivePool());
    serverSelect.addEventListener("change", () => {
        const url = new URL(window.location.href);
        url.searchParams.delete("tab");
        url.searchParams.set("server", serverSelect.value);
        url.searchParams.delete("poolview");
        if (url.href !== window.location.href) window.history.pushState(null, "", url);
        loadCurrentCompetitivePool(serverSelect.value);
    });

    competitivePoolTypeTabButtons.forEach((button) => {
        button.addEventListener("click", () => {
            const group = document.getElementById(button.getAttribute("aria-controls"));
            group?.focus({ preventScroll: true });
            group?.scrollIntoView({ block: "start" });
        });
        button.addEventListener("keydown", (event) => {
            const index = competitivePoolTypeTabButtons.indexOf(button);
            let nextIndex = null;
            if (event.key === "ArrowRight") nextIndex = (index + 1) % competitivePoolTypeTabButtons.length;
            if (event.key === "ArrowLeft") nextIndex = (index - 1 + competitivePoolTypeTabButtons.length) % competitivePoolTypeTabButtons.length;
            if (event.key === "Home") nextIndex = 0;
            if (event.key === "End") nextIndex = competitivePoolTypeTabButtons.length - 1;
            if (nextIndex === null) return;
            event.preventDefault();
            competitivePoolTypeTabButtons[nextIndex].focus();

        });
    });

    async function loadCurrentCompetitivePool(server = serverSelect.value) {
        server = normalizeCompetitiveServer(server);
        serverSelect.value = server;
        const requestId = ++competitivePoolRequestId;
        const showVotes = new URL(window.location.href).searchParams.get("poolview") === "votes";
        contentTabs.hidden = false;
        listButton.setAttribute("aria-pressed", String(!showVotes));
        votesButton.setAttribute("aria-pressed", String(showVotes));
        votesView.setActive(showVotes, server);
        refreshCompetitivePoolButton.hidden = true;
        renderCompetitivePoolTitle(competitivePoolMessage, server, "正在載入競技池資料…");
        competitivePoolPeriod.textContent = "";
        competitivePoolTypeTabs.hidden = true;
        competitivePoolGroups.hidden = true;
        clearObservedTypeIcons(competitivePoolGroups);
        competitivePoolGroups.replaceChildren();
        currentCompetitivePoolCharacters = [];
        refreshCompetitivePoolButton.disabled = true;

        if (showVotes) {
            renderCompetitivePoolTitle(competitivePoolMessage, server, "競技池投票數據");
            competitivePoolPeriod.textContent = "查看遊戲內競技池的投票數據、排名與票數。";
            await votesView.load();
            return;
        }

        try {
            const pool = await getCurrentCompetitivePool(server);
            if (requestId !== competitivePoolRequestId) return;
            if (!pool) {
                currentCompetitivePoolCharacters = [];
                renderCompetitivePoolTitle(competitivePoolMessage, server, "目前沒有進行中的競技池。");
                return;
            }

            competitivePoolPeriod.textContent = `${formatCompetitivePoolDate(pool.start_at)} 至 ${formatCompetitivePoolDate(pool.end_at)}`;
            currentCompetitivePoolCharacters = pool.competitive_pool_characters || [];
            competitivePoolTypeTabs.hidden = false;
            updateCompetitivePoolTypeTabs();
            renderCompetitivePoolCharacters();
            renderCompetitivePoolTitle(competitivePoolMessage, server, pool.name);
            competitivePoolGroups.hidden = false;
        } catch (error) {
            if (requestId !== competitivePoolRequestId) return;
            console.error("Load competitive pool error:", error);
            refreshCompetitivePoolButton.hidden = false;
            renderCompetitivePoolTitle(competitivePoolMessage, server, "競技池資料載入失敗，請稍後重新整理。");
        } finally {
            if (requestId === competitivePoolRequestId) refreshCompetitivePoolButton.disabled = false;
        }
    }

    function updateCompetitivePoolTypeTabs() {
        const counts = currentCompetitivePoolCharacters.reduce((result, character) => {
            result[character.pool_type] = (result[character.pool_type] || 0) + 1;
            return result;
        }, {});

        competitivePoolTypeTabButtons.forEach((button) => {
            button.querySelector("[data-pool-type-count]").textContent = String(counts[button.dataset.poolType] || 0);
        });
    }

    function renderCompetitivePoolCharacters() {
        const types = {
            banned: { marker: "⊘", className: "is-banned", title: "禁止池：禁止攜帶" },
            restricted: { marker: "2", className: "is-restricted", title: "限制池：最多攜帶 2 隻" },
            semi_restricted: { marker: "3", className: "is-semi-restricted", title: "準限制池：最多攜帶 3 隻" }
        };
        clearObservedTypeIcons(competitivePoolGroups);
        competitivePoolGroups.replaceChildren();
        for (const [key, type] of Object.entries(types)) {
            const group = document.createElement("section");
            group.id = `pool-${key}`;
            group.className = "pool-roster " + type.className;
            group.tabIndex = -1;
            group.setAttribute("aria-label", type.title);
            const heading = document.createElement("h3");
            heading.textContent = type.title.split("：")[0];
            const grid = document.createElement("div");
            grid.className = "competitive-pool-pet-list";
            group.append(heading, grid);
            competitivePoolGroups.append(group);
            const characters = currentCompetitivePoolCharacters
                .filter(character => character.pool_type === key)
                .sort((a, b) => b.seer_pet_id - a.seer_pet_id);
            renderGroup(grid, type, characters);
        }
    }

    function renderGroup(grid, type, characters) {
        if (characters.length === 0) {
            const empty = document.createElement("p");
            empty.className = "competitive-pool-empty";
            empty.textContent = "此池目前沒有精靈";
            grid.append(empty);
            return;
        }

        characters.forEach((character) => {
            const item = document.createElement("button");
            const avatar = document.createElement("img");
            const typeIcon = createCharacterTypeIcon(character.seer_pet_id);
            const marker = document.createElement("span");
            const petId = document.createElement("span");
            const petName = document.createElement("strong");

            item.className = `character-card public-character-card competitive-pool-pet ${type.className}`;
            item.type = "button";
            item.setAttribute("aria-label", `查看${character.pet_name}精靈資訊`);
            avatar.className = "character-portrait";
            avatar.alt = `${character.pet_name} 精靈頭像`;
            avatar.loading = "lazy";
            loadMonsterImage(avatar, character.seer_pet_id, { onUnavailable: () => avatar.classList.add("is-unavailable") });
            marker.className = `character-check competitive-pool-limit-indicator ${type.className}`;
            marker.textContent = type.marker;
            marker.title = type.title;
            marker.setAttribute("aria-label", type.title);
            marker.setAttribute("role", "img");
            petId.className = "character-id";
            petId.textContent = `#${character.seer_pet_id}`;
            petName.className = "character-name";
            petName.textContent = character.pet_name;
            petName.title = character.pet_name;
            item.append(avatar, typeIcon, marker, petId, petName);
            item.addEventListener("click", () => seerLookup.openPetInfo(character.seer_pet_id));
            grid.append(item);
        });
    }

    function formatCompetitivePoolDate(value) {
        return new Date(value).toLocaleString("zh-TW", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Asia/Taipei"
        });
    }
    return { loadCurrentCompetitivePool, updateCompetitivePoolTypeTabs, renderCompetitivePoolCharacters, formatCompetitivePoolDate };
}
