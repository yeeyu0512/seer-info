const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const outcomes = ["success", "failure", "conflict", "cancelled", "account_mismatch"];

// Only an absent task may fall through to ordinary OAuth login.
export function consumeSecurityState(result = false) {
    const key = result ? "seer-security-result" : "seer-security";
    try {
        const raw = sessionStorage.getItem(key);
        if (raw === null) return undefined;
        sessionStorage.removeItem(key);
        const task = JSON.parse(raw);
        const { id, action, provider, identity, start, verifier, outcome } = task;
        if (typeof id !== "string" || !uuid.test(id) ||
            !["google", "discord"].includes(provider) ||
            !(["link", "reauth"].includes(action) || (action === "avatar" && provider === "discord")) ||
            (action === "link" ? identity !== undefined : typeof identity !== "string" || !uuid.test(identity)) ||
            !Number.isSafeInteger(start) || start > Date.now() || Date.now() - start >= 600000) return null;
        if (result) return outcomes.includes(outcome) ? task : null;
        const pkce = JSON.parse(verifier);
        if (typeof verifier !== "string" || typeof pkce !== "string" ||
            !/^[A-Za-z0-9._~-]{43,128}$/.test(pkce)) return null;
        return task;
    } catch {
        return null;
    }
}
