import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/Nav";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: "Plant Semantic Layer",
  description:
    "An ontology layer for AI on an ISA-88 plant knowledge graph: Neo4j + n10s (OWL, SKOS, SHACL) + Groq. Ontology-grounded questions, change impact, data quality and capability matching.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#121923" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <Nav />
        <main className="container">
          {children}
          <footer className="footer">
            Portfolio prototype · All plant data is simulated (ISA-88 batch plant, 30 batches) · Neo4j + n10s (neosemantics) ·
            LLM: Groq (gpt-oss) · The app only reads the graph; AI proposals are never written automatically.
          </footer>
        </main>
      </body>
    </html>
  );
}
