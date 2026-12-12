import { createNavigation } from "./app/navigation.js";
import { initHome } from "./app/home.js";
import { initHomeSearch } from "./app/home-search.js";
import { initSelectionPickers } from "./shared/selection-picker.js";
import { loadChineseConverters } from "./shared/chinese.js";
import { fetchSeerJson } from "./shared/http.js";
import { createAuthView } from "./account/auth-view.js";
import { createSessionController } from "./app/session-controller.js";

const byId = id => document.getElementById(id);
const status = byId("route-load-status");
const features = {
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
    setMode: mode => features.seerLookup.setMode(mode),
    openPetInfo: id => whenReady(lookupSection, () => features.seerLookup.openPetInfo(id)),
};
const loaders = {
    async [lookupSection]() {
        const [{ initSeerLookup }, converters] = await Promise.all([import("./seer-lookup.js"), loadChineseConverters()]);
        features.seerLookup = initSeerLookup({
            ...converters, fetchSeerJson, activateTab,
            openTypeLookup(id) {
                whenReady("type-chart-section", () => {
                    if (!features.typeCalculator.openLookup(id)) return;
                    activateTab("type-chart-section");
                    features.typeChartSection.scrollIntoView({ behavior: "smooth", block: "start" });
                    byId("type-calc-tab-lookup").focus({ preventScroll: true });
                });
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
        if (!section.hasChildNodes()) initDamageCalculator(section);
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

const pending = new Map();
let navigationId = 0;
function whenReady(section, run) {
    const id = ++navigationId;
    status.hidden = true;
    if (!loaders[section]) return run();
    status.textContent = "正在載入功能…";
    status.hidden = false;
    if (!pending.has(section)) {
        pending.set(section, loaders[section]().then(() => { delete loaders[section]; })
            .finally(() => pending.delete(section)));
    }
    return pending.get(section).then(() => {
        if (id !== navigationId) return;
        status.hidden = true;
        return run();
    }).catch(error => {
        if (id !== navigationId) return;
        status.textContent = "功能載入失敗，請重新點選。";
        status.hidden = false;
        console.error(error);
    });
}

const { activateTab, restoreRouteFromUrl } = createNavigation(features);
initHome({ seerLookup: petActions, activateTab, whenReady });
initHomeSearch();
restoreRouteFromUrl({ initial: true });
queueMicrotask(() => initSelectionPickers());

const sessionReady = Promise.all([import("./auth.js"), import("./admin.js"), import("./supabase.js")])
    .then(([auth, { isAdmin }, { supabaseClient }]) => {
        const session = createSessionController({ ...auth, isAdmin, supabaseClient, activateTab });
        void session.checkSession();
        return session;
    });
sessionReady.catch(error => console.warn("Staff session unavailable:", error));
createAuthView({
    login: async (...args) => (await import("./auth.js")).login(...args),
    onAuthenticated: async () => (await sessionReady).checkSession(),
});
