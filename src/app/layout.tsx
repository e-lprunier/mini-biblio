import type { Metadata, Viewport } from "next";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/cormorant-garamond/600-italic.css";
import "@fontsource/eb-garamond/400.css";
import "@fontsource/eb-garamond/400-italic.css";
import "@fontsource/eb-garamond/600.css";
import "./globals.css";
import { LibraryProvider } from "@/lib/library";
import { AppShell } from "@/components/AppShell";
import { Analytics } from "@vercel/analytics/next";

export const metadata: Metadata = {
  // Chaque page a son titre (onglet, historique, lecteurs d'écran) : « Wishlist · Mini-biblio ».
  title: { default: "Mini-biblio", template: "%s · Mini-biblio" },
  description: "Ma bibliothèque personnelle — wishlist, livres à lire, lectures et notes.",
  appleWebApp: { capable: true, title: "Mini-biblio", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#1d130c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full">
        <LibraryProvider>
          <AppShell>{children}</AppShell>
        </LibraryProvider>
        {/* Mesure d'audience Vercel : pages vues agrégées, sans cookie ni identifiant persistant */}
        <Analytics />
      </body>
    </html>
  );
}
