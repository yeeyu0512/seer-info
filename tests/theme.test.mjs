import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../js/theme.js', import.meta.url), 'utf8');

function page(localStorage, matches = false) {
    const document = new EventTarget();
    const window = new EventTarget();
    const system = Object.assign(new EventTarget(), { matches });
    const dataset = {};
    const button = Object.assign(new EventTarget(), {
        setAttribute(key, value) { this[key] = value; }
    });
    document.documentElement = { dataset };
    document.getElementById = () => button;
    runInNewContext(source, { document, window, localStorage, matchMedia: () => system });
    const initial = dataset.theme;
    document.dispatchEvent(new Event('DOMContentLoaded'));
    return { dataset, initial, button, system, window };
}

test('theme follows the system until a choice is saved and shared across pages', () => {
    const values = new Map();
    const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
    const first = page(storage, true);
    assert.equal(first.initial, 'dark');
    first.system.matches = false;
    first.system.dispatchEvent(new Event('change'));
    assert.equal(first.dataset.theme, 'light');
    first.button.dispatchEvent(new Event('click'));
    assert.equal(first.button['aria-pressed'], 'true');
    const second = page(storage);
    assert.equal(second.initial, 'dark');
    second.button.dispatchEvent(new Event('click'));
    first.window.dispatchEvent(Object.assign(new Event('storage'), { key: 'seer-theme' }));
    assert.equal(first.dataset.theme, 'light');
    first.system.matches = true;
    first.system.dispatchEvent(new Event('change'));
    assert.equal(first.button['aria-pressed'], 'false');
});

test('blocked storage still allows switching themes on the current page', () => {
    const deny = () => { throw new Error('Storage blocked'); };
    const { button, dataset } = page({ getItem: deny, setItem: deny });
    button.dispatchEvent(new Event('click'));
    assert.equal(dataset.theme, 'dark');
    button.dispatchEvent(new Event('click'));
    assert.equal(dataset.theme, 'light');
});
