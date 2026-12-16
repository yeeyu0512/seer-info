import { PET_CATALOG_SNAPSHOT_URL, validatePetCatalogSnapshot } from "../data/pet-catalog-snapshot.js";
import { createMintmarkSnapshotLoader } from "../data/mintmark-snapshot.js";
import { MINTMARK_CATEGORIES } from "../data/mintmark-snapshot-format.js";
import { createTrainingPetIndex } from "../training/pet-search.js";

function abortError(signal) {
    return signal?.reason ?? new DOMException("搜尋已取消", "AbortError");
}

// Keep older browsers that have AbortController but lack AbortSignal.any,
// .timeout and .throwIfAborted working. Legacy engines may drop abort reasons.
export async function withSearchDeadline(run, { signal, timeout = 12000 } = {}) {
    if (signal?.aborted) throw abortError(signal);
    const controller = new AbortController();
    let cancellation;
    function cancel(reason) {
        if (controller.signal.aborted) return;
        cancellation = reason;
        controller.abort();
    }
    const cancelFromParent = () => cancel(abortError(signal));
    signal?.addEventListener("abort", cancelFromParent, { once: true });
    const timer = setTimeout(() => cancel(new DOMException("搜尋逾時", "TimeoutError")), timeout);
    try {
        const result = await run(controller.signal);
        if (cancellation) throw cancellation;
        return result;
    } catch (error) {
        throw cancellation ?? error;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancelFromParent);
        // A rejected Promise.all can leave other snapshot shards in flight.
        controller.abort();
    }
}

async function loadSearchCatalog() {
    return withSearchDeadline(async signal => {
        const response = await fetch(PET_CATALOG_SNAPSHOT_URL, { signal });
        if (!response.ok) throw new Error(`精靈圖鑑快照載入失敗（${response.status}）。`);
        return validatePetCatalogSnapshot(await response.json());
    }, { timeout: 8000 });
}

// One validated snapshot per page, shared by both indexes and thumbnail fallback.
// Don't retain failed downloads: an explicit retry should be able to recover.
export function createSearchCatalog(load = loadSearchCatalog) {
    let pending;
    return () => pending ??= load().then(snapshot => {
        const indexes = new Map();
        return {
            pets: snapshot.pets,
            search(key, query, { simplified, offset, limit }) {
                const rows = key === "pet" ? snapshot.pets : snapshot.schema === 2 && snapshot.skins;
                if (!rows) return null;
                if (!indexes.has(key)) {
                    indexes.set(key, createTrainingPetIndex(rows.filter(item => !item.is_hidden), simplified));
                }
                const matches = indexes.get(key)(query);
                return { records: matches.slice(offset, offset + limit), more: matches.length > offset + limit };
            }
        };
    }).catch(() => {
        pending = undefined;
        return null;
    });
}

export function createSearchMintmarkCatalog({ fetchImpl = fetch, baseUrl } = {}) {
    let pending;
    return () => pending ??= withSearchDeadline(async signal => {
        // All four compact lists are needed before the category can report
        // results, including zero. Keep them on the same manifest revision.
        const snapshot = createMintmarkSnapshotLoader(async url => {
            const response = await fetchImpl(url, {
                cache: url.endsWith("/manifest.json") ? "no-cache" : "default", signal
            });
            if (!response.ok) throw Object.assign(new Error(`刻印資料下載失敗（${response.status}）`), { status: response.status });
            return response.json();
        }, { baseUrl });
        const { records } = await snapshot.lists(MINTMARK_CATEGORIES);
        if (!records.length || records.some(record => record.id <= 0 || !record.name.trim())
            || new Set(records.map(record => record.id)).size !== records.length) {
            throw new Error("刻印搜尋索引不完整");
        }
        const rows = records.sort((a, b) => b.id - a.id);
        let find;
        return {
            search(_key, query, { simplified, offset, limit }) {
                find ??= createTrainingPetIndex(rows, simplified);
                const matches = query.trim() ? find(query) : [];
                return { records: matches.slice(offset, offset + limit), more: matches.length > offset + limit };
            }
        };
    }, { timeout: 8000 }).catch(() => {
        // A later attempt gets a fresh manifest if the current file disappeared.
        pending = undefined;
        return null;
    });
}

const PREVIEW_KEY = "seerinfo:home-search:preview:v1";
const PREVIEW_TTL = 30000;
const canCarry = key => ["pet", "skin", "mintmark", "suit"].includes(key);

// One handoff on navigation, not a history of what the user types. Don't pass
// expanded API objects, incomplete first pages or icon URLs through storage.
export function saveSearchPreview(query, scope, pages) {
    try {
        const groups = {};
        for (const [key, { records, more }] of pages) {
            if (!canCarry(key) || more || records.length > 4) continue;
            groups[key] = records.map(({ id, name, resource_id, pet }) => key === "skin"
                ? { id, name, resource_id, pet: { id: pet?.id } }
                : { id, name });
        }
        sessionStorage.setItem(PREVIEW_KEY, JSON.stringify({ query, scope, time: Date.now(), groups }));
    } catch { /* Storage is optional, e.g. in private browsing. */ }
}

export function takeSearchPreview(query, scope) {
    const pages = new Map();
    try {
        const raw = sessionStorage.getItem(PREVIEW_KEY);
        if (!raw) return pages;
        sessionStorage.removeItem(PREVIEW_KEY);
        const saved = JSON.parse(raw);
        const age = Date.now() - saved.time;
        if (saved.query !== query || saved.scope !== scope || !Number.isFinite(age) || age < 0 || age > PREVIEW_TTL) return pages;
        for (const [key, records] of Object.entries(saved.groups)) {
            if (!canCarry(key) || (scope !== "all" && scope !== key)) continue;
            if (Array.isArray(records) && records.length <= 4 && records.every(record =>
                Number.isSafeInteger(record?.id) && record.id > 0 && typeof record.name === "string"
                && record.name.trim() && !record.is_hidden)) {
                pages.set(key, { records, more: false });
            }
        }
    } catch { /* Missing, invalid or inaccessible handoff: perform a fresh search. */ }
    return pages;
}
