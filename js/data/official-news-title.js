// Keep the event date separate from the publication date shown beside the link.
export function officialNewsTitle(title) {
    if (typeof title !== "string") return null;
    const match = title.replace(/\s+/g, "").match(/^(\d{1,2}月\d{1,2}日)(.+)公告$/);
    if (!match) return null;
    const [, date, subject] = match;
    const maintenance = subject.match(/^(?:例行|定期|臨時)?維護(?:調整)?(?:與|暨|及|、)(.+)$/);
    const topic = maintenance?.[1] ?? subject;
    const prefix = !maintenance ? "" : subject.startsWith("臨時") ? "臨時維護與"
        : subject.includes("維護調整") ? "維護調整與" : "維護與";
    if (topic === "活動更新") return date + prefix + "活動更新";
    if (/^(?:本週|本周)?更新(?:時程|時間)調整$/.test(topic)) {
        return date + prefix + (maintenance ? "時程調整" : "更新時程調整");
    }
    return null;
}
