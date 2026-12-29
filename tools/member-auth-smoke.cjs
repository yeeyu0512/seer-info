// Run with PLAYWRIGHT_MODULE and SUPABASE_SDK_PATH pointing to the pinned UMD build.
// Serve the checkout under each allowed origin entirely via request interception.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const avatar = '#admin-tools > summary';
const { mockProfiles, exerciseProfile } = require('./member-profile-smoke.cjs');

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
    try {
        for (const [origin, width, provider] of [
            ['https://seerinfo.app', 1440, 'google'],
            ['https://seerinfo.app', 320, 'discord'],
            ['http://localhost:5500', 1024, 'discord'],
            ['http://127.0.0.1:5500', 390, 'google']
        ]) {
            if (process.env.SECURITY_ONLY && origin === 'https://seerinfo.app') continue;
            const callback = origin + '/auth/callback.html';
            const page = await browser.newPage({ viewport: { width, height: 640 }, serviceWorkers: 'block' });
            page.setDefaultTimeout(5000);
            let scenario = 'success', requests = 0;
            let admin = false, challenge, exchanges = 0, refreshes = 0;
            const memberId = randomUUID();
            const profiles = mockProfiles(memberId);
            if (origin !== 'https://seerinfo.app') profiles.row = {
                display_name: '新手賽爾', avatar_type: 'discord', avatar_id: null
            };
            const errors = [];
            const states = [];
            await page.context().exposeFunction('reportState', state => states.push(state));
            await page.context().addInitScript(() => {
                if (location.pathname !== '/auth/callback.html') return;
                new MutationObserver(() => {
                    const state = document.querySelector('main')?.dataset.state;
                    if (state) window.reportState(state);
                }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });
            });
            await page.emulateMedia({
                colorScheme: width <= 390 ? 'dark' : 'light',
                reducedMotion: width === 320 ? 'reduce' : 'no-preference'
            });
            page.on('pageerror', error => errors.push(error.name));
            await page.context().route('**/*', async route => {
                const request = route.request();
                const url = new URL(request.url());
                if (profiles.handles(url)) return profiles.respond(route, url);
                if (url.origin === origin) {
                    const file = path.resolve('.' + (url.pathname === '/' ? '/index.html' : url.pathname));
                    if (!file.startsWith(process.cwd() + path.sep)) return route.abort();
                    return route.fulfill({ path: file }).catch(() => route.abort());
                }
                if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.endsWith('/umd/supabase.js')) {
                    return route.fulfill({ path: process.env.SUPABASE_SDK_PATH, contentType: 'text/javascript' });
                }
                if (url.pathname.includes('opencc-js')) return route.fulfill({
                    contentType: 'text/javascript', body: 'export const Converter = () => value => value;'
                });
                if (url.hostname === 'api.seerapi.com') return route.fulfill({json:{count:0,results:[]}});
                if (!url.hostname.endsWith('.supabase.co')) return route.abort();
                if (url.pathname === '/auth/v1/authorize') {
                    assert.equal(url.searchParams.get('provider'), provider);
                    assert.equal(url.searchParams.get('redirect_to'), callback);
                    requests++;
                    if (scenario === 'manual') return route.fulfill({contentType:'text/html', body:'<p>Authorize</p>'});
                    if (scenario === 'cancel') return route.fulfill({status:302, headers:{location:callback+'?error=access_denied'}});
                    challenge = url.searchParams.get('code_challenge');
                    assert.ok(challenge);
                    return route.fulfill({ status: 302, headers: { location: callback + '?code=example&next=https://example.org' } });
                }
                if (url.pathname === '/auth/v1/token') {
                    if (scenario === 'failure') return route.fulfill({status:400, json:{error:'invalid_grant'}});
                    admin = scenario === 'admin' || url.searchParams.get('grant_type') === 'password';
                    if (url.searchParams.get('grant_type') === 'refresh_token') {
                        refreshes++;
                    } else if (!admin) {
                        const verifier = request.postDataJSON().code_verifier;
                        assert.ok(verifier && require('node:crypto').createHash('sha256').update(verifier).digest('base64url') === challenge);
                        exchanges++;
                    }
                    return route.fulfill({ json: {
                        access_token: randomUUID(), refresh_token: randomUUID(), expires_in: 3600,
                        token_type: 'bearer', user: { ...(admin ? {} : profiles.user), id: admin ? randomUUID() : memberId, user_metadata: { admin: true, name: '<img onerror=alert(1)>' } }
                    } });
                }
                if (url.pathname.endsWith('/rpc/is_admin')) return route.fulfill({ json: admin });
                if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 });
                return route.fulfill({ json: [] });
            });
            const desktop = width > 760;
            const training = width === 1024;
            const initialUrl = origin + (training ? '/training.html' : '/');
            await page.goto(initialUrl);
            const providerButton = '[data-provider=' + provider + ']';
            if (training) {
                await page.locator('[data-iv]').first().fill('23');
            } else if (desktop) {
                await page.click('#home-search-scope-trigger');
                await page.click('#home-search-scope-options [data-value="mintmark"]');
                await page.fill('#home-search-input', '42729');
                await page.keyboard.press('Escape');
            }
            await page.click(avatar);
            if (width === 1440) {
                scenario = 'manual';
                const wait = page.waitForEvent('popup');
                await page.click(providerButton);
                const child = await wait;
                await child.waitForSelector('p');
                assert.equal(await child.evaluate(() => window.opener === null), true);
                await page.locator(providerButton).evaluate(button => button.click());
                assert.equal(requests, 1);
                await child.close();
                await page.waitForSelector('#login-redirect');
                assert.equal(await page.locator('#login-modal .site-toast').innerText(), '登入視窗已關閉或中斷連線。');
                for (scenario of ['cancel', 'failure']) {
                    await page.click(providerButton);
                    await page.waitForFunction(word => document.querySelector('#login-message').textContent.includes(word),
                        scenario === 'cancel' ? '取消' : '未完成');
                    assert.equal(await page.isVisible('#admin-link'), false);
                    assert.equal(await page.isEnabled(providerButton), true);
                }
                scenario = 'success';
            }
            const offset = await page.evaluate(() => { scrollTo({top:160,behavior:'instant'}); return scrollY; });
            await page.waitForSelector(providerButton);
            await page.evaluate(() => { window.originalDocument = true; });
            const [child] = await Promise.all([
                desktop ? page.waitForEvent('popup',{timeout:10000}) : null,
                page.click(providerButton)
            ]);
            if (desktop) {
                if (!child.isClosed()) await child.waitForEvent('close', {timeout:5000});
                await page.waitForSelector('#login-modal', {state:'hidden'});
                assert.ok(await page.evaluate(() => window.originalDocument));
            }
            await page.waitForFunction(() => document.querySelector('#account-role')?.textContent === '一般會員');
            const welcome = page.locator('.site-toast').filter({ hasText: '登入成功，歡迎回來！' });
            await welcome.waitFor();
            assert.equal(exchanges, 1);
            if (!desktop) assert.ok(states.includes('pending') && states.includes('success'));
            assert.equal(page.url(), desktop ? initialUrl : origin + '/');
            if (desktop) {
                assert.equal(await page.evaluate(() => scrollY), offset);
                if (training) assert.equal(await page.locator('[data-iv]').first().inputValue(), '23');
                else {
                    assert.equal(await page.inputValue('#home-search-input'), '42729');
                    assert.equal(await page.inputValue('#home-search-scope'), 'mintmark');
                }
            }
            await welcome.waitFor({ state: 'detached' });
            await page.evaluate(async () => {
                const { supabaseClient } = await import('/js/supabase.js');
                const { error } = await supabaseClient.auth.refreshSession();
                if (error) throw new Error('refresh failed');
            });
            assert.equal(refreshes, 1);
            assert.equal(await welcome.count(), 0);
            if (origin === 'https://seerinfo.app') await exerciseProfile(page, profiles);
            else {
                await require('./account-security-smoke.cjs')(page, profiles, memberId, callback);
                await page.click(avatar);
                await page.click(providerButton);
                await page.waitForFunction(() => document.querySelector('#account-role')?.textContent === '一般會員');
            }
            await page.reload();
            await page.waitForFunction(() => document.querySelector('#account-role')?.textContent === '一般會員');
            await page.click(avatar);
            assert.equal(await page.isVisible('#admin-link'), false);
            assert.equal(await welcome.count(), 0);
            await page.goto(origin + '/admin.html');
            await page.waitForSelector('#access-denied');
            assert.equal(await page.isVisible('#admin-workspace'), false);
            await page.goto(origin);
            await page.waitForSelector('#account-role', { state: 'attached' });
            await page.waitForFunction(() => document.querySelector('#account-role').textContent === '一般會員');
            await page.click(avatar);
            await page.click('#logout-button');
            await page.locator('.site-toast').filter({ hasText: '已成功登出' }).waitFor();
            await page.waitForSelector(avatar + '[aria-haspopup=dialog]');
            if (desktop) {
                await page.click(avatar);
                if (training) {
                    await page.evaluate(() => { window.open = () => null; });
                    await page.click(providerButton);
                    await page.waitForSelector('#login-redirect');
                    await page.click('#login-redirect');
                    await page.waitForFunction(() => document.querySelector('#account-role')?.textContent === '一般會員');
                } else {
                    scenario = 'admin';
                    await page.click(providerButton);
                    await page.waitForFunction(() => document.querySelector('#account-role')?.textContent === '管理員');
                    await page.waitForSelector('#login-modal', {state:'hidden'});
                }
                await page.click(avatar);
                if (training) assert.equal(await page.isVisible('#admin-link'), false);
                else await page.waitForSelector('#admin-link');
                await page.click('#logout-button');
                await page.waitForSelector(avatar + '[aria-haspopup=dialog]');
            }
            await page.click(avatar);
            scenario = 'success';
            assert.ok(await page.isVisible('#quick-login'));
            await page.focus('#quick-tab');
            await page.keyboard.press('ArrowRight');
            assert.ok(await page.isVisible('#staff-credentials'));
            await page.click('#login-button');
            assert.equal(await page.locator('#login-message').innerText(), '請輸入 Email 和密碼');
            await page.click('#quick-tab');
            assert.equal(await page.locator('#login-message').textContent(), '');
            await page.click('#password-tab');
            await page.fill('#email', 'staff@example.org');
            await page.fill('#password', randomUUID());
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#login-section').scrollWidth <= document.querySelector('#login-section').clientWidth));
            await page.click('#login-button');
            await welcome.waitFor();
            await page.waitForFunction(() => document.querySelector('#account-role').textContent === '管理員');
            await page.click(avatar);
            await page.click('#admin-link');
            await page.waitForSelector('#admin-workspace');
            await page.click(avatar);
            await page.waitForSelector('#admin-tools[open] #favorites-link');
            assert.equal(await page.isVisible('#admin-link'), false);
            for (const id of ['favorites-link', 'builds-link', 'profile-settings', 'security-settings', 'logout-button']) {
                assert.ok(await page.isVisible('#' + id), id);
            }
            await page.click('#security-settings');
            await page.waitForSelector('#account-security[open]');
            await page.keyboard.press('Escape');
            await page.waitForSelector('#account-security', { state: 'hidden' });
            await page.click(avatar);
            await page.click('#profile-settings');
            await page.waitForSelector('#member-profile input[name=nickname]');
            assert.equal(await page.inputValue('#member-profile input[name=nickname]'), '新手賽爾');
            await page.keyboard.press('Escape');
            for (const [query, message] of [['#error=access_denied', '取消'], ['?error=server_error&error_description=unsafe', '無效'], ['?code=expired', '失敗']]) {
                if (query.includes('expired')) await page.route('**/auth/v1/token*', route => route.fulfill({ status: 400, json: { error: 'invalid_grant' } }));
                await page.goto(callback + query);
                await page.getByText(message).first().waitFor();
                assert.equal(page.url(), callback);
                assert.ok(await page.isVisible('main[data-state="failure"] a[href="/"]'));
                assert.ok(await page.evaluate(() => !document.body.innerText.includes('unsafe') &&
                    document.documentElement.scrollWidth <= innerWidth));
                if (width === 320) assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
            }
            await page.click('main a');
            await page.waitForURL(origin + '/');
            assert.deepEqual(errors, []);
            console.log(origin, width, provider, 'passed');
            await page.close();
        }
    } finally { await browser.close(); }
})();
