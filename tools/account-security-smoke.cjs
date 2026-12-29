// All requests are intercepted by this page or the parent context.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

module.exports = async function exerciseSecurity(page, profiles, id, callback) {
    const dialog = page.locator('#account-security');
    const click = name => dialog.getByRole('button', { name, exact: true }).click();
    const see = text => dialog.getByText(text, { exact: false }).first().waitFor();
    const [google, discord] = profiles.user.identities.map(row => ({ ...row, user_id: id, identity_id: randomUUID() }));
    const user = { ...profiles.user, id, identities: [google, discord] };
    let scenario = 'cancel', deletes = 0, admin = true;
    const replies = [null, { success: true }, { ok: 'true' }, { ok: true }];
    const jwt = () => [{ alg: 'HS256' }, { exp: Math.floor(Date.now()/1000)+3600 }, 'mock']
        .map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.');
    const pattern = '**/*.supabase.co/**';
    const handler = async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        if (path.endsWith('/rpc/is_admin')) return route.fulfill({ json: admin });
        if (path.endsWith('/user')) return route.fulfill({ json: user });
        if (path.endsWith('/identities/' + discord.identity_id)) {
            assert.equal(request.method(), 'DELETE');
            user.identities = [google];
            return route.fulfill({ json: {} });
        }
        if (path.endsWith('/identities/authorize')) {
            assert.equal(url.searchParams.get('provider'), 'discord');
            const suffix = scenario === 'cancel' ? '?error=access_denied' :
                scenario === 'conflict' ? '?error=server_error&error_code=identity_already_exists' : '?code=link';
            return route.fulfill({ json: { url: 'https://mock.supabase.co/consent' + suffix } });
        }
        if (path === '/consent') return route.fulfill({ status: 302, headers: { location: callback + url.search } });
        if (path.endsWith('/authorize')) {
            if (scenario === 'avatar') {
                assert.equal(url.searchParams.get('provider'), 'discord');
                return route.fulfill({ status: 302, headers: { location: callback + '?code=avatar' } });
            }
            assert.equal(url.searchParams.get('provider'), 'google');
            return route.fulfill({ status: 302, headers: { location: callback + '?code=reauth' } });
        }
        if (path.endsWith('/token')) {
            const code = request.postDataJSON().auth_code;
            if (code === 'avatar') discord.identity_data.avatar_url = 'https://cdn.discordapp.com/avatars/1/new.png';
            if (code === 'link') user.identities = [google, discord];
            if (code) user.last_sign_in_at = new Date(Date.now() - (scenario === 'expired' ? 301000 : 0)).toISOString();
            return route.fulfill({ json: {
                access_token: jwt(), refresh_token: randomUUID(), expires_in: 3600, token_type: 'bearer',
                user: scenario === 'wrong' ? { ...user, id: randomUUID() } : user
            } });
        }
        if (path.endsWith('/delete-my-account')) {
            assert.deepEqual(request.postDataJSON(), { confirm: 'DELETE_MY_ACCOUNT', expected_user_id: id });
            deletes++;
            return route.fulfill({ contentType: 'application/json', body: JSON.stringify(replies[deletes - 1]) });
        }
        return route.fallback();
    };
    const context = page.context();
    await context.route(pattern, handler);
    const open = async () => {
        await page.click('#admin-tools summary');
        await page.click('#security-settings');
    };
    await open();
    await see('管理員無法');
    assert.equal(await dialog.getByRole('button', { name: '刪除帳號' }).count(), 0);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    const startSync = async () => {
        await page.click('#admin-tools summary');
        await page.click('#profile-settings');
        await page.waitForSelector('#profile-sync');
        if (process.env.SECURITY_ONLY) await page.locator('#member-profile').screenshot({path:'tmp/avatar-profile-' + page.viewportSize().width + '.png'});
        await page.click('#profile-sync');
        await see('同步 Discord 頭像');
        if (process.env.SECURITY_ONLY) await dialog.screenshot({path:'tmp/avatar-confirm-' + page.viewportSize().width + '.png'});
        await click('前往 Discord');
    };
    scenario = 'avatar';
    await startSync();
    await see('已重新取得 Discord 頭像');
    await page.waitForSelector('#admin-tools summary img[src$="new.png"]');
    assert.equal(deletes, 0);
    await click('關閉');
    await dialog.waitFor({ state: 'hidden' });
    await startSync();
    await see('秒後再試');
    await click('取消');
    await dialog.waitFor({ state: 'hidden' });
    scenario = 'cancel';
    admin = false;
    await open();
    await see('Discord');
    const checkColumns = () => dialog.evaluate(el => {
        const rows = [...el.querySelectorAll('.security-row')];
        const columns = row => [...row.children].map(child => {
            const { left, width } = child.getBoundingClientRect();
            return [left, width];
        });
        return rows.length === 3 && rows.every(row => JSON.stringify(columns(row)) === JSON.stringify(columns(rows[0])));
    });
    assert.ok(await checkColumns());
    if (process.env.SECURITY_ONLY) await dialog.screenshot({ path: 'tmp/security-' + page.viewportSize().width + '.png' });
    if (page.viewportSize().width === 390) {
        await page.setViewportSize({ width: 320, height: 568 });
        assert.ok(await checkColumns());
        if (process.env.SECURITY_ONLY) await dialog.screenshot({ path: 'tmp/security-320.png' });
        assert.ok(await dialog.evaluate(el => [el, ...el.querySelectorAll('p, button, strong, section, fieldset')]
            .every(node => node.scrollWidth <= node.clientWidth + 1)));
        await page.setViewportSize({ width: 390, height: 640 });
    }
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    await dialog.getByRole('button', { name: '解除綁定' }).last().click();
    await click('確認解除');
    await see('已解除綁定');
    assert.ok(await dialog.getByRole('button', { name: '解除綁定' }).isDisabled());
    for (const [state, message] of [['cancel', '已取消授權'], ['conflict', '已綁定其他會員'], ['link', '已完成綁定']]) {
        scenario = state;
        await click('綁定');
        await see(message);
        if (state !== 'link') await click('返回帳號安全');
    }
    for (scenario of ['wrong', 'expired', 'success', 'success']) {
        await click('刪除帳號');
        if (process.env.SECURITY_ONLY && scenario === 'wrong') await dialog.screenshot({ path: 'tmp/reauth-' + page.viewportSize().width + '.png' });
        await click('Google 重新登入');
        if (scenario !== 'success') {
            await see(scenario === 'wrong' ? '帳號不符' : '驗證已過期');
            await click('返回帳號安全');
            continue;
        }
        await see('驗證成功');
        if (user.cancelled) break;
        if (process.env.SECURITY_ONLY) await dialog.screenshot({ path: 'tmp/confirm-' + page.viewportSize().width + '.png' });
        if (page.viewportSize().width === 390) {
            await page.setViewportSize({ width: 320, height: 568 });
            if (process.env.SECURITY_ONLY) await dialog.screenshot({ path: 'tmp/confirm-320.png' });
            assert.ok(await dialog.evaluate(el => [el, ...el.querySelectorAll('p, .security-verified, .security-actions')]
                .every(node => node.scrollWidth <= node.clientWidth + 1)));
            await page.setViewportSize({ width: 390, height: 640 });
        }
        await click('取消');
        user.cancelled = true;
    }
    assert.equal(deletes, 0);
    while (deletes < replies.length - 1) {
        await click('確認永久刪除');
        await see('刪除失敗');
        await click('返回帳號安全');
        await click('刪除帳號');
        await click('Google 重新登入');
        await see('驗證成功');
    }
    await Promise.all([page.waitForEvent('load', { timeout: 15000 }), click('確認永久刪除')]);
    assert.equal(new URL(page.url()).pathname, '/');
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => k.endsWith('-auth-token'))), false);
    await page.waitForSelector('#admin-tools summary[aria-haspopup=dialog]');
    assert.equal(deletes, replies.length);
    await context.unroute(pattern, handler);
};
