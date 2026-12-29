import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { consumeSecurityState } from "../js/account/security-state.js";

test("security redirects consume valid and invalid state once, distinguishing missing tasks", t => {
    const storage = new Map();
    globalThis.sessionStorage = { getItem: key => storage.get(key) ?? null, removeItem: key => storage.delete(key) };
    t.after(() => delete globalThis.sessionStorage);
    const base = { id: randomUUID(), provider: "google", action: "reauth", identity: randomUUID(), start: Date.now() };
    for (const result of [false, true]) {
        const key = result ? "seer-security-result" : "seer-security";
        const task = { ...base, ...result ? { outcome: "success" } : { verifier: JSON.stringify("a".repeat(64)) } };
        const consume = raw => {
            storage.set(key, raw);
            const value = consumeSecurityState(result);
            assert.equal(storage.has(key), false);
            assert.equal(consumeSecurityState(result), undefined);
            return value;
        };
        assert.deepEqual(consume(JSON.stringify(task)), task);
        const avatar = { ...task, action: "avatar", provider: "discord" };
        assert.deepEqual(consume(JSON.stringify(avatar)), avatar);
        assert.equal(consume(JSON.stringify({ ...avatar, provider: "google" })), null);
        assert.equal(consume(JSON.stringify({ ...avatar, identity: null })), null);
        for (const raw of ["", "{", "null", "[]"]) assert.equal(consume(raw), null);
        for (const change of [{ start: Date.now() - 600000 }, { start: Date.now() + 600000 },
            { id: 42 }, { identity: null }, { provider: "constructor" }, { action: "delete" },
            result ? { outcome: "unknown" } : { verifier: "broken" }]) {
            assert.equal(consume(JSON.stringify({ ...task, ...change })), null);
        }
    }
});
