import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const source = 'https://www.61.com.tw/seer_df/news/more';
const origin = new URL(source).origin;
const published = 'https://seerinfo.app/data/official-news.json';
const file = new URL('../data/official-news.json', import.meta.url);
const clean = text => text.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').trim();
const validTitle = title => typeof title === 'string' && /^\d{1,2}月\d{1,2}日(?:維護與)?活動更新公告$/.test(title.replace(/\s+/g, ''));
const validTimestamp = timestamp => typeof timestamp === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(timestamp) && Number.isFinite(Date.parse(timestamp));
const sortNewest = (a, b) => b.publishedAt.localeCompare(a.publishedAt);

function announcementUrl(value, base = source) {
    const url = new URL(value, base);
    if (url.origin !== origin || !url.pathname.startsWith('/seer_df/news/page/')
        || url.pathname === '/seer_df/news/page/' || url.username || url.password) throw Error('Invalid announcement URL');
    return url.href;
}

export function validateOfficialNews(value) {
    if (value?.source !== source || typeof value.fetchedAt !== 'string' || !Number.isFinite(Date.parse(value.fetchedAt))
        || !Array.isArray(value.items) || !value.items.length || value.items.length > 12) throw Error('Invalid official news snapshot');
    const seen = new Set();
    for (const item of value.items) {
        if (!validTitle(item?.title) || !validTimestamp(item.publishedAt)
            || item.date !== item.publishedAt.slice(5, 10).replace('-', '/')
            || typeof item.url !== 'string' || item.url !== announcementUrl(item.url)
            || seen.has(item.url)) throw Error('Invalid official news announcement');
        seen.add(item.url);
    }
    return { source, fetchedAt: value.fetchedAt, items: [...value.items].sort(sortNewest) };
}

export async function readOfficialNews({ fetcher = fetch, now = new Date() } = {}) {
    const items = new Map();
    const visited = new Set();
    let page = source;
    const deadline = AbortSignal.timeout(45000);
    // Bound the crawl and never publish a partially fetched archive on request/parse failure.
    while (page && visited.size < 20 && items.size < 12) {
        const address = new URL(page);
        if (address.origin !== origin || !address.pathname.startsWith('/seer_df/news/more')) throw Error('Invalid pagination URL');
        if (visited.has(page)) throw Error('Repeated pagination URL');
        visited.add(page);
        const response = await fetcher(page, { signal: AbortSignal.any([deadline, AbortSignal.timeout(15000)]) });
        if (!response.ok) throw Error('Official news HTTP ' + response.status);
        const html = await response.text();
        const rows = [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>\s*<h1>([\s\S]*?)<\/h1>\s*<h4>([\s\S]*?)<\/h4>\s*<\/a>/g)];
        if (!rows.length) throw Error('Official list layout changed');
        for (const row of rows) {
            const title = clean(row[2]);
            if (!validTitle(title)) continue;
            const url = announcementUrl(row[1], page);
            const issuedAt = clean(row[3]).match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)?.[0];
            if (!issuedAt) throw Error('Invalid announcement date');
            items.set(url, { title, url, date: issuedAt.slice(5, 10).replace('-', '/'), publishedAt: issuedAt.replace(' ', 'T') + '+08:00' });
        }
        const next = html.match(/<a\b[^>]*href="([^"]+)"[^>]*>\s*下一頁\s*<\/a>/)?.[1];
        page = next ? new URL(next, page).href : null;
    }
    if (!items.size) throw Error('No update announcements found');
    return validateOfficialNews({ source, fetchedAt: now.toISOString(), items: [...items.values()].sort(sortNewest).slice(0, 12) });
}

async function readPublished(fetcher) {
    const response = await fetcher(published, { signal: AbortSignal.timeout(12000), headers: { 'Cache-Control': 'no-cache' } });
    if (!response.ok) throw Error('Published official news HTTP ' + response.status);
    return validateOfficialNews(await response.json());
}

export async function prepareOfficialNews({ target = file, fetcher = fetch, now = new Date(), log = console } = {}) {
    const [fresh, live, local] = await Promise.allSettled([
        readOfficialNews({ fetcher, now }),
        readPublished(fetcher),
        readFile(target, 'utf8').then(JSON.parse).then(validateOfficialNews)
    ]);
    let snapshot;
    if (fresh.status === 'fulfilled') {
        // Keep known announcements even if the official list briefly serves a shorter or older archive.
        const rows = [local.value, live.value, fresh.value].flatMap(entry => entry?.items || []);
        const items = [...new Map(rows.map(item => [item.url, item])).values()].sort(sortNewest).slice(0, 12);
        snapshot = { ...fresh.value, items };
    } else {
        log.warn('Official news source unavailable: ' + fresh.reason.message);
        if (live.status === 'fulfilled' && local.status === 'fulfilled') {
            snapshot = Date.parse(local.value.items[0].publishedAt) > Date.parse(live.value.items[0].publishedAt) ? local.value : live.value;
        } else snapshot = live.value ?? local.value;
        if (!snapshot) throw Error('No validated official news fallback; existing file was not changed.');
        log.warn('Keeping validated official news from ' + snapshot.fetchedAt);
        if (snapshot === local.value) return snapshot;
    }
    const temporary = new URL(target.href + '.tmp');
    await mkdir(new URL('./', target), { recursive: true });
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n');
    await rename(temporary, target);
    log.info('Saved ' + snapshot.items.length + ' official news announcements.');
    return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await prepareOfficialNews();
