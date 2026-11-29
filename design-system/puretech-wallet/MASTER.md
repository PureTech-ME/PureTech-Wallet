# Atlas Oasis — Design System Master Specification

> **Identity:** أطلس الثروة — التيل البترولي والنحاس الدافئ (Deep Petroleum Teal & Warm Copper)  
> **Product:** PureTech Wallet (`offline-first` sovereign wealth ledger)  
> **Anti-Slop Policy:** Zero indigo/purple/violet chrome tokens, zero generic unstyled Inter/Cairo pairs, zero glowing glassmorphism cards, zero decorative side bars on rounded boxes, and 100% WCAG 2.2 AA calibrated pairs across Dark and Light surfaces.

---

## 1. Visual Philosophy (60-30-10)
- **60% Sovereign Neutral Canvas:** Abyssal Petroleum `#071316` (Dark) / Mineral Alabaster `#F4F8F7` (Light).
- **30% Architectural Ledger Surfaces:** Deep Harbor `#0F2126` & Elevated Well `#162D33` (Dark) / Pure White `#FFFFFF` & Mineral Mist `#E6F0EE` (Light), delineated once with a clean `1px` hairline border.
- **10% Intentional Action & Metal Accents:** Luminous Teal `#2DD4BF` / `#0F766E` for primary balance & inflow controls, and Warm Copper `#FB923C` / `#C2410C` exclusively for gold reserves, liquidity anchors, and Net Surplus trend trajectories.

## 2. Typography Matrix
- **Arabic (`html[lang="ar"]`):** `Readex Pro` (300–700) — clean geometric Kufi-inspired legibility across dense RTL ledgers.
- **EN / ES Headings (`html[lang="en"], html[lang="es"]`):** `Space Grotesk` (500–700) with `-0.02em` optical tightening.
- **EN / ES Body:** `DM Sans` (400–700).
- **Numeric Figures, Dates, Currencies & Quantities (`.font-mono`):** `Fira Code` with `font-variant-numeric: tabular-nums` and Western digits (`font-feature-settings: "latn" 1, "tnum" 1`). Never applied to `<select>` dropdowns.

## 3. Navigation & Cognitive Load Architecture
5 clear workspaces replace the 7-tab horizontal sprawl:
1. `overview` — Sovereign Equation Bento, Cashflow KPIs, Runway Health, and Atlas Chart Suite.
2. `personal` — Personal Ledger, Monthly Budget Cap, Cashflow Tables, Debts/Installments, and Savings Goals.
3. `assets` — Live FX & 24k/21k/18k Gold Rates + Inline Portfolio Valuation Table.
4. `studio` — Creators Hub (Channel P&L) + Freelance Workspace (Contracts, Milestones, Ledgers).
5. `settings` — Tiered Vault Backups (`.ptw` / `.json`), CSV/PDF Reporting, PIN Security, and isolated Danger Zone.

A persistent Global Context Bar exposes Period filtering, Active Currency conversion, Live FX/Gold pulse, and Quick Log (`N`) across all viewports.
