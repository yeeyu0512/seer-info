import { createNavigation } from "./app/navigation.js";
import { previewPetData } from "./data/pet-catalog-snapshot.js";
import { initHeader } from "./app/header.js";
import { legacyDestination, pageFile, pages } from "./app/pages.js";
import { openDialog, closeDialog } from "./shared/dialog-motion.js";
import { enableDialogBackdropClose } from "./shared/dialog-backdrop.js";
import { initHomeSearch } from "./app/home-search.js";
import { initSelectionPickers } from "./shared/selection-picker.js";
import { loadChineseConverters } from "./shared/chinese.js";
import { fetchSeerJson } from "./shared/http.js";
import { createAuthView } from "./account/auth-view.js";
import { createSessionController } from "./app/session-controller.js";

const byId = id => document.getElementById(id);
const page = document.body.dataset.page;
const destination = legacyDestination(location.href);
const status = byId("route-load-status");
function showDamageMaintenance() {
    let dialog = byId("damage-maintenance");
    if (!dialog) {
        dialog = document.createElement("dialog");
        dialog.id = "damage-maintenance";
        dialog.setAttribute("aria-labelledby", "damage-maintenance-title");
        dialog.setAttribute("aria-describedby", "damage-maintenance-message");
        dialog.innerHTML = `<header><h2 id="damage-maintenance-title">傷害計算</h2>
            <button type="button" aria-label="關閉維護提示">×</button></header>
            <p id="damage-maintenance-message">該功能目前正在維護中，暫時無法訪問。</p>`;
        document.body.append(dialog);
        enableDialogBackdropClose(dialog);
        dialog.querySelector("button").addEventListener("click", () => closeDialog(dialog));
    }
    // Let the navigation menu close and restore focus before opening the dialog.
    queueMicrotask(() => openDialog(dialog));
}
const features = {
    page,
    showDamageMaintenance,
    primaryMainTabs: Array.from(document.querySelectorAll("[data-main-target]")),
    sealEncyclopediaSection: byId("seal-encyclopedia-section"),
    suitEncyclopediaSection: byId("suit-encyclopedia-section"),
    typeChartSection: byId("type-chart-section"),
    trainingSection: byId("training-section"),
    encyclopediaSubTabs: byId("encyclopedia-sub-tabs"),
    whenReady,
};
const lookupSection = "seer-lookup-section";
const petActions = {
    preload: () => loadSection(lookupSection).catch(() => {}),
    prefetchPetInfo: id => loadSection(lookupSection)
        .then(() => features.seerLookup.prefetchPetInfo(id)).catch(() => {}),
    openSkinGallery: (entries, index, opener, onError) => whenReady(lookupSection,
        () => opener.isConnected && features.seerLookup.openSkinGallery(entries, index, opener), onError),
    openPetInfo: (id, onError) => whenReady(lookupSection, () => features.seerLookup.openPetInfo(id), onError),
};
function ensurePetMarkup() {
    if (byId(lookupSection)) return;
    const template = byId("pet-preview-template");
    if (!template) throw new Error("找不到精靈資訊視窗模板");
    document.querySelector("main.container").append(template.content);
}
const loaders = {
    async [lookupSection]() {
        ensurePetMarkup();
        const [{ initSeerLookup }, converters] = await Promise.all([import("./seer-lookup.js"), loadChineseConverters()]);
        features.seerLookup = initSeerLookup({
            ...converters, fetchSeerJson,
            openTypeLookup(id) {
                location.assign(pageFile("types") + "?id=" + encodeURIComponent(id));
            },
        });
    },
    async "type-chart-section"() {
        const { initSeerTypeCalculator } = await import("./seer-type-calculator.js");
        features.typeCalculator = initSeerTypeCalculator("#type-chart-section");
    },
    async "training-section"() {
        const [{ initSeerTraining }, converters] = await Promise.all([import("./seer-training.js"), loadChineseConverters()]);
        features.seerTraining = initSeerTraining(features.trainingSection, { fetchSeerJson, ...converters });
    },
    async "seal-encyclopedia-section"() {
        const [{ initSeerMintmarks }, deps] = await Promise.all([import("./seer-mintmarks.js"), catalogDependencies()]);
        features.seerMintmarks = initSeerMintmarks(features.sealEncyclopediaSection, deps);
    },
    async "suit-encyclopedia-section"() {
        const [{ initSeerSuits }, deps] = await Promise.all([import("./seer-suits.js"), catalogDependencies()]);
        features.seerSuits = initSeerSuits(features.suitEncyclopediaSection, deps);
    },
    async "abnormal-encyclopedia-section"() {
        const [{ initSeerAbnormal }, converters] = await Promise.all([import("./seer-abnormal.js"), loadChineseConverters()]);
        features.seerAbnormal = initSeerAbnormal(byId("abnormal-encyclopedia-section"), { normalize: converters.convertToSimplifiedChinese });
    },
    async "damage-calculator-section"() {
        const { initDamageCalculator } = await import("./damage/view.js");
        const section = byId("damage-calculator-section");
        if (!section.hasChildNodes()) initDamageCalculator(section, { maintenance: pages.damage.maintenance });
    },
    async "effect-lookup-section"() {
        const [{ initEffectLookup }, converters] = await Promise.all([
            import("./app/effect-lookup.js"), loadChineseConverters().catch(() => ({}))
        ]);
        initEffectLookup({ ...converters, openPetInfo: petActions.openPetInfo });
    },
    async "peak-section"() {
        const { initPeak } = await import("./app/peak.js");
        initPeak(petActions);
    },
    async "competitive-pool-section"() {
        const [{ createCompetitiveView }, { createPetTypeIcons }, { getCurrentCompetitivePool }, converters] =
            await Promise.all([import("./competitive/view-controller.js"), import("./shared/pet-type-icons.js"),
                import("./competitive-pool.js"), loadChineseConverters()]);
        const view = createCompetitiveView({
            ...converters, ...createPetTypeIcons({ fetchSeerJson }), getCurrentCompetitivePool, seerLookup: petActions,
        });
        features.loadCurrentCompetitivePool = view.loadCurrentCompetitivePool;
    },
};
async function catalogDependencies() {
    const [converters, { getSeerServerSettings }] = await Promise.all([loadChineseConverters(), import("./seer-server-settings.js")]);
    return { ...converters, getSeerServerSettings, fetchSeerJson };
}

void previewPetData()?.catch(() => {});
const pending = new Map();
let navigationId = 0;
function loadSection(section) {
    if (!loaders[section]) return Promise.resolve();
    if (!pending.has(section)) {
        pending.set(section, loaders[section]().then(() => { delete loaders[section]; })
            .finally(() => pending.delete(section)));
    }
    return pending.get(section);
}
function whenReady(section, run, onError) {
    const id = ++navigationId;
    status.hidden = true;
    if (!loaders[section]) return run();
    const loadingBuild = section === "training-section" && new URLSearchParams(location.search).has("build");
    status.classList.toggle("training-restore-loading", loadingBuild);
    status.textContent = loadingBuild ? "正在載入分享配置…" : "正在載入功能…";
    status.hidden = false;
    return loadSection(section).then(() => {
        if (id !== navigationId) return;
        status.hidden = true;
        return run();
    }).catch(error => {
        if (id !== navigationId) return;
        status.classList.remove("training-restore-loading");
        status.textContent = loadingBuild ? "分享配置載入失敗，請重新整理頁面。" : "功能載入失敗，請重新點選。";
        status.hidden = false;
        console.error(error);
        if (typeof onError === "function") onError();
    });
}

if (destination && destination.pathname !== location.pathname) {
    location.replace(destination);
} else {
    if (destination) history.replaceState(history.state, "", destination);
    await startPage();
}

async function startPage() {
    const { activateTab, restoreRouteFromUrl } = createNavigation(features);
    initHeader();
    initScrollActions();
    if (page === "home") {
        const { initHome } = await import("./app/home.js");
        initHome({ seerLookup: petActions, activateTab });
    }
    if (page === "builds" || page === "plaza") {
        const [{ initLibrary }, converters] = await Promise.all([
            page === "plaza" ? import("./training/plaza.js") : import("./account/build-library.js"),
            loadChineseConverters().catch(() => ({
                convertToTraditionalChinese: value => value, convertToSimplifiedChinese: value => value
            }))
        ]);
        initLibrary({ fetchSeerJson, ...converters });
    }
    if (page === "favorites") (await import("./account/favorite-center.js")).initFavorites(petActions);
    if (page === "changelog") void (await import("./app/changelog.js")).initChangelog();
    if (page === "about") (await import("./app/about.js")).initAbout();
    initHomeSearch();
    const routeReady = restoreRouteFromUrl({ initial: true });
    queueMicrotask(() => initSelectionPickers());

    async function resumeMemberPage(resume) {
        await routeReady;
        if (resume.path !== location.pathname + location.search) return;
        const [type, id] = resume.selection?.split(":") ?? [];
        window.scrollTo({ top: resume.scroll, behavior: "instant" });
        if (type === "pet") await petActions.openPetInfo(id);
        if (type === "skin" && page === "skin") await features.seerLookup.openSkinInfo(id);
        if (type === "mintmark" && page === "mintmark" && new URLSearchParams(location.search).get("id") !== id) {
            await features.seerMintmarks.searchById(id);
        }
    }

    let authView;
    const sessionReady = Promise.all([import("./auth.js"), import("./admin.js"), import("./supabase.js")])
        .then(([auth, { isAdmin }, { supabaseClient }]) => {
            const session = createSessionController({
                ...auth, isAdmin, supabaseClient, closeLogin: () => authView?.closeLoginModal(),
                onSignedIn: () => authView?.finishOAuth(),
                onResume: resume => void resumeMemberPage(resume).catch(() => {}),
            });
            void session.checkSession();
            return session;
        });
    sessionReady.catch(() => document.dispatchEvent(new Event("session-unavailable")));
    authView = createAuthView({
        startOAuth: async (...args) => (await import("./auth.js")).startOAuth(...args),
        login: async (...args) => (await import("./auth.js")).login(...args),
        onAuthenticated: async () => (await sessionReady).checkSession(),
    });
}

function initScrollActions() {
    const actions = document.querySelector(".scroll-actions");
    const header = document.querySelector(".site-header");
    const main = document.querySelector("main.container");
    if (!actions || !header || !main) return;

    let threshold = Infinity;
    function updateVisibility() {
        const hidden = window.scrollY <= threshold;
        if (actions.inert !== hidden) actions.inert = hidden;
    }
    function measure() {
        const space = document.documentElement.clientWidth - main.getBoundingClientRect().right;
        threshold = space >= 48 ? header.offsetHeight : Infinity;
        actions.style.right = Math.min(28, (space - 36) / 2) + "px";
        updateVisibility();
    }
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    observer.observe(header);
    window.addEventListener("scroll", updateVisibility, { passive: true });
    actions.querySelector("button").addEventListener("click", () => {
        header.querySelector(".logo").focus({ preventScroll: true });
        const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduced ? "instant" : "smooth" });
    });
}
