export const pages = {
    home: { section: "home-section", title: "首頁" },
    pet: { section: "seer-lookup-section", title: "精靈圖鑑", mode: "pet" },
    skin: { section: "seer-lookup-section", title: "皮膚圖鑑", mode: "skin" },
    mintmark: { section: "seal-encyclopedia-section", title: "刻印圖鑑" },
    suit: { section: "suit-encyclopedia-section", title: "套裝圖鑑" },
    abnormal: { section: "abnormal-encyclopedia-section", title: "異常狀態圖鑑" },
    peak: { section: "peak-section", title: "巔峰數據中心" },
    competitive: { section: "competitive-pool-section", title: "競技池" },
    types: { section: "type-chart-section", title: "屬性克制" },
    training: { section: "training-section", title: "模擬培養" },
    damage: { section: "damage-calculator-section", title: "傷害計算", maintenance: true },
    effect: { section: "effect-lookup-section", title: "技能圖鑑" },
    result: { section: "search-page", title: "搜尋結果" },
    plaza: { section: "plaza-section", title: "配置廣場" },
    builds: { section: "builds-section", title: "我的培養配置" },
    favorites: { section: "favorites-section", title: "收藏中心" },
    changelog: { section: "changelog-section", title: "站內更新紀錄" },
    download: { section: "download-section", title: "App 下載" },
    privacy: { section: "privacy-content", title: "隱私權政策" },
    about: { section: "about-section", title: "關於本站" }
};

export function pageFile(name) {
    if (!Object.hasOwn(pages, name)) throw new Error("Unknown page");
    return name === "home" ? "index.html" : name + ".html";
}

export function pageForSection(section, mode = "pet") {
    return Object.keys(pages).find(key => pages[key].section === section &&
        (!pages[key].mode || pages[key].mode === mode));
}

export function legacyDestination(href) {
    const url = new URL(href);
    const tab = url.searchParams.get("tab");
    if (!Object.hasOwn(pages, tab)) return null;
    url.pathname = new URL(pageFile(tab), url).pathname;
    url.searchParams.delete("tab");
    return url;
}
