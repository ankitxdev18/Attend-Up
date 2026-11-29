# AttendUp

<p align="center">
  <strong>Mobile-first student attendance tracker with an Emerald Liquid Glass UI, offline SQLite persistence, What-If Bunk Simulator, and native Android Home Screen Widgets.</strong>
</p>

<p align="center">
  <a href="https://github.com/ankitxdev18/Attend-Up/releases/latest">
    <img src="https://img.shields.io/github/v/release/ankitxdev18/Attend-Up?label=Latest%20Release&color=10B981&style=for-the-badge" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Expo-SDK%2058-050608?style=for-the-badge&logo=expo&logoColor=34D399" alt="Expo SDK 58" />
  <img src="https://img.shields.io/badge/React%20Native-0.83-050608?style=for-the-badge&logo=react&logoColor=34D399" alt="React Native" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="MIT License" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/ankitxdev18/Attend-Up/releases/latest"><strong>Download Latest APK</strong></a> ·
  <a href="PRIVACY.md">Privacy Policy</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

---

## Core Capabilities

- **Unified Emerald Liquid Glass UI** — Obsidian dark theme (`#050608`) with an animated 4-edge Emerald aurora, translucent glass cards, and crisp tabular-numeric typography (`Plus Jakarta Sans` & `JetBrains Mono`).
- **Semester-Wise & Subject-Wise Tracking** — Track by Semesters by default or toggle to individual Subjects anytime in Settings, with **Semester Archive Mode** for read-only history.
- **1-Tap Attendance & Multi-Lecture Logging** — Mark `Present`, `Absent`, `Half Day`, `Holiday`, `Weekly Off`, or `Leave` with `1x–4x` lectures per day, shift tags, and per-date notes.
- **Monthly Target Milestone & Auto-Insights** — Track monthly progress bars, MoM trends, best streaks, and weakest-weekday insights.
- **What-If Bunk Simulator** — Preview the exact impact of attending or missing upcoming classes before committing, alongside safe-bunk margin and recovery-classes-needed calculations.
- **12-Week Heatmap & Monthly Calendar** — Switch seamlessly between a GitHub-style 12-week contribution heatmap and an interactive monthly calendar with a gliding Liquid Glass selection tile.
- **Native Android Home Screen Widgets** — Pin live **Heatmap** or **Monthly Calendar** widgets directly to your Android home screen (`react-native-android-widget`) synced with SQLite.
- **Offline SQLite Persistence** — 100% local-first storage via `expo-sqlite` with optional PIN lock, Attendance Lock, and daily interactive check-in notifications.
- **PDF & CSV Reports + JSON Backups** — Export attendance summaries for any date range, plus full JSON backup/restore with automatic safety snapshots.
- **In-App GitHub Releases Auto-Updater** — Checks for new APK releases on launch and foreground resume, notifies once per release, and launches the Android package installer directly.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | React Native · Expo SDK 58 |
| Language | TypeScript (strict mode) |
| Navigation | React Navigation (Drawer + Native Stack) |
| Animations | `react-native-reanimated` · `react-native-gesture-handler` |
| Local Database | `expo-sqlite` |
| Android Widgets | `react-native-android-widget` |
| Notifications | `expo-notifications` |
| Exports & Sharing | `expo-print` · `expo-file-system` · `expo-sharing` |
| CI/CD | GitHub Actions (`release-apk.yml`) |

---

## Download & Install (Android)

1. Download the latest signed APK from [**GitHub Releases**](https://github.com/ankitxdev18/Attend-Up/releases/latest).
2. Open the downloaded `.apk` on your Android device (allow *Install unknown apps* if prompted).
3. Future updates can be installed directly inside AttendUp via the in-app **Update Available** prompt.

### Android Home Screen Widget Setup

1. Long-press an empty space on your Android home screen and tap **Widgets**.
2. Find **AttendUp** and drag either the **Heatmap** or **Calendar** widget onto your home screen.
3. Open **AttendUp → Settings → Home Screen Widget** to choose the pinned semester/subject, widget style, and month.

---

## Local Development & Build

```bash
# Install dependencies
npm install

# Start Metro dev server
npx expo start

# Typecheck & Lint
npx tsc --noEmit
npx eslint . --max-warnings=0

# Diagnose Expo SDK & config compatibility
npx expo-doctor
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [PRIVACY.md](PRIVACY.md), [SECURITY.md](SECURITY.md), and [LICENSE](LICENSE) for project governance and policies.
