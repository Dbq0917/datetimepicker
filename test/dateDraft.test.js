/**
 * @format
 */

import React from 'react';
import {AppState} from 'react-native';
import {render, renderHook, act, waitFor} from '@testing-library/react-native';

import RNDateTimePickerIOS from '../src/datetimepicker.ios';
import NativeDateTimePickerIOS from '../src/picker.ios';
import {
  createDraftStore,
  createSessionId,
  parseDateInput,
  parseDraftRecord,
  parseCalendarDayKey,
  getCalendarDayKey,
  calendarDayKeyToDate,
  resolveDraftValue,
  clampDateToRange,
  DateDraftStore,
  DateDraftSession,
} from '../src/dateDraft';
import {useDateDraft} from '../src/useDateDraft';

const TZ_SHANGHAI = {timeZoneName: 'Asia/Shanghai'};
const TZ_NEW_YORK = {timeZoneName: 'America/New_York'};

describe('date draft resilience', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('unreadable persisted values are never used (requirement 5)', () => {
    it('parses valid date shapes and rejects everything unreadable', () => {
      const valid = new Date('2026-05-10T08:30:00Z');

      expect(parseDateInput(valid)).toEqual(valid);
      expect(parseDateInput(valid)).not.toBe(valid); // returns a fresh clone
      expect(parseDateInput(valid.getTime())).toEqual(valid);
      expect(parseDateInput('2026-05-10T08:30:00.000Z')).toEqual(valid);
      expect(parseDateInput('2026-05-10')).toEqual(
        calendarDayKeyToDate('2026-05-10'),
      );
      expect(parseDateInput({getTime: () => valid.getTime()})).toEqual(valid);

      expect(parseDateInput(null)).toBeNull();
      expect(parseDateInput(undefined)).toBeNull();
      expect(parseDateInput('')).toBeNull();
      expect(parseDateInput('   ')).toBeNull();
      expect(parseDateInput('not-a-date')).toBeNull();
      expect(parseDateInput('2026-13-40')).toBeNull();
      expect(parseDateInput(Number.NaN)).toBeNull();
      expect(parseDateInput(Number.POSITIVE_INFINITY)).toBeNull();
      expect(parseDateInput(new Date('bogus'))).toBeNull();
      expect(parseDateInput({})).toBeNull();
      expect(parseDateInput(42)).toEqual(new Date(42));
    });

    it('reads common draft record shapes and rejects mismatched records', () => {
      const day = '2026-12-05';

      expect(parseDraftRecord(day)).toEqual(calendarDayKeyToDate(day));
      expect(parseDraftRecord({value: '2026-12-05'})).toEqual(
        calendarDayKeyToDate(day),
      );
      expect(parseDraftRecord({timestamp: 1796400000000})).toEqual(
        new Date(1796400000000),
      );
      expect(parseDraftRecord({dayKey: day}, TZ_NEW_YORK)).toEqual(
        calendarDayKeyToDate(day, TZ_NEW_YORK),
      );
      expect(
        parseDraftRecord({date: new Date('2026-01-01T00:00:00Z')}),
      ).toEqual(new Date('2026-01-01T00:00:00Z'));

      expect(parseDraftRecord('garbage')).toBeNull();
      expect(parseDraftRecord({foo: 'bar'})).toBeNull();
      expect(parseDraftRecord({value: 'not-a-date'})).toBeNull();
      expect(parseDraftRecord(null)).toBeNull();
      expect(parseDraftRecord(undefined)).toBeNull();
    });

    it('resolveDraftValue falls back to a valid date instead of keeping garbage', () => {
      const fallback = new Date('2026-01-01T00:00:00Z');
      const resolved = resolveDraftValue('unreadable-draft', {
        fallback,
        now: () => new Date('2026-06-01T00:00:00Z').getTime(),
      });

      expect(resolved.value).toBeInstanceOf(Date);
      expect(Number.isNaN(resolved.value.getTime())).toBe(false);
      expect(resolved.usedFallback).toBe(true);
      expect(resolved.readable).toBe(false);
      expect(resolved.value).toEqual(fallback);

      const nowFallback = resolveDraftValue('nope', {
        now: () => new Date('2026-06-01T00:00:00Z').getTime(),
      });
      expect(nowFallback.value).toEqual(new Date('2026-06-01T00:00:00Z'));
    });
  });

  describe('timezone changes keep the selected calendar day (requirement 4)', () => {
    it('addresses date selections by calendar day in the effective timezone', () => {
      // 2026-12-04 16:00 UTC is already 2026-12-05 in Shanghai.
      const shanghaiSelection = new Date('2026-12-04T16:00:00.000Z');

      expect(getCalendarDayKey(shanghaiSelection, TZ_SHANGHAI)).toBe(
        '2026-12-05',
      );
      expect(getCalendarDayKey(shanghaiSelection, TZ_NEW_YORK)).toBe(
        '2026-12-04',
      );

      const key = '2026-12-05';
      const restoredInNewYork = calendarDayKeyToDate(key, TZ_NEW_YORK);
      expect(restoredInNewYork).toBeInstanceOf(Date);
      expect(getCalendarDayKey(restoredInNewYork, TZ_NEW_YORK)).toBe(key);

      const restoredInShanghai = calendarDayKeyToDate(key, TZ_SHANGHAI);
      expect(getCalendarDayKey(restoredInShanghai, TZ_SHANGHAI)).toBe(key);

      // Fixed-offset hint follows the same calendar-day contract.
      const restoredAtOffset = calendarDayKeyToDate(key, {
        timeZoneOffsetInMinutes: -300,
      });
      expect(
        getCalendarDayKey(restoredAtOffset, {timeZoneOffsetInMinutes: -300}),
      ).toBe(key);
    });

    it('round-trips a day key in the device timezone whatever the machine TZ is', () => {
      const key = '2026-07-15';
      const date = calendarDayKeyToDate(key);
      expect(parseCalendarDayKey(key)).toEqual({year: 2026, month: 7, day: 15});
      expect(getCalendarDayKey(date)).toBe(key);
    });

    it('keeps the same calendar day when reopening after a timezone change', () => {
      const store = createDraftStore();
      const pageBeforeTravel = store.openSession('trip-draft', {
        timeZoneName: 'Asia/Shanghai',
      });
      pageBeforeTravel.update(new Date('2026-12-04T16:00:00.000Z'));
      expect(pageBeforeTravel.dayKey).toBe('2026-12-05');
      pageBeforeTravel.close();

      // The device/timezone context is now America/New_York. A naive instant
      // re-read would show 2026-12-04; the day-key restore keeps 2026-12-05.
      const pageAfterTravel = store.openSession('trip-draft', {
        timeZoneName: 'America/New_York',
      });
      expect(pageAfterTravel.dayKey).toBe('2026-12-05');
      expect(getCalendarDayKey(pageAfterTravel.getValue(), TZ_NEW_YORK)).toBe(
        '2026-12-05',
      );
    });
  });

  describe('a shrunk allowed range never keeps an out-of-range value (requirement 3)', () => {
    it('clamps values to the nearest bound', () => {
      const minimumDate = new Date('2026-01-01T00:00:00');
      const maximumDate = new Date('2026-12-31T23:59:59');

      const above = clampDateToRange(new Date('2031-06-01T12:00:00'), {
        minimumDate,
        maximumDate,
      });
      expect(above.clamped).toBe(true);
      expect(above.reason).toBe('above-maximum');
      expect(above.value.getTime()).toBe(maximumDate.getTime());

      const below = clampDateToRange(new Date('1999-01-01T12:00:00'), {
        minimumDate,
        maximumDate,
      });
      expect(below.clamped).toBe(true);
      expect(below.reason).toBe('below-minimum');
      expect(below.value.getTime()).toBe(minimumDate.getTime());

      const inside = clampDateToRange(new Date('2026-06-15T12:00:00'), {
        minimumDate,
        maximumDate,
      });
      expect(inside.clamped).toBe(false);
      expect(inside.reason).toBeNull();

      // Unreadable bounds cannot express a constraint and are ignored.
      const noBounds = clampDateToRange(new Date('2031-01-01'), {
        minimumDate: 'garbage',
        maximumDate: null,
      });
      expect(noBounds.clamped).toBe(false);
    });

    it('normalizes an old draft when the range is narrowed later', () => {
      const store = createDraftStore();
      const session = store.openSession('range-draft', {
        maximumDate: new Date('2030-12-31T23:59:59'),
      });
      // User scrolls to next year while the wide range is active.
      const pickedNextYear = session.update(new Date('2027-03-01T12:00:00'));
      expect(pickedNextYear.clamped).toBe(false);
      expect(session.getValue().getFullYear()).toBe(2027);

      // The UI now tightens the range to end of 2026.
      const peek = session.renormalize({
        maximumDate: new Date('2026-12-31T23:59:59'),
      });
      expect(peek.clamped).toBe(true);
      expect(peek.clampReason).toBe('above-maximum');
      expect(peek.value.getTime()).toBe(
        new Date('2026-12-31T23:59:59').getTime(),
      );
      expect(session.getValue().getTime()).toBe(
        new Date('2026-12-31T23:59:59').getTime(),
      );
      // The persisted snapshot itself is corrected, so a reopen cannot
      // resurrect the out-of-range date.
      const reopened = store.openSession('range-draft', {
        maximumDate: new Date('2026-12-31T23:59:59'),
      });
      expect(reopened.peek().clamped).toBe(false);
      expect(reopened.getValue().getTime()).toBe(
        new Date('2026-12-31T23:59:59').getTime(),
      );
    });

    it('passes a clamped date to the iOS native picker', () => {
      const minimumDate = new Date('2026-01-01T00:00:00');
      const maximumDate = new Date('2026-12-31T23:59:59');
      const outOfRange = new Date('2031-06-01T12:00:00');

      const {UNSAFE_getByType} = render(
        <RNDateTimePickerIOS
          value={outOfRange}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
        />,
      );
      const nativePicker = UNSAFE_getByType(NativeDateTimePickerIOS);
      expect(nativePicker.props.date).toBe(maximumDate.getTime());
    });
  });

  describe('interrupted selection is restored after background/return (requirement 1)', () => {
    it('records every intermediate change and restores it in a new session', () => {
      const storage = new Map();
      const syncStorage = {
        getItem: (key) => (storage.has(key) ? storage.get(key) : null),
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
      };
      const store = createDraftStore({storage: syncStorage});

      const page = store.openSession('form-draft');
      page.update(new Date('2026-03-01T09:00:00'));
      page.update(new Date('2026-03-02T09:30:00'));
      const midwaySelection = new Date('2026-03-03T10:15:00');
      page.update(midwaySelection);
      expect(getCalendarDayKey(page.getValue())).toBe(
        getCalendarDayKey(midwaySelection),
      );

      // App is backgrounded and the page/picker is recreated on return.
      const restoredPage = store.openSession('form-draft');
      expect(getCalendarDayKey(restoredPage.getValue())).toBe(
        getCalendarDayKey(midwaySelection),
      );
      expect(restoredPage.peek().initializedFromStored).toBe(true);

      // A brand-new store backed by the same storage (process restart) also
      // reads the last in-progress draft.
      const afterRestart = createDraftStore({storage: syncStorage});
      const coldStartPage = afterRestart.openSession('form-draft');
      expect(getCalendarDayKey(coldStartPage.getValue())).toBe(
        getCalendarDayKey(midwaySelection),
      );
    });

    it('hook keeps the last scrolled value through updates and foreground events', () => {
      const store = createDraftStore();
      let changeListener;
      const addSpy = jest
        .spyOn(AppState, 'addEventListener')
        .mockImplementation((_type, listener) => {
          changeListener = listener;
          return {remove: jest.fn()};
        });

      const {result, unmount} = renderHook(() =>
        useDateDraft({draftKey: 'hook-background', store}),
      );

      const first = new Date('2026-04-01T08:00:00');
      act(() => {
        result.current.onValueChange(
          {nativeEvent: {timestamp: first.getTime()}},
          first,
        );
      });
      expect(result.current.value.getTime()).toBe(first.getTime());

      const second = new Date('2026-04-02T08:00:00');
      act(() => {
        result.current.handleChange(second);
      });
      expect(result.current.value.getTime()).toBe(second.getTime());

      // Returning to foreground re-asserts the same draft instead of the
      // initial date.
      act(() => changeListener('active'));
      expect(result.current.value.getTime()).toBe(second.getTime());

      unmount();
      addSpy.mockRestore();

      const remounted = renderHook(() =>
        useDateDraft({draftKey: 'hook-background', store}),
      );
      expect(getCalendarDayKey(remounted.result.current.value)).toBe(
        getCalendarDayKey(second),
      );
      remounted.unmount();
    });
  });

  describe('two pages on the same draft do not cross (requirement 2)', () => {
    it('gives each session an independent working value and guards stale commits', () => {
      const store = createDraftStore();
      const pageA = store.openSession('shared-draft');
      const pageB = store.openSession('shared-draft');

      const initial = new Date('2026-01-01T12:00:00');
      pageA.update(initial);
      pageB.update(initial);

      // Page A scrolls to next year; page B scrolls to a different day.
      const choiceA = new Date('2027-01-15T12:00:00');
      const choiceB = new Date('2026-06-20T12:00:00');
      pageA.update(choiceA);
      pageB.update(choiceB);

      expect(pageA.getValue().getTime()).toBe(choiceA.getTime());
      expect(pageB.getValue().getTime()).toBe(choiceB.getTime());
      expect(pageA.getValue()).not.toEqual(pageB.getValue());

      // The shared registry records the latest writer, but session working
      // values never mutate each other.
      expect(store.getSnapshot('shared-draft').sessionId).toBe(pageB.sessionId);
      expect(pageA.getValue().getTime()).toBe(choiceA.getTime());

      // Page A's picker result arrives late after its page was torn down.
      pageA.close();
      const staleCommit = pageA.commit(new Date('2028-01-01T12:00:00'));
      expect(staleCommit.ok).toBe(false);
      if (!staleCommit.ok) {
        expect(staleCommit.reason).toBe('session-inactive');
      }
      expect(store.getSnapshot('shared-draft').value.getTime()).toBe(
        choiceB.getTime(),
      );

      // Page B's explicit submit is the only commit that lands.
      const commitB = pageB.commit();
      expect(commitB.ok).toBe(true);
      if (commitB.ok) {
        expect(commitB.value.getTime()).toBe(choiceB.getTime());
        expect(commitB.snapshot.kind).toBe('committed');
      }
      expect(store.getSnapshot('shared-draft').kind).toBe('committed');
      expect(store.getSnapshot('shared-draft').value.getTime()).toBe(
        choiceB.getTime(),
      );
    });

    it('isolates two hook instances editing the same draft key', () => {
      const store = createDraftStore();
      const hookA = renderHook(() =>
        useDateDraft({draftKey: 'two-pages', store}),
      );
      const hookB = renderHook(() =>
        useDateDraft({draftKey: 'two-pages', store}),
      );

      const dateA = new Date('2026-08-01T12:00:00');
      const dateB = new Date('2026-09-01T12:00:00');

      act(() => hookA.result.current.handleChange(dateA));
      act(() => hookB.result.current.handleChange(dateB));

      expect(hookA.result.current.value.getTime()).toBe(dateA.getTime());
      expect(hookB.result.current.value.getTime()).toBe(dateB.getTime());

      act(() => hookA.result.current.commit());
      expect(hookB.result.current.value.getTime()).toBe(dateB.getTime());

      hookA.unmount();
      hookB.unmount();
    });
  });

  describe('hook edge cases', () => {
    it('never exposes an unreadable persisted draft as the picker value', async () => {
      const onInvalidDraft = jest.fn();
      const fallback = new Date('2026-01-01T00:00:00');
      const {result} = renderHook(() =>
        useDateDraft({
          draftKey: 'bad-persisted',
          persistedDraft: {value: 'this-is-not-a-date'},
          fallbackValue: fallback,
          store: createDraftStore(),
          onInvalidDraft,
        }),
      );

      expect(result.current.value).toEqual(fallback);
      expect(result.current.status).toBe('invalid-fallback');
      expect(result.current.pickerProps.value).toBe(result.current.value);
      await waitFor(() => expect(onInvalidDraft).toHaveBeenCalledTimes(1));
      expect(onInvalidDraft.mock.calls[0][0]).toEqual({
        value: 'this-is-not-a-date',
      });
    });

    it('restores a persisted calendar-day draft and clamps range changes', () => {
      const store = createDraftStore();
      const {result, rerender} = renderHook(
        ({maximumDate}) =>
          useDateDraft({
            draftKey: 'hook-range',
            persistedDraft: {dayKey: '2027-05-01'},
            store,
            maximumDate,
          }),
        {initialProps: {maximumDate: new Date('2030-12-31T23:59:59')}},
      );

      expect(result.current.dayKey).toBe('2027-05-01');

      rerender({maximumDate: new Date('2026-12-31T23:59:59')});
      expect(result.current.clamped).toBe(true);
      expect(result.current.clampReason).toBe('above-maximum');
      expect(result.current.value.getTime()).toBe(
        new Date('2026-12-31T23:59:59').getTime(),
      );
    });

    it('creates unique session ids and uses the DateDraftStore/DateDraftSession classes', () => {
      expect(createSessionId()).not.toBe(createSessionId());
      const store = new DateDraftStore();
      const session = store.openSession('k');
      expect(session).toBeInstanceOf(DateDraftSession);
      expect(store).toBeInstanceOf(DateDraftStore);
      expect(typeof session.close).toBe('function');
      session.close();
      expect(session.active).toBe(false);
    });
  });
});
