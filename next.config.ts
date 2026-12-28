import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/* Content-Security-Policy (sans nonce : les pages restent statiques).
   - img-src : seulement les sources de couvertures et d'avatars connues. Une URL d'image arbitraire
     (pixel espion sur un profil public) n'est donc jamais chargée chez les visiteurs.
   - connect-src : notre API et le projet Supabase (REST, Auth, Realtime).
   - challenges.cloudflare.com : CAPTCHA Turnstile (script + iframe) sur la connexion, l'inscription et le mot de passe oublié. */
const TURNSTILE = "https://challenges.cloudflare.com";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseOrigins = supabaseUrl ? (() => {
  const u = new URL(supabaseUrl);
  return `${u.origin} wss://${u.host}`;
})() : "";

const IMAGE_HOSTS = [
  supabaseUrl ? new URL(supabaseUrl).origin : "", // photos de profil (Supabase Storage, bucket « avatars »)
  "https://books.google.com", // couvertures Google Books
  "https://*.googleusercontent.com", // couvertures Google Books, avatars Google
  "https://covers.openlibrary.org", // couvertures Open Library…
  "https://archive.org https://*.archive.org", // … qui redirigent vers archive.org
].filter(Boolean).join(" ");

const csp = [
  "default-src 'self'",
  // En production, la mesure d'audience Vercel est servie par le site lui-même (/_vercel/insights) : 'self' suffit.
  `script-src 'self' 'unsafe-inline' ${TURNSTILE}${isDev ? " 'unsafe-eval' https://va.vercel-scripts.com" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${IMAGE_HOSTS}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigins} ${TURNSTILE}`.replace(/\s+/g, " "),
  `frame-src ${TURNSTILE}`,
  "media-src 'self' blob:", // caméra du scanner
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

// App essentiellement côté client (données dans le navigateur ou Supabase) :
// pas besoin de Cache Components.
const nextConfig: NextConfig = {
  // Identifiant de ce déploiement, figé dans le code envoyé au navigateur et dans /api/version.
  // L'app installée compare les deux en revenant au premier plan, pour ne jamais rester sur une ancienne version.
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || "dev",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" }, // pour les vieux navigateurs ; les récents lisent frame-ancestors
          // Caméra réservée au site lui-même (jamais à un contenu tiers). Pas de règle propre à /ajouter :
          // l'app change de page sans recharger le document, la politique de la première page chargée resterait en vigueur
          // et le scanner serait bloqué en arrivant depuis l'accueil.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
