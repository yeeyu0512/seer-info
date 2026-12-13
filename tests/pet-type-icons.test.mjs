import test from 'node:test';
import assert from 'node:assert/strict';
import { createPetTypeIcons } from '../js/shared/pet-type-icons.js';

test('externally created preview icons join the observed queue and load when visible', async () => {
    const previous = globalThis.IntersectionObserver;
    const observed = new Set(), requests = [];
    let onVisibility, loaded;
    const completed = new Promise(resolve => { loaded = resolve; });
    globalThis.IntersectionObserver = class {
        constructor(callback) { onVisibility = callback; }
        observe(icon) { observed.add(icon); }
        unobserve(icon) { observed.delete(icon); }
    };
    try {
        let reads = 0;
        const icons = createPetTypeIcons({ loadCatalog: async () => {
            reads++;
            return { pets: [{ id: 5000, typeId: 1 }] };
        }, fetchSeerJson: async url => {
            requests.push(url);
            return url.includes('/pet/') ? { type: { id: 1 } } : { id: 1 };
        } });
        const icon = {
            dataset: { characterId: '5000' }, isConnected: true, hidden: true,
            addEventListener(event, listener) { this[event] = listener; },
            set src(url) { this.url = url; this.load(); },
            get src() { return this.url; },
            classList: { add() { loaded(); } }
        };
        icons.observeCharacterTypeIcon(icon);
        assert.equal(icon.hidden, false, 'hidden previews need a layout box for IntersectionObserver');
        assert.equal(observed.has(icon), true);
        assert.equal(requests.length, 0);
        onVisibility([{ target: icon, isIntersecting: true }]);
        await completed;
        assert.equal(requests.length, 0);
        assert.match(icon.src, /assets\/icons\/types\/1\.png$/);
        const missing = { dataset: { characterId: '6000' }, isConnected: true, addEventListener() {} };
        icons.observeCharacterTypeIcon(missing);
        onVisibility([{ target: missing, isIntersecting: true }]);
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(reads, 1);
        assert.deepEqual(requests, ['https://api.seerapi.com/v1/pet/6000']);
        assert.match(missing.src, /assets\/icons\/types\/1\.png$/);
        icons.clearObservedTypeIcons({ contains: candidate => candidate === missing });
        icons.clearObservedTypeIcons({ contains: candidate => candidate === icon });
        assert.equal(observed.has(icon), false);
    } finally { globalThis.IntersectionObserver = previous; }
});
