const stats = ["hp", "atk", "def", "sp_atk", "sp_def", "spd"];

export function hasAdvanceStats(advance) {
    const values = advance?.base_stats;
    return stats.every(key => Number.isSafeInteger(values?.[key]) && values[key] >= 0)
        && values.total === stats.reduce((sum, key) => sum + values[key], 0);
}
