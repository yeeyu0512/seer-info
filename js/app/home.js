import { fetchChangelog } from "../data/changelog.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { initHomeCarousel } from "./home-carousel.js";
import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";
import { loadMonsterImage } from "../lookup/skin-image.js";

function canPreload() {
    const connection = navigator.connection;
    return !connection?.saveData && !["slow-2g", "2g", "3g"].includes(connection?.effectiveType);
}

function scheduleRecommendations(section, preload) {
    if (!section || !window.IntersectionObserver) return;
    const observe = () => {
        let nearby = false;
        let scheduled = false;
        const warm = () => {
            scheduled = false;
            if (!nearby || !canPreload()) return;
            observer.disconnect();
            preload();
        };
        const observer = new IntersectionObserver(entries => {
            nearby = entries[entries.length - 1].isIntersecting;
            if (!nearby || scheduled || !canPreload()) return;
            scheduled = true;
            if (window.requestIdleCallback) window.requestIdleCallback(warm);
            else setTimeout(warm, 800);
        }, { rootMargin: "200px 0px" });
        observer.observe(section);
    };
    if (document.readyState === "complete") observe();
    else window.addEventListener("load", observe, { once: true });
}

// Home only routes to the existing tools; lookup remains owned by seer-lookup.
export function initHome({ seerLookup, activateTab }) {
    const home = document.getElementById("home-section");
    initHomeCarousel(home);
    loadOfficialNews(home);
    loadChangelog(home);
    const botGuide = document.getElementById("bot-guide");
    const botGuideOpener = document.getElementById("open-bot-guide");
    botGuideOpener.addEventListener("click", () => openDialog(botGuide));
    enableDialogBackdropClose(botGuide);
    document.getElementById("close-bot-guide").addEventListener("click", () => closeDialog(botGuide));
    botGuide.addEventListener("close", () => botGuideOpener.focus({ preventScroll: true }));
    const gemDialog = document.getElementById("home-gem-dialog");
    const gemOpener = document.getElementById("home-gem-catalog");
    gemOpener.addEventListener("click", () => openDialog(gemDialog));
    document.getElementById("home-gem-close").addEventListener("click", () => closeDialog(gemDialog));
    gemDialog.addEventListener("close", () => gemOpener.focus({ preventScroll: true }));
    enableDialogBackdropClose(gemDialog);
    home.querySelectorAll("[data-home-target]").forEach(button => {
        button.addEventListener("click", () => {
            activateTab(button.dataset.homeTarget, { mode: button.dataset.homeMode });
        });
    });
    const recommendations = home.querySelector(".home-recommendations");
    scheduleRecommendations(recommendations, seerLookup.preload);
    const missing = new Set();
    function loadPortrait(button) {
        const portrait = button.querySelector("[data-home-portrait-id]");
        if (!portrait) return;
        missing.delete(button);
        loadMonsterImage(portrait, portrait.dataset.homePortraitId, {
            retryDelay: 1500,
            onUnavailable() {
                portrait.hidden = true;
                missing.add(button);
            }
        });
    }
    const retryMissing = () => missing.forEach(loadPortrait);
    window.addEventListener("online", retryMissing);
    if (recommendations && window.IntersectionObserver) {
        new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) retryMissing();
        }).observe(recommendations);
    }
    home.querySelectorAll("[data-home-pet-id]").forEach((button) => {
        loadPortrait(button);
        let timer;
        const cancel = () => clearTimeout(timer);
        const prepare = () => {
            cancel();
            timer = setTimeout(() => {
                if (canPreload() && document.readyState === "complete") {
                    seerLookup.prefetchPetInfo(button.dataset.homePetId);
                }
            }, 150);
        };
        button.addEventListener("mouseenter", prepare);
        button.addEventListener("focus", prepare);
        button.addEventListener("mouseleave", cancel);
        button.addEventListener("blur", cancel);
        button.addEventListener("click", cancel);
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
    const list = home.querySelector(".home-update-log");
    try {
        const entries = await fetchChangelog();
        list.replaceChildren(...entries.slice(0, 4).map(entry => {
            const row = document.createElement("li");
            const date = document.createElement("time");
            date.dateTime = entry.date;
            date.textContent = entry.date.slice(5).replace("-", " / ");
            const title = document.createElement("h3");
            title.textContent = entry.title;
            const content = document.createElement("div");
            content.append(title);
            row.append(date, content);
            return row;
        }));
    } catch (error) {
        console.warn("Changelog loading failed:", error);
        const row = document.createElement("li");
        row.textContent = "目前無法載入更新紀錄。";
        list.replaceChildren(row);
    }
}
