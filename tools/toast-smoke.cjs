const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
    try {
        for (const [name, width, dark, modal] of [
            ['modal', 390, true, true], ['desktop', 1440], ['mobile', 390], ['dark', 1024, true], ['reduced', 320]
        ]) {
            const page = await browser.newPage({ viewport: { width, height: 820 }, reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
            page.setDefaultTimeout(4000);
            await page.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.origin !== 'https://seerinfo.app') return route.abort();
                const file = path.resolve('.' + url.pathname);
                return file.startsWith(process.cwd() + path.sep) ? route.fulfill({ path: file }).catch(() => route.abort()) : route.abort();
            });
            await page.goto('https://seerinfo.app/changelog.html');
            if (dark) await page.click('#theme-toggle');
            if (modal) await page.click('#home-search-open');
            await page.waitForTimeout(500);
            if (name === 'mobile' || (dark && !modal)) {
                await page.evaluate(() => scrollTo({ top: 600, behavior: 'instant' }));
                assert.ok(await page.evaluate(() => scrollY > 0));
            }
            const send = () => page.evaluate(async () => {
                const { toast } = await import('/js/shared/toast.js');
                const focus = document.activeElement;
                toast('已加入收藏', 'success', 'favorite');
                toast('已加入收藏', 'success', 'favorite');
                return focus === document.activeElement;
            });
            assert.ok(await send());
            const cards = page.locator('.site-toast');
            assert.equal(await cards.count(), 1);
            const duration = await cards.evaluate(el => getComputedStyle(el).animationDuration);
            assert.equal(duration, width === 320 ? '0s' : '0.2s');
            if (dark && !modal) await page.evaluate(async () => {
                const { toast } = await import('/js/shared/toast.js');
                toast('已移出收藏夾');
                toast('收藏夾已達 10 個上限', 'warning');
                toast('無法儲存個人設定', 'error');
            });
            await page.waitForTimeout(300);
            if (modal) assert.equal(await page.locator('dialog:modal .site-toasts:popover-open').count(), 1);
            const box = await cards.first().boundingBox();
            assert.equal(box.y, 16);
            assert.equal(box.width, Math.min(300, width - 32));
            assert.equal(box.height, 48);
            assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 1);
            assert.equal(await cards.count(), dark && !modal ? 3 : 1);
            if (width === 320) {
                await page.evaluate(async () => {
                    const { toast } = await import('/js/shared/toast.js');
                    toast('無法開啟登入視窗。請允許彈出式視窗，或改用此頁登入。', 'error');
                });
                const long = await cards.last().boundingBox();
                assert.equal(long.width, box.width);
                assert.ok(long.height > box.height);
                assert.ok(await cards.last().evaluate(el => el.scrollWidth <= el.clientWidth));
            }
            if (process.env.TOAST_SHOTS) await page.screenshot({ path: 'tmp/toast-' + name + '.png' });
            if (modal) {
                await page.keyboard.press('Escape');
                await page.waitForSelector('dialog:modal', { state: 'detached' });
                await cards.waitFor();
            }
            if (width === 1440) {
                await page.evaluate(() => scrollTo({ top: 500, behavior: 'instant' }));
                assert.equal((await cards.boundingBox()).y, box.y);
                await page.waitForTimeout(1500);
                await send();
                await page.waitForTimeout(1500);
                assert.equal(await cards.count(), 1);
                await cards.waitFor({ state: 'detached' });
                // Replay auth events independently of any explicit login attempt.
                await page.evaluate(async () => {
                    const { createSessionController } = await import('/js/app/session-controller.js');
                    const session = { user: { id: 'member' } };
                    let emit, deferred;
                    const controller = createSessionController({
                        getSession: async () => session, isAdmin: async () => false,
                        supabaseClient: { auth: { onAuthStateChange(fn) { emit = fn; } } },
                        defer(fn) { deferred = fn; }
                    });
                    await controller.checkSession();
                    for (const event of ['SIGNED_IN', 'SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED']) {
                        emit(event, session);
                        await deferred();
                    }
                });
                assert.equal(await cards.count(), 0);
            }
            console.log(name, 'passed');
            await page.close();
        }
    } finally { await browser.close(); }
})();
