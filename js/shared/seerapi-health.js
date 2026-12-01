const endpoints = [
    "https://api.seerapi.com/v1/pet?limit=1",
    "https://api.seerapi.com/v1/peak_pool_vote?limit=1"
];

// Use real, uncached GETs: a reachable CDN can still serve a broken deployment.
export async function checkSeerApi({ fetchImpl = globalThis.fetch, timeout = 2500 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        await Promise.all(endpoints.map(async url => {
            const response = await fetchImpl(url, {
                headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (!Number.isInteger(data?.count) || data.count < 0 || !Array.isArray(data.results)
                || (data.count > 0 && data.results.length === 0)) {
                throw new Error("Invalid API response");
            }
        }));
        return true;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
        controller.abort();
    }
}
