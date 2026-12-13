export function filterAbnormals(abnormals, query = "", category = "全部", normalize = value => value) {
    const needle = normalize(query.normalize("NFKC").trim()).toLowerCase();
    return abnormals.filter(status => (category === "全部" || status.category === category || status.tags.includes(category))
        && normalize([status.name, status.summary, status.description, ...status.effects].join(" ")).toLowerCase().includes(needle))
        .sort((a, b) => b.id - a.id);
}

export function abnormalUrl(id, href = window.location.href) {
    const url = new URL(href);
    for (const key of ["id", "build", "server"]) url.searchParams.delete(key);
    url.pathname = new URL("./abnormal.html", url).pathname;
    url.searchParams.delete("tab");
    if (id !== null && id !== undefined) url.searchParams.set("abnormal", id);
    else url.searchParams.delete("abnormal");
    return url;
}

export function validateAbnormalCatalog(data) {
    if (!Array.isArray(data?.abnormals) || !data.abnormals.length) throw new Error("異常狀態資料格式不正確");
    const ids = new Set();
    for (const item of data.abnormals) {
        if (!Number.isSafeInteger(item.id) || item.id < 0 || ids.has(item.id)) throw new Error("異常狀態 ID 重複或無效");
        ids.add(item.id);
        if (!["控制", "弱化", "附屬", "其他"].includes(item.category)
            || !["tags", "effects", "removalConditions", "transformations", "relatedStatuses", "sources"].every(key => Array.isArray(item[key]))
            || !["name", "icon", "summary", "description", "verificationStatus"].every(key => typeof item[key] === "string" && item[key])
            || !item.tags.every(tag => ["限制", "衍化", "特殊"].includes(tag))
            || !["verified", "coreVerified", "pending"].includes(item.verificationStatus)) throw new Error("異常狀態欄位不完整");
    }
    for (const item of data.abnormals) {
        if (![...item.relatedStatuses, ...item.transformations.map(edge => edge.targetId)].every(id => ids.has(id))) throw new Error("異常狀態關聯不存在");
    }
    return data;
}
