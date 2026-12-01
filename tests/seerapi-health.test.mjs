import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSeerApi } from "../js/shared/seerapi-health.js";
const good = () => ({ ok: true, json: async () => ({ count: 1, results: [{ id: 1 }] }) });

test("checks uncached data and vote endpoints; empty vote rounds remain healthy", async () => {
    const calls = [];
    assert.equal(await checkSeerApi({ fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return { ok: true, json: async () => ({ count: 0, results: [] }) };
    } }), true);
    assert.equal(calls.length, 2);
    assert.ok(calls.some(call => call.url.includes("peak_pool_vote")));
    assert.ok(calls.every(call => call.options.cache === "no-store"));
});

test("one failed endpoint triggers the warning even when other endpoints work", async () => {
    for (const status of [403, 404, 429, 503]) {
        assert.equal(await checkSeerApi({ fetchImpl: async url =>
            url.includes("peak_pool_vote") ? { ok: false, status } : good() }), false);
    }
});

test("network errors, invalid JSON and broken response schemas are unhealthy", async () => {
    const fetchers = [
        async () => { throw new TypeError("Failed to fetch"); },
        async () => ({ ok: true, json: async () => { throw new SyntaxError(); } }),
        async () => ({ ok: true, json: async () => ({ message: "Not Found" }) }),
        async () => ({ ok: true, json: async () => ({ count: 1, results: [] }) })
    ];
    for (const fetchImpl of fetchers) assert.equal(await checkSeerApi({ fetchImpl }), false);
});

test("slow requests time out and abort both in-flight requests", async () => {
    let aborted = 0;
    const fetchImpl = (url, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => { aborted++; reject(signal.reason); }, { once: true });
    });
    assert.equal(await checkSeerApi({ fetchImpl, timeout: 10 }), false);
    assert.equal(aborted, 2);
});
