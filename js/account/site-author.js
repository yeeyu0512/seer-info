import { ASSETS } from "../shared/assets.js";

const discordId = "710697625917325323";
const cacheKey = "seer-site-author-avatar";
const valid = url => typeof url === "string" &&
    /^https:\/\/cdn\.discordapp\.com\/(?:avatars\/710697625917325323\/(?:a_)?[0-9a-f]{32}\.(?:png|jpg|webp|gif)|embed\/avatars\/[0-5]\.png)(?:\?size=\d{2,4})?$/.test(url);

export function isSiteAuthor(user) {
    return user.identities?.some(row => row.provider === "discord" &&
        (row.provider_id ?? row.id ?? row.identity_data?.sub) === discordId);
}

export function refreshSiteAuthor(user, url) {
    if (!isSiteAuthor(user) || !valid(url)) return;
    try {
        const cached = JSON.parse(sessionStorage.getItem(cacheKey));
        if (cached?.url === url) return;
        sessionStorage.removeItem(cacheKey);
    } catch {}
    window.dispatchEvent(new Event("seer-author-refresh"));
}

export function initSiteAuthor(img) {
    if (!img) return;
    let version = 0;
    const fallback = () => {
        img.onerror = null;
        img.src = ASSETS.authorAvatar;
    };
    img.onerror = fallback;
    if (img.complete && !img.naturalWidth) fallback();

    async function load() {
        const request = ++version;
        let url, cached;
        try {
            cached = JSON.parse(sessionStorage.getItem(cacheKey));
            const age = Date.now() - cached?.time;
            if (valid(cached?.url) && age >= 0 && age < 300000) url = cached.url;
        } catch {}
        try {
            if (!url) {
                const { supabaseClient } = await import("../supabase.js");
                const { data, error } = await supabaseClient.rpc("get_site_author_avatar");
                if (error || !valid(data) || request !== version) return;
                url = data;
            }
            const next = new Image();
            next.referrerPolicy = "no-referrer";
            next.src = url;
            await next.decode();
            if (request !== version) return;
            img.onerror = fallback;
            img.src = url;
            if (url !== cached?.url || Date.now() - cached.time >= 300000)
                sessionStorage.setItem(cacheKey, JSON.stringify({url, time: Date.now()}));
        } catch { /* Keep the current image when offline. */ }
    }
    window.addEventListener("seer-author-refresh", load);
    void load();
}
