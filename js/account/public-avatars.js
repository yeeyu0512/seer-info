const syncing = new Map();

export function syncPublicAvatar(client, userId, changed = false, signedAt = null) {
    const key = "seer-avatar-sync:" + userId;
    try {
        if (changed) sessionStorage.removeItem(key);
        else if (signedAt) {
            const cached = JSON.parse(sessionStorage.getItem(key));
            const age = Date.now() - cached?.time;
            if (cached?.signedAt === signedAt && age >= 0 && age < 86400000) return Promise.resolve();
        }
    } catch { /* Storage is optional. */ }
    const active = syncing.get(userId);
    if (active) {
        // A save can change the source while the backend is reading the old profile.
        if (changed) {
            active.again = true;
            active.signedAt = signedAt;
        }
        return active.done;
    }
    const job = { signedAt };
    syncing.set(userId, job);
    job.done = (async () => {
        do {
            job.again = false;
            try {
                const { data, error } = await client.functions.invoke("sync-public-avatar", {body:{}});
                if (!job.again && job.signedAt && !error && !data?.error &&
                    ["synced", "fresh"].includes(data?.status ?? data?.result ?? data)) {
                    sessionStorage.setItem(key, JSON.stringify({ signedAt: job.signedAt, time: Date.now() }));
                }
            } catch {
                // Best effort. A later login, save or publication can retry.
            }
        } while (job.again);
        syncing.delete(userId);
    })();
    return job.done;
}

function signedUrl(value, origin) {
    try {
        const url = new URL(value);
        const prefix = "/storage/v1/object/sign/public-author-avatars/";
        if (url.protocol === "https:" && url.origin === origin && !url.username && !url.password &&
            url.pathname.startsWith(prefix) && url.pathname.length > prefix.length &&
            !/%(?:2f|5c|25)/i.test(url.pathname) && !url.hash &&
            url.searchParams.get("token")?.trim() && [...url.searchParams].length === 1) return url.href;
    } catch {}
}

export function createAvatarReader(getClient, now = Date.now) {
    const cache = new Map(), pending = new Map();
    let queue = [];

    async function fetchBatch(ids) {
        const start = now();
        try {
            const client = getClient();
            const {data,error} = await client.functions.invoke("public-author-avatars", {
                body:{author_ids:ids}
            });
            if (error || !Array.isArray(data?.items)) return;
            const expires = start + Math.min(300, data.expires_in) * 1000 - 5000;
            if (!(expires > now())) return;
            for (const item of data.items) {
                if (!ids.includes(item?.author_id)) continue;
                const url = signedUrl(item.url, client.supabaseUrl);
                if (url) cache.set(item.author_id, {url, expires});
            }
        } catch {
            // Leave the site's default portrait in place.
        } finally {
            for (const id of ids) {
                pending.get(id).resolve(cache.get(id));
                pending.delete(id);
            }
        }
    }

    return function read(id) {
        if (typeof id !== "string" || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id))
            return Promise.resolve();
        const time = now();
        for (const [key, entry] of cache) if (entry.expires <= time) cache.delete(key);
        if (cache.has(id)) return Promise.resolve(cache.get(id));
        if (!pending.has(id)) {
            pending.set(id, Promise.withResolvers());
            if (!queue.length) queueMicrotask(() => {
                const batch = queue;
                queue = [];
                for (let i = 0; i < batch.length; i += 24) void fetchBatch(batch.slice(i,i+24));
            });
            queue.push(id);
        }
        return pending.get(id).promise;
    };
}
