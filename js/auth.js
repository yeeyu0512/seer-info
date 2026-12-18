import { oauthCallbackUrl } from "./account/oauth-origin.js";
import { supabaseClient } from "./supabase.js";

export async function login(email, password) {
    return await supabaseClient.auth.signInWithPassword({
        email,
        password
    });
}

export async function logout() {
    return await supabaseClient.auth.signOut({ scope: "local" });
}

export async function getSession() {
    const {
        data: { session },
        error
    } = await supabaseClient.auth.getSession();

    if (error) {
        throw error;
    }

    return session;
}

export async function startOAuth(provider, popup = false) {
    const redirectTo = oauthCallbackUrl(location.origin);
    if (!redirectTo || !["google", "discord"].includes(provider)) {
        throw new Error("登入來源無效");
    }
    sessionStorage.removeItem("seer-security");
    const { data, error } = await supabaseClient.auth.signInWithOAuth({
        provider,
        options: { redirectTo, skipBrowserRedirect: popup }
    });
    if (error) throw error;
    if (popup) {
        const url = new URL(data.url);
        if (url.origin !== new URL(supabaseClient.supabaseUrl).origin ||
            url.pathname !== "/auth/v1/authorize" || url.searchParams.get("provider") !== provider ||
            url.searchParams.get("redirect_to") !== redirectTo || !url.searchParams.get("code_challenge")) {
            throw new Error("授權網址無效");
        }
        return url.href;
    }
}
