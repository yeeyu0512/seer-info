// Used by member-auth-smoke.cjs with the pinned SDK and intercepted requests.
const assert = require('node:assert/strict');

exports.mockProfiles = memberId => ({
    user: {
        email: 'member@example.org', created_at: '2025-03-04T01:00:00Z',
        identities: [
            { provider: 'google', identity_data: { picture: 'https://lh3.googleusercontent.com/a/test' } },
            { provider: 'discord', identity_data: { avatar_url: 'https://cdn.discordapp.com/avatars/1/test.png' } }
        ]
    },
    reads: 0, writes: 0,
    handles(url) {
        return url.pathname === '/rest/v1/user_profiles' ||
            ['lh3.googleusercontent.com', 'cdn.discordapp.com', 'newseer.61.com'].includes(url.hostname);
    },
    respond(route, url) {
        if (url.pathname !== '/rest/v1/user_profiles') {
            if (this.broken || url.pathname.endsWith('/1400894.png')) return route.abort();
            if (url.pathname.endsWith('/13311.png')) return route.abort();
            return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="30" cy="30" r="28" fill="green"/></svg>' });
        }
        const request = route.request();
        if (request.method() === 'GET') {
            this.reads++;
            const id = url.searchParams.get('user_id');
            assert.match(id, /^eq\./);
            return route.fulfill({ json: this.row && id === 'eq.' + memberId ? [this.row] : [] });
        }
        assert.equal(request.method(), 'POST');
        assert.equal(url.searchParams.get('on_conflict'), 'user_id');
        assert.match(request.headers().prefer, /resolution=merge-duplicates/);
        if (this.fail) return route.fulfill({ status: 403, json: { message: 'failure' } });
        const row = request.postDataJSON();
        assert.deepEqual(Object.keys(row).sort(), ['avatar_id', 'avatar_type', 'display_name', 'user_id']);
        assert.equal(row.user_id, memberId);
        this.row = row;
        this.writes++;
        return route.fulfill({ status: 201, body: '' });
    }
});

exports.exerciseProfile = async (page, mock) => {
    const dialog = page.locator('#member-profile');
    const input = dialog.locator('[name=nickname]');
    const open = async () => {
        if (!await page.isVisible('#profile-settings')) await page.click('#admin-tools > summary');
        await page.click('#profile-settings');
        await input.waitFor();
    };
    const close = async () => {
        await dialog.locator('footer button').first().click();
        await dialog.waitFor({ state: 'hidden' });
    };
    const select = async type => {
        await dialog.locator('.site-picker-trigger').click();
        await dialog.locator('[data-value="' + type + '"]').click();
    };
    const save = () => dialog.locator('footer button').last().click();
    await open();
    assert.equal(mock.reads, 1);
    assert.equal(await input.inputValue(), '新手賽爾');
    assert.match(await dialog.innerText(), /member@example.org[\s\S]*Google、Discord/);
    for (const bad of ['　 ', '😀'.repeat(21)]) {
        await input.fill(bad);
        await save();
        assert.equal(mock.writes, 0);
    }
    await input.fill('草稿');
    await select('discord');
    await close();
    assert.equal(await page.textContent('#account-name'), '新手賽爾');
    assert.equal(mock.writes, 0);
    await open();
    const name = '<b>賽爾😀</b>';
    await input.fill('　' + name + '  ');
    mock.fail = true;
    await save();
    await dialog.getByText(/儲存失敗/).waitFor();
    assert.equal(await page.textContent('#account-name'), '新手賽爾');
    mock.fail = false;
    for (const [type, id] of [['default', null], ['google', null], ['discord', null], ['pet', 1], ['skin', 840]]) {
        await select(type);
        if (id) {
            const choices = page.locator('#profile-avatar-picker dialog');
            await choices.waitFor();
            const search = choices.locator('[type=search]');
            await search.fill(type === 'skin' ? '894' : '13311');
            await choices.locator('img[data-seer-image-loading]').first().waitFor({state:'attached'});
            if (type === 'skin') {
                await choices.locator('img[src$="/3322.png"]:not([data-seer-image-loading])').waitFor();
            } else {
                await choices.locator('.training-picker-skin-thumb svg').first().waitFor();
            }
            await search.fill('');
            await choices.locator('[data-choice-next]').click();
            await choices.locator('[data-choice-prev]').click();
            assert.ok(await choices.evaluate(el => el.scrollWidth <= el.clientWidth));
            await search.fill(String(id));
            await choices.locator('.training-choice-card').filter({ hasText: '#' + id }).first().click();
            await choices.waitFor({ state: 'hidden' });
            await dialog.locator('#profile-choose').click();
            await choices.waitFor();
            await page.keyboard.press('Escape');
            await choices.waitFor({ state: 'hidden' });
            assert.ok((await dialog.locator('#profile-choose').textContent()).includes('#' + id));
        }
        await save();
        await dialog.getByText('儲存成功').waitFor();
        assert.equal(mock.row.avatar_type, type);
        assert.equal(mock.row.avatar_id, id);
        assert.equal(await page.textContent('#account-name'), name);
        assert.equal(await page.locator('#account-name b').count(), 0);
        if (type !== 'default') await page.waitForSelector('#admin-tools summary img:not([hidden])');
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    }
    await close();
    await page.reload();
    await page.waitForSelector('#admin-tools summary img[src$="/1400812.png"]');
    assert.equal(await page.textContent('#account-name'), name);
    mock.broken = true;
    await page.reload();
    await open();
    await page.waitForFunction(() => document.querySelector('#profile-choose').textContent.includes('#840'));
    await page.waitForFunction(() => !document.querySelector('#admin-tools summary img'));
    assert.equal(mock.writes, 5);
    assert.equal(mock.row.avatar_id, 840);
    await close();
    mock.broken = false;
};
