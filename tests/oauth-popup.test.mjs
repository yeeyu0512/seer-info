import test from 'node:test';
import assert from 'node:assert/strict';
import { openOAuthPopup, popupReporter, prefersPopup } from '../js/account/oauth-popup.js';
import { oauthCallbackUrl } from '../js/account/oauth-origin.js';

function setup() {
    const channels = [], storage = new Map();
    const child = {
        document: {}, opener: {}, closed: false,
        sessionStorage: {
            setItem: (k, v) => storage.set(k, v),
            getItem: k => storage.get(k) ?? null,
            removeItem: k => storage.delete(k)
        },
        close() { this.closed = true; }
    };
    const win = {
        location: { origin: 'http://localhost:5500' },
        crypto, navigator: {}, matchMedia: () => ({matches:false}),
        screen: {availWidth:1440,availHeight:900}, outerWidth:1440, outerHeight:900, screenX:0, screenY:0,
        open(url, target, features) {
            assert.equal(url, 'about:blank');
            assert.equal(target, '_blank');
            assert.match(features, /width=500,height=700,left=470,top=100/);
            return child;
        },
        BroadcastChannel: class {
            constructor(name) { this.name = name; channels.push(this); }
            close() { this.closed = true; }
            postMessage(data) { this.sent = data; }
        },
        setInterval(fn) { this.poll = fn; }, clearInterval() { this.poll = null; },
        setTimeout(fn) { this.expire = fn; }, clearTimeout() { this.expire = null; }
    };
    Object.assign(child, {location:win.location, BroadcastChannel:win.BroadcastChannel});
    return {win, child, channels};
}

test('popup is isolated and only accepts exact same-origin status strings', async () => {
    const {win, child, channels} = setup();
    const popup = openOAuthPopup(win);
    assert.equal(child.opener, null);
    const channel = channels[0];
    channel.onmessage({origin:'https://example.org',data:'success'});
    channel.onmessage({origin:win.location.origin,data:{status:'success'}});
    channel.onmessage({origin:win.location.origin,data:'other'});
    assert.equal(child.closed, false);
    const report = popupReporter(child);
    assert.equal(channels[1].name, channel.name);
    assert.equal(popupReporter(child), null);
    report('success');
    assert.equal(channels[1].sent, 'success');
    channel.onmessage({origin:win.location.origin,data:channels[1].sent});
    assert.equal(await popup.result, 'success');
    assert.ok(channel.closed && child.closed);
    assert.equal(win.poll, null);
    assert.equal(win.expire, null);
});

test('timeout and explicit cancellation release resources and attempts use different channels', async () => {
    const first = setup(), second = setup();
    const a = openOAuthPopup(first.win), b = openOAuthPopup(second.win);
    assert.notEqual(first.channels[0].name, second.channels[0].name);
    first.win.expire();
    b.cancel();
    assert.equal(await a.result, 'timeout');
    assert.equal(await b.result, 'closed');
    assert.ok(first.child.closed && second.child.closed);
});

test('unsupported origins and unavailable popup APIs never create a login channel', () => {
    const {win,channels} = setup();
    assert.equal(prefersPopup(win), true);
    assert.equal(prefersPopup({...win,navigator:{userAgentData:{mobile:true}}}), false);
    assert.equal(prefersPopup({...win,matchMedia:()=>({matches:true})}), false);
    assert.equal(openOAuthPopup({...win,location:{origin:'https://example.org'}}), null);
    assert.equal(openOAuthPopup({...win,BroadcastChannel:null}), null);
    assert.equal(openOAuthPopup({...win,open:()=>null}), null);
    assert.equal(channels.length, 0);
});

test('OAuth returns to the original trusted site or Live Server origin', () => {
    for (const origin of ['https://seerinfo.app', 'http://localhost:5500', 'http://127.0.0.1:5500']) {
        assert.equal(oauthCallbackUrl(origin), origin + '/auth/callback.html');
    }
    for (const origin of ['null', 'http://seerinfo.app', 'https://seerinfo.app.example.org',
        'http://localhost:5501', 'http://127.0.0.1:5500@example.org', 'http://localhost.example.org:5500']) {
        assert.equal(oauthCallbackUrl(origin), null);
    }
});
