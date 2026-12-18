import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionController } from '../js/app/session-controller.js';

function setup({ signedIn = false, admin = false } = {}) {
    const nodes = new Map(), calls = [], events = {};
    const avatar = {
        setAttribute(name, value) { this[name] = value; },
        removeAttribute(name) { delete this[name]; }
    };
    const document = { getElementById(id) {
        if (!nodes.has(id)) nodes.set(id, {
            hidden: id !== 'admin-tools' && id !== 'staff-login-trigger', open: false, value: '', textContent: '',
            classList: { remove() {} }, listeners: {},
            querySelector: () => avatar,
            addEventListener(name, callback) { this.listeners[name] = callback; }
        });
        return nodes.get(id);
    } };
    const controller = createSessionController({
        document,
        getSession: async () => signedIn ? { user: { id: 'staff' } } : null,
        isAdmin: async () => typeof admin === 'function' ? admin() : admin,
        logout: async () => ({ error: null }),
        supabaseClient: { auth: { onAuthStateChange(callback) { events.auth = callback; } } },
        activateTab: target => calls.push(target),
        defer: callback => events.deferred = callback
    });
    return { ...controller, nodes, calls, events, document };
}

test('management remains hidden for guests and regular users, visible only to confirmed admins', async () => {
    for (const [signedIn, admin, visible] of [[false, false, false], [true, false, false], [true, true, true]]) {
        const state = setup({ signedIn, admin });
        await state.checkSession();
        assert.equal(state.getIsAdministrator(), visible);
        assert.equal(state.nodes.get('logout-button').hidden, !signedIn);
        assert.equal(state.nodes.get('admin-link').hidden, !visible);
        assert.equal(state.nodes.get('staff-login-trigger').hidden, signedIn);
        assert.equal(state.nodes.get('admin-tools').hidden, false);
        const avatar = state.nodes.get('admin-tools').querySelector('summary');
        assert.equal(avatar['aria-haspopup'], signedIn ? undefined : 'dialog');
    }
});

test('sign-out restores the staff login item and closes management without leaving the public competitive pool', async () => {
    const state = setup({ signedIn: true, admin: true });
    await state.checkSession();
    state.nodes.get('admin-tools').open = true;
    state.document.getElementById('competitive-pool-section').hidden = false;
    state.events.auth('SIGNED_OUT');
    assert.equal(state.getIsAdministrator(), false);
    assert.equal(state.nodes.get('admin-link').hidden, true);
    assert.equal(state.nodes.get('logout-button').hidden, true);
    assert.equal(state.nodes.get('staff-login-trigger').hidden, false);
    assert.equal(state.nodes.get('admin-tools').open, false);
    assert.equal(state.document.getElementById('competitive-pool-section').hidden, false);
    assert.deepEqual(state.calls, []);
});

test('an admin check completing after sign-out cannot restore the management menu', async () => {
    let finish;
    const state = setup({ signedIn: true, admin: () => new Promise(resolve => { finish = resolve; }) });
    const pending = state.checkSession();
    await Promise.resolve();
    state.events.auth('SIGNED_OUT');
    finish(true);
    await pending;
    assert.equal(state.getIsAdministrator(), false);
    assert.equal(state.nodes.get('admin-link').hidden, true);
    assert.equal(state.nodes.get('staff-login-trigger').hidden, false);
});

test('failed admin verification keeps management hidden', async () => {
    const state = setup({ signedIn: true, admin: () => { throw new Error('offline'); } });
    await state.checkSession();
    assert.equal(state.getIsAdministrator(), false);
    assert.equal(state.nodes.get('admin-link').hidden, true);
    assert.equal(state.nodes.get('logout-button').hidden, false);
});

test('refresh rechecks privileges and deferred verification cannot undo logout', async () => {
    let allowed = true;
    const state = setup({ signedIn: true, admin: () => allowed });
    await state.checkSession();
    allowed = false;
    state.events.auth('TOKEN_REFRESHED');
    await state.events.deferred();
    assert.equal(state.getIsAdministrator(), false);
    assert.equal(state.nodes.get('account-role').textContent, '一般會員');
    allowed = true;
    state.events.auth('SIGNED_IN');
    state.events.auth('SIGNED_OUT');
    await state.events.deferred();
    assert.equal(state.nodes.get('logout-button').hidden, true);
    assert.equal(state.getIsAdministrator(), false);
});
