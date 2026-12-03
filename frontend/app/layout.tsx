import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppProvider } from "../lib/store/app-context";
import { AppShell } from "../components/layout/app-shell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Grounded — Every answer grounded, every claim measured",
  description:
    "Provider-agnostic RAG platform with built-in automated evaluation and A/B comparison.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans bg-[var(--bg)] text-[var(--ink)]">
        <AppProvider>
          <AppShell>
            <Suspense fallback={<div className="h-full w-full bg-[var(--bg)]" />}>
              {children}
            </Suspense>
          </AppShell>
        </AppProvider>
      </body>
    </html>
  );
}
