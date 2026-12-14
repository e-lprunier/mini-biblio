import type { NextConfig } from "next";

// App essentiellement côté client (données dans le navigateur ou Supabase) :
// pas besoin de Cache Components.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
