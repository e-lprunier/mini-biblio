import type { Metadata } from "next";

export const metadata: Metadata = { title: "Mon année de lecture" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
