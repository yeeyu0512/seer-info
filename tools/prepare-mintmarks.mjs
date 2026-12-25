import { note, reused } from './sync-summary.mjs';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { decodeMintmarkList, MINTMARK_CATEGORIES } from '../js/data/mintmark-snapshot-format.js';
import { checkMintmarkFile, latestMintmarkRefresh, LOCAL_MINTMARKS, PUBLISHED_MINTMARKS,
    syncPublishedMintmarks } from './mintmark-files.mjs';
import { refreshMintmarkFiles } from './fetch-mintmarks.mjs';

export async function mintmarkListIds(manifest, getBody) {
    const groups = await Promise.all(MINTMARK_CATEGORIES.map(async category => {
        const entry = manifest.categories[category].list;
        const body = await getBody(entry.file);
        checkMintmarkFile(body, category, 'list', entry);
        return decodeMintmarkList(JSON.parse(body), category).map(row => row.id);
    }));
    return new Set(groups.flat());
}

export async function preparePublishedMintmarks({
    directory = LOCAL_MINTMARKS, source = PUBLISHED_MINTMARKS,
    now = new Date(), refreshRequested = false, sync = syncPublishedMintmarks, refresh = refreshMintmarkFiles,
    expectedNewIds = [], retainIds = [], weeklySourceCommit, log = console,
    readIds = (manifest, getBody = file => readFile(new URL(file, directory), 'utf8')) => mintmarkListIds(manifest, getBody),
} = {}) {
    let published;
    try { published = await sync({ directory, source }); }
    catch (error) {
        // Only an absent manifest permits first-publication bootstrap. A timeout,
        // malformed manifest or missing content file must stop publication.
        if (!error.manifestMissing) throw error;
    }
    const readPublishedIds = () => published ? readIds(published) : new Set();
    const necessaryIds = new Set([...expectedNewIds, ...retainIds]);
    const existingIds = necessaryIds.size ? await readPublishedIds() : new Set();
    const needsWeeklyRefresh = expectedNewIds.some(id => !existingIds.has(id));
    const ordinaryRefresh = !published || refreshRequested || new Date(published.fetchedAt) < latestMintmarkRefresh(now);
    if (!ordinaryRefresh && !needsWeeklyRefresh) {
        note('刻印使用排程內已發布版本 ' + published.fetchedAt);
        return existingIds;
    }
    let refreshedIds;
    try {
        await refresh({ directory, ...(needsWeeklyRefresh && weeklySourceCommit ? {
            fallbackSourceCommit: weeklySourceCommit, log
        } : {}), ...(necessaryIds.size ? { verifyBundle: async bundle => {
            refreshedIds = await readIds(bundle.manifest, file => bundle.files.get(file));
            if (expectedNewIds.some(id => !refreshedIds.has(id))) {
                throw Error('Mintmark source does not yet expose the entire new catalog batch');
            }
            if (!needsWeeklyRefresh && retainIds.some(id => existingIds.has(id) && !refreshedIds.has(id))) {
                throw Error('Mintmark refresh would hide a listed entry from the active weekly batch');
            }
        } } : {}) });
    } catch (error) {
        if (!published || !necessaryIds.size) throw error;
        reused('刻印 ' + error.message);
        log.warn('Keeping verified mintmark generation: ' + error.message);
        return existingIds;
    }
    note('刻印已更新');
    return refreshedIds ?? new Set();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await preparePublishedMintmarks({
        source: process.env.MINTMARK_SOURCE_URL || PUBLISHED_MINTMARKS,
        refreshRequested: process.env.MINTMARK_REFRESH === 'true',
    });
}
