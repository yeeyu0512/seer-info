import { officialNewsTitle } from "../data/official-news-title.js";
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
    const news = home.querySelector(".home-official-news");
    const toggle = news.querySelector(".news-switch");
    const weekly = news.querySelector("#home-weekly-list");
    const week = news.querySelector(".news-week");
    const info = week.querySelector("button");
    const summary = week.querySelector("#weekly-summary");
    const date = week.querySelector("time");
    const showSummary = open => info.setAttribute("aria-expanded", String(open));
    let pinned = false;
    function dismissSummary() {
        pinned = false;
        showSummary(false);
    }
    info.addEventListener("pointerenter", event => {
        if (event.pointerType === "mouse") showSummary(true);
    });
    info.addEventListener("pointerleave", () => { if (!pinned) showSummary(false); });
    info.addEventListener("focus", () => { if (info.matches(":focus-visible")) showSummary(true); });
    info.addEventListener("blur", dismissSummary);
    info.addEventListener("click", () => {
        pinned = !pinned;
        showSummary(pinned);
    });
    document.addEventListener("pointerdown", event => {
        if (!week.contains(event.target)) dismissSummary();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") dismissSummary();
    });
    let pending, flipping = false;
    function loadWeekly() {
        if (pending || Date.now() < Number(weekly.dataset.refreshAt)) return;
        date.textContent = "";
        summary.textContent = weekly.textContent = "載入本週更新中…";
        pending = import("./home-weekly.js").then(module => module.renderWeekly(weekly, summary, seerLookup, date))
            .catch(() => { summary.textContent = weekly.textContent = "本週資料暫時無法載入，請切回陸服重試。"; })
            .finally(() => { pending = null; });
    }
    const editionKey = "seer.home.news-edition";
    function showNews(showWeekly) {
        news.classList.toggle("show-weekly", showWeekly);
        news.querySelector("#home-news-title span").textContent = showWeekly ? "陸服本週更新" : "台服更新情報";
        toggle.title = showWeekly ? "切換至台服更新情報" : "切換至陸服本週更新";
        toggle.setAttribute("aria-label", toggle.title);
        news.querySelector(".home-news-source").hidden = showWeekly;
        news.querySelector("#home-news-list").inert = showWeekly;
        dismissSummary();
        weekly.hidden = week.hidden = !showWeekly;
    }
    let restoreWeekly = false;
    try { restoreWeekly = localStorage.getItem(editionKey) === "weekly"; } catch { /* Storage is optional. */ }
    if (restoreWeekly) {
        showNews(true);
        loadWeekly();
    }
    toggle.addEventListener("click", async () => {
        if (flipping) return;
        const showWeekly = weekly.hidden;
        try { localStorage.setItem(editionKey, showWeekly ? "weekly" : "official"); } catch { /* Keep switching in memory. */ }
        if (showWeekly) loadWeekly();
        const motion = news.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches;
        const angle = showWeekly ? 90 : -90;
        const turn = (from, to, easing) => news.animate(
            [from, to].map(deg => ({ transform: `perspective(1100px) rotateY(${deg}deg)` })),
            { duration: 230, easing }
        ).finished.catch(() => {});
        flipping = true;
        try {
            if (motion) await turn(0, angle, "ease-in");
            showNews(showWeekly);
            if (motion) await turn(-angle, 0, "ease-out");
        } finally {
            flipping = false;
        }
    });
    loadChangelog(home);
    const botGuide = document.getElementById("bot-guide");
    const botGuideOpener = document.getElementById("open-bot-guide");
    botGuideOpener.addEventListener("click", () => openDialog(botGuide));
    enableDialogBackdropClose(botGuide);
    document.getElementById("close-bot-guide").addEventListener("click", () => closeDialog(botGuide));
    botGuide.addEventListener("close", () => botGuideOpener.focus({ preventScroll: true }));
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
            link.textContent = officialNewsTitle(item.title) ?? item.title;
            link.title = item.title;
            link.setAttribute("aria-label", item.title);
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
