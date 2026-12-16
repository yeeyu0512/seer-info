import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { preparePetCatalog } from './prepare-pet-catalog.mjs';
import { hasEffectLookup, prepareEffectLookup } from './prepare-effect-lookup.mjs';

const local = new URL('../tmp/pet-data/', import.meta.url);
const bundled = new URL('../data/', import.meta.url);

export async function activePetData(root = local) {
    try {
        const slot = await readFile(new URL('active', root), 'utf8');
        if (slot === 'a' || slot === 'b') return new URL(slot + '/', root);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    return null;
}

export async function ensurePetData({
    root = local, fallback = bundled, getJson, build = prepareEffectLookup, log = console,
} = {}) {
    const current = await activePetData(root) ?? fallback;
    // Only switch the server to the inactive slot after both datasets are complete.
    const slot = current.href === new URL('a/', root).href ? 'b' : 'a';
    const next = new URL(slot + '/', root);
    try {
        await mkdir(next, { recursive: true });
        const path = new URL('pet-catalog.json', current);
        const output = new URL('pet-catalog.json', next);
        const { sourceCommit } = await preparePetCatalog({ path, output, getJson, log });
        const complete = dir => hasEffectLookup(new URL('effect-lookup/', dir), sourceCommit);
        const previous = await readFile(path, 'utf8').then(JSON.parse).catch(() => null);
        if (previous?.sourceCommit === sourceCommit && await complete(current)) {
            log.info('本機精靈詳情、技能與魂印快照已是相同版本。');
            return current;
        }
        await build(next);
        if (!await complete(next)) throw Error('詳情快照不完整');
        const temp = new URL('active.tmp', root);
        await writeFile(temp, slot);
        await rename(temp, new URL('active', root));
        log.info('已更新本機精靈詳情、技能與魂印快照。');
        return next;
    } catch (error) {
        log.warn('精靈快照同步失敗，保留原有資料。' + error.message);
        return current;
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await ensurePetData();
}
