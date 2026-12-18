const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = process.cwd();
const server = http.createServer((req, res) => {
    const file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
    const target = fs.existsSync(file) && fs.statSync(file).isDirectory() ? path.join(file, 'index.html') : file;
    if (!fs.existsSync(target)) { res.writeHead(404); return res.end(); }
    res.setHeader('Content-Type', ({ '.json': 'application/json', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ico': 'image/x-icon', '.png': 'image/png', '.webp': 'image/webp' })[path.extname(target)] || 'application/octet-stream');
    res.end(fs.readFileSync(target));
});

// Replay the reported preview → Enter → same-query resubmit. Keep the real
// catalog and app, simulating only upstream responses and one local outage.
async function checkSearchRecovery(page, base) {
    const calls = [];
    let outage = false;
    await page.route('**/tmp/pet-data/active', route => route.fulfill({ status: 404 }));
    await page.route('**/data/pet-catalog.json', route => outage
        ? route.fulfill({ status: 503 }) : route.continue());
    await page.route('https://api.seerapi.com/v1/**', route => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('name') !== '格劳瑞') return route.fallback();
        const kind = url.pathname.split('/')[2], offset = Number(url.searchParams.get('offset'));
        calls.push(kind + ':' + offset);
        if (kind === 'pet_skin') return route.fulfill({ status: 503 });
        const limit = Number(url.searchParams.get('limit'));
        const count = kind === 'mintmark' ? (outage ? 13 : 3) : 0;
        const items = Array.from({ length: count }, (_, i) => ({ id: i + 1, name: '格劳瑞刻印' + i }));
        return route.fulfill({ json: { count, results: items.slice(offset, offset + limit), next: offset + limit < count ? 'next' : null } });
    });

    const input = page.locator('#home-search-input');
    const done = page.locator('#home-search-results[aria-busy="false"]');
    await page.goto(base + '/index.html');
    await input.fill('格勞瑞');
    await done.locator('.home-search-all-results').waitFor();
    const previewCount = await done.locator('li a').count();
    assert.ok(previewCount >= 9);
    assert.deepEqual([...calls].sort(), ['mintmark:0', 'suit:0']);
    await input.press('Enter');
    await page.waitForURL('**/result.html?**');
    await done.locator('a[href="skin.html?id=866"]').waitFor();
    assert.ok(await done.locator('li a').count() >= previewCount);
    assert.equal(calls.length, 2, 'complete preview groups must not re-query SeerAPI on navigation');

    outage = true;
    await input.press('Enter');
    await done.getByRole('button', { name: '重試皮膚' }).waitFor();
    assert.equal(await done.locator('.home-search-no-match').count(), 0);
    assert.deepEqual(calls.slice(2).sort(), ['mintmark:0', 'pet:0', 'pet_skin:0', 'suit:0']);
    await done.getByRole('button', { name: '載入更多刻印' }).click();
    const expanded = done.locator('a[href="mintmark.html?id=13"]');
    await expanded.waitFor();
    outage = false;
    await done.getByRole('button', { name: '重試皮膚' }).click();
    await done.locator('a[href="skin.html?id=866"]').waitFor();
    assert.equal(await expanded.count(), 1, 'recovery keeps the expanded category');
    assert.equal(await done.locator('.home-search-retry').count(), 0);
    assert.deepEqual(calls.slice(6), ['mintmark:12'], 'retry reuses the recovered snapshot without touching other categories');
}


async function checkMintmarkSearch(page, base) {
    const { bundle, fixtureRecords } = await import('../tests/helpers/mintmark-fixture.mjs');
    const { manifest, files } = bundle('2026-12-11T10:00:00Z', [
        ...fixtureRecords, ...Array.from({ length: 16 }, (_, i) => ({
            id: 40526 + i, name: i ? '弗里德·印' + i : '弗里德',
            type: { id: [3, 3, 0, 1][i % 4] }, is_exclusive: i % 4 === 1
        }))
    ]);
    const calls = [];
    let mode = 'local', remoteCalls = 0;
    await page.route('**/data/mintmarks/**', route => {
        const url = new URL(route.request().url()), file = url.pathname.split('/').at(-1);
        calls.push({ origin: url.origin, file });
        if (mode === 'go-live' && url.origin === base) return route.fulfill({ status: 404 });
        if (mode === 'bad-shard' && file.startsWith('skill-list.')) return route.fulfill({ status: 503 });
        assert(!file.includes('-full.'), 'global search must not download detail shards');
        if (file === 'manifest.json') return route.fulfill({ json: manifest });
        assert(files.has(file), 'load only lists in this generation');
        return route.fulfill({ contentType: 'application/json', body: files.get(file) });
    });
    await page.route('https://api.seerapi.com/v1/mintmark**', route => {
        remoteCalls++;
        return route.fulfill({ status: 503 });
    });

    const input = page.locator('#home-search-input');
    const done = page.locator('#home-search-results[aria-busy="false"]');
    const list = done.locator('a[href^="mintmark.html?id="]');
    const result = (query, scope = 'mintmark') => base + '/result.html?q=' + encodeURIComponent(query) + '&scope=' + scope;
    await page.goto(result('競技池', 'tools'));
    await done.getByRole('button', { name: '競技池' }).waitFor();
    assert.equal(calls.length, 0, 'unrelated search does not load the mintmark manifest');
    await page.goto(base + '/index.html');
    await page.locator('#home-search-scope-trigger').click();
    await page.locator('#home-search-scope-options [data-value="mintmark"]').click();
    assert.equal(calls.length, 0, 'idle or focusing the form does not load any shards');
    await input.fill('弗里德');
    await list.first().waitFor();
    assert.equal(await list.count(), 4);
    assert.equal(await list.first().getAttribute('href'), 'mintmark.html?id=40526');
    assert.equal(calls.length, 5);
    await input.press('Enter');
    await page.waitForURL('**/result.html?**');
    const more = done.getByRole('button', { name: '載入更多刻印' });
    await more.waitFor();
    assert.equal(await list.count(), 12);
    const beforeMore = calls.length;
    await more.click();
    await more.waitFor({ state: 'detached' });
    assert.equal(await list.count(), 16);
    assert.equal(calls.length, beforeMore, 'pagination must use the same index');
    assert.equal(remoteCalls, 0);

    mode = 'go-live';
    const beforeGoLive = calls.length;
    await page.goto(result('４０５２６'));
    await list.first().waitFor();
    assert.equal(await list.count(), 1);
    assert.equal(await list.first().getAttribute('href'), 'mintmark.html?id=40526');
    assert.deepEqual(calls.slice(beforeGoLive).map(call => call.origin), [base, ...Array(5).fill('https://seerinfo.app')]);
    assert.equal(remoteCalls, 0);
    assert.equal(await list.locator('img').count(), 0);

    mode = 'bad-shard';
    await page.goto(result('弗里德'));
    const retry = done.getByRole('button', { name: '重試刻印' });
    await retry.waitFor();
    assert.equal(remoteCalls, 1);
    assert.equal(await list.count(), 0, 'never show an incomplete snapshot as the whole category');
    assert.equal(await done.locator('.home-search-no-match').count(), 0, 'missing data is not a valid empty result');
    mode = 'local';
    await retry.click();
    await list.first().waitFor();
    assert.equal(await list.count(), 12);
    assert.equal(remoteCalls, 1);
}

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    try {
        const context = await browser.newContext({ colorScheme: process.env.SMOKE_THEME || 'light', viewport: { width: 1440, height: 1100 }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
        const page = await context.newPage(), errors = [];
        // Keep API checks repeatable offline. LIVE_SEARCH=1 exercises the real service.
        if (!process.env.LIVE_SEARCH) {
            await context.route('https://**/*', route => {
                const url = new URL(route.request().url());
                if (url.href.includes('@supabase')) return route.fulfill({ contentType: 'text/javascript', body: 'window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}})};' });
                if (url.href.includes('opencc-js')) return route.fulfill({ contentType: 'text/javascript', body:
                    `export const Converter = ({ to }) => value => to === "cn"
                        ? value.replaceAll("譜", "谱").replaceAll("勞", "劳")
                        : value.replaceAll("谱", "譜").replaceAll("劳", "勞");` });
                if (url.hostname !== 'api.seerapi.com') return route.abort();
                const [, , kind, id] = url.pathname.split('/');
                const pet = { id: 5000, name: '譜尼', type: { id: 1 } };
                if (id) return kind === 'pet' && id === '5000' ? route.fulfill({ json: pet }) : route.fulfill({ status: 404 });
                const records = { pet: [pet], pet_skin: [{ id: 12, name: '譜尼皮膚' }] };
                const results = url.searchParams.get('name') === '譜尼' ? records[kind] || [] : [];
                return route.fulfill({ json: { results, count: results.length, next: null } });
            });
        }
        page.on('pageerror', error => errors.push(error.message));
        const selectScope = async value => {
            await page.locator('#home-search-scope-trigger').click();
            await page.locator(`#home-search-scope-options [data-value="${value}"]`).click();
        };
        let release;
        const pending = new Promise(resolve => { release = resolve; });
        await page.route('**/home-banner-*.webp', async route => { await pending; await route.continue(); });
        await page.goto(base + '/index.html', { waitUntil: 'domcontentloaded' });
        const stage = page.locator('.home-carousel-stage');
        const loading = stage.locator('.home-carousel-slide:not([hidden]) .home-carousel-placeholder');
        await loading.waitFor();
        for (const scheme of ['dark', 'light']) {
            await page.emulateMedia({ colorScheme: scheme });
            await page.waitForFunction(value => document.documentElement.dataset.theme === value, scheme);
            assert.equal(await stage.evaluate(el => getComputedStyle(el).backgroundColor),
                scheme === 'dark' ? 'rgb(30, 49, 69)' : 'rgb(231, 239, 246)');
        }
        await page.emulateMedia({ colorScheme: process.env.SMOKE_THEME || 'light' });
        release();
        await loading.waitFor({ state: 'hidden' });
        const pages = page.locator('[data-carousel-pages] button');
        const total = await pages.count();
        assert.ok(total > 1);
        const checkSlide = async index => {
            assert.equal(await page.locator('[data-carousel-count]').textContent(), index + ' / ' + total);
            await stage.locator('.home-carousel-slide:not([hidden]) img').evaluate(img => img.decode());
        };
        const pause = page.locator('[data-carousel-pause]');
        assert.equal(await pause.textContent(), '播放輪播');
        await pause.click();
        assert.equal(await pause.textContent(), '暫停輪播');
        await pause.click();
        await page.locator('[data-carousel-prev]').click();
        await checkSlide(total);
        await page.locator('[data-carousel-next]').click();
        await checkSlide(1);
        await pages.first().press('ArrowRight');
        await checkSlide(2);
        await pages.first().click();
        await stage.dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: 200, clientY: 50 }] });
        await stage.dispatchEvent('touchend', { changedTouches: [{ identifier: 1, clientX: 100, clientY: 52 }] });
        await checkSlide(2);
        await pages.first().click();
        await page.waitForFunction(() => document.querySelectorAll(".home-update-log h3").length === 4);
        await page.locator('#open-changelog-link').click();
        await page.waitForURL('**/changelog.html');
        const latestLog = page.locator('#changelog-timeline > li').first();
        await latestLog.waitFor();
        assert.equal(await latestLog.locator('details').getAttribute('open'), '');
        const entries = JSON.parse(fs.readFileSync(path.join(root, 'data/changelog.json'), 'utf8')).entries;
        const latestMonth = entries.map(entry => entry.date).sort().at(-1).slice(0, 7);
        assert.equal(await page.locator('#changelog-timeline > li').count(), entries.filter(entry => entry.date.startsWith(latestMonth)).length);
        const grouped = entries.find(entry => entry.details.some(item => typeof item === 'object'));
        const month = page.locator(`#changelog-months [data-month="${grouped.date.slice(0, 7)}"]`);
        if (grouped.date.slice(0, 7) !== latestMonth) {
            await month.locator('summary').click();
            assert.ok(await month.locator('.changelog-month-timeline > li').count());
        }
        const groupRow = page.locator(`[data-update-date="${grouped.date}"]`);
        const nestedList = groupRow.locator('.changelog-body > .changelog-details');
        const expectedGroups = grouped.details.filter(item => typeof item === 'object');
        assert.equal(await nestedList.locator(':scope > li').count(), grouped.details.length);
        assert.deepEqual(await nestedList.locator(':scope > li > .changelog-group-label').allTextContents(), expectedGroups.map(group => group.text));
        assert.equal(await nestedList.locator(':scope > li > ul > li').count(), expectedGroups.reduce((count, group) => count + group.details.length, 0));
        const olderLog = page.locator('#changelog-timeline > li').nth(1);
        assert.equal(await olderLog.locator('details').getAttribute('open'), null);
        assert.ok(await olderLog.locator('.changelog-details > li').count(), 'legacy flat entries still render');
        await olderLog.locator('summary').focus();
        await page.keyboard.press('Enter');
        assert.equal(await olderLog.locator('details').getAttribute('open'), '');
        for (const width of [1440, 390, 320]) {
            await page.setViewportSize({ width, height: 1000 });
            assert.equal(await page.locator('#changelog-section').evaluate(node => node.scrollWidth <= node.clientWidth), true, 'nested bullets fit the viewport');
        }
        assert.equal(await page.locator('#changelog-section a').count(), 0, 'links are not repeated in the log panel');
        const oldDate = await olderLog.getAttribute('data-update-date');
        await page.goto(base + '/changelog.html#update-' + oldDate);
        await page.reload();
        await latestLog.locator('details[open]').waitFor();
        assert.equal(await olderLog.locator('details').getAttribute('open'), null);
        await page.locator('.site-header a.logo').click();
        await page.waitForURL('**/index.html');
        await page.setViewportSize({ width: 1440, height: 1100 });
        for (const [opener, modal, field, close] of [
            ['#home-search-open', '#home-search-dialog', '#home-search-input', '#home-search-close'],
            ['#open-player-lookup', '#player-lookup-dialog', '#player-lookup-mimi-id', '#close-player-lookup']
        ]) {
            const search = opener === '#home-search-open';
            await page.setViewportSize({ width: search ? 900 : 1440, height: 1000 });
            await page.goto(base + (search ? '/about.html' : '/index.html'));
            await page.locator(opener).click();
            await page.locator(field).fill('20000001234567');
            const inputBox = await page.locator(field).boundingBox();
            const dialogBox = await page.locator(modal).boundingBox();
            const outside = { x: dialogBox.x + dialogBox.width + 12, y: inputBox.y + inputBox.height / 2 };
            await page.mouse.move(inputBox.x + 12, outside.y);
            await page.mouse.down();
            await page.mouse.move(outside.x, outside.y, { steps: 12 });
            await page.mouse.up();
            assert.equal(await page.locator(modal).isVisible(), true, `${modal}: dragging a text selection outside must not close the dialog`);
            assert.equal(await page.locator(field).evaluate(input => input.selectionEnd > input.selectionStart), true, 'text was selected');
            await page.mouse.click(outside.x, outside.y);
            await page.locator(modal).waitFor({ state: 'hidden' });
            await page.locator(opener).click();
            await page.locator(close).click();
            await page.locator(modal).waitFor({ state: 'hidden' });
            await page.locator(opener).click();
            await page.keyboard.press('Escape');
            await page.locator(modal).waitFor({ state: 'hidden' });
        }
        let playerResponse;
        const playerApi = '**/api/tw/player/query';
        await page.route(playerApi, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(playerResponse) }));
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            await page.locator('#open-player-lookup').click();
            for (const [online, lastLogin, expected] of [
                [false, 1704067200, '最後登入：2024/01/01 08:00:00（台灣時間）'],
                [false, undefined, '最後登入：未知'],
                [true, 1704067200, ''],
                [false, 1704067200, '最後登入：2024/01/01 08:00:00（台灣時間）']
            ]) {
                playerResponse = { user_id: 123, nickname: '測試玩家', online, last_login_time: lastLogin,
                    server: online ? 1707 : null, sport: {}, wild: {}, pets: { primary: [], secondary: [] } };
                await page.locator('#player-lookup-mimi-id').fill('123');
                const response = page.waitForResponse(r => r.url().endsWith('/api/tw/player/query'));
                await page.locator('#lookup-submit').click();
                await response;
                await page.waitForFunction(text => document.querySelector('#player-last-login').textContent === text, expected);
                assert.equal(await page.locator('#player-last-login').isVisible(), !online);
                assert.equal(await page.locator('#player-server').isVisible(), online);
                assert.equal(await page.locator('#player-lookup-dialog').evaluate(node => node.scrollWidth <= node.clientWidth), true);
            }
            await page.locator('#close-player-lookup').click();
        }
        await page.unroute(playerApi);
        await page.setViewportSize({ width: 1440, height: 1100 });
        fs.mkdirSync(path.join(root, 'artifacts', 'home-search'), { recursive: true });
        await page.locator('#portal-search #home-search-input').click();
        await page.locator('#home-search-input').fill('競技池');
        await selectScope('suit');
        await page.locator('.home-search-empty strong').getByText('找不到「競技池」的套裝結果', { exact: true }).waitFor();
        await page.screenshot({ path: path.join(root, 'artifacts/home-search/empty-results.png') });
        await page.locator('#home-search-scope-trigger').click();
        assert.equal(await page.locator('#home-search-scope-options').isVisible(), true);
        await page.screenshot({ path: path.join(root, 'artifacts/home-search/category-menu.png') });
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#home-search-scope-options').isVisible(), false);
        assert.equal(await page.locator('#portal-matches').isVisible(), true, 'Escape closes category menu first');
        await page.locator('.home-search-empty button').getByText('搜尋全部分類', { exact: true }).click();
        await page.locator('#home-search-results button').getByText('競技池', { exact: true }).waitFor();
        await page.waitForFunction(() => document.querySelector('#home-search-results').getAttribute('aria-busy') === 'false');
        assert.equal(await page.locator('.home-search-empty').count(), 0);
        await page.locator('#home-search-scope-trigger').press('ArrowDown');
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('#home-search-scope').inputValue(), 'tools');
        await page.locator('#home-search-clear').click();
        await selectScope('all');
        await page.keyboard.press('Escape');

        await page.locator('.home-carousel img').first().evaluate(img => img.decode());
        await page.screenshot({ path: path.join(root, 'artifacts/home-search/desktop-home.png'), fullPage: true });
        const panelTop = await page.locator('.home-carousel').evaluate(node => node.getBoundingClientRect().top);
        await page.locator('#portal-search #home-search-input').click();
        await page.locator('#home-search-input').fill('譜尼');
        await page.locator('#home-search-results a[href="pet.html?id=5000"]').waitFor();
        await page.waitForFunction(() => document.querySelector('#home-search-results').getAttribute('aria-busy') === 'false');
        assert.equal(await page.locator('#home-search-results a[href="pet.html?id=5000"]').count(), 1, 'search returns the matching pet');
        assert.equal(await page.locator('#home-search-results a[href*="skin.html"]').count() > 0, true, 'search returns skins');
        assert.equal(await page.locator('.home-search-all-results').textContent(), '查看全部搜尋結果');
        fs.mkdirSync(path.join(root, 'artifacts', 'home-search'), { recursive: true });
        await page.locator('.home-carousel img').first().evaluate(img => img.decode());
        await page.screenshot({ path: path.join(root, 'artifacts/home-search/desktop.png'), fullPage: true });
        assert.equal(await page.locator('.home-carousel').evaluate(node => node.getBoundingClientRect().top), panelTop, 'search results do not move the home panels');
        for (const width of [1440, 390, 320]) {
            await page.setViewportSize({ width, height: 1000 });
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `no overflow at ${width}`);
            const boxes = await page.locator('#home-search-form').evaluate(form => [...form.children].map(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }; }));
            assert.equal(boxes.every(box => box.x >= 0 && box.right <= width), true, 'search controls fit');
            assert.equal(await page.locator('#portal-matches').evaluate(node => node.scrollWidth <= node.clientWidth), true, 'inline results have no horizontal overflow');
            if (width === 390) await page.screenshot({ path: path.join(root, 'artifacts/home-search/mobile.png'), fullPage: true });
        }
        await page.setViewportSize({ width: 1440, height: 1100 });
        await page.locator('#home-search-clear').click();
        assert.equal(await page.locator('#home-search-results').isVisible(), false);
        await selectScope('tools');
        await page.locator('#home-search-input').fill('屬性克制');
        await page.locator('#home-search-results button').getByText('屬性克制', { exact: true }).click();
        await page.waitForURL('**/types.html');
        await page.locator('#type-chart-section').waitFor();
        await page.locator('#portal-search #home-search-input').click();
        assert.equal(await page.locator('#portal-search').isVisible(), true, 'search opens from type calculator');
        await selectScope('pet');
        await page.locator('#home-search-input').fill('5000');
        await page.locator('#portal-search #home-search-results[aria-busy="false"] a[href="pet.html?id=5000"]').waitFor({ timeout: 6000 });
        assert.equal(await page.locator('.home-search-all-results').count(), 0, 'single match links directly to the pet');
        await page.locator('#portal-search .home-search-submit').click();
        await page.waitForURL('**/result.html?q=5000&scope=pet');
        await page.locator('#search-page #home-search-results a[href="pet.html?id=5000"]').waitFor();
        await page.locator('#home-search-results a[href="pet.html?id=5000"]').click();
        await page.waitForURL('**/pet.html?id=5000');
        await page.locator('#seer-lookup-section').waitFor({ state: 'visible' });
        await page.locator('#portal-search #home-search-input').click();
        assert.equal(await page.locator('#portal-search').isVisible(), true, 'search opens from pet encyclopedia');
        await selectScope('suit');
        // Controlled failures and out-of-order completion must not overwrite a newer query.
        await page.route('https://api.seerapi.com/v1/suit?**', async route => {
            const query = new URL(route.request().url()).searchParams.get('name');
            if (query === 'failure') return route.fulfill({ status: 503, body: '{}' });
            if (query === 'slow') await new Promise(resolve => setTimeout(resolve, 600));
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ results: query === 'empty' ? [] : [{ id: 300, name: query }], next: null }) });
        });
        for (const [query, expected] of [['empty', '找不到符合'], ['failure', '暫時無法查詢']]) {
            await page.locator('#home-search-input').fill(query);
            await page.waitForFunction(text => document.querySelector('#home-search-status').textContent.includes(text), expected);
        }
        const slow = page.waitForRequest(r => new URL(r.url()).searchParams.get('name') === 'slow');
        await page.locator('#home-search-input').fill('slow');
        await slow;
        await page.locator('#home-search-input').fill('new');
        await page.locator('#home-search-results a').getByText('new', { exact: true }).waitFor();
        await page.waitForTimeout(700);
        assert.equal(await page.locator('#home-search-results a').getByText('slow', { exact: true }).count(), 0);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#portal-matches').isVisible(), false);
        await page.waitForFunction(() => document.activeElement.id === 'home-search-input');
        await page.setViewportSize({ width: 800, height: 1000 });
        await page.locator('[data-main-target="about"]').click();
        await page.waitForURL('**/about.html');
        await page.locator('#home-search-open').click();
        await page.locator('#home-search-dialog').waitFor();
        await page.locator('#home-search-input').fill('5000');
        await page.locator('#home-search-input').press('Enter');
        await page.waitForURL('**/result.html?q=5000');
        await page.locator('#search-page #home-search-input').waitFor();
        assert.equal(await page.locator('#search-page #home-search-input').inputValue(), '5000');
        await page.locator('.logo').click();
        for (const width of [1440, 1024, 800, 761, 760, 390, 320]) {
            await page.setViewportSize({ width, height: 1000 });
            await page.locator('#portal-search #home-search-input').waitFor();
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `header fits at ${width}`);
            assert.equal(await page.locator('.header-inner').evaluate(node => {
                const boxes = [...node.children].filter(el => el.getBoundingClientRect().width).map(el => el.getBoundingClientRect());
                return boxes.every((a, i) => boxes.every((b, j) => i === j || a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1));
            }), true, `header controls do not overlap at ${width}`);
            if (width <= 760) {
                const controls = page.locator('.primary-main-tabs > :is(details,button):visible');
                assert.equal(await controls.count(), 4);
                const tops = await controls.evaluateAll(items => items.map(el => el.getBoundingClientRect().top + el.offsetHeight / 2));
                assert(Math.abs(tops[0] - tops[1]) < 2, 'catalog and tools share the navigation row');
                assert(Math.abs(tops[2] - tops[3]) < 2, 'theme and account share the action row');
                assert(tops[2] < tops[0], 'actions appear above navigation');
                for (const menu of ['encyclopedia-nav', 'tools-nav']) {
                    await page.locator(`#${menu} > summary`).click();
                    const menuBox = await page.locator(`#${menu} .admin-nav-menu`).boundingBox();
                    assert.equal(menuBox.x >= 0 && menuBox.x + menuBox.width <= width, true, 'dropdown stays on screen');
                    await page.keyboard.press('Escape');
                }
                await page.locator('#portal-search #home-search-input').click();
                assert.equal(await page.locator('#portal-search').isVisible(), true);
                await page.locator('#home-search-scope-trigger').click();
                const optionsBox = await page.locator('#home-search-scope-options').boundingBox();
                assert.equal(optionsBox.x >= 0 && optionsBox.x + optionsBox.width <= width && optionsBox.y >= 0 && optionsBox.y + optionsBox.height <= 1000, true, 'category popover fits the mobile viewport');
                await page.keyboard.press('Escape');
                assert.equal(await page.locator('#portal-search').isVisible(), true);
                await page.keyboard.press('Escape');
            }
            if (width === 390) {
                await page.setViewportSize({ width, height: 844 });
                await page.mouse.move(0, 500);
                await page.locator('.logo').focus();
                await page.locator('.logo').evaluate(node => node.blur());
                await page.screenshot({ path: path.join(root, 'artifacts/home-search/mobile-home.png'), fullPage: true });
                await page.screenshot({ path: path.join(root, 'artifacts/home-search/mobile-navigation.png') });
            }
        }
        if (!process.env.LIVE_SEARCH) {
            // Emulate browsers with AbortController but without newer AbortSignal APIs.
            await page.addInitScript(() => {
                delete AbortSignal.any;
                delete AbortSignal.timeout;
                delete AbortSignal.prototype.throwIfAborted;
            });
            await checkSearchRecovery(page, base);
            await checkMintmarkSearch(page, base);
        }
        assert.deepEqual(errors, []);
        console.log('PASS: search API, mintmark snapshot, grouped results, preview handoff, isolated retries, pagination, numeric lookup, tool routing, clear, empty/error states, stale requests and 1440/390/320px layout.');
    } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
