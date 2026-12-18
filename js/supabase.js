const SUPABASE_URL = "https://fytveoihtxudmqxqjbqf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_b3cy9cFuyaJW8_Cb2ku1Rw_0sceHGEg";

if (!window.supabase) {
    await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3/dist/umd/supabase.js";
        script.onload = resolve;
        script.onerror = () => reject(new Error("登入服務載入失敗"));
        document.head.append(script);
    });
}

export const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    { auth: { flowType: "pkce", detectSessionInUrl: false, persistSession: true, autoRefreshToken: true } }
);
