// BWIKI 培養機制 https://wiki.biligame.com/seer/培养机制
// Arrays are indexed by actual star, never by position in the source levels list.
const accuracy = [5,6,7,8,9,10];
const critical = [6.25,7.5,8.8,10,12,14];
const survival = [3,3.5,4,5,6,7];
const notes = [
    {ids:[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15], values:accuracy, text:n => "指定單屬性技能傷害提升 " + n + "%，雙屬性技能不適用。"},
    {ids:[16], values:accuracy, text:n => "命中率提升 " + n + "%。"},
    {ids:[17], values:critical, text:(n,s) => "致命一擊率增加 " + n + "%，" + (s === 0 ? "與原有機率相加。" : "獨立判定。")},
    {ids:[18], values:[5,6,8,10,9,10], text:n => "僅減免攻擊傷害，減傷 " + n + "%。"},
    {ids:[19], values:accuracy, text:n => "對手命中率降低 " + n + "%，對屬性技能也有效。"},
    {ids:[20], values:survival, text:n => "保留體力的觸發機率為 " + n + "%。"},
    {ids:[21], values:[0.3,1.3,1.5,2,2.5,3], text:(n,s) => "瞬殺機率為 " + n + "%。" + (s === 0 ? "零星受攻擊傷害修正影響。" : "技能命中後才會觸發。")},
    {ids:[22], values:survival, text:n => "回滿體力的觸發機率為 " + n + "%。"},
    {ids:[23,24,25,26], text:() => "普通攻擊指物理攻擊技能，需對手命中才會觸發。"},
    {ids:[37], values:[null,null,null,null,70,80], text:n => "觸發時減少 " + n + " 點傷害。"},
    {ids:[38], values:[1,1.3,1.5,2,2.5,3], text:n => "有 " + n + "% 機率閃避攻擊技能。"},
    {ids:[41], values:critical, text:n => "有 " + n + "% 機率免疫當回合受到的致命一擊傷害。"},
    {ids:[42], values:[0,6,7,8,9,10], text:n => "群體攻擊增傷 " + n + "%，由於組隊戰下線，該特性已無實際作用。"}
];

export function traitNote(id, star) {
    const entry = notes.find(item => item.ids.includes(id));
    const value = entry?.values?.[star];
    if (!entry || (entry.values && value == null)) return "";
    return entry.text(value,star);
}
