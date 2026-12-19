import { toast } from "../shared/toast.js";

let openLogin;
let signedIn = false;

export function registerMemberLogin(open) {
    openLogin = open;
}

export function setMemberAccess(active) {
    signedIn = active;
}

// The caller decides whether to retry an operation after authentication.
export function requireMember(trigger, feature) {
    if (signedIn) return true;
    if (openLogin?.(trigger, true)) {
        toast("請先登入會員，即可使用" + feature + "功能", "info");
    }
    return false;
}
