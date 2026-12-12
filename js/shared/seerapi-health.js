const endpoints = [
    "https://api.seerapi.com/v1/pet?limit=1",
    "https://api.seerapi.com/v1/peak_pool_vote?limit=1"
];

// Use real, uncached GETs: a reachable CDN can still serve a broken deployment.
async function checkEndpoint(url, fetchImpl, timeout) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetchImpl(url, {
            headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Number.isInteger(data?.count) || data.count < 0 || !Array.isArray(data.results)
            || (data.count > 0 && data.results.length === 0)) {
            throw new Error("Invalid API response");
        }
        return true;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
        controller.abort();
    }
}

export async function checkSeerApi({ fetchImpl = globalThis.fetch, timeout = 5000, retryDelays = [] } = {}) {
    const results = await Promise.all(endpoints.map(async url => {
        if (await checkEndpoint(url, fetchImpl, timeout)) return true;
        for (const delay of retryDelays) {
            await new Promise(resolve => setTimeout(resolve, delay));
            if (await checkEndpoint(url, fetchImpl, timeout)) return true;
        }
        return false;
    }));
    return results.every(Boolean);
}
