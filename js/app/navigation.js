import { pages as publicRoutes, pageFile, pageForSection } from "./pages.js";
import { normalizeCompetitiveServer } from "../competitive/servers.js";

export function createNavigation(options) {
    const { primaryMainTabs, sealEncyclopediaSection, suitEncyclopediaSection, typeChartSection,
        trainingSection, encyclopediaSubTabs, whenReady = (_section, run) => run() } = options;
    const competitivePoolSection = document.getElementById("competitive-pool-section");
    const aboutSection = document.getElementById("about-section");
    const homeSection = document.getElementById("home-section");
    const encyclopediaModeTabs = Array.from(encyclopediaSubTabs?.querySelectorAll("[data-lookup-mode]") ?? []);
    const encyclopediaNav = document.getElementById("encyclopedia-nav");
    const encyclopediaNavSummary = encyclopediaNav?.querySelector?.("summary");
    const encyclopediaNavOptions = Array.from(encyclopediaNav?.querySelectorAll?.("[data-lookup-mode]") ?? []);
    const toolsNavSummary = document.getElementById("tools-nav")?.querySelector?.("summary");
    const seerLookupSection = document.getElementById("seer-lookup-section");

    const page = options.page;

    primaryMainTabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            const target = tab.dataset.mainTarget;
            if (target === "peak") return activateTab(publicRoutes.peak.section);
            activateTab(target === "plaza" ? "plaza-section" : target === "damage" ? "damage-calculator-section" : target === "home" ? "home-section" : target === "competitive"
                ? "competitive-pool-section"
                : target === "encyclopedia"
                    ? "seer-lookup-section"
                    : target === "type-chart"
                        ? "type-chart-section"
                        : target === "training"
                            ? "training-section"
                            : "about-section");
        });
    });

    encyclopediaModeTabs.forEach((tab) => {
        tab.addEventListener("click", () => activateEncyclopediaMode(tab.dataset.lookupMode));
    });

    encyclopediaNavOptions.forEach((option) => {
        option.addEventListener("click", () => activateEncyclopediaMode(option.dataset.lookupMode));
    });

    function activateEncyclopediaMode(mode) {
        if (page) return window.location.assign(pageFile(mode === "seal" ? "mintmark" : mode));
        if (mode === "effect") return activateTab("effect-lookup-section");
        if (mode === "abnormal") {
            activateTab("abnormal-encyclopedia-section");
            return;
        }
        if (mode === "seal") {
            activateTab("seal-encyclopedia-section");
            return;
        }
        if (mode === "suit") {
            activateTab("suit-encyclopedia-section");
            return;
        }
        whenReady("seer-lookup-section", () => {
            options.seerLookup.setMode(mode);
            showTab("seer-lookup-section");
        });
    }

    function activateTab(targetId, settings) {
        if (page && targetId === publicRoutes.damage.section && publicRoutes.damage.maintenance) {
            return options.showDamageMaintenance();
        }
        if (page) return window.location.assign(pageFile(pageForSection(targetId, settings?.mode)));
        return whenReady(targetId, () => showTab(targetId, settings));
    }

    function showTab(targetId, { updateUrl = true } = {}) {
        const { seerLookup, seerMintmarks, seerSuits, seerAbnormal, seerTraining,
            damageCalculator, loadCurrentCompetitivePool } = options;
        const isLookup = targetId === "seer-lookup-section";
        const isSealEncyclopedia = targetId === "seal-encyclopedia-section";
        const isSuitEncyclopedia = targetId === "suit-encyclopedia-section";
        const isEffect = targetId === "effect-lookup-section";
        const isAbnormalEncyclopedia = targetId === "abnormal-encyclopedia-section";
        const isTypeChart = targetId === "type-chart-section";
        const isTraining = targetId === "training-section";
        const isDamage = targetId === "damage-calculator-section";
        const isCompetitive = targetId === "competitive-pool-section";
        const isAbout = targetId === "about-section";
        const isHome = targetId === "home-section";
        const isPlaza = targetId === "plaza-section";
        const isPeak = targetId === publicRoutes.peak.section;
        const mainTarget = isPeak ? "peak" : isPlaza ? "plaza" : isDamage ? "damage" : isHome ? "home" : isAbout
            ? "about"
            : isCompetitive
                ? "competitive"
                : isTraining
                    ? "training"
                    : isTypeChart
                        ? "type-chart"
                        : isLookup || isSealEncyclopedia || isSuitEncyclopedia || isAbnormalEncyclopedia || isEffect
                            ? "encyclopedia"
                            : ["changelog-section", "download-section", "privacy-content", "search-page"].includes(targetId) ? null : "home";

        if (competitivePoolSection) competitivePoolSection.hidden = !isCompetitive;
        if (homeSection) homeSection.hidden = !isHome;
        if (seerLookupSection) seerLookupSection.hidden = !isLookup;
        if (sealEncyclopediaSection) sealEncyclopediaSection.hidden = !isSealEncyclopedia;
        if (isSealEncyclopedia) seerMintmarks.load();
        if (suitEncyclopediaSection) suitEncyclopediaSection.hidden = !isSuitEncyclopedia;
        if (isSuitEncyclopedia) seerSuits.load();
        const abnormalSection = document.getElementById("abnormal-encyclopedia-section");
        if (abnormalSection) abnormalSection.hidden = !isAbnormalEncyclopedia;
        if (!isAbnormalEncyclopedia) seerAbnormal?.deactivate();
        if (typeChartSection) typeChartSection.hidden = !isTypeChart;
        if (trainingSection) trainingSection.hidden = !isTraining;
        const damageSection = document.getElementById("damage-calculator-section");
        if (damageSection) damageSection.hidden = !isDamage;
        if (isDamage) damageCalculator?.load();
        if (isTraining) seerTraining.load();
        else seerTraining?.cancelRestore?.();

        if (aboutSection) aboutSection.hidden = !isAbout;

        if (encyclopediaSubTabs) encyclopediaSubTabs.hidden = mainTarget !== "encyclopedia";
        encyclopediaNavSummary?.classList.toggle("is-active", mainTarget === "encyclopedia");
        encyclopediaNavSummary?.setAttribute("aria-selected", String(mainTarget === "encyclopedia"));
        const isTool = isPeak || isPlaza || isTypeChart || isTraining || isCompetitive || isDamage;
        toolsNavSummary?.classList.toggle("is-active", isTool);
        toolsNavSummary?.setAttribute("aria-selected", String(isTool));
        const typeTabs = document.getElementById("type-chart-sub-tabs");
        if (typeTabs) typeTabs.hidden = !isTypeChart;
        primaryMainTabs.forEach((tab) => {
            const isActive = tab.dataset.mainTarget === mainTarget;
            tab.classList.toggle("is-active", isActive);
            tab.setAttribute(tab.matches(".header-about") || tab.closest?.("#tools-nav") ? "aria-pressed" : "aria-selected", String(isActive));
        });
        encyclopediaModeTabs.forEach((tab) => {
            const isActive = mainTarget === "encyclopedia" && (
                isEffect ? tab.dataset.lookupMode === "effect" : isAbnormalEncyclopedia
                    ? tab.dataset.lookupMode === "abnormal"
                    : isSealEncyclopedia
                    ? tab.dataset.lookupMode === "seal"
                    : isSuitEncyclopedia
                        ? tab.dataset.lookupMode === "suit"
                        : tab.dataset.lookupMode === seerLookup.getMode()
            );
            tab.classList.toggle("is-active", isActive);
            tab.setAttribute("aria-selected", String(isActive));
        });
        encyclopediaNavOptions.forEach((option) => {
            const isActive = mainTarget === "encyclopedia" && (
                isEffect ? option.dataset.lookupMode === "effect" : isAbnormalEncyclopedia ? option.dataset.lookupMode === "abnormal"
                    : isSealEncyclopedia ? option.dataset.lookupMode === "seal"
                    : isSuitEncyclopedia ? option.dataset.lookupMode === "suit"
                        : option.dataset.lookupMode === seerLookup.getMode()
            );
            option.classList.toggle("is-active", isActive);
            option.setAttribute("aria-pressed", String(isActive));
        });

        if (isLookup) seerLookup.browseLatestIfEmpty();

        if (updateUrl) {
            const routeName = Object.keys(publicRoutes).find((key) => {
                const route = publicRoutes[key];
                return route.section === targetId &&
                    (!route.mode || route.mode === seerLookup.getMode());
            });

            if (!routeName) {
                const url = new URL(window.location.href);
                url.searchParams.delete("poolview");
                url.searchParams.delete("build"); url.searchParams.delete("s"); url.searchParams.delete("tab"); url.searchParams.delete("server");
                if (url.href !== window.location.href) window.history.pushState(null,"",url);
            }
            if (routeName) {
                const url = new URL(window.location.href);
                url.searchParams.delete("poolview");

                if (url.searchParams.get("tab") !== routeName) url.searchParams.delete("id");

                if (routeName !== "training") {
                    url.searchParams.delete("s");
                    url.searchParams.delete("build");
                    if (url.searchParams.get("tab") === "training") url.searchParams.delete("pet");
                }
                if (routeName !== "abnormal") url.searchParams.delete("abnormal");
                if (routeName === "competitive") {
                    url.searchParams.set("server", normalizeCompetitiveServer(url.searchParams.get("server")));
                } else {
                    url.searchParams.delete("server");
                }

                if (routeName === "home") {
                    url.searchParams.delete("tab");
                } else {
                    url.searchParams.set("tab", routeName);
                }

                if (url.href !== window.location.href) {
                    window.history.pushState(null, "", url);
                }
            }
        }
        if (isCompetitive) {
            const server = normalizeCompetitiveServer(new URL(window.location.href).searchParams.get("server"));
            loadCurrentCompetitivePool(server);
        }
        if (isAbnormalEncyclopedia) void seerAbnormal?.load(new URL(window.location.href).searchParams.get("abnormal"));
    }

    function restoreRouteFromUrl({ initial = false } = {}) {
        const params = new URLSearchParams(window.location.search);
        const tab = page || params.get("tab");

        if (!tab && initial) return;

        const route = Object.hasOwn(publicRoutes, tab) ? publicRoutes[tab] : publicRoutes.home;

        return whenReady(route.section, () => {
            const { seerLookup, seerMintmarks, seerSuits, seerTraining } = options;
            if (route.mode) {
                seerLookup.setMode(route.mode);
            }

            const id = params.get("id");
            if (tab === "pet" && /^[1-9][0-9]{0,9}$/.test(id || "")) seerLookup.searchPetById(id);
            if (tab === "skin" && /^[1-9][0-9]{0,9}$/.test(id || "")) seerLookup.searchSkinById(id);
            showTab(route.section, { updateUrl: false });
            const pet = params.get("pet");
            if (tab === "skin" && /^[1-9][0-9]{0,9}$/.test(pet || "")) seerLookup.searchSkinsForPet(pet);
            if (tab === "types" && /^[1-9][0-9]{0,9}$/.test(id || "")) options.typeCalculator.openLookup(Number(id));
            if (/^[1-9][0-9]{0,9}$/.test(id || "")) {
                if (tab === "mintmark") void seerMintmarks.searchById(id);
                if (tab === "suit") void seerSuits.searchById(id);
            }
            if (tab === "training" && params.has("build")) seerTraining.restoreBuild(params.get("build"));
            else if (tab === "training" && params.has("s")) seerTraining.restoreShort(params.get("s"));
            else if (tab === "training" && params.has("pet")) seerTraining.restorePet(params.get("pet"));
            else seerTraining?.cancelRestore?.();
        });
    }

    window.addEventListener("popstate", () => {
        restoreRouteFromUrl();
    });

    return { activateTab, restoreRouteFromUrl };
}
