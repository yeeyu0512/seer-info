// PKCE verification needs the same browser storage that started authorization.
const allowedOrigins = new Set([
    "https://seerinfo.app",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

export function oauthCallbackUrl(origin) {
    return allowedOrigins.has(origin) ? new URL("/auth/callback.html", origin).href : null;
}
