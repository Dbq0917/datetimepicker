/**
 * @format
 * @flow strict-local
 *
 * Behavior layer for date drafts.
 *
 * The picker itself is a controlled native wrapper: the application owns the
 * `Date` that is displayed. The helpers in this module keep that owned draft
 * correct across the interruptions described by the product requirements:
 *
 * - an in-progress selection is recorded as it changes and can be restored
 *   after the app is backgrounded or the picker is recreated;
 * - every picker session has its own working value and generation, so two
 *   pages editing the same draft cannot route stale results over each other;
 * - a value outside `minimumDate`/`maximumDate` is normalized to the allowed
 *   range whenever the range shrinks;
 * - date-only drafts are addressed by calendar day (`YYYY-MM-DD`) in the
 *   effective timezone, so changing the device timezone does not shift the
 *   selected day;
 * - persisted values that cannot be parsed are rejected instead of being
 *   handed to the picker.
 */

export type ClampReason = 'below-minimum' | 'above-maximum';

export type CalendarParts = {|
  year: number,
  month: number,
  day: number,
|};

export type TimeZoneHint = {|
  timeZoneName?: ?string,
  timeZoneOffsetInMinutes?: ?number,
|};

export type DateRangeInput = {|
  minimumDate?: mixed,
  maximumDate?: mixed,
|};

export type ResolveDraftOptions = {|
  ...TimeZoneHint,
  minimumDate?: mixed,
  maximumDate?: mixed,
  fallback?: mixed,
  now?: () => number,
|};

export type ResolvedDraft = {|
  value: Date,
  dayKey: string,
  readable: boolean,
  usedFallback: boolean,
  clamped: boolean,
  clampReason: ?ClampReason,
|};

export type DraftKind = 'draft' | 'committed' | 'restored';

export type DraftSnapshot = {|
  key: string,
  sessionId: string,
  value: Date,
  dayKey: string,
  revision: number,
  kind: DraftKind,
  updatedAt: number,
  clamped: boolean,
  clampReason: ?ClampReason,
  timeZoneName: ?string,
  timeZoneOffsetInMinutes: ?number,
|};

export type DraftStorage = {|
  getItem: (key: string) => ?string,
  setItem: (key: string, value: string) => void,
  removeItem?: (key: string) => void,
|};

export type DraftStoreOptions = {|
  storage?: ?DraftStorage,
  storagePrefix?: string,
  now?: () => number,
|};

export type DateDraftSessionOptions = {|
  initialValue?: mixed,
  minimumDate?: mixed,
  maximumDate?: mixed,
  timeZoneName?: ?string,
  timeZoneOffsetInMinutes?: ?number,
  sessionId?: string,
  adoptStoredDraft?: boolean,
|};

export type DraftPeek = {|
  value: Date,
  dayKey: string,
  revision: number,
  clamped: boolean,
  clampReason: ?ClampReason,
  initializedFromStored: boolean,
|};

export type SessionUpdateResult =
  | {|
      ok: true,
      value: Date,
      dayKey: string,
      revision: number,
      clamped: boolean,
      clampReason: ?ClampReason,
    |}
  | {|ok: false, reason: 'session-inactive'|};

export type SessionCommitResult =
  | {|
      ok: true,
      value: Date,
      dayKey: string,
      revision: number,
      clamped: boolean,
      clampReason: ?ClampReason,
      snapshot: DraftSnapshot,
    |}
  | {|ok: false, reason: 'session-inactive'|};

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const SNAPSHOT_STORAGE_VERSION = 1;
const DEFAULT_STORAGE_PREFIX = 'rn-datetimepicker:draft:';

let sessionSequence = 0;

export function createSessionId(): string {
  sessionSequence += 1;
  const random = Math.random().toString(36).slice(2, 8);
  return `date-draft-session-${Date.now().toString(
    36,
  )}-${sessionSequence}-${random}`;
}

export function isValidDate(value: mixed): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function pad4(value: number): string {
  return String(value).padStart(4, '0');
}

/**
 * Parse a strict `YYYY-MM-DD` calendar-day key. Returns `null` for anything
 * that is not a real calendar date (e.g. month 13 or day 32).
 */
export function parseCalendarDayKey(key: mixed): ?CalendarParts {
  if (typeof key !== 'string') {
    return null;
  }
  const match = DAY_KEY_PATTERN.exec(key.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const probe = new Date(0, 0, 1, 12, 0, 0);
  probe.setFullYear(year, month - 1, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return {year, month, day};
}

function localCalendarParts(date: Date): CalendarParts {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
}

function fixedOffsetCalendarParts(
  date: Date,
  offsetMinutes: number,
): CalendarParts {
  const shifted = new Date(date.getTime() + offsetMinutes * 60000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function zonedCalendarParts(date: Date, timeZoneName: string): ?CalendarParts {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZoneName,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const found: {year: ?number, month: ?number, day: ?number} = {
      year: null,
      month: null,
      day: null,
    };
    parts.forEach((part) => {
      if (part.type === 'year') {
        found.year = Number(part.value);
      } else if (part.type === 'month') {
        found.month = Number(part.value);
      } else if (part.type === 'day') {
        found.day = Number(part.value);
      }
    });
    if (found.year != null && found.month != null && found.day != null) {
      return {year: found.year, month: found.month, day: found.day};
    }
  } catch (_error) {
    // Unknown IANA timezone: callers fall back to the device timezone.
  }
  return null;
}

/**
 * Calendar parts (year/month/day) of an instant in the effective timezone.
 * A fixed offset wins over an IANA name, matching the picker prop precedence.
 */
export function getCalendarDateParts(
  date: Date,
  hint?: ?TimeZoneHint,
): CalendarParts {
  if (
    hint != null &&
    typeof hint.timeZoneOffsetInMinutes === 'number' &&
    Number.isFinite(hint.timeZoneOffsetInMinutes)
  ) {
    return fixedOffsetCalendarParts(date, hint.timeZoneOffsetInMinutes);
  }
  if (
    hint != null &&
    typeof hint.timeZoneName === 'string' &&
    hint.timeZoneName !== ''
  ) {
    const zoned = zonedCalendarParts(date, hint.timeZoneName);
    if (zoned) {
      return zoned;
    }
  }
  return localCalendarParts(date);
}

/**
 * Stable calendar-day key (`YYYY-MM-DD`) for a date-only selection. Unlike an
 * ISO instant, this key does not move when the device timezone changes.
 */
export function getCalendarDayKey(date: Date, hint?: ?TimeZoneHint): string {
  const parts = getCalendarDateParts(date, hint);
  return `${pad4(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/**
 * Offset of an IANA timezone at a given instant, in minutes
 * (`local wall time minus UTC`). Returns `null` for an unknown zone.
 */
export function getZoneOffsetMinutes(
  date: Date,
  timeZoneName: string,
): ?number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZoneName,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const map: {[string]: string} = {};
    formatter.formatToParts(date).forEach((part) => {
      if (part.type !== 'literal') {
        map[part.type] = part.value;
      }
    });
    const hour = Number(map.hour) % 24;
    const wallAsUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      hour,
      Number(map.minute),
      Number(map.second),
    );
    return Math.round((wallAsUtc - date.getTime()) / 60000);
  } catch (_error) {
    return null;
  }
}

/**
 * Build a `Date` that represents the given calendar day in the effective
 * timezone. Noon wall time is used so DST transitions (which happen at night
 * in every real timezone database) cannot shift the day.
 */
export function calendarDayKeyToDate(key: string, hint?: ?TimeZoneHint): ?Date {
  const parts = parseCalendarDayKey(key);
  if (!parts) {
    return null;
  }
  const {year, month, day} = parts;

  if (
    hint != null &&
    typeof hint.timeZoneOffsetInMinutes === 'number' &&
    Number.isFinite(hint.timeZoneOffsetInMinutes)
  ) {
    const instant =
      Date.UTC(year, month - 1, day, 12, 0, 0) -
      hint.timeZoneOffsetInMinutes * 60000;
    const date = new Date(instant);
    return isValidDate(date) ? date : null;
  }

  if (
    hint != null &&
    typeof hint.timeZoneName === 'string' &&
    hint.timeZoneName !== ''
  ) {
    const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const offsetMinutes = getZoneOffsetMinutes(probe, hint.timeZoneName);
    if (offsetMinutes != null) {
      const instant =
        Date.UTC(year, month - 1, day, 12, 0, 0) - offsetMinutes * 60000;
      const date = new Date(instant);
      if (isValidDate(date) && getCalendarDayKey(date, hint) === key) {
        return date;
      }
    }
  }

  const date = new Date(0, 0, 1, 12, 0, 0);
  date.setFullYear(year, month - 1, day);
  return isValidDate(date) ? date : null;
}

/**
 * Strictly parse a date-like value. Returns a fresh `Date` or `null` when the
 * input is missing, malformed, or not a real calendar date. Never throws.
 */
export function parseDateInput(input: mixed): ?Date {
  if (input == null) {
    return null;
  }
  if (input instanceof Date) {
    return isValidDate(input) ? new Date(input.getTime()) : null;
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      return null;
    }
    const fromNumber = new Date(input);
    return isValidDate(fromNumber) ? fromNumber : null;
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed === '') {
      return null;
    }
    const dayParts = parseCalendarDayKey(trimmed);
    if (dayParts) {
      return calendarDayKeyToDate(trimmed);
    }
    const parsed = new Date(trimmed);
    return isValidDate(parsed) ? parsed : null;
  }
  if (typeof input === 'object') {
    const maybeTime = (input: any).getTime;
    if (typeof maybeTime === 'function') {
      const time = maybeTime.call(input);
      if (typeof time === 'number' && Number.isFinite(time)) {
        const fromTime = new Date(time);
        return isValidDate(fromTime) ? fromTime : null;
      }
    }
  }
  return null;
}

const RECORD_INSTANT_KEYS = ['value', 'date', 'timestamp', 'time', 'iso', 'at'];
const RECORD_DAY_KEYS = ['dayKey', 'dateKey', 'calendarDate', 'selectedDay'];

/**
 * Read a previously persisted draft record in any common shape
 * (`Date`, timestamp, ISO string, `{value}`, `{timestamp}`, `{dayKey}` ...).
 * Returns `null` when nothing readable is present; callers must not feed the
 * original unreadable value to the picker.
 */
export function parseDraftRecord(raw: mixed, hint?: ?TimeZoneHint): ?Date {
  if (typeof raw === 'string' && parseCalendarDayKey(raw.trim())) {
    const fromDayKey = calendarDayKeyToDate(raw.trim(), hint);
    if (fromDayKey) {
      return fromDayKey;
    }
  }
  const direct = parseDateInput(raw);
  if (direct) {
    return direct;
  }
  if (raw instanceof Object) {
    const record = ((raw: any): {[key: string]: mixed});
    for (const key of RECORD_INSTANT_KEYS) {
      if (record[key] != null) {
        const parsed = parseDateInput(record[key]);
        if (parsed) {
          return parsed;
        }
      }
    }
    for (const key of RECORD_DAY_KEYS) {
      const candidate = record[key];
      if (typeof candidate === 'string') {
        const fromDayKey = calendarDayKeyToDate(candidate, hint);
        if (fromDayKey) {
          return fromDayKey;
        }
      }
    }
  }
  return null;
}

export function parseRangeBounds(range?: ?DateRangeInput): {|
  minimum: ?Date,
  maximum: ?Date,
|} {
  return {
    minimum: range ? parseDateInput(range.minimumDate) : null,
    maximum: range ? parseDateInput(range.maximumDate) : null,
  };
}

/**
 * Clamp a valid date into `[minimumDate, maximumDate]`. Unreadable bounds are
 * ignored (they cannot express a constraint); an out-of-range value is moved
 * to the nearest allowed bound and reported.
 */
export function clampDateToRange(
  date: Date,
  range?: ?DateRangeInput,
): {|value: Date, clamped: boolean, reason: ?ClampReason|} {
  const {minimum, maximum} = parseRangeBounds(range);
  const time = date.getTime();
  if (minimum && time < minimum.getTime()) {
    return {
      value: new Date(minimum.getTime()),
      clamped: true,
      reason: 'below-minimum',
    };
  }
  if (maximum && time > maximum.getTime()) {
    return {
      value: new Date(maximum.getTime()),
      clamped: true,
      reason: 'above-maximum',
    };
  }
  return {value: new Date(time), clamped: false, reason: null};
}

/**
 * Resolve any candidate draft value into a guaranteed-valid, in-range `Date`
 * plus its stable calendar day key. Unreadable input falls back to
 * `options.fallback` or the current time and is flagged via `usedFallback`.
 */
export function resolveDraftValue(
  input: mixed,
  options?: ?ResolveDraftOptions,
): ResolvedDraft {
  const hint: ?TimeZoneHint = options
    ? {
        timeZoneName: options.timeZoneName,
        timeZoneOffsetInMinutes: options.timeZoneOffsetInMinutes,
      }
    : null;

  let value = parseDateInput(input);
  const readable = value != null;
  let usedFallback = false;
  if (!value) {
    value = parseDateInput(options?.fallback);
    if (!value) {
      value = new Date((options?.now ?? Date.now)());
    }
    usedFallback = true;
  }

  const clamped = clampDateToRange(value, {
    minimumDate: options?.minimumDate,
    maximumDate: options?.maximumDate,
  });
  return {
    value: clamped.value,
    dayKey: getCalendarDayKey(clamped.value, hint),
    readable,
    usedFallback,
    clamped: clamped.clamped,
    clampReason: clamped.reason,
  };
}

function serializeSnapshot(snapshot: DraftSnapshot): string {
  return JSON.stringify({
    v: SNAPSHOT_STORAGE_VERSION,
    key: snapshot.key,
    sessionId: snapshot.sessionId,
    ts: snapshot.value.getTime(),
    dayKey: snapshot.dayKey,
    revision: snapshot.revision,
    kind: snapshot.kind,
    updatedAt: snapshot.updatedAt,
    clamped: snapshot.clamped,
    clampReason: snapshot.clampReason,
    timeZoneName: snapshot.timeZoneName ?? null,
    timeZoneOffsetInMinutes: snapshot.timeZoneOffsetInMinutes ?? null,
  });
}

function deserializeSnapshot(
  raw: ?string,
  fallbackKey: string,
): ?DraftSnapshot {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }
  let record: mixed;
  try {
    record = JSON.parse(raw);
  } catch (_error) {
    return null;
  }
  if (!(record instanceof Object)) {
    return null;
  }
  const stored = ((record: any): {[key: string]: mixed});
  if (stored.v !== SNAPSHOT_STORAGE_VERSION) {
    return null;
  }
  const value = parseDateInput(stored.ts);
  if (
    !value ||
    typeof stored.revision !== 'number' ||
    !Number.isFinite(stored.revision)
  ) {
    return null;
  }
  const kind: DraftKind =
    stored.kind === 'committed' || stored.kind === 'restored'
      ? stored.kind
      : 'draft';
  return {
    key:
      typeof stored.key === 'string' && stored.key !== ''
        ? stored.key
        : fallbackKey,
    sessionId:
      typeof stored.sessionId === 'string'
        ? stored.sessionId
        : 'unknown-session',
    value,
    dayKey:
      typeof stored.dayKey === 'string' && stored.dayKey !== ''
        ? stored.dayKey
        : getCalendarDayKey(value),
    revision: stored.revision,
    kind,
    updatedAt:
      typeof stored.updatedAt === 'number' && Number.isFinite(stored.updatedAt)
        ? stored.updatedAt
        : value.getTime(),
    clamped: stored.clamped === true,
    clampReason:
      stored.clampReason === 'below-minimum' ||
      stored.clampReason === 'above-maximum'
        ? stored.clampReason
        : null,
    timeZoneName:
      typeof stored.timeZoneName === 'string' ? stored.timeZoneName : null,
    timeZoneOffsetInMinutes:
      typeof stored.timeZoneOffsetInMinutes === 'number'
        ? stored.timeZoneOffsetInMinutes
        : null,
  };
}

/**
 * Per-draft registry. Snapshots are keyed by the application's draft id and
 * survive session recreation; an optional synchronous storage adapter
 * (AsyncStorage-style `getItem`/`setItem`) persists across process restarts.
 */
export class DateDraftStore {
  _snapshots: Map<string, DraftSnapshot> = new Map();
  _listeners: Map<string, Set<(snapshot: ?DraftSnapshot) => void>> = new Map();
  _storage: ?DraftStorage;
  _storagePrefix: string;
  _now: () => number;

  constructor(options?: DraftStoreOptions) {
    this._storage = options?.storage ?? null;
    this._storagePrefix = options?.storagePrefix ?? DEFAULT_STORAGE_PREFIX;
    this._now = options?.now ?? (() => Date.now());
  }

  _storageKey(key: string): string {
    return `${this._storagePrefix}${key}`;
  }

  getSnapshot(key: string): ?DraftSnapshot {
    const inMemory = this._snapshots.get(key);
    if (inMemory) {
      return inMemory;
    }
    if (this._storage) {
      const restored = deserializeSnapshot(
        this._storage.getItem(this._storageKey(key)),
        key,
      );
      if (restored) {
        this._snapshots.set(key, restored);
        return restored;
      }
    }
    return null;
  }

  subscribe(
    key: string,
    listener: (snapshot: ?DraftSnapshot) => void,
  ): () => void {
    let listeners = this._listeners.get(key);
    if (!listeners) {
      listeners = new Set();
      this._listeners.set(key, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners?.delete(listener);
    };
  }

  clear(key: string): void {
    this._snapshots.delete(key);
    if (this._storage?.removeItem) {
      try {
        this._storage.removeItem(this._storageKey(key));
      } catch (_error) {
        // Storage failures must not break in-memory draft behavior.
      }
    }
    const listeners = this._listeners.get(key);
    if (listeners) {
      listeners.forEach((listener) => {
        try {
          listener(null);
        } catch (_error) {
          // A broken listener must not stop the draft update.
        }
      });
    }
  }

  publish(
    session: DateDraftSession,
    resolved: ResolvedDraft,
    kind: DraftKind,
  ): DraftSnapshot {
    const previous = this.getSnapshot(session.key);
    const snapshot: DraftSnapshot = {
      key: session.key,
      sessionId: session.sessionId,
      value: new Date(resolved.value.getTime()),
      dayKey: resolved.dayKey,
      revision: (previous?.revision ?? 0) + 1,
      kind,
      updatedAt: this._now(),
      clamped: resolved.clamped,
      clampReason: resolved.clampReason,
      timeZoneName: session._timeZoneName ?? null,
      timeZoneOffsetInMinutes: session._timeZoneOffsetInMinutes ?? null,
    };
    this._snapshots.set(session.key, snapshot);
    if (this._storage) {
      try {
        this._storage.setItem(
          this._storageKey(session.key),
          serializeSnapshot(snapshot),
        );
      } catch (_error) {
        // Persistence is best-effort; the in-memory draft stays authoritative.
      }
    }
    const listeners = this._listeners.get(session.key);
    if (listeners) {
      listeners.forEach((listener) => {
        try {
          listener(snapshot);
        } catch (_error) {
          // See above: listener errors are isolated.
        }
      });
    }
    return snapshot;
  }

  openSession(
    key: string,
    options?: DateDraftSessionOptions,
  ): DateDraftSession {
    return new DateDraftSession(this, key, options);
  }
}

export function createDraftStore(options?: DraftStoreOptions): DateDraftStore {
  return new DateDraftStore(options);
}

/**
 * Process-wide registry used when the application does not provide its own
 * store. Pages sharing a `draftKey` share restore state while each session
 * keeps its own working value.
 */
export const defaultDateDraftStore: DateDraftStore = createDraftStore();

/**
 * One picker interaction session for one page. A session owns its working
 * value and must be closed when the page/picker goes away; results arriving
 * after close are rejected instead of overwriting the shared draft.
 */
export class DateDraftSession {
  _store: DateDraftStore;
  key: string;
  sessionId: string;
  _active: boolean = true;
  _value: Date;
  _revision: number = 0;
  _initializedFromStored: boolean;
  _minimumDate: mixed;
  _maximumDate: mixed;
  _timeZoneName: ?string;
  _timeZoneOffsetInMinutes: ?number;
  _clamped: boolean = false;
  _clampReason: ?ClampReason = null;

  constructor(
    store: DateDraftStore,
    key: string,
    options?: DateDraftSessionOptions,
  ) {
    this._store = store;
    this.key = key;
    this.sessionId = options?.sessionId ?? createSessionId();
    this._minimumDate = options?.minimumDate;
    this._maximumDate = options?.maximumDate;
    this._timeZoneName = options?.timeZoneName ?? null;
    this._timeZoneOffsetInMinutes = options?.timeZoneOffsetInMinutes ?? null;

    const stored =
      options?.adoptStoredDraft === false ? null : store.getSnapshot(key);
    this._initializedFromStored = stored != null;
    let seed: mixed = null;
    if (options?.initialValue != null) {
      seed = options.initialValue;
    } else if (stored) {
      const currentHint = this._timeZoneHint();
      const hintChanged =
        (stored.timeZoneName ?? null) !== (currentHint?.timeZoneName ?? null) ||
        (stored.timeZoneOffsetInMinutes ?? null) !==
          (currentHint?.timeZoneOffsetInMinutes ?? null);
      if (hintChanged && stored.dayKey) {
        // The timezone context changed: the calendar day key is the source of
        // truth for a date-only draft, not the old absolute instant.
        seed = calendarDayKeyToDate(stored.dayKey, currentHint) ?? stored.value;
      } else {
        seed = stored.value;
      }
    }
    const resolved = resolveDraftValue(seed, this._constraintOptions());
    this._value = resolved.value;
    this._clamped = resolved.clamped;
    this._clampReason = resolved.clampReason;
    this._revision = stored?.revision ?? 0;
  }

  _constraintOptions(): ResolveDraftOptions {
    return {
      minimumDate: this._minimumDate,
      maximumDate: this._maximumDate,
      timeZoneName: this._timeZoneName,
      timeZoneOffsetInMinutes: this._timeZoneOffsetInMinutes,
    };
  }

  get active(): boolean {
    return this._active;
  }

  get revision(): number {
    return this._revision;
  }

  getValue(): Date {
    return new Date(this._value.getTime());
  }

  get dayKey(): string {
    return getCalendarDayKey(this._value, this._timeZoneHint());
  }

  _timeZoneHint(): ?TimeZoneHint {
    return {
      timeZoneName: this._timeZoneName,
      timeZoneOffsetInMinutes: this._timeZoneOffsetInMinutes,
    };
  }

  peek(): DraftPeek {
    return {
      value: new Date(this._value.getTime()),
      dayKey: getCalendarDayKey(this._value, this._timeZoneHint()),
      revision: this._revision,
      clamped: this._clamped,
      clampReason: this._clampReason,
      initializedFromStored: this._initializedFromStored,
    };
  }

  /**
   * Record an in-progress selection (every wheel/change event). The value is
   * parsed and clamped before it becomes the session working value and the
   * persisted draft snapshot, so an interrupted selection is never lost.
   */
  update(input: mixed): SessionUpdateResult {
    if (!this._active) {
      return {ok: false, reason: 'session-inactive'};
    }
    const resolved = resolveDraftValue(input, this._constraintOptions());
    this._value = resolved.value;
    this._clamped = resolved.clamped;
    this._clampReason = resolved.clampReason;
    const snapshot = this._store.publish(this, resolved, 'draft');
    this._revision = snapshot.revision;
    return {
      ok: true,
      value: new Date(resolved.value.getTime()),
      dayKey: resolved.dayKey,
      revision: snapshot.revision,
      clamped: resolved.clamped,
      clampReason: resolved.clampReason,
    };
  }

  /**
   * Commit the final selection. A closed/superseded session cannot commit,
   * which keeps a stale async picker result from overwriting a newer submit.
   */
  commit(input?: mixed): SessionCommitResult {
    if (!this._active) {
      return {ok: false, reason: 'session-inactive'};
    }
    const resolved = resolveDraftValue(
      input != null ? input : this._value,
      this._constraintOptions(),
    );
    this._value = resolved.value;
    this._clamped = resolved.clamped;
    this._clampReason = resolved.clampReason;
    const snapshot = this._store.publish(this, resolved, 'committed');
    this._revision = snapshot.revision;
    return {
      ok: true,
      value: new Date(resolved.value.getTime()),
      dayKey: resolved.dayKey,
      revision: snapshot.revision,
      clamped: resolved.clamped,
      clampReason: resolved.clampReason,
      snapshot,
    };
  }

  /**
   * Re-apply the current constraints (e.g. the allowed range shrank) to the
   * working value and publish the normalized draft. Returns the new peek.
   */
  renormalize(next?: DateDraftSessionOptions): DraftPeek {
    if (next) {
      if (next.minimumDate !== undefined) {
        this._minimumDate = next.minimumDate;
      }
      if (next.maximumDate !== undefined) {
        this._maximumDate = next.maximumDate;
      }
      if (next.timeZoneName !== undefined) {
        this._timeZoneName = next.timeZoneName ?? null;
      }
      if (next.timeZoneOffsetInMinutes !== undefined) {
        this._timeZoneOffsetInMinutes = next.timeZoneOffsetInMinutes ?? null;
      }
    }
    const resolved = resolveDraftValue(this._value, this._constraintOptions());
    this._value = resolved.value;
    this._clamped = resolved.clamped;
    this._clampReason = resolved.clampReason;
    if (this._active) {
      const snapshot = this._store.publish(this, resolved, 'draft');
      this._revision = snapshot.revision;
    }
    return this.peek();
  }

  /**
   * Invalidate the session. Late results from this page's picker are ignored
   * by the coordinator and `commit`/`update` stop touching the shared draft.
   */
  close(): void {
    this._active = false;
  }
}
