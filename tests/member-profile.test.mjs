import test from "node:test";
import assert from "node:assert/strict";
import { validName, identityAvatar } from "../js/account/member-profile.js";

test("profile names count Unicode code points and reject blank or control input", () => {
    for (const name of ["新手賽爾", "😀".repeat(20), "<img onerror=x>", "🧑‍🚀"]) assert.ok(validName(name));
    for (const name of ["", " 　", "😀".repeat(21), "a\u0000", "a\n", "a\u0085", "\ud800"]) assert.ok(!validName(name));
});

test("profile images require a matching identity and trusted HTTPS origin", () => {
    const google = "https://lh3.googleusercontent.com/a/avatar";
    const discord = "https://cdn.discordapp.com/avatars/1/abc.png";
    const user = { identities: [
        { provider: "discord", identity_data: { avatar_url: discord } },
        { provider: "google", identity_data: { picture: google } }
    ] };
    assert.equal(identityAvatar(user, "google"), google);
    assert.equal(identityAvatar(user, "discord"), discord);
    user.identities.shift();
    assert.equal(identityAvatar(user, "discord"), undefined);
    for (const picture of [discord, "http://lh3.googleusercontent.com/a", "https://lh3.googleusercontent.com.evil.org/",
        "https://lh3.googleusercontent.com@evil.org/", "javascript:alert(1)", "data:image/png,example"]) {
        user.identities[0].identity_data.picture = picture;
        assert.equal(identityAvatar(user, "google"), undefined);
    }
});

test("profile reads deduplicate and late account responses cannot repopulate the menu", async () => {
    const { createMemberProfile } = await import("../js/account/member-profile.js");
    const name = {}, trigger = { addEventListener() {} };
    const doc = { getElementById: id => id === "account-name" ? name : trigger };
    const reads = [];
    const client = { from(table) {
        assert.equal(table, "user_profiles");
        return { select: () => ({ eq: (column, id) => ({
            maybeSingle: () => new Promise(resolve => {
                assert.equal(column, "user_id");
                reads.push({ id, resolve });
            })
        }) }) };
    } };
    const profile = createMemberProfile(doc, client, {}, { querySelector: () => null });
    const flush = () => new Promise(resolve => setImmediate(resolve));
    profile.connect({ id: "first" });
    profile.connect({ id: "first" });
    profile.invalidate("second");
    profile.connect({ id: "second" });
    assert.deepEqual(reads.map(row => row.id), ["first", "second"]);
    reads[1].resolve({ data: null });
    await flush();
    assert.equal(name.textContent, "新手賽爾");
    reads[0].resolve({ data: { display_name: "舊會員", avatar_type: "default" } });
    await flush();
    assert.equal(name.textContent, "新手賽爾");
    profile.connect({ id: "third" });
    profile.reset();
    reads[2].resolve({ data: { display_name: "已登出", avatar_type: "default" } });
    await flush();
    assert.equal(name.textContent, "");
    assert.equal(trigger.hidden, true);
});
