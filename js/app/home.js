import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { initHomeCarousel } from "./home-carousel.js";
import { initAbout } from "./about.js";
import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";
import { loadMonsterImage } from "../lookup/skin-image.js";

// Home only routes to the existing tools; lookup remains owned by seer-lookup.
export function initHome({ seerLookup, activateTab, whenReady = (_section, run) => run() }) {
    initAbout();
    const navMenus = ["admin-tools", "encyclopedia-nav", "tools-nav"].map(id => document.getElementById(id));
    navMenus.forEach(menu => {
        menu.addEventListener("click", (event) => {
            if (event.target.closest(".admin-nav-menu a, .admin-nav-menu button")) {
                menu.open = false;
                if (menu.id !== "admin-tools") menu.querySelector("summary").focus({ preventScroll: true });
            }
        });
    });
    document.addEventListener("click", (event) => {
        navMenus.forEach(menu => {
            if (!menu.contains(event.target)) menu.open = false;
        });
    });
    document.addEventListener("keydown", (event) => {
        const openMenus = navMenus.filter(menu => menu.open);
        if (event.key === "Escape" && openMenus.length) {
            const focusedMenu = openMenus.find(menu => menu.contains(event.target)) ?? openMenus[0];
            openMenus.forEach(menu => { menu.open = false; });
            focusedMenu.querySelector("summary").focus();
        }
    });
    const home = document.getElementById("home-section");
    initHomeCarousel(home);
    loadOfficialNews(home);
    loadChangelog(home);
    const botGuide = document.getElementById("bot-guide");
    const botGuideOpener = document.getElementById("open-bot-guide");
    botGuideOpener.addEventListener("click", () => openDialog(botGuide));
    document.getElementById("close-bot-guide").addEventListener("click", () => closeDialog(botGuide));
    botGuide.addEventListener("close", () => botGuideOpener.focus({ preventScroll: true }));
    const gemDialog = document.getElementById("home-gem-dialog");
    const gemOpener = document.getElementById("home-gem-catalog");
    gemOpener.addEventListener("click", () => openDialog(gemDialog));
    document.getElementById("home-gem-close").addEventListener("click", () => closeDialog(gemDialog));
    gemDialog.addEventListener("close", () => gemOpener.focus({ preventScroll: true }));
    enableDialogBackdropClose(gemDialog);
    document.querySelector(".site-header .logo").addEventListener("click", (event) => {
        event.preventDefault();
        activateTab("home-section");
    });
    home.querySelectorAll("[data-home-target]").forEach((button) => {
        button.addEventListener("click", () => whenReady(button.dataset.homeTarget,
            () => openHomeShortcut(button, { seerLookup, activateTab })));
    });
    home.querySelectorAll("[data-home-pet-id]").forEach((button) => {
        const portrait = button.querySelector("[data-home-portrait-id]");
        if (portrait) loadMonsterImage(portrait, portrait.dataset.homePortraitId);
        button.addEventListener("click", () => seerLookup.openPetInfo(button.dataset.homePetId));
    });
}

export function openHomeShortcut(button, { seerLookup, activateTab }) {
    if (button.dataset.homeMode) seerLookup.setMode(button.dataset.homeMode);
    activateTab(button.dataset.homeTarget);
    focusHomeShortcutTarget(button.dataset.homeTarget);
    window.scrollTo({ top: 0 });
}

export function focusHomeShortcutTarget(targetId) {
    const activeNav = document.querySelector('.primary-main-tabs [aria-selected="true"]')
        || document.querySelector('.header-about[aria-pressed="true"]');
    if (activeNav) {
        activeNav.focus({ preventScroll: true });
        return;
    }
    const section = document.getElementById(targetId);
    if (section) {
        section.tabIndex = -1;
        section.focus({ preventScroll: true });
    }
}

async function loadOfficialNews(home) {
    const list = home.querySelector("#home-news-list");
    try {
        const response = await fetch(new URL("../../data/official-news.json", import.meta.url));
        if (!response.ok) throw new Error("News unavailable");
        const data = await response.json();
        const entries = data.items.filter(item => {
            try { const url = new URL(item.url); return url.origin === "https://www.61.com.tw" && url.pathname.startsWith("/seer_df/news/page/"); } catch { return false; }
        }).slice(0, 4);
        if (!entries.length) throw new Error("No news");
        list.replaceChildren(...entries.map(item => {
            const row = document.createElement("li"), date = document.createElement("time"), link = document.createElement("a");
            date.textContent = item.date.replace("/", " / ");
            link.textContent = item.title.replace(/^(\d{1,2}月\d{1,2}日)\s*活動更新公告$/, "$1維護與活動更新公告");
            link.href = item.url; link.target = "_blank"; link.rel = "noopener noreferrer";
            row.append(date, link); return row;
        }));
    } catch {
        list.textContent = "目前無法載入公告，請查看官網。";
    }
}

async function loadChangelog(home) {
    const previewList = home.querySelector(".home-update-log");
    const fullList = document.getElementById("changelog-full-list");
    const dialog = document.getElementById("changelog-dialog");
    const openButton = document.getElementById("open-changelog-button");
    const closeButton = document.getElementById("close-changelog-button");

    if (!previewList || !fullList || !dialog || !openButton || !closeButton) {
        console.warn("Changelog elements not found");
        return;
    }

    // 開啟與關閉完整更新紀錄
    openButton.addEventListener("click", () => openDialog(dialog));
    closeButton.addEventListener("click", () => closeDialog(dialog));

    function appendDetails(parent, values, forceList = false) {
        if (!Array.isArray(values)) return;
        const entries = values.filter(detail => typeof detail === "string" ? detail.trim()
            : typeof detail?.text === "string" && detail.text.trim());
        if (!entries.length) return;
        const paragraph = entries.length === 1 && typeof entries[0] === "string" && !forceList;
        const details = document.createElement(paragraph ? "p" : "ul");
        details.className = paragraph ? "changelog-description" : "changelog-details";
        if (paragraph) details.textContent = entries[0];
        else entries.forEach(detail => {
            const item = document.createElement("li");
            if (typeof detail === "string") item.textContent = detail;
            else {
                const label = document.createElement("span");
                label.className = "changelog-group-label";
                label.textContent = detail.text;
                item.append(label);
                appendDetails(item, detail.details, true);
            }
            details.append(item);
        });
        parent.append(details);
    }

    // details 可包含文字，或含子項目的 { text, details }。
    function createEntry(entry, showDetails = false) {
        const li = document.createElement("li");
        const time = document.createElement("time");
        const content = document.createElement("div");
        const title = document.createElement("h3");

        time.dateTime = entry.date;
        time.textContent = entry.date.slice(5).replace("-", " / ");

        title.textContent = entry.title;
        content.append(title);

        if (showDetails) {
            appendDetails(content, entry.details);
        }

        li.append(time, content);
        return li;
    }

    try {
        const response = await fetch(
            new URL("../../data/changelog.json", import.meta.url)
        );

        if (!response.ok) {
            throw new Error(`Changelog request failed: ${response.status}`);
        }

        const data = await response.json();

        if (!Array.isArray(data.entries)) {
            throw new Error("Invalid changelog data");
        }

        const entries = data.entries
            .filter(entry =>
                entry &&
                typeof entry.date === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
                typeof entry.title === "string" &&
                entry.title.trim()
            )
            .sort((a, b) => b.date.localeCompare(a.date));

        if (!entries.length) {
            throw new Error("No changelog entries");
        }

        // 首頁：最新四筆，只顯示日期及標題
        previewList.replaceChildren(
            ...entries.slice(0, 4).map(entry => createEntry(entry))
        );

        // 完整紀錄：所有更新，包含詳細內容
        fullList.replaceChildren(
            ...entries.map(entry => createEntry(entry, true))
        );

    } catch (error) {
        console.warn("Changelog loading failed:", error);

        const previewError = document.createElement("li");
        previewError.textContent = "目前無法載入更新紀錄。";
        previewList.replaceChildren(previewError);

        const fullError = document.createElement("li");
        fullError.textContent = "目前無法載入完整更新紀錄。";
        fullList.replaceChildren(fullError);
    }
}
