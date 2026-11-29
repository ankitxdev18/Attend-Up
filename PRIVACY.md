# Privacy Policy

**Effective Date:** November 29, 2026

AttendUp is designed as a **100% offline-first** student attendance tracker. Your data belongs to you.

## Data Storage
- **Local-Only Persistence:** All semesters, subjects, attendance logs, class notes, reminders, PIN hashes, and safety snapshots are stored exclusively on your device using local SQLite (`expo-sqlite`).
- **User-Initiated Exports:** PDF/CSV reports and JSON backup files are only created when you explicitly tap Export or Backup.

## Network & Telemetry
- **Zero Analytics or Tracking:** AttendUp does not collect analytics, crash telemetry, advertising IDs, or usage data. No third-party tracking SDKs are included.
- **Optional Update Checks:** When checking for app updates, AttendUp makes a read-only HTTPS request to `https://api.github.com/repos/ankitxdev18/Attend-Up/releases/latest` to compare the latest public release version. No personal or attendance data is ever transmitted.

## Contact
If you have any privacy questions, please open an issue in the [AttendUp repository](https://github.com/ankitxdev18/Attend-Up/issues).
