export function skillLearningLabel({ advanced, special, item, level }) {
    if (item != null && item !== 0) return "道具習得";
    if (advanced) return "神諭覺醒";
    if (special) return "特殊習得";
    return Number.isFinite(Number(level)) && Number(level) > 0 ? Number(level) + " 級習得" : "特殊習得";
}
