import {FC, Ref, SyntheticEvent} from 'react';
import {ColorValue, NativeMethods, ViewProps} from 'react-native';

type IOSMode = 'date' | 'time' | 'datetime' | 'countdown';
type AndroidMode = 'date' | 'time';
type Display = 'spinner' | 'default' | 'clock' | 'calendar';
type IOSDisplay = 'default' | 'compact' | 'inline' | 'spinner';
type MinuteInterval = 1 | 2 | 3 | 4 | 5 | 6 | 10 | 12 | 15 | 20 | 30;
type Design = 'default' | 'material';
type InputMode = 'default' | 'keyboard';
type DAY_OF_WEEK = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Event = SyntheticEvent<
  Readonly<{
    timestamp: number;
  }>
>;

export type EvtTypes = 'set' | 'neutralButtonPressed' | 'dismissed';

export type DateTimePickerEvent = {
  type: EvtTypes;
  nativeEvent: {
    timestamp: number;
    utcOffset: number;
  };
};

export type DateTimePickerChangeEvent = {
  nativeEvent: {
    timestamp: number;
    utcOffset: number;
  };
};

type BaseOptions = {
  /**
   * The currently selected date.
   */
  value: Date;

  /**
   * @deprecated Use onValueChange, onDismiss, and onNeutralButtonPress instead.
   *
   * Called when the user changes the date/time, dismisses the picker,
   * or presses the neutral button. The event type is encoded in event.type.
   * If the new specific listeners are provided, they take precedence.
   */
  onChange?: (event: DateTimePickerEvent, date?: Date) => void;

  /**
   * Called when the user selects a date or time.
   */
  onValueChange?: (event: DateTimePickerChangeEvent, date: Date) => void;

  /**
   * Called when the picker is dismissed without selecting a value.
   */
  onDismiss?: () => void;

  /**
   * Called when the neutral button is pressed (Android only).
   */
  onNeutralButtonPress?: () => void;
};

type DateOptions = BaseOptions & {
  /**
   * Maximum date.
   *
   * Restricts the range of possible date/time values.
   */
  maximumDate?: Date;

  /**
   * Minimum date.
   *
   * Restricts the range of possible date/time values.
   */
  minimumDate?: Date;
};

type TimeOptions = Readonly<
  BaseOptions & {
    /**
     * Display TimePicker in 24 hour.
     */
    is24Hour?: boolean;
  }
>;

export type BaseProps = Readonly<
  Omit<ViewProps, 'children'> &
    DateOptions & {
      /**
       * The tz database name in https://en.wikipedia.org/wiki/List_of_tz_database_time_zones
       */
      timeZoneName?: string;
    }
>;

export type IOSNativeProps = Readonly<
  BaseProps & {
    /**
     * The date picker locale.
     */
    locale?: string;

    /**
     * The interval at which minutes can be selected.
     */
    minuteInterval?: MinuteInterval;

    /**
     * The date picker mode.
     */
    mode?: IOSMode;

    /**
     * Timezone offset in minutes.
     *
     * By default, the date picker will use the device's timezone. With this
     * parameter, it is possible to force a certain timezone offset. For
     * instance, to show times in Pacific Standard Time, pass -7 * 60.
     */
    timeZoneOffsetInMinutes?: number;

    /**
     * The date picker text color.
     */
    textColor?: string;

    /**
     * The date picker accent color.
     *
     * Sets the color of the selected, date and navigation icons.
     * Has no effect for display 'spinner'.
     */
    accentColor?: string;

    /**
     * Override theme variant used by iOS native picker
     */
    themeVariant?: 'dark' | 'light';

    /**
     * Sets the preferredDatePickerStyle for picker
     */
    display?: IOSDisplay;

    /**
     * Is this picker disabled?
     */
    disabled?: boolean;
  }
>;

export type ButtonType = {label?: string; textColor?: ColorValue};

export type AndroidNativeProps = Readonly<
  BaseProps &
    DateOptions &
    TimeOptions & {
      /**
       * The date picker mode.
       */
      mode?: AndroidMode;

      /**
       * The display options.
       *
       * Not supported for Material 3 pickers
       */
      display?: Display;

      /**
       * The interval at which minutes can be selected.
       *
       * Not supported for Material 3 pickers
       */
      minuteInterval?: MinuteInterval;

      positiveButton?: ButtonType;

      /**
       * Not supported for Material 3 pickers
       */
      neutralButton?: ButtonType;
      negativeButton?: ButtonType;

      /**
       * Sets the first day of the week shown in the calendar
       */
      firstDayOfWeek?: DAY_OF_WEEK;
      /**
       * callback when an error occurs inside the date picker native code (such as null activity)
       */
      onError?: (_arg: Error) => void;
      /**
       * (Material 3 only) The initial input mode when the dialog opens.
       *
       * If not provided, a calendar is initially shown for the date picker and a clock for the time picker.
       */
      initialInputMode?: InputMode;
      /**
       * (Material 3 only) The title of the dialog
       */
      title?: string;
      /**
       * (Material 3 only) Controls if the date picker should be shown as fullscreen dialog
       */
      fullscreen?: boolean;
      /**
       * Use Material 3 pickers or the default ones
       */
      design?: Design;
      /**
       * Show the year picker first when opening the calendar dialog.
       */
      startOnYearSelection?: boolean;
    }
>;

export type DatePickerOptions = DateOptions & {
  display?: Display;
};

export type TimePickerOptions = TimeOptions & {
  display?: Display;
};

export type RCTDateTimePickerNative = NativeMethods;
export type NativeRef = {
  current: Ref<RCTDateTimePickerNative> | null;
};

export type WindowsNativeProps = Readonly<
  BaseProps &
    DateOptions &
    TimeOptions & {
      /**
       * The display options.
       */
      display?: Display;

      placeholderText?: string;
      dateFormat?:
        | 'day month year'
        | 'dayofweek day month'
        | 'longdate'
        | 'shortdate';
      dayOfWeekFormat?:
        | '{dayofweek.abbreviated(2)}'
        | '{dayofweek.abbreviated(3)}'
        | '{dayofweek.full}';
      firstDayOfWeek?: DAY_OF_WEEK;
      timeZoneOffsetInSeconds?: number;
      is24Hour?: boolean;
      minuteInterval?: number;
      accessibilityLabel?: string;
    }
>;

declare namespace DateTimePickerAndroidType {
  const open: (args: AndroidNativeProps) => void;
  const dismiss: (
    mode: AndroidNativeProps['mode'],
    design?: AndroidNativeProps['design'],
  ) => Promise<boolean>;
}

declare const RNDateTimePicker: FC<
  IOSNativeProps | AndroidNativeProps | WindowsNativeProps
>;

export default RNDateTimePicker;
export const DateTimePickerAndroid: typeof DateTimePickerAndroidType;

/**
 * Resilient date-draft state helpers.
 *
 * These implement the five draft guarantees: restore an in-progress
 * selection after interruption, isolate concurrent picker sessions on the
 * same draft, clamp values when the allowed range shrinks, keep calendar days
 * stable across timezone changes, and reject unreadable persisted values.
 */

export type ClampReason = 'below-minimum' | 'above-maximum';

export interface CalendarParts {
  year: number;
  month: number;
  day: number;
}

export interface TimeZoneHint {
  timeZoneName?: string | null;
  timeZoneOffsetInMinutes?: number | null;
}

export type DateInput = Date | number | string | object | null | undefined;

export interface ResolveDraftOptions extends TimeZoneHint {
  minimumDate?: DateInput;
  maximumDate?: DateInput;
  fallback?: DateInput;
  now?: () => number;
}

export interface ResolvedDraft {
  value: Date;
  dayKey: string;
  readable: boolean;
  usedFallback: boolean;
  clamped: boolean;
  clampReason: ClampReason | null;
}

export type DraftKind = 'draft' | 'committed' | 'restored';

export interface DraftSnapshot {
  key: string;
  sessionId: string;
  value: Date;
  dayKey: string;
  revision: number;
  kind: DraftKind;
  updatedAt: number;
  clamped: boolean;
  clampReason: ClampReason | null;
}

export interface DraftStorage {
  getItem: (key: string) => string | null | undefined;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface DraftStoreOptions {
  storage?: DraftStorage | null;
  storagePrefix?: string;
  now?: () => number;
}

export interface DateDraftSessionOptions extends TimeZoneHint {
  initialValue?: DateInput;
  minimumDate?: DateInput;
  maximumDate?: DateInput;
  sessionId?: string;
  adoptStoredDraft?: boolean;
}

export interface DraftPeek {
  value: Date;
  dayKey: string;
  revision: number;
  clamped: boolean;
  clampReason: ClampReason | null;
  initializedFromStored: boolean;
}

export type SessionUpdateResult =
  | {
      ok: true;
      value: Date;
      dayKey: string;
      revision: number;
      clamped: boolean;
      clampReason: ClampReason | null;
    }
  | {ok: false; reason: 'session-inactive'};

export type SessionCommitResult =
  | {
      ok: true;
      value: Date;
      dayKey: string;
      revision: number;
      clamped: boolean;
      clampReason: ClampReason | null;
      snapshot: DraftSnapshot;
    }
  | {ok: false; reason: 'session-inactive'};

export function createSessionId(): string;
export function isValidDate(value: unknown): value is Date;
export function parseCalendarDayKey(key: unknown): CalendarParts | null;
export function getCalendarDateParts(
  date: Date,
  hint?: TimeZoneHint | null,
): CalendarParts;
export function getCalendarDayKey(date: Date, hint?: TimeZoneHint | null): string;
export function getZoneOffsetMinutes(
  date: Date,
  timeZoneName: string,
): number | null;
export function calendarDayKeyToDate(
  key: string,
  hint?: TimeZoneHint | null,
): Date | null;
export function parseDateInput(input: unknown): Date | null;
export function parseDraftRecord(
  raw: unknown,
  hint?: TimeZoneHint | null,
): Date | null;
export function parseRangeBounds(range?: {
  minimumDate?: unknown;
  maximumDate?: unknown;
} | null): {minimum: Date | null; maximum: Date | null};
export function clampDateToRange(
  date: Date,
  range?: {minimumDate?: unknown; maximumDate?: unknown} | null,
): {value: Date; clamped: boolean; reason: ClampReason | null};
export function resolveDraftValue(
  input: unknown,
  options?: ResolveDraftOptions | null,
): ResolvedDraft;

export class DateDraftStore {
  constructor(options?: DraftStoreOptions);
  getSnapshot(key: string): DraftSnapshot | null;
  subscribe(
    key: string,
    listener: (snapshot: DraftSnapshot | null) => void,
  ): () => void;
  clear(key: string): void;
  publish(
    session: DateDraftSession,
    resolved: ResolvedDraft,
    kind: DraftKind,
  ): DraftSnapshot;
  openSession(
    key: string,
    options?: DateDraftSessionOptions,
  ): DateDraftSession;
}

export function createDraftStore(options?: DraftStoreOptions): DateDraftStore;
export const defaultDateDraftStore: DateDraftStore;

export class DateDraftSession {
  key: string;
  sessionId: string;
  readonly active: boolean;
  readonly revision: number;
  constructor(
    store: DateDraftStore,
    key: string,
    options?: DateDraftSessionOptions,
  );
  getValue(): Date;
  get dayKey(): string;
  peek(): DraftPeek;
  update(input: unknown): SessionUpdateResult;
  commit(input?: unknown): SessionCommitResult;
  renormalize(next?: DateDraftSessionOptions): DraftPeek;
  close(): void;
}

export type DateDraftStatus =
  | 'ready'
  | 'restored'
  | 'selecting'
  | 'clamped'
  | 'committed'
  | 'invalid-fallback';

export interface DateDraftState {
  value: Date;
  dayKey: string;
  revision: number;
  clamped: boolean;
  clampReason: ClampReason | null;
  status: DateDraftStatus;
}

export interface UseDateDraftOptions {
  draftKey?: string;
  value?: Date | null;
  persistedDraft?: unknown;
  fallbackValue?: Date | null;
  minimumDate?: Date | null;
  maximumDate?: Date | null;
  timeZoneName?: string | null;
  timeZoneOffsetInMinutes?: number | null;
  storage?: DraftStorage | null;
  store?: DateDraftStore | null;
  onValueChange?: (event: unknown, date: Date) => void;
  onCommit?: (result: SessionCommitResult, state: DateDraftState) => void;
  onInvalidDraft?: (raw: unknown) => void;
  subscribeAppState?: boolean;
}

export interface UseDateDraftResult {
  value: Date;
  dayKey: string;
  revision: number;
  clamped: boolean;
  clampReason: ClampReason | null;
  status: DateDraftStatus;
  sessionId: string;
  onValueChange: (eventOrDate: unknown, maybeDate?: Date) => Date;
  handleChange: (input: unknown) => Date;
  commit: (input?: unknown) => SessionCommitResult;
  reset: (next?: unknown) => Date;
  restore: () => Date;
  pickerProps: {
    value: Date;
    onValueChange: (eventOrDate: unknown, maybeDate?: Date) => Date;
  };
}

export function useDateDraft(options: UseDateDraftOptions): UseDateDraftResult;
