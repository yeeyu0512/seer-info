const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
    const { createDevServer } = await import('./dev-server.mjs');
    const server = createDevServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let browser;
    try {
        browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
        fs.mkdirSync('artifacts/seerapi-status', { recursive: true });
        const latencyContext = await browser.newContext();
        let releaseCdn;
        const cdnWait = new Promise(resolve => { releaseCdn = resolve; });
        await latencyContext.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.href.includes('@supabase/supabase-js')) { await cdnWait; return route.abort(); }
            if (url.hostname === 'api.seerapi.com') return route.fulfill({ status: 404, body: '404 Not Found' });
            if (url.origin === base) return route.continue();
            return route.abort();
        });
        const latencyPage = await latencyContext.newPage();
        const started = Date.now();
        try {
            await latencyPage.goto(base + '/index.html', { waitUntil: 'commit' });
            await latencyPage.locator('#seerapi-status-dialog').waitFor({ state: 'visible', timeout: 10000 });
            assert(Date.now() - started >= 4500);
            console.log(`PASS confirmed warning in ${Date.now() - started}ms while external CDN is blocked`);
        } finally {
            releaseCdn();
            await latencyContext.close();
        }
        await Promise.all([1440, 1024, 390, 320].map(async width => {
            const context = await browser.newContext({ viewport: { width, height: width > 900 ? 640 : 740 }, reducedMotion: width < 900 ? 'reduce' : 'no-preference' });
            let state = 'healthy', requests = 0;
            await context.route('**/*', route => {
                const url = new URL(route.request().url());
                // Exercise the independent status entry even when main cannot start.
                if (url.origin === base) return /\/(main|player-lookup-dialog)\.js$/.test(url.pathname)
                    ? route.fulfill({ contentType: 'text/javascript', body: '' }) : route.continue();
                if (url.hostname === 'api.seerapi.com') {
                    requests++;
                    if (state === 'network') return route.abort();
                    if (state === 'failed' && url.pathname.includes('peak_pool_vote')) return route.fulfill({ status: 404, body: '404 Not Found' });
                    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ count: 1, results: [{ id: 1 }] }) });
                }
                return route.abort();
            });
            const page = await context.newPage(), errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.goto(base + '/index.html', { waitUntil: 'networkidle' });
            assert.equal(await page.locator('#seerapi-status-dialog').count(), 0, 'healthy entry stays quiet');
            assert.equal(requests, 2, 'no background polling');
            state = 'failed';
            await page.goto(base + '/index.html?tab=pet', { waitUntil: 'networkidle' });
            const dialog = page.locator('#seerapi-status-dialog');
            await dialog.waitFor({ state: 'visible' });
            assert.equal(await dialog.getAttribute('aria-labelledby'), 'seerapi-status-title');
            assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal overflow');
            assert.equal(await dialog.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }), true);
            assert.equal(await page.locator('#seerapi-status-close').evaluate(el => document.activeElement === el), true);
            await page.screenshot({ path: path.join('artifacts/seerapi-status', `warning-${width}.png`) });
            await page.locator('#seerapi-status-retry').click();
            await page.getByText('目前仍無法正常連線，請稍後再試。', { exact: true }).waitFor();
            state = 'healthy';
            await page.locator('#seerapi-status-retry').click();
            await page.getByRole('heading', { name: 'SeerAPI 連線已恢復' }).waitFor();
            await page.locator('#seerapi-status-close').click();
            await dialog.waitFor({ state: 'detached' });
            state = 'network';
            await page.reload({ waitUntil: 'networkidle' });
            await dialog.waitFor({ state: 'visible' });
            await page.keyboard.press('Escape');
            await dialog.waitFor({ state: 'detached' });
            state = 'failed';
            await page.reload({ waitUntil: 'networkidle' });
            await dialog.waitFor({ state: 'visible' });
            await page.mouse.click(2, 2);
            await dialog.waitFor({ state: 'detached' });
            assert.deepEqual(errors, []);
            await context.close();
            console.log(`PASS ${width}px: healthy, partial 404, network failure, retry/recovery, button, Esc, backdrop, layout`);
        }));
    } finally {
        await browser?.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
