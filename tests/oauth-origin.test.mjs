import test from 'node:test';
import assert from 'node:assert/strict';
import { oauthCallbackUrl } from '../js/account/oauth-origin.js';

test('OAuth returns to the original trusted site or Live Server origin', () => {
    for (const origin of ['https://seerinfo.app', 'http://localhost:5500', 'http://127.0.0.1:5500']) {
        assert.equal(oauthCallbackUrl(origin), origin + '/auth/callback.html');
    }
    for (const origin of ['null', 'http://seerinfo.app', 'https://seerinfo.app.example.org',
        'http://localhost:5501', 'http://127.0.0.1:5500@example.org', 'http://localhost.example.org:5500']) {
        assert.equal(oauthCallbackUrl(origin), null);
    }
});
