/**
 * @format
 * @flow strict-local
 */

import * as React from 'react';
import {AppState} from 'react-native';
import {
  DateDraftSession,
  DateDraftStore,
  createDraftStore,
  defaultDateDraftStore,
  parseDraftRecord,
  resolveDraftValue,
  type DraftPeek,
  type SessionCommitResult,
} from './dateDraft';

export type DateDraftStatus =
  | 'ready'
  | 'restored'
  | 'selecting'
  | 'clamped'
  | 'committed'
  | 'invalid-fallback';

export type DateDraftState = {|
  value: Date,
  dayKey: string,
  revision: number,
  clamped: boolean,
  clampReason: ?string,
  status: DateDraftStatus,
|};

export type UseDateDraftOptions = {|
  /**
   * Stable id of the draft this picker edits. Pages sharing an id share the
   * restore registry, while each hook instance keeps its own working value.
   */
  draftKey?: string,
  /**
   * Valid Date currently owned by the app. Used as the initial value when no
   * readable persisted draft exists.
   */
  value?: ?Date,
  /**
   * Raw previously stored draft (any shape). Parsed defensively; an
   * unreadable value is never passed to the picker.
   */
  persistedDraft?: mixed,
  /** Fallback Date when neither the persisted draft nor `value` is readable. */
  fallbackValue?: ?Date,
  minimumDate?: ?Date,
  maximumDate?: ?Date,
  timeZoneName?: ?string,
  timeZoneOffsetInMinutes?: ?number,
  /** Synchronous storage adapter for cross-launch persistence. */
  storage?: ?{
    getItem: (key: string) => ?string,
    setItem: (key: string, value: string) => void,
    removeItem?: (key: string) => void,
  },
  /** Provide a custom store (mostly useful in tests). */
  store?: ?DateDraftStore,
  /** Forward every normalized change to the app's own `onValueChange`. */
  onValueChange?: ?(event: mixed, date: Date) => void,
  /** Called after an explicit `commit()` with the commit result. */
  onCommit?: ?(result: SessionCommitResult, state: DateDraftState) => void,
  /** Called once when `persistedDraft` could not be read. */
  onInvalidDraft?: ?(raw: mixed) => void,
  /** Re-assert the draft when the app returns to the active state. */
  subscribeAppState?: boolean,
|};

export type UseDateDraftResult = {|
  value: Date,
  dayKey: string,
  revision: number,
  clamped: boolean,
  clampReason: ?string,
  status: DateDraftStatus,
  sessionId: string,
  /**
   * Drop-in handler for `DateTimePicker`'s `onValueChange`
   * `(event, date) => void`; also accepts a bare Date for programmatic use.
   */
  onValueChange: (eventOrDate: mixed, maybeDate?: Date) => Date,
  /** Record a raw selection change and return the normalized Date. */
  handleChange: (input: mixed) => Date,
  /** Commit the current (or a given) value through the session guard. */
  commit: (input?: mixed) => SessionCommitResult,
  /** Replace the draft with a new valid value. */
  reset: (next?: mixed) => Date,
  /** Re-assert the session's current value (e.g. after returning to foreground). */
  restore: () => Date,
  /** Props ready to spread onto `<DateTimePicker />`. */
  pickerProps: {|
    value: Date,
    onValueChange: (eventOrDate: mixed, maybeDate?: Date) => Date,
  |},
|};

function stateFromPeek(
  peek: DraftPeek,
  status: DateDraftStatus,
): DateDraftState {
  return {
    value: peek.value,
    dayKey: peek.dayKey,
    revision: peek.revision,
    clamped: peek.clamped,
    clampReason: peek.clampReason,
    status: peek.clamped ? 'clamped' : status,
  };
}

function readNativeTimestamp(value: mixed): ?number {
  if (!(value instanceof Object)) {
    return null;
  }
  const nativeEvent = (value: {nativeEvent?: mixed}).nativeEvent;
  if (!(nativeEvent instanceof Object)) {
    return null;
  }
  const timestamp = (nativeEvent: {timestamp?: mixed}).timestamp;
  return typeof timestamp === 'number' && Number.isFinite(timestamp)
    ? timestamp
    : null;
}

/**
 * Owns a resilient date draft for one picker page.
 *
 * The returned `value` is always a valid Date inside the current range and is
 * updated on every selection event, so interrupting the wheel and returning
 * to the page keeps the last chosen day. `draftKey` isolates (and coordinates)
 * sessions; each hook instance has its own session, so two pages never route
 * each other's events into their own state.
 */
export function useDateDraft(options: UseDateDraftOptions): UseDateDraftResult {
  const {
    draftKey = 'default',
    value: initialValue,
    persistedDraft,
    fallbackValue,
    minimumDate,
    maximumDate,
    timeZoneName,
    timeZoneOffsetInMinutes,
    storage,
    store: storeOption,
    onValueChange: onValueChangeProp,
    onCommit: onCommitProp,
    onInvalidDraft,
    subscribeAppState = true,
  } = options;

  const storeRef = React.useRef<?DateDraftStore>(null);
  if (storeRef.current == null) {
    storeRef.current =
      storeOption ??
      (storage ? createDraftStore({storage}) : defaultDateDraftStore);
  }
  const store: DateDraftStore = storeRef.current;

  const sessionRef = React.useRef<?DateDraftSession>(null);
  const unreadablePersistedRef = React.useRef<{|raw: mixed|} | null>(null);
  if (sessionRef.current == null) {
    let seed: mixed = null;
    if (persistedDraft !== undefined) {
      const parsed = parseDraftRecord(persistedDraft, {
        timeZoneName,
        timeZoneOffsetInMinutes,
      });
      if (parsed) {
        seed = parsed;
      } else {
        unreadablePersistedRef.current = {raw: persistedDraft};
        seed = fallbackValue ?? undefined;
      }
    } else if (initialValue != null) {
      seed = initialValue;
    } else if (fallbackValue != null) {
      seed = fallbackValue;
    }

    sessionRef.current = store.openSession(draftKey, {
      initialValue: seed,
      minimumDate,
      maximumDate,
      timeZoneName,
      timeZoneOffsetInMinutes,
    });
  }
  const session: DateDraftSession = sessionRef.current;

  const initialPeek = session.peek();
  const initialStatus: DateDraftStatus = unreadablePersistedRef.current
    ? 'invalid-fallback'
    : initialPeek.initializedFromStored
    ? 'restored'
    : 'ready';

  const [state, setState] = React.useState<DateDraftState>(() =>
    stateFromPeek(initialPeek, initialStatus),
  );

  const onInvalidDraftRef = React.useRef(onInvalidDraft);
  onInvalidDraftRef.current = onInvalidDraft;
  React.useEffect(() => {
    const unreadable = unreadablePersistedRef.current;
    if (unreadable && typeof onInvalidDraftRef.current === 'function') {
      onInvalidDraftRef.current(unreadable.raw);
    }
  }, []);

  const constraintsKey = [
    minimumDate?.getTime?.() ?? '',
    maximumDate?.getTime?.() ?? '',
    timeZoneName ?? '',
    timeZoneOffsetInMinutes ?? '',
  ].join('|');
  const firstConstraintsRunRef = React.useRef(true);
  React.useEffect(() => {
    if (firstConstraintsRunRef.current) {
      firstConstraintsRunRef.current = false;
      return;
    }
    const peek = session.renormalize({
      minimumDate,
      maximumDate,
      timeZoneName,
      timeZoneOffsetInMinutes,
    });
    setState((previous) => stateFromPeek(peek, previous.status));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [constraintsKey]);

  React.useEffect(() => {
    if (!subscribeAppState) {
      return undefined;
    }
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        setState((previous) => stateFromPeek(session.peek(), previous.status));
      }
    });
    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, [session, subscribeAppState]);

  const handleChange = React.useCallback(
    (input: mixed): Date => {
      const result = session.update(input);
      if (!result.ok) {
        return session.getValue();
      }
      setState({
        value: result.value,
        dayKey: result.dayKey,
        revision: result.revision,
        clamped: result.clamped,
        clampReason: result.clampReason,
        status: result.clamped ? 'clamped' : 'selecting',
      });
      return result.value;
    },
    [session],
  );

  const onValueChange = React.useCallback(
    (eventOrDate: mixed, maybeDate?: Date): Date => {
      let dateInput: mixed = maybeDate;
      if (maybeDate == null) {
        if (eventOrDate instanceof Date) {
          dateInput = eventOrDate;
        } else {
          const timestamp = readNativeTimestamp(eventOrDate);
          dateInput = timestamp != null ? new Date(timestamp) : eventOrDate;
        }
      }
      const normalized = handleChange(dateInput);
      if (typeof onValueChangeProp === 'function') {
        onValueChangeProp(eventOrDate, normalized);
      }
      return normalized;
    },
    [handleChange, onValueChangeProp],
  );

  const commit = React.useCallback(
    (input?: mixed): SessionCommitResult => {
      const result = session.commit(input);
      if (result.ok) {
        const nextState: DateDraftState = {
          value: result.value,
          dayKey: result.dayKey,
          revision: result.revision,
          clamped: result.clamped,
          clampReason: result.clampReason,
          status: 'committed',
        };
        setState(nextState);
        if (typeof onCommitProp === 'function') {
          onCommitProp(result, nextState);
        }
      }
      return result;
    },
    [session, onCommitProp],
  );

  const reset = React.useCallback(
    (next?: mixed): Date => {
      const resolved = resolveDraftValue(next ?? new Date(), {
        minimumDate,
        maximumDate,
        timeZoneName,
        timeZoneOffsetInMinutes,
      });
      const result = session.update(resolved.value);
      if (result.ok) {
        setState({
          value: result.value,
          dayKey: result.dayKey,
          revision: result.revision,
          clamped: result.clamped,
          clampReason: result.clampReason,
          status: 'ready',
        });
        return result.value;
      }
      return session.getValue();
    },
    [session, minimumDate, maximumDate, timeZoneName, timeZoneOffsetInMinutes],
  );

  const restore = React.useCallback((): Date => {
    setState((previous) => stateFromPeek(session.peek(), previous.status));
    return session.getValue();
  }, [session]);

  return {
    value: state.value,
    dayKey: state.dayKey,
    revision: state.revision,
    clamped: state.clamped,
    clampReason: state.clampReason,
    status: state.status,
    sessionId: session.sessionId,
    onValueChange,
    handleChange,
    commit,
    reset,
    restore,
    pickerProps: {
      value: state.value,
      onValueChange,
    },
  };
}
