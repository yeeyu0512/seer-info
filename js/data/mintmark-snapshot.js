import { MINTMARK_CATEGORIES, decodeMintmarkList, validateMintmarkFull, validateMintmarkManifest } from './mintmark-snapshot-format.js';

const BASE = new URL('../../data/mintmarks/', import.meta.url);
const PUBLISHED_BASE = new URL('https://seerinfo.app/data/mintmarks/');
export function mintmarkCategories(type = '3', showExclusive = false) {
    const result = type === 'all' ? ['general', 'ability', 'skill'] : type === '0' ? ['ability'] : type === '1' ? ['skill'] : ['general'];
    if (showExclusive && (type === 'all' || type === '3')) result.push('exclusive');
    return result;
}

export function createMintmarkSnapshotLoader(fetchJson = async url => {
    const response = await fetch(url, { cache: url.endsWith('manifest.json') ? 'no-cache' : 'default', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Object.assign(new Error(`刻印資料下載失敗（${response.status}），若網站剛更新請重新整理。`), { status: response.status });
    return response.json();
}, { baseUrl = BASE } = {}) {
    let base = new URL(baseUrl);
    const localPreview = base.hostname === 'localhost' || base.hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(base.hostname);
    let manifestPending;
    const requests = new Map();
    async function readManifest() {
        try {
            return validateMintmarkManifest(await fetchJson(new URL('manifest.json', base).href));
        } catch (error) {
            // Go Live serves repository files without npm dev's data mapping.
            // Pin all subsequent files to the published manifest's origin too.
            if (!localPreview || error.status !== 404 || base.origin === PUBLISHED_BASE.origin) throw error;
            const published = validateMintmarkManifest(await fetchJson(new URL('manifest.json', PUBLISHED_BASE).href));
            base = PUBLISHED_BASE;
            return published;
        }
    }
    function manifest() {
        return manifestPending ??= readManifest()
            .catch(error => { manifestPending = null; throw error; });
    }
    async function partition(category, kind) {
        if (!MINTMARK_CATEGORIES.includes(category)) throw new Error('刻印分類無效');
        const info = await manifest();
        const entry = info.categories[category][kind];
        if (!requests.has(entry.file)) requests.set(entry.file, fetchJson(new URL(entry.file, base).href).then(data => {
            const records = kind === 'list' ? decodeMintmarkList(data, category) : validateMintmarkFull(data, category);
            if (records.length !== entry.count || new Set(records.map(item => item.id)).size !== records.length) throw new Error('刻印資料不完整');
            return records;
        }).catch(error => { requests.delete(entry.file); throw error; }));
        return requests.get(entry.file);
    }
    async function fullRecords(categories) {
        const groups = await Promise.all(categories.map(category => partition(category, 'full')));
        return groups.flat();
    }
    return {
        manifest,
        fullRecords,
        async lists(categories) {
            const [info, ...groups] = await Promise.all([manifest(), ...categories.map(category => partition(category, 'list'))]);
            return { series: info.series, records: groups.flat() };
        },
        async byIds(ids) {
            const wanted = new Set(ids.filter(id => id != null));
            if (!wanted.size) return new Map();
            const info = await manifest();
            // Older manifests only expose membership through the compact lists.
            const groups = await Promise.allSettled(MINTMARK_CATEGORIES.map(async category => {
                const ids = info.categories[category].full.ids;
                const matches = ids ? ids.some(id => wanted.has(id))
                    : (await partition(category, 'list')).some(item => wanted.has(item.id));
                if (!matches) return [];
                return (await partition(category, 'full')).filter(item => wanted.has(item.id));
            }));
            // A missing partition only requires remote fallback for its own IDs.
            const records = groups.flatMap(group => group.status === 'fulfilled' ? group.value : []);
            return new Map(records.map(item => [item.id, item]));
        },
        async complete(matches) {
            const ids = new Set(matches.map(item => item.id));
            const categories = [...new Set(matches.map(item => item.type?.id === 0 ? 'ability' : item.type?.id === 1 ? 'skill' : item.is_exclusive ? 'exclusive' : 'general'))];
            const records = await fullRecords(categories);
            const byId = new Map(records.filter(item => ids.has(item.id) && !item.is_hidden).map(item => [item.id, item]));
            if (byId.size !== ids.size) throw new Error('刻印完整資料不齊，請重試。');
            return matches.map(item => byId.get(item.id));
        },
    };
}

export const mintmarkSnapshot = createMintmarkSnapshotLoader();
