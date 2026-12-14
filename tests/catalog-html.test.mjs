import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { files, renderIndex } from '../tools/build-html.mjs';
import { legacyDestination, pageFile, pageForSection, pages } from '../js/app/pages.js';

test('legacy links keep subdirectories, IDs, share state and anchors without routing outside the site', () => {
    for (const [name, {section, mode}] of Object.entries(pages)) {
        assert.equal(pageForSection(section, mode), name);
        const url = legacyDestination('https://example.org/site/?tab=' + name + '&id=3507&build=a%2Bb#view');
        assert.equal(url.href, 'https://example.org/site/' + pageFile(name) + '?id=3507&build=a%2Bb#view');
    }
    for (const tab of ['constructor', '__proto__', '//example.net']) {
        assert.equal(legacyDestination('https://example.org/?tab=' + tab), null);
    }
});

for (const [file, page] of files) {
    test(file + ' matches the preview and contains only its own feature', () => {
        const html = renderIndex(page);
        const published = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
        assert.ok(published.replaceAll('\r\n', '\n') === html, 'Run npm run build:html');
        assert.doesNotMatch(html, /\{\{\w+\}\}|<!-- catalog:/);
        const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
        assert.equal(new Set(ids).size, ids.length);
        if (page === 'effect-redirect') {
            assert.ok(html.includes('location.replace("./effect.html" + location.search + location.hash)'));
            assert.equal(ids.length, 0);
            return;
        }
        const section = page === 'preview' ? pages.pet.section : pages[page].section;
        for (const feature of Object.values(pages)) {
            assert.equal(ids.includes(feature.section), feature.section === section, feature.section);
        }
        if (page !== 'preview') assert.ok(html.includes('data-page="' + page + '"'));
        assert.equal(ids.includes('skill-mobile-notice'), page === 'effect');
        assert.equal(html.includes('./js/app/effect-mobile-notice.js'), page === 'effect');
        if (page === 'effect') assert.match(html, /<dialog id="skill-mobile-notice" class="lookup-explanation" aria-labelledby="skill-mobile-notice-title" aria-describedby="skill-mobile-notice-message">/);
        if (page === 'home') assert.doesNotMatch(html, /catalog\.css|12-training|15-damage|18-competitive/);
    });
}
