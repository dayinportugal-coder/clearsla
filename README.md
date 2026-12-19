# ClearSLA — SLA Tracker & Breach Alerts for Jira Cloud & JSM

**ClearSLA** is a 100% **Runs on Atlassian** Forge app (`nodejs24.x` + native UI Kit + `@forge/kvs`) that brings deterministic business-hours SLA tracking, automated breach alerts, and compliance dashboards to Jira Software and Jira Service Management.

- **Vendor:** Pedro Carvalho Apps
- **Documentation & Landing Page:** https://dayinportugal-coder.github.io/clearsla/
- **Privacy Policy:** https://dayinportugal-coder.github.io/clearsla/privacy.html
- **Security & Data Residency:** https://dayinportugal-coder.github.io/clearsla/security.html
- **Support:** dayinportugal@gmail.com / [GitHub Issues](https://github.com/dayinportugal-coder/clearsla/issues)

## Key Features
- **Deterministic Business-Hours Engine (`src/slaEngine.js`):** Configurable workdays, daily shifts, UTC offsets, holiday dates, and pause statuses.
- **Retroactive Changelog Replay:** Instant accurate SLA calculations for existing issues on install.
- **Native Jira UI:** Issue sidebar SLA card, 60-second Project configurator & compliance dashboard, Global cross-project overview, and Dashboard Gadget.
- **Automated Breach Alerts:** Automatic `sla-at-risk` / `sla-breached` labels and optional deduplicated breach comments via event triggers and hourly scans.
- **1-Click CSV Export:** RFC 4180 compliant with spreadsheet formula-injection protection.

## Development & Tests
```bash
npm install
npm test
forge lint
```
