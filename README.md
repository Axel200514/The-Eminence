![The Eminence Banner](docs/assets/banner-hero.png)

# The Eminence

The Eminence is an independent, responsive web tracker platform designed to monitor multi-clan statistics, member trophy progression, weekly performance rankings, and audit reports in Brawl Stars. It combines live API data with historical snapshots to deliver interactive evolution charts, detailed player profiles, and client-side report exports.

> **Disclaimer**: This is a personal, non-commercial community and educational project, it is an unofficial fan-made tracker and is not affiliated with, endorsed, or sponsored by Supercell.

---

## Interface & Preview

### 1. Clan Overview & KPIs
Hero header featuring an orbiting club emblem, clan metadata, and real-time summary cards for total trophies, active members, leadership, and trophy requirements.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Home Desktop](docs/assets/pc-home.png) | <img src="docs/assets/mobile-home.jpg" width="320" alt="The Eminence Home Mobile"> |

### 2. Trophy Progression & Member Roster
Interactive clan trophy evolution chart (`7D`, `Mes`, `Todo`) paired with live member search, trophy/name sorting, CSV export, and clan switching.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Roster Desktop](docs/assets/pc-roster.png) | <img src="docs/assets/mobile-roster.jpg" width="320" alt="The Eminence Roster Mobile"> |

### 3. Player Profile & Stats
Detailed modal breakdown displaying current and record trophies, prestige metrics, Ranked tiers, Fame level, XP progression, and mode victories, with one-click graphic card export.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Player Stats Desktop](docs/assets/pc-player-stats.png) | <img src="docs/assets/mobile-player-stats.jpg" width="320" alt="The Eminence Player Stats Mobile"> |

### 4. Player History, Progression & Top Brawlers
Individual trophy history graph with timeframe filters alongside unlocked Brawlers, Star Powers, Gadgets, Gears, Hypercharges, and Top Brawlers cards.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Player History Desktop](docs/assets/pc-player-history.png) | <img src="docs/assets/mobile-player-history.jpg" width="320" alt="The Eminence Player History Mobile"> |

### 5. Weekly Winners Announcement
Celebration overlay highlighting the top weekly performers across Global and configured clan scopes before entering the full leaderboard.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Weekly Winners Desktop](docs/assets/pc-winners.png) | <img src="docs/assets/mobile-winners.jpg" width="320" alt="The Eminence Weekly Winners Mobile"> |

### 6. Weekly Podium (Hall of Fame)
Closed-week performance podium ranking the top three trophy pushers with global and per-clan scope filters and period switching.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Weekly Podium Desktop](docs/assets/pc-podium-previous.png) | <img src="docs/assets/mobile-podium-previous.jpg" width="320" alt="The Eminence Weekly Podium Mobile"> |

### 7. Current Cycle Leaders & Ghost Zone
Live tracking of the active weekly cycle leaders paired with the Ghost Zone (*Zona de Fantasmones*) to spotlight the lowest trophy contributions.

| Desktop View | Mobile View |
| :---: | :---: |
| <img src="docs/assets/pc-podium-current.png" alt="The Eminence Current Leaders Desktop"><br><br><img src="docs/assets/pc-ghosts.png" alt="The Eminence Ghost Zone Desktop"> | <img src="docs/assets/mobile-podium-current.jpg" width="320" alt="The Eminence Current Cycle Mobile"> |

### 8. Clan Audit & PDF Reports
On-demand clan audit generator supporting weekly, monthly, and global historical ranges with net trophy balance, activity summary, top MVPs, member variation table, and multi-page PDF export.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Audit Report Desktop](docs/assets/pc-reports.png) | <img src="docs/assets/mobile-reports.jpg" width="320" alt="The Eminence Audit Report Mobile"> |

### 9. Detailed Player Trophy Report & Dual Calendar
Horizontal player trophy breakdown triggered from the profile chart, featuring period balance tracking, `Línea` / `Barras` chart modes, a Thu–Wed weekly and monthly calendar selector, and dynamic period KPIs (`Promedio`, `Mejor`, `Peor`, `Pico del Período`).

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Player Report Desktop](docs/assets/pc-player-report.png) | <img src="docs/assets/mobile-player-report.jpg" width="320" alt="The Eminence Player Report Mobile"> |

### 10. Individual Player PDF Export
Client-side A4 PDF generation for any selected player period (`Semana`, `Mes`, `Todo`), rendering an offscreen high-DPI chart snapshot alongside the period balance and KPI cards across desktop and mobile devices.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Player PDF Desktop](docs/assets/pc-player-report-pdf.png) | <img src="docs/assets/mobile-player-report-pdf.jpg" width="320" alt="The Eminence Player PDF Mobile"> |

### 11. Clan Trophy Evolution Report
Dedicated horizontal clan trophy breakdown with period balance tracking (`Semana`, `Mes`, `Todo`), `Línea` / `Barras` daily-delta chart modes, dynamic period KPIs, and PDF export.

| Desktop View | Mobile View |
| :---: | :---: |
| ![The Eminence Clan Report Desktop](docs/assets/pc-clan-report.png) | <img src="docs/assets/mobile-clan-report.jpg" width="320" alt="The Eminence Clan Report Mobile"> |

### 12. Shareable Player Stat Card
One-click high-resolution PNG card export summarizing a player's current and record trophies, prestige breakdown, Ranked tiers, Fame level, XP, estimated hours, and mode victories.

| Exported Card |
| :---: |
| <img src="docs/assets/player-stat-card.png" width="640" alt="The Eminence Shareable Player Stat Card"> |

---

## Key Features

- **Serverless Edge & Historical Snapshots**: Cloudflare Pages Functions paired with a Cloudflare D1 database to proxy clan/player requests with caching and record historical trophy snapshots.
- **Interactive Evolution Charts**: Responsive line and daily-delta bar charts powered by Chart.js (`7D`, `Mes`, `Todo`, `Línea`, `Barras`) with auto-hiding tooltips for both clan-wide and individual player histories.
- **Detailed Player Trophy Report & Dual Calendar**: Dedicated horizontal report modal with GPU-composited period balance bar, Thu–Wed weekly and 12-month calendar picker, dynamic period KPIs, and abort-safe full history loading.
- **Multi-Clan Support**: Dynamic multi-clan switching configured via `app/app.config.js`, sharing core services, charting, and reporting utilities across all monitored clans.
- **Weekly Podium & Ghost Zone**: Automated weekly cycle comparisons across Global and per-clan scopes featuring a Top 3 Hall of Fame, winner announcement modal, and low-contribution tracking.
- **In-Browser Audit Reports & Exports**: Generate weekly, monthly, or global clan audits and individual player trophy reports, exporting them as paginated A4 PDFs (`jsPDF` + `html2canvas`), roster CSV spreadsheets (UTF-8 BOM), or shareable PNG player stat cards.
- **Native Template Rendering**: Uses HTML `<template>` cloning and `DocumentFragment` batching for member cards, brawler grids, podium stands, calendar grids, and report rows to keep DOM updates clean and lightweight.
- **GPU-Friendly Visual Polish**: Hardware-accelerated animations (`transform` and `opacity` transitions), responsive grid layouts, and local asset icons for Ranked, Fame, Prestige, and game modes.
- **Zero-Account Access & Transparency**: Read-only public stats interface with no user logins or tracking cookies, complemented by a dedicated `legal.html` terms and privacy page.

---

## Tech Stack

- **Frontend Core**: HTML5, CSS3, and Vanilla JavaScript (ES Modules)
- **Serverless Backend**: Cloudflare Pages Functions
- **Database**: Cloudflare D1 (SQLite at the edge for historical clan and player snapshots)
- **Charts & Exports**: Chart.js, html2canvas, and jsPDF
- **DOM Engine**: Native `<template>` elements with modular service and utility classes
- **Styling**: CSS Custom Properties (`variables.css`), Flexbox/Grid layouts, responsive media queries, and keyframe animations
- **Typography**: Local `Outfit` font family (`Light`, `Regular`, `SemiBold`, `ExtraBold`)

---

## Project Structure

```text
The-Eminence/
├── index.html                      # Main clan tracker entry point and HTML templates
├── legal.html                      # Terms of service and privacy notice
├── _headers                        # Cloudflare Pages security and cache headers
├── robots.txt                      # Search engine crawler directives
├── sitemap.xml                     # XML sitemap
├── favicon.ico                     # Site favicon
├── LICENSE                         # License and Supercell Fan Content Policy terms
├── README.md                       # Project documentation and previews
├── docs/
│   └── assets/                     # Banners, desktop/mobile screenshots, and exported stat card
├── styles/                         # Design tokens, modular stylesheets, icons, and fonts
│   ├── Fonts/                      # Local Outfit font files (.ttf)
│   ├── Icons/                      # Ranked, Fame, Prestige, and stat icons
│   ├── variables.css               # Color palette, borders, shadows, and font-face rules
│   ├── reset.css                   # Base cross-browser normalization
│   ├── navbar.css                  # Top navigation bar and clan switcher controls
│   ├── cards.css                   # Clan header, orbit system, charts, and member cards
│   ├── modals.css                  # Player profile, stats, brawlers, and share card styles
│   ├── podium.css                  # Weekly podium, ghost zone, and winners overlay
│   ├── report.css                  # Clan audit modal and print-mode styles
│   ├── player-report.css           # Horizontal player/clan trophy report, calendar, and PDF styles
│   ├── legal.css                   # Legal notice page layout
│   ├── utilities.css               # Reusable helper and PDF root classes
│   └── animations.css              # GPU-composited podium and highlight animations
├── functions/                      # Serverless edge endpoints and D1 history queries
├── modules/
│   ├── core/
│   │   ├── edge/                   # Edge utilities, CORS, and tag normalization
│   │   └── services/               # HTTP, clan, player, and history API services
│   ├── clan-report/                # Clan audit modal and multi-page PDF generator
│   ├── player-report/              # Player/clan trophy report model, service, calendar, and modal
│   └── shared/
│       └── utils/                  # ChartManager, motion, PDF export, script loader, legal, and formatters
└── app/
    ├── app.js                      # Main application controller and UI lifecycle
    └── app.config.js               # Dynamic multi-clan and platform configuration
```

---

## License

Copyright (c) 2026 Axel (Axel200514). All rights reserved.  
See [LICENSE](LICENSE) for full terms regarding proprietary source code, UI/UX design restrictions, liability disclaimer, and Supercell Fan Content Policy compliance.

---

<sub>*Development note: AI-assisted tooling was used occasionally during maintenance for multi-clan refactoring, D1/API auditing, race-condition and static bug hunting, and code review.*</sub>

