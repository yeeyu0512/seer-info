import test from "node:test";
import assert from "node:assert/strict";
import { normalizePlayerResult, getPeakRankIcon, getPeakRankName, formatPeakLines, renderPeakRank, formatPlayerLoginTime, getPlayerLookupEndpoint, isCnPlayerQueryWindow } from "../js/player-lookup.js";
import { existsSync } from "node:fs";
import { configurePlayerNameConverters, formatPlayerPetName } from '../js/player-lookup.js';
import { createChineseConverters } from '../js/shared/chinese.js';

test('player bag names follow the shared protected-character and 啟 policy', () => {
    const conversions = {
        cn: { '傑': '杰', '託': '托', '裏': '里', '嶽': '岳', '揹': '背', '啓': '启', '啟': '启' },
        tw: { '杰': '傑', '托': '託', '里': '裏', '岳': '嶽', '背': '揹', '启': '啓' }
    };
    configurePlayerNameConverters(createChineseConverters(({ to }) => text => [...text].map(c => conversions[to][c] || c).join('')));
    try {
        assert.equal(formatPlayerPetName('天啓帝君'), '天啟帝君');
        assert.equal(formatPlayerPetName('嶽傑託裏揹'), '岳杰托里背');
        assert.equal(formatPlayerPetName('岳杰托里背'), '岳杰托里背');
        assert.equal(formatPlayerPetName(undefined), '未知精靈');
    } finally {
        configurePlayerNameConverters({ convertToTraditionalChinese: value => value, convertToSimplifiedChinese: value => value });
    }
});

test("maps each supported peak rank to an existing badge and skips unknown ranks", () => {
    for (const rank of ["學徒", "猛將", "天驕", "王者", "聖皇", "宇宙聖皇"]) {
        const icon = getPeakRankIcon(rank);
        assert.equal(icon, `./assets/icons/peak-level/${rank}.png`);
        assert.ok(existsSync(new URL(`../${icon}`, import.meta.url)));
    }
    for (const rank of [undefined, null, "", "未知段位", "../王者", {}]) {
        assert.equal(getPeakRankIcon(rank), null);
    }
});

test("promotes Saint Emperor at 100 stars for both current and highest rank", () => {
    for (const score of [99, 100, 101, 250, "100"]) {
        const value = { rank: "聖皇", score, unit: "star" };
        const name = Number(score) >= 100 ? "宇宙聖皇" : "聖皇";
        assert.equal(getPeakRankName(value), name);
        assert.equal(getPeakRankIcon(getPeakRankName(value)), `./assets/icons/peak-level/${name}.png`);
        const lines = formatPeakLines({ current: value, highest: value });
        assert.equal(lines.current, `${name}${score}星`);
        assert.equal(lines.highest, `${name}${score}星`);
        assert.equal(value.rank, "聖皇");
    }
    assert.equal(getPeakRankName({ rank: "聖皇", score: 100, unit: "score" }), "聖皇");
    assert.equal(getPeakRankName({ rank: "王者", score: 100, unit: "star" }), "王者");
    assert.equal(getPeakRankName(undefined), null);
    const cosmic = { rank: "宇宙聖皇", score: 101, unit: "star" };
    assert.equal(formatPeakLines({ current: cosmic }).current, "宇宙聖皇101星");
});

test("replaces the previous rank badge and preserves text when no badge is available", () => {
    const container = {
        children: [],
        classList: { add() {} },
        replaceChildren() { this.children = []; },
        append(child) { this.children.push(child); },
        ownerDocument: {
            createElement(tag) {
                return { tag, addEventListener(event, handler) { this[event] = handler; } };
            }
        }
    };
    renderPeakRank(container, "聖皇", "聖皇18星");
    assert.equal(container.children[0].src, getPeakRankIcon("聖皇"));
    assert.equal(container.children[0].alt, "");
    assert.equal(container.children[1].textContent, "聖皇18星");
    container.children[0].error();
    assert.equal(container.children[0].hidden, true);
    assert.equal(container.children[1].textContent, "聖皇18星");

    renderPeakRank(container, "學徒", "學徒0分");
    assert.equal(container.children.length, 2);
    assert.equal(container.children[0].src, getPeakRankIcon("學徒"));

    renderPeakRank(container, undefined, "-");
    assert.equal(container.children.length, 1);
    assert.equal(container.children[0].textContent, "-");
});

test("normalizes the approved public player fields", () => {
    const result = normalizePlayerResult({
        data: {
            user_id: 12345,
            nickname: "小玩家",
            online: true,
            server: "台服一區",
            sport: { current_rank: "鑽石", highest_rank: "王者", score: 1200, stars: 3 },
            wild: { current_rank: "白銀", highest_rank: "黃金", score_star: { score: 800, star: 2 } },
            win_rate: "66.7%",
            wins: 20,
            total: 30,
            pets: { primary: "雷伊", secondary: "譜尼" }
        }
    });

    assert.deepEqual(result, {
        userId: 12345,
        nickname: "小玩家",
        online: true,
        server: "台服一區",
        lastLoginTime: null,
        sportCurrentRank: "鑽石",
        sportHighestRank: "王者",
        sportScoreStar: "1200 分／3 星",
        wildCurrentRank: "白銀",
        wildHighestRank: "黃金",
        wildScoreStar: "800 分／2 星",
        wildWinRate: "無對戰統計",
        wildWinRecord: "-",
        winRate: "66.7%",
        winRecord: "20／30",
        primaryPet: "雷伊",
        secondaryPet: "譜尼"
    });
});

test("does not expose fields outside the public display contract", () => {
    const result = normalizePlayerResult({
        player: { user_id: 1, token: "secret", email: "hidden@example.com", nickname: "玩家" }
    });

    assert.deepEqual(Object.keys(result).sort(), [
        "nickname", "online", "lastLoginTime", "primaryPet", "secondaryPet", "server", "sportCurrentRank",
        "sportHighestRank", "sportScoreStar", "userId", "wildCurrentRank", "wildHighestRank",
        "wildScoreStar", "winRate", "winRecord", "wildWinRate", "wildWinRecord"
    ].sort());
});

test("formats last login Unix seconds in UTC+8 and rejects invalid dates", () => {
    assert.equal(normalizePlayerResult({ online: false, last_login_time: 1704067200 }).lastLoginTime, 1704067200);
    assert.equal(formatPlayerLoginTime(1704067200), "2024/01/01 08:00:00（台灣時間）");
    assert.equal(formatPlayerLoginTime(1704124800), "2024/01/02 00:00:00（台灣時間）");
    for (const value of [null, undefined, 0, -1, true, "1704067200", 1704067200000, NaN, Infinity]) {
        assert.equal(formatPlayerLoginTime(value), "未知");
    }
    assert.equal(formatPlayerLoginTime(1704067501, 1704067200000), "未知");
});

test("matches the real API rank and separate mode statistics", () => {
    const result = normalizePlayerResult({user_id: 123, nickname: "甲", online: false,
        sport: {current: {rank: "聖皇", score: 18, unit: "star"}, highest: {rank: "聖皇", score: 18, unit: "star"}, win_rate: {wins: 173, total: 248, percent: 69.758}},
        wild: {current: {rank: "學徒", score: 0, unit: "score"}, highest: {rank: "學徒", score: 0, unit: "score"}, win_rate: {wins: 0, total: 0, percent: null}},
        pets: {primary: ["甲", "甲"], secondary: []}});
    assert.equal(result.sportCurrentRank, "聖皇");
    assert.equal(result.sportScoreStar, "18 星");
    assert.equal(result.winRate, "69.8%");
    assert.equal(result.winRecord, "173／248");
    assert.equal(result.wildWinRate, "無對戰統計");
    assert.equal(result.wildWinRecord, "0／0");
});

test("routes query, health and primary server captcha without inventing a mainland captcha route", () => {
    const base = "https://seer-info-tw-api.koreacentral.cloudapp.azure.com/api";
    assert.equal(getPlayerLookupEndpoint(), `${base}/tw/player/query`);
    assert.equal(getPlayerLookupEndpoint("cn"), `${base}/cn/player/query`);
    assert.equal(getPlayerLookupEndpoint("cn", "status"), `${base}/cn/status`);
    assert.equal(getPlayerLookupEndpoint("tw", "captcha"), `${base}/tw/player/captcha`);
    assert.equal(getPlayerLookupEndpoint("cn", "captcha"), `${base}/cn/player/query`);
    assert.equal(getPlayerLookupEndpoint("https://untrusted.example"), `${base}/tw/player/query`);
});

test("mainland player window uses UTC+8 and includes the whole last Wednesday minute", () => {
    for (const [time, expected] of [
        ["2026-11-04T15:44:59Z", false], ["2026-11-04T15:45:00Z", true],
        ["2026-11-04T15:59:59Z", true], ["2026-11-04T16:00:00Z", false],
        ["2026-11-03T15:50:00Z", false], ["2026-11-05T15:50:00Z", false]
    ]) assert.equal(isCnPlayerQueryWindow(new Date(time)), expected, time);
});

test("expert score formatting has no unknown rank and always uses the fixed icon", () => {
    assert.equal(getPeakRankIcon("專家模式"), "./assets/icons/peak-level/專家模式.png");
    assert.ok(existsSync(new URL("../assets/icons/peak-level/專家模式.png", import.meta.url)));
    for (const score of [0, 1000, 99999]) {
        const lines = formatPeakLines({current: {rank: null, score, unit: "score"},
            highest: {rank: null, score, unit: "score"}}, {expert: true});
        assert.equal(lines.current, `${score}分`);
        assert.equal(lines.highest, `${score}分`);
    }
});
