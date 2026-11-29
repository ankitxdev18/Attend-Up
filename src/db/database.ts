import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import type {
  AppSettings,
  AttendanceRecord,
  AttendanceStatus,
  SafetySnapshot,
  ShiftType,
  Subject,
  WidgetStyle,
} from '../types/attendance';
import { SUBJECT_COLORS } from '../theme/tokens';
import { formatDateISO, generateSubjectId } from '../utils/attendance';
import {
  validateBackupPayload,
  validateDateISO,
  validateNote,
  validateOvertimeHours,
  validatePin,
  validateReminderTime,
  validateShift,
  validateStatus,
  validateSubjectName,
  validateTargetPercentage,
} from '../lib/validation';

export class AttendanceLockedError extends Error {
  constructor(message = 'Attendance Lock is enabled. Only today can be edited.') {
    super(message);
    this.name = 'AttendanceLockedError';
  }
}

export class ArchivedSubjectError extends Error {
  constructor(message = 'Archived semesters are read-only. Unarchive to edit.') {
    super(message);
    this.name = 'ArchivedSubjectError';
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  lockAttendance: false,
  preferNote: false,
  darkMode: true,
  reminderEnabled: false,
  reminderTime: '20:00',
  reminderSubjectIds: [],
  widgetSubjectId: 'semester-3',
  widgetStyle: 'heatmap',
  widgetMonth: '',
  pinHash: '',
  lastBackupAt: 0,
  semesterEndDate: '',
  lastUpdateCheckAt: 0,
  dismissedVersion: '',
  notifiedUpdateVersion: '',
  trackingMode: 'semester',
};

const MAX_SAFETY_SNAPSHOTS = 15;

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<void> | null = null;

function getDb(): SQLite.SQLiteDatabase {
  if (!dbInstance) {
    dbInstance = SQLite.openDatabaseSync('attendup.db');
  }
  return dbInstance;
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Initializes SQLite tables, applies lightweight column migrations,
 * and seeds default Semester-3 subject + app settings on first launch.
 */
export async function initDatabase(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const db = getDb();
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS subjects (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        targetPercentage INTEGER NOT NULL DEFAULT 75,
        color TEXT NOT NULL DEFAULT '#10B981',
        sortOrder INTEGER NOT NULL DEFAULT 0,
        autoMarkSundays INTEGER NOT NULL DEFAULT 1,
        scheduleDays TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
        archived INTEGER NOT NULL DEFAULT 0,
        createdAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS records (
        subjectId TEXT NOT NULL,
        date TEXT NOT NULL,
        status TEXT,
        overtimeHours REAL NOT NULL DEFAULT 0,
        classesCount INTEGER NOT NULL DEFAULT 1,
        shift TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        updatedAt INTEGER NOT NULL,
        PRIMARY KEY (subjectId, date)
      );
      CREATE INDEX IF NOT EXISTS idx_records_subject ON records(subjectId);
      CREATE INDEX IF NOT EXISTS idx_records_date ON records(date);
      CREATE INDEX IF NOT EXISTS idx_records_subject_date ON records(subjectId, date);
      CREATE TABLE IF NOT EXISTS settings (
        id TEXT PRIMARY KEY NOT NULL,
        lockAttendance INTEGER NOT NULL DEFAULT 0,
        preferNote INTEGER NOT NULL DEFAULT 0,
        darkMode INTEGER NOT NULL DEFAULT 1,
        reminderEnabled INTEGER NOT NULL DEFAULT 0,
        reminderTime TEXT NOT NULL DEFAULT '20:00',
        reminderSubjectIds TEXT NOT NULL DEFAULT '[]',
        widgetSubjectId TEXT NOT NULL DEFAULT 'semester-3',
        widgetStyle TEXT NOT NULL DEFAULT 'heatmap',
        widgetMonth TEXT NOT NULL DEFAULT '',
        pinHash TEXT NOT NULL DEFAULT '',
        lastBackupAt INTEGER NOT NULL DEFAULT 0,
        semesterEndDate TEXT NOT NULL DEFAULT '',
        lastUpdateCheckAt INTEGER NOT NULL DEFAULT 0,
        dismissedVersion TEXT NOT NULL DEFAULT '',
        notifiedUpdateVersion TEXT NOT NULL DEFAULT '',
        trackingMode TEXT NOT NULL DEFAULT 'semester'
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        id TEXT PRIMARY KEY NOT NULL,
        createdAt INTEGER NOT NULL,
        reason TEXT NOT NULL,
        payloadJson TEXT NOT NULL
      );
    `);

    // Migrate existing settings table columns safely if upgrading from an older schema.
    const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(settings)');
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('reminderSubjectIds')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN reminderSubjectIds TEXT NOT NULL DEFAULT '[]';`
      );
    }
    if (!colNames.has('widgetStyle')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN widgetStyle TEXT NOT NULL DEFAULT 'heatmap';`
      );
    }
    if (!colNames.has('widgetMonth')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN widgetMonth TEXT NOT NULL DEFAULT '';`
      );
    }
    if (!colNames.has('lastBackupAt')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN lastBackupAt INTEGER NOT NULL DEFAULT 0;`
      );
    }
    if (!colNames.has('semesterEndDate')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN semesterEndDate TEXT NOT NULL DEFAULT '';`
      );
    }
    if (!colNames.has('lastUpdateCheckAt')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN lastUpdateCheckAt INTEGER NOT NULL DEFAULT 0;`
      );
    }
    if (!colNames.has('dismissedVersion')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN dismissedVersion TEXT NOT NULL DEFAULT '';`
      );
    }
    if (!colNames.has('notifiedUpdateVersion')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN notifiedUpdateVersion TEXT NOT NULL DEFAULT '';`
      );
    }
    if (!colNames.has('trackingMode')) {
      await db.execAsync(
        `ALTER TABLE settings ADD COLUMN trackingMode TEXT NOT NULL DEFAULT 'semester';`
      );
    }

    const subCols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(subjects)');
    const subColNames = new Set(subCols.map((c) => c.name));
    if (!subColNames.has('scheduleDays')) {
      await db.execAsync(
        `ALTER TABLE subjects ADD COLUMN scheduleDays TEXT NOT NULL DEFAULT '[1,2,3,4,5]';`
      );
    }
    if (!subColNames.has('archived')) {
      await db.execAsync(
        `ALTER TABLE subjects ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;`
      );
    }

    const recCols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(records)');
    const recColNames = new Set(recCols.map((c) => c.name));
    if (!recColNames.has('classesCount')) {
      await db.execAsync(
        `ALTER TABLE records ADD COLUMN classesCount INTEGER NOT NULL DEFAULT 1;`
      );
    }

    const countRow = await db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM subjects'
    );
    if ((countRow?.cnt ?? 0) === 0) {
      await db.runAsync(
        `INSERT INTO subjects (id, name, targetPercentage, color, sortOrder, autoMarkSundays, scheduleDays, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ['semester-3', 'Semester-3', 75, SUBJECT_COLORS[0], 0, 1, '[1,2,3,4,5]', Date.now()]
      );
    }

    const settingsRow = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM settings WHERE id = ?',
      ['app']
    );
    if (!settingsRow) {
      await db.runAsync(
        `INSERT INTO settings (
          id, lockAttendance, preferNote, darkMode, reminderEnabled, reminderTime,
          reminderSubjectIds, widgetSubjectId, widgetStyle, widgetMonth, pinHash, lastBackupAt, semesterEndDate, lastUpdateCheckAt, dismissedVersion
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'app',
          DEFAULT_SETTINGS.lockAttendance ? 1 : 0,
          DEFAULT_SETTINGS.preferNote ? 1 : 0,
          DEFAULT_SETTINGS.darkMode ? 1 : 0,
          DEFAULT_SETTINGS.reminderEnabled ? 1 : 0,
          DEFAULT_SETTINGS.reminderTime,
          JSON.stringify(DEFAULT_SETTINGS.reminderSubjectIds),
          DEFAULT_SETTINGS.widgetSubjectId,
          DEFAULT_SETTINGS.widgetStyle,
          DEFAULT_SETTINGS.widgetMonth,
          DEFAULT_SETTINGS.pinHash,
          DEFAULT_SETTINGS.lastBackupAt,
          DEFAULT_SETTINGS.semesterEndDate,
          DEFAULT_SETTINGS.lastUpdateCheckAt,
          DEFAULT_SETTINGS.dismissedVersion,
        ]
      );
    }
  })();
  return initPromise;
}

function parseScheduleDays(raw: string | null | undefined): number[] {
  if (!raw) return [1, 2, 3, 4, 5];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [1, 2, 3, 4, 5];
    return Array.from(
      new Set(parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
  } catch {
    return [1, 2, 3, 4, 5];
  }
}

export async function getAllSubjects(): Promise<Subject[]> {
  await initDatabase();
  const db = getDb();
  const rows = await db.getAllAsync<{
    id: string;
    name: string;
    targetPercentage: number;
    color: string;
    sortOrder: number;
    autoMarkSundays: number;
    scheduleDays: string;
    archived?: number;
    createdAt: number;
  }>('SELECT * FROM subjects ORDER BY sortOrder ASC, createdAt ASC');

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    targetPercentage: r.targetPercentage,
    color: r.color,
    order: r.sortOrder,
    autoMarkSundays: Boolean(r.autoMarkSundays),
    scheduleDays: parseScheduleDays(r.scheduleDays),
    archived: Boolean(r.archived),
    createdAt: r.createdAt,
  }));
}

export async function getAllRecords(): Promise<AttendanceRecord[]> {
  await initDatabase();
  const db = getDb();
  const rows = await db.getAllAsync<{
    subjectId: string;
    date: string;
    status: string | null;
    overtimeHours: number;
    classesCount?: number;
    shift: string;
    note: string;
    updatedAt: number;
  }>('SELECT * FROM records');

  return rows.map((r) => ({
    subjectId: r.subjectId,
    date: r.date,
    status: (r.status as AttendanceStatus) ?? null,
    overtimeHours: r.overtimeHours ?? 0,
    classesCount: Math.max(1, Math.min(4, Math.round(r.classesCount ?? 1))),
    shift: (r.shift as ShiftType) ?? '',
    note: r.note ?? '',
    updatedAt: r.updatedAt,
  }));
}

export async function getAppSettings(): Promise<AppSettings> {
  await initDatabase();
  const db = getDb();
  const row = await db.getFirstAsync<{
    id: string;
    lockAttendance: number;
    preferNote: number;
    darkMode: number;
    reminderEnabled: number;
    reminderTime: string;
    reminderSubjectIds: string;
    widgetSubjectId: string;
    widgetStyle: string;
    widgetMonth: string;
    pinHash: string;
    lastBackupAt: number;
    semesterEndDate: string;
    lastUpdateCheckAt: number;
    dismissedVersion: string;
    notifiedUpdateVersion?: string;
    trackingMode?: string;
  }>('SELECT * FROM settings WHERE id = ?', ['app']);

  if (!row) return DEFAULT_SETTINGS;
  return {
    id: 'app',
    lockAttendance: Boolean(row.lockAttendance),
    preferNote: Boolean(row.preferNote),
    darkMode: Boolean(row.darkMode),
    reminderEnabled: Boolean(row.reminderEnabled),
    reminderTime: row.reminderTime || '20:00',
    reminderSubjectIds: parseJsonStringArray(row.reminderSubjectIds),
    widgetSubjectId: row.widgetSubjectId || 'semester-3',
    widgetStyle: (row.widgetStyle === 'calendar' ? 'calendar' : 'heatmap') as WidgetStyle,
    widgetMonth: row.widgetMonth || '',
    pinHash: row.pinHash || '',
    lastBackupAt: Number(row.lastBackupAt) || 0,
    semesterEndDate: row.semesterEndDate || '',
    lastUpdateCheckAt: Number(row.lastUpdateCheckAt) || 0,
    dismissedVersion: row.dismissedVersion || '',
    notifiedUpdateVersion: row.notifiedUpdateVersion || '',
    trackingMode: row.trackingMode === 'subject' ? 'subject' : 'semester',
  };
}

export async function updateAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getAppSettings();
  const next: AppSettings = {
    ...current,
    ...patch,
    id: 'app',
    reminderTime:
      patch.reminderTime !== undefined
        ? validateReminderTime(patch.reminderTime)
        : current.reminderTime,
  };
  const db = getDb();
  await db.runAsync(
    `UPDATE settings
     SET lockAttendance = ?, preferNote = ?, darkMode = ?, reminderEnabled = ?,
         reminderTime = ?, reminderSubjectIds = ?, widgetSubjectId = ?,
         widgetStyle = ?, widgetMonth = ?, pinHash = ?, lastBackupAt = ?,
         semesterEndDate = ?, lastUpdateCheckAt = ?, dismissedVersion = ?,
         notifiedUpdateVersion = ?, trackingMode = ?
     WHERE id = 'app'`,
    [
      next.lockAttendance ? 1 : 0,
      next.preferNote ? 1 : 0,
      next.darkMode ? 1 : 0,
      next.reminderEnabled ? 1 : 0,
      next.reminderTime,
      JSON.stringify(next.reminderSubjectIds ?? []),
      next.widgetSubjectId,
      next.widgetStyle,
      next.widgetMonth ?? '',
      next.pinHash,
      Number(next.lastBackupAt) || 0,
      next.semesterEndDate ?? '',
      Number(next.lastUpdateCheckAt) || 0,
      next.dismissedVersion ?? '',
      next.notifiedUpdateVersion ?? '',
      next.trackingMode === 'subject' ? 'subject' : 'semester',
    ]
  );
  return next;
}

export async function saveSubject(input: {
  id?: string;
  name: string;
  targetPercentage: number;
  color: string;
  autoMarkSundays: boolean;
  scheduleDays?: number[];
}): Promise<Subject> {
  await initDatabase();
  const db = getDb();
  const existing = await getAllSubjects();
  const cleanName = validateSubjectName(input.name, existing, input.id);
  const cleanTarget = validateTargetPercentage(input.targetPercentage);
  const cleanSchedule = Array.isArray(input.scheduleDays)
    ? Array.from(
        new Set(
          input.scheduleDays
            .map(Number)
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        )
      ).sort((a, b) => a - b)
    : undefined;

  if (input.id) {
    const prev = existing.find((s) => s.id === input.id);
    const nextSchedule = cleanSchedule ?? prev?.scheduleDays ?? [1, 2, 3, 4, 5];
    await db.runAsync(
      `UPDATE subjects SET name = ?, targetPercentage = ?, color = ?, autoMarkSundays = ?, scheduleDays = ? WHERE id = ?`,
      [
        cleanName,
        cleanTarget,
        input.color,
        input.autoMarkSundays ? 1 : 0,
        JSON.stringify(nextSchedule),
        input.id,
      ]
    );
    const all = await getAllSubjects();
    return all.find((s) => s.id === input.id) ?? all[0];
  }

  const maxOrder = existing.reduce((max, s) => Math.max(max, s.order), -1);
  const newSubject: Subject = {
    id: generateSubjectId(cleanName),
    name: cleanName,
    targetPercentage: cleanTarget,
    color: input.color,
    order: maxOrder + 1,
    autoMarkSundays: input.autoMarkSundays,
    scheduleDays: cleanSchedule ?? [1, 2, 3, 4, 5],
    createdAt: Date.now(),
  };

  await db.runAsync(
    `INSERT INTO subjects (id, name, targetPercentage, color, sortOrder, autoMarkSundays, scheduleDays, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newSubject.id,
      newSubject.name,
      newSubject.targetPercentage,
      newSubject.color,
      newSubject.order,
      newSubject.autoMarkSundays ? 1 : 0,
      JSON.stringify(newSubject.scheduleDays),
      newSubject.createdAt,
    ]
  );
  return newSubject;
}

export async function reorderSubject(
  subjectId: string,
  direction: 'up' | 'down'
): Promise<Subject[]> {
  await initDatabase();
  const db = getDb();
  const subjects = await getAllSubjects();
  const idx = subjects.findIndex((s) => s.id === subjectId);
  if (idx === -1) return subjects;

  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= subjects.length) return subjects;

  const reordered = [...subjects];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(swapIdx, 0, moved);

  await db.withTransactionAsync(async () => {
    for (let i = 0; i < reordered.length; i += 1) {
      await db.runAsync('UPDATE subjects SET sortOrder = ? WHERE id = ?', [i, reordered[i].id]);
    }
  });

  return getAllSubjects();
}

export async function deleteSubjectById(subjectId: string): Promise<void> {
  await initDatabase();
  const db = getDb();
  await createSafetySnapshot('Before deleting subject');
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM records WHERE subjectId = ?', [subjectId]);
    await db.runAsync('DELETE FROM subjects WHERE id = ?', [subjectId]);
  });
}

async function assertAttendanceUnlockedForDate(date: string): Promise<void> {
  const settings = await getAppSettings();
  if (settings.lockAttendance && date !== formatDateISO(new Date())) {
    throw new AttendanceLockedError();
  }
}

async function assertSubjectNotArchived(subjectId: string): Promise<void> {
  const db = getDb();
  const row = await db.getFirstAsync<{ archived?: number }>(
    'SELECT archived FROM subjects WHERE id = ?',
    [subjectId]
  );
  if (row?.archived) {
    throw new ArchivedSubjectError();
  }
}

export async function setSubjectArchived(
  subjectId: string,
  archived: boolean
): Promise<SafetySnapshot> {
  await initDatabase();
  const db = getDb();
  const snapshot = await createSafetySnapshot(
    archived ? 'Before archiving semester' : 'Before unarchiving semester'
  );
  await db.runAsync('UPDATE subjects SET archived = ? WHERE id = ?', [
    archived ? 1 : 0,
    subjectId,
  ]);
  return snapshot;
}

export async function setSubjectDayStatus(
  subjectId: string,
  date: string,
  status: AttendanceStatus
): Promise<void> {
  await initDatabase();
  const validDate = validateDateISO(date);
  const validStatus = validateStatus(status);
  await assertSubjectNotArchived(subjectId);
  await assertAttendanceUnlockedForDate(validDate);

  const db = getDb();
  const existing = await db.getFirstAsync<{
    overtimeHours: number;
    classesCount: number;
    shift: string;
    note: string;
  }>(
    'SELECT overtimeHours, classesCount, shift, note FROM records WHERE subjectId = ? AND date = ?',
    [subjectId, validDate]
  );

  const overtimeHours = existing?.overtimeHours ?? 0;
  const classesCount = Math.max(1, Math.min(4, Math.round(existing?.classesCount ?? 1)));
  const shift = existing?.shift ?? '';
  const note = existing?.note ?? '';

  if (validStatus === null && overtimeHours <= 0 && !shift && !note.trim()) {
    await db.runAsync('DELETE FROM records WHERE subjectId = ? AND date = ?', [
      subjectId,
      validDate,
    ]);
    return;
  }

  await db.runAsync(
    `INSERT INTO records (subjectId, date, status, overtimeHours, classesCount, shift, note, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(subjectId, date) DO UPDATE SET
       status = excluded.status,
       overtimeHours = excluded.overtimeHours,
       classesCount = excluded.classesCount,
       shift = excluded.shift,
       note = excluded.note,
       updatedAt = excluded.updatedAt`,
    [subjectId, validDate, validStatus, overtimeHours, classesCount, shift, note, Date.now()]
  );
}

export async function upsertAttendanceRecord(
  record: Omit<AttendanceRecord, 'updatedAt'>
): Promise<void> {
  await initDatabase();
  const validDate = validateDateISO(record.date);
  const validStatus = validateStatus(record.status);
  const validOt = validateOvertimeHours(record.overtimeHours || 0);
  const validClasses = Math.max(1, Math.min(4, Math.round(record.classesCount ?? 1)));
  const validShift = validateShift(record.shift || '');
  const validNote = validateNote(record.note || '');

  await assertSubjectNotArchived(record.subjectId);
  await assertAttendanceUnlockedForDate(validDate);

  const db = getDb();
  const isEmpty =
    validStatus === null && validOt <= 0 && !validShift && !validNote.trim();

  if (isEmpty) {
    await db.runAsync('DELETE FROM records WHERE subjectId = ? AND date = ?', [
      record.subjectId,
      validDate,
    ]);
    return;
  }

  await db.runAsync(
    `INSERT INTO records (subjectId, date, status, overtimeHours, classesCount, shift, note, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(subjectId, date) DO UPDATE SET
       status = excluded.status,
       overtimeHours = excluded.overtimeHours,
       classesCount = excluded.classesCount,
       shift = excluded.shift,
       note = excluded.note,
       updatedAt = excluded.updatedAt`,
    [
      record.subjectId,
      validDate,
      validStatus,
      validOt,
      validClasses,
      validShift,
      validNote,
      Date.now(),
    ]
  );
}

/**
 * Saves or updates a note for a subject date while preserving any existing
 * attendance status, overtime hours, classes count, and shift.
 */
export async function saveDateNote(
  subjectId: string,
  date: string,
  note: string
): Promise<void> {
  await initDatabase();
  const validDate = validateDateISO(date);
  const validNote = validateNote(note);

  await assertSubjectNotArchived(subjectId);
  await assertAttendanceUnlockedForDate(validDate);

  const db = getDb();
  const existing = await db.getFirstAsync<{
    status: AttendanceStatus;
    overtimeHours: number;
    classesCount: number;
    shift: string;
  }>(
    'SELECT status, overtimeHours, classesCount, shift FROM records WHERE subjectId = ? AND date = ?',
    [subjectId, validDate]
  );

  const status = validateStatus(existing?.status ?? null);
  const overtimeHours = existing?.overtimeHours ?? 0;
  const classesCount = Math.max(1, Math.min(4, Math.round(existing?.classesCount ?? 1)));
  const shift = existing?.shift ?? '';

  if (status === null && overtimeHours <= 0 && !shift && !validNote.trim()) {
    await db.runAsync('DELETE FROM records WHERE subjectId = ? AND date = ?', [
      subjectId,
      validDate,
    ]);
    return;
  }

  await db.runAsync(
    `INSERT INTO records (subjectId, date, status, overtimeHours, classesCount, shift, note, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(subjectId, date) DO UPDATE SET
       note = excluded.note,
       updatedAt = excluded.updatedAt`,
    [
      subjectId,
      validDate,
      status,
      overtimeHours,
      classesCount,
      shift,
      validNote.trim(),
      Date.now(),
    ]
  );
}

export async function createSafetySnapshot(reason: string): Promise<SafetySnapshot> {
  await initDatabase();
  const db = getDb();
  const [subjects, records, settings, latestRow] = await Promise.all([
    getAllSubjects(),
    getAllRecords(),
    getAppSettings(),
    db.getFirstAsync<{
      id: string;
      createdAt: number;
      reason: string;
      payloadJson: string;
    }>('SELECT * FROM snapshots ORDER BY createdAt DESC LIMIT 1'),
  ]);

  if (latestRow && Date.now() - latestRow.createdAt < 5 * 60 * 1000) {
    try {
      const parsed = JSON.parse(latestRow.payloadJson) as {
        subjects?: unknown[];
        records?: unknown[];
        settings?: AppSettings;
      };
      if (
        Array.isArray(parsed.subjects) &&
        Array.isArray(parsed.records) &&
        parsed.subjects.length === subjects.length &&
        parsed.records.length === records.length
      ) {
        return {
          id: latestRow.id,
          createdAt: latestRow.createdAt,
          reason: latestRow.reason,
          subjects,
          records,
          settings: parsed.settings ?? settings,
        };
      }
    } catch {
      // Fall through and create a fresh snapshot if parsing fails.
    }
  }

  const snapshot: SafetySnapshot = {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    reason,
    subjects,
    records,
    settings,
  };

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO snapshots (id, createdAt, reason, payloadJson) VALUES (?, ?, ?, ?)`,
      [
        snapshot.id,
        snapshot.createdAt,
        snapshot.reason,
        JSON.stringify({ subjects, records, settings }),
      ]
    );

    // Prune older snapshots atomically so at most MAX_SAFETY_SNAPSHOTS remain.
    await db.runAsync(
      `DELETE FROM snapshots WHERE id NOT IN (
         SELECT id FROM snapshots ORDER BY createdAt DESC LIMIT ?
       )`,
      [MAX_SAFETY_SNAPSHOTS]
    );
  });

  return snapshot;
}

async function applyValidatedStateInTransaction(payload: {
  subjects: Subject[];
  records: AttendanceRecord[];
  settings?: Partial<AppSettings>;
}): Promise<void> {
  const db = getDb();
  const currentSettings = await getAppSettings();
  const mergedSettings: AppSettings = {
    ...currentSettings,
    ...(payload.settings ?? {}),
    id: 'app',
  };

  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM subjects');
    await db.runAsync('DELETE FROM records');

    for (const s of payload.subjects) {
      await db.runAsync(
        `INSERT INTO subjects (id, name, targetPercentage, color, sortOrder, autoMarkSundays, scheduleDays, archived, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.id,
          s.name,
          s.targetPercentage,
          s.color,
          s.order,
          s.autoMarkSundays ? 1 : 0,
          JSON.stringify(s.scheduleDays ?? [1, 2, 3, 4, 5]),
          s.archived ? 1 : 0,
          s.createdAt,
        ]
      );
    }

    for (const r of payload.records) {
      await db.runAsync(
        `INSERT INTO records (subjectId, date, status, overtimeHours, classesCount, shift, note, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.subjectId,
          r.date,
          r.status,
          r.overtimeHours,
          Math.max(1, Math.min(4, Math.round(r.classesCount ?? 1))),
          r.shift,
          r.note,
          r.updatedAt,
        ]
      );
    }

    await db.runAsync(
      `UPDATE settings
       SET lockAttendance = ?, preferNote = ?, darkMode = ?, reminderEnabled = ?,
           reminderTime = ?, reminderSubjectIds = ?, widgetSubjectId = ?,
           widgetStyle = ?, widgetMonth = ?, pinHash = ?, lastBackupAt = ?
       WHERE id = 'app'`,
      [
        mergedSettings.lockAttendance ? 1 : 0,
        mergedSettings.preferNote ? 1 : 0,
        mergedSettings.darkMode ? 1 : 0,
        mergedSettings.reminderEnabled ? 1 : 0,
        mergedSettings.reminderTime,
        JSON.stringify(mergedSettings.reminderSubjectIds ?? []),
        mergedSettings.widgetSubjectId,
        mergedSettings.widgetStyle,
        mergedSettings.widgetMonth ?? '',
        mergedSettings.pinHash || '',
        Number(mergedSettings.lastBackupAt) || 0,
      ]
    );
  });
}

export async function restoreSafetySnapshot(snapshotId: string): Promise<boolean> {
  await initDatabase();
  const db = getDb();
  const row = await db.getFirstAsync<{ payloadJson: string }>(
    'SELECT payloadJson FROM snapshots WHERE id = ?',
    [snapshotId]
  );
  if (!row) return false;

  const parsed = JSON.parse(row.payloadJson) as unknown;
  const validated = validateBackupPayload(parsed);
  await applyValidatedStateInTransaction(validated);
  return true;
}

export async function restoreFromBackupJson(rawPayload: unknown): Promise<void> {
  await initDatabase();
  const validated = validateBackupPayload(rawPayload);
  await createSafetySnapshot('Before backup restore');
  await applyValidatedStateInTransaction(validated);
}

export async function getAllSnapshots(): Promise<SafetySnapshot[]> {
  await initDatabase();
  const db = getDb();
  const rows = await db.getAllAsync<{
    id: string;
    createdAt: number;
    reason: string;
    payloadJson: string;
  }>('SELECT * FROM snapshots ORDER BY createdAt DESC');

  return rows.map((r) => {
    const parsed = JSON.parse(r.payloadJson) as {
      subjects: Subject[];
      records: AttendanceRecord[];
      settings: AppSettings;
    };
    return {
      id: r.id,
      createdAt: r.createdAt,
      reason: r.reason,
      subjects: parsed.subjects ?? [],
      records: parsed.records ?? [],
      settings: parsed.settings ?? DEFAULT_SETTINGS,
    };
  });
}

async function upsertDayStatusesInTransaction(
  subjectIds: string[],
  dates: string[],
  status: AttendanceStatus
): Promise<void> {
  const db = getDb();
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (const subjectId of subjectIds) {
      for (const date of dates) {
        const existing = await db.getFirstAsync<{
          overtimeHours: number;
          classesCount: number;
          shift: string;
          note: string;
        }>(
          'SELECT overtimeHours, classesCount, shift, note FROM records WHERE subjectId = ? AND date = ?',
          [subjectId, date]
        );

        const overtimeHours = existing?.overtimeHours ?? 0;
        const classesCount = Math.max(1, Math.min(4, Math.round(existing?.classesCount ?? 1)));
        const shift = existing?.shift ?? '';
        const note = existing?.note ?? '';

        if (status === null && overtimeHours <= 0 && !shift && !note.trim()) {
          await db.runAsync('DELETE FROM records WHERE subjectId = ? AND date = ?', [
            subjectId,
            date,
          ]);
          continue;
        }

        await db.runAsync(
          `INSERT INTO records (subjectId, date, status, overtimeHours, classesCount, shift, note, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(subjectId, date) DO UPDATE SET
             status = excluded.status,
             overtimeHours = excluded.overtimeHours,
             classesCount = excluded.classesCount,
             shift = excluded.shift,
             note = excluded.note,
             updatedAt = excluded.updatedAt`,
          [subjectId, date, status, overtimeHours, classesCount, shift, note, now]
        );
      }
    }
  });
}

export async function bulkSetAllStatusForDate(
  date: string,
  status: Exclude<AttendanceStatus, null>,
  _reason: string
): Promise<SafetySnapshot | null> {
  await initDatabase();
  const validDate = validateDateISO(date);
  const validStatus = validateStatus(status);
  if (!validStatus) {
    throw new Error('Status is required for bulk update.');
  }
  await assertAttendanceUnlockedForDate(validDate);
  const subjects = (await getAllSubjects()).filter((s) => !s.archived);
  await upsertDayStatusesInTransaction(
    subjects.map((s) => s.id),
    [validDate],
    validStatus
  );
  return null;
}

export async function bulkSetSubjectsDayStatus(
  subjectIds: string[],
  date: string,
  status: AttendanceStatus
): Promise<void> {
  await initDatabase();
  const validDate = validateDateISO(date);
  const validStatus = validateStatus(status);
  await assertAttendanceUnlockedForDate(validDate);
  if (subjectIds.length === 0) return;
  const activeIds = new Set(
    (await getAllSubjects()).filter((s) => !s.archived).map((s) => s.id)
  );
  const targetIds = subjectIds.filter((id) => activeIds.has(id));
  if (targetIds.length === 0) return;
  await upsertDayStatusesInTransaction(targetIds, [validDate], validStatus);
}

export async function bulkSetSubjectDatesStatus(
  subjectId: string,
  dates: string[],
  status: Exclude<AttendanceStatus, null>,
  reason: string
): Promise<SafetySnapshot> {
  await initDatabase();
  await assertSubjectNotArchived(subjectId);
  const validStatus = validateStatus(status);
  if (!validStatus) {
    throw new Error('Status is required for bulk update.');
  }
  const uniqueDates = Array.from(new Set(dates)).map((d) => validateDateISO(d));
  for (const d of uniqueDates) {
    await assertAttendanceUnlockedForDate(d);
  }

  const snapshot = await createSafetySnapshot(reason);
  await upsertDayStatusesInTransaction([subjectId], uniqueDates, validStatus);
  return snapshot;
}

/**
 * Hashes a 4-digit PIN with a cryptographic random 16-byte hex salt using SHA-256.
 * Stored format: `<saltHex>$<sha256Hex>`
 */
export async function hashPin(pin: string): Promise<string> {
  const validPin = validatePin(pin);
  const saltBytes = await Crypto.getRandomBytesAsync(16);
  const saltHex = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${saltHex}:${validPin}`
  );
  return `${saltHex}$${digest}`;
}

export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.includes('$')) return false;
  if (!/^\d{4}$/.test(pin)) return false;
  const [saltHex, expectedDigest] = storedHash.split('$');
  if (!saltHex || !expectedDigest) return false;
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${saltHex}:${pin}`
  );
  return digest === expectedDigest;
}
