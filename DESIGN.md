---
name: Maintainer Desk
colors:
  surface: '#051424'
  surface-dim: '#051424'
  surface-bright: '#2c3a4c'
  surface-container-lowest: '#010f1f'
  surface-container-low: '#0d1c2d'
  surface-container: '#122131'
  surface-container-high: '#1c2b3c'
  surface-container-highest: '#273647'
  on-surface: '#d4e4fa'
  on-surface-variant: '#cbc3d7'
  inverse-surface: '#d4e4fa'
  inverse-on-surface: '#233143'
  outline: '#958ea0'
  outline-variant: '#494454'
  surface-tint: '#d0bcff'
  primary: '#d0bcff'
  on-primary: '#3c0091'
  primary-container: '#a078ff'
  on-primary-container: '#340080'
  inverse-primary: '#6d3bd7'
  secondary: '#7bd0ff'
  on-secondary: '#00354a'
  secondary-container: '#00a6e0'
  on-secondary-container: '#00374d'
  tertiary: '#4edea3'
  on-tertiary: '#003824'
  tertiary-container: '#00a572'
  on-tertiary-container: '#00311f'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#e9ddff'
  primary-fixed-dim: '#d0bcff'
  on-primary-fixed: '#23005c'
  on-primary-fixed-variant: '#5516be'
  secondary-fixed: '#c4e7ff'
  secondary-fixed-dim: '#7bd0ff'
  on-secondary-fixed: '#001e2c'
  on-secondary-fixed-variant: '#004c69'
  tertiary-fixed: '#6ffbbe'
  tertiary-fixed-dim: '#4edea3'
  on-tertiary-fixed: '#002113'
  on-tertiary-fixed-variant: '#005236'
  background: '#051424'
  on-background: '#d4e4fa'
  surface-variant: '#273647'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: '600'
    lineHeight: 2rem
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Inter
    fontSize: 1.25rem
    fontWeight: '600'
    lineHeight: 1.75rem
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: '600'
    lineHeight: 1.5rem
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 0.9375rem
    fontWeight: '400'
    lineHeight: 1.5rem
  body-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '400'
    lineHeight: 1.375rem
  body-sm:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: '400'
    lineHeight: 1.25rem
  code-lg:
    fontFamily: JetBrains Mono
    fontSize: 0.875rem
    fontWeight: '500'
    lineHeight: 1.375rem
  code-md:
    fontFamily: JetBrains Mono
    fontSize: 0.8125rem
    fontWeight: '400'
    lineHeight: 1.25rem
  code-sm:
    fontFamily: JetBrains Mono
    fontSize: 0.75rem
    fontWeight: '400'
    lineHeight: 1.125rem
  label-md:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '500'
    lineHeight: 1rem
    letterSpacing: 0.02em
  label-sm:
    fontFamily: Inter
    fontSize: 0.6875rem
    fontWeight: '500'
    lineHeight: 0.875rem
    letterSpacing: 0.04em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 0.75rem
  gutter-compact: 0.5rem
  margin: 1rem
  margin-panel: 0.75rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1rem
  space-xl: 1.5rem
---

## Brand & Style

The design system establishes a high-performance, distraction-free environment for solo open-source maintainers triaging repository health, triage debt, CI/CD pipeline runs, and security advisories.

### Visual Archetype & Movement

The visual tone blends **Technical Minimalism** with **Subtle Tactile Dev-Tool Pragmatism**:

- **Utilitarian Discipline:** Screen real estate belongs strictly to code analysis, actionable insights, logs, and telemetry. No consumer decorative patterns, floating illustrations, or oversized marketing cards.
- **Terminal & Editor Respect:** Structural pane divisions, explicit splitters, monospace-first metrics, and high legibility emulate top-tier IDEs and modern CLI dashboards.
- **Controlled Focus:** Luminous high-contrast typography emerges against structured, deep midnight navy planes, directing cognitive energy solely to state changes and diagnostic severities.

## Colors

The palette is calibrated strictly for extended low-light desktop sessions, utilizing deep slate-indigo tones with luminous functional accents.

### Palette Architecture

- **Base Surfaces & Backgrounds:**
  - `canvas-base`: `#0B0F19` (Root viewport, titlebar, underlying grid canvas)
  - `surface-base`: `#111728` (Primary workspace canvas, tree-views, sidebars)
  - `surface-elevated`: `#182235` (Active pane, inspector panels, list rows)
  - `surface-overlay`: `#1E293B` (Dropdown menus, command palette, floating popovers)
- **Borders & Dividers:**
  - `border-subtle`: `#24334D` (Structural panel borders, splitters, header dividers)
  - `border-strong`: `#334155` (Input borders, selected cards, active pane indicators)
- **Core Accents:**
  - `primary`: `#8B5CF6` / `primary-light`: `#A78BFA` (Selection, primary actions, focused cursors)
  - `secondary`: `#38BDF8` (Documentation metrics, community pull requests, external links)
- **Semantic & Telemetry Channels:**
  - `status-success`: `#10B981` (Passing checks, zero-vulnerability clean states)
  - `status-warning`: `#F59E0B` (Stale PRs, flaky CI runs, deprecated dependencies)
  - `status-danger`: `#EF4444` (CVE security advisories, broken builds, blocked merges)
- **Typography & Text Contrast:**
  - `text-primary`: `#F8FAFC` (Headers, active metrics, commit hashes, code tokens)
  - `text-secondary`: `#94A3B8` (Metadata, breadcrumbs, column titles)
  - `text-muted`: `#64748B` (Timestamps, keyboard shortcut hints, disabled icons)

## Typography

Typography is split strictly into two roles:

1. **Interface & Prose (`Inter`):** Engineered for high information density, structural hierarchy, and quick scanning across complex issue lists and diagnostic reports.
2. **Telemetry, Git, & Monospace (`JetBrains Mono`):** Applied exclusively to SHAs, file paths, branch references, command lines, terminal output, diff chunks, and badge telemetry.

Tabular figures (`font-variant-numeric: tabular-nums`) must be enabled on all numerical metrics, timestamps, and status counters to prevent layout jitter during polling or background git operations.

## Layout & Spacing

The layout model is governed by a **Resizable Paned Grid Architecture** optimized for desktop mouse and keyboard interactions:

- **Top Shell & Titlebar:** Fixed 38px Electron custom drag region hosting breadcrumbs, current branch, and global status indicator.
- **Panels & Dividers:** 3-column layout (Repository Navigation / Diagnostic Queue / Detail Inspector) separated by persistent 1px `border-subtle` lines rather than gap-based margins.
- **Density Scaling:** Default vertical rhythmic baseline is 4px. Compact list rows use 28px height, default inspection rows use 36px height.
- **Responsive Handling:** When horizontal desktop width drops below 1100px, the detail inspector collapses into an overlay drawer, preserving primary list density.

## Elevation & Depth

Depth is constructed through **Tonal Layering** and **Crisp 1px Boundaries**, avoiding heavy diffused drop shadows that degrade code contrast.

- **Level 0 (Root Base):** `#0B0F19` with no borders.
- **Level 1 (Docked Panels):** `#111728` encased in 1px borders of `#24334D`.
- **Level 2 (Active Cards & Rows):** `#182235` with 1px `#334155` border on hover or selection.
- **Level 3 (Command Palette & Modals):** `#1E293B` featuring 1px border of `#334155` and a tight ambient shadow: `0 12px 32px -4px rgba(3, 7, 18, 0.65), 0 4px 12px -2px rgba(3, 7, 18, 0.45)`.
- **Focus Rings:** Non-offsetting, razor-sharp `0 0 0 1px #8B5CF6` glow to preserve strict panel alignments.

## Shapes

A controlled **Soft (0.25rem / 4px)** radius is enforced across the app:

- Standard inputs, buttons, status badges, and list selections use `rounded` (4px).
- Modal containers, popovers, and floating drawers utilize `rounded-lg` (8px).
- Full circles / pills are forbidden for structural containers; they are reserved exclusively for circular user avatars and boolean state dots.

## Components

### Buttons

- **Primary:** Solid `#8B5CF6` background, `#F8FAFC` text, 4px radius. On hover: `#7C3AED`. Active: `#6D28D9`. Focus: 1px ring `#A78BFA`.
- **Secondary / Ghost:** Transparent background, 1px `#24334D` border, `#F8FAFC` text. On hover: `#182235` background with `#334155` border.
- **Destructive:** Transparent background, 1px `#EF4444` border, `#EF4444` text. On hover: `rgba(239, 68, 68, 0.1)` background.

### Input Fields & Terminal Search

- Height: 32px (Compact), 36px (Standard).
- Background: `#0B0F19`. Border: 1px `#24334D`.
- Text: `#F8FAFC` in `Inter` or `JetBrains Mono` depending on context. Placeholder: `#64748B`.
- State: When focused, border color transitions to `#8B5CF6` with zero layout shift.

### Chips & Badges

- Diagnostic badges are low-saturation surfaces paired with high-contrast foreground glyphs:
  - **Security (CVE):** Background `rgba(239, 68, 68, 0.12)`, border `rgba(239, 68, 68, 0.35)`, text `#FCA5A5`, font `JetBrains Mono` 11px.
  - **Warning / Stale:** Background `rgba(245, 158, 11, 0.12)`, border `rgba(245, 158, 11, 0.35)`, text `#FCD34D`.
  - **Passing:** Background `rgba(16, 185, 129, 0.12)`, border `rgba(16, 185, 129, 0.35)`, text `#6EE7B7`.

### Interactive List Rows (Queue & Issues)

- Base background: transparent.
- Hover: `#182235`.
- Selected: `#1E293B` with a 2px vertical accent bar on the left edge (`#8B5CF6`).
- Information layout: Left-aligned status glyph, monospace identifier, issue title in `text-primary`, and right-aligned timestamp in `text-muted`.

### Inspection Cards & Code Blocks

- Background `#111728`, enclosed in 1px `#24334D`.
- Code blocks inside cards use `#0B0F19` with a subtle top border and 8px interior padding, displaying git diff lines with full-width line-level color tints (`rgba(16, 185, 129, 0.1)` for additions, `rgba(239, 68, 68, 0.1)` for deletions).
