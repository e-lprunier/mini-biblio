import type { Metadata } from "next";

export const metadata: Metadata = { title: "Fil de mes amis" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
