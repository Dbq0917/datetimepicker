# Resilient date drafts

`@react-native-community/datetimepicker` is a controlled wrapper around the
native pickers: the application owns the `value` `Date`. The `src/dateDraft.js`
behavior layer (plus the `useDateDraft` hook) makes that owned draft survive the
failure modes that happen in real apps:

| Situation | Guarantee |
| --- | --- |
| Selection interrupted by backgrounding / returning | Every change is recorded as the draft working value and restored when the session or page is recreated |
| Same draft opened from two pages | Each picker session has its own working value and id; closed/superseded sessions cannot commit stale results |
| Allowed range shrinks after an older draft was picked | Values are parsed and clamped into `[minimumDate, maximumDate]` on every update, re-normalized when bounds change, and the native picker never receives an out-of-range `date` |
| Device/timezone changes before reopening | Date-only drafts use stable calendar-day keys (`YYYY-MM-DD`) in the effective timezone |
| Previously stored draft is corrupt or unreadable | Parsing returns `null`; the draft layer falls back to a valid value and reports the bad record instead of feeding it to the picker |

## Recommended usage with `useDateDraft`

```jsx
import DateTimePicker from '@react-native-community/datetimepicker';
import {useDateDraft} from '@react-native-community/datetimepicker';

function DraftDateField({draftId, storedDraft, minimumDate, maximumDate}) {
  const draft = useDateDraft({
    draftKey: draftId,
    persistedDraft: storedDraft, // raw value from your storage; any shape
    fallbackValue: new Date(),
    minimumDate,
    maximumDate,
    onInvalidDraft: (raw) => reportUnreadableDraft(draftId, raw),
    onCommit: (result) => {
      if (result.ok) saveDraft(draftId, result.value);
    },
  });

  return (
    <DateTimePicker
      {...draft.pickerProps}
      minimumDate={minimumDate}
      maximumDate={maximumDate}
      // The hook updates on every wheel/change event, so the last chosen day
      // is still there after backgrounding or remounting.
    />
  );
}
```

Call `draft.commit()` when the user confirms the form (or from the Android
set action if you wire the imperative API yourself). `draft.reset(date)`
replaces the draft, and `draft.restore()` re-asserts the current value (the
hook also re-asserts automatically when the app returns to `active`).

For cross-launch persistence, pass a synchronous storage adapter:

```js
const storage = {
  getItem: (key) => AsyncStorage.getItem(key), // wrap/await as needed
  setItem: (key, value) => AsyncStorage.setItem(key, value),
};
```

The built-in store uses synchronous `getItem`/`setItem`; use an in-memory
`Map`-backed adapter or hydrate before rendering when using AsyncStorage.

## Lower-level primitives

The pure, framework-agnostic exports in `src/dateDraft.js` are unit-tested
directly and can be used without the React hook:

- `parseDateInput(input)` / `parseDraftRecord(raw, hint?)` — strict parsing;
  unreadable input yields `null`.
- `getCalendarDayKey(date, hint?)`, `parseCalendarDayKey(key)`,
  `calendarDayKeyToDate(key, hint?)`, `getCalendarDateParts(date, hint?)`,
  `getZoneOffsetMinutes(date, timeZoneName)` — timezone-safe calendar days.
  `hint` accepts `{timeZoneName}` (IANA) or
  `{timeZoneOffsetInMinutes}`; it matches the picker prop precedence.
- `clampDateToRange(date, {minimumDate, maximumDate})` and
  `resolveDraftValue(input, options)` — guaranteed-valid, in-range values.
- `createDraftStore({storage, storagePrefix, now})`, `DateDraftStore`,
  `DateDraftSession` — per-`draftKey` snapshots with monotonic revisions and
  session-scoped `update` / `commit` / `renormalize` / `close`.

The Android imperative API (`DateTimePickerAndroid.open`) additionally
serializes concurrent presentations per `design:mode` queue and guards each
result with a session token, so two open pickers on the same draft can no
longer route each other's results to the wrong callback. `open` returns a
handle with `cancel()`; the declarative Android component cancels its
session on unmount/effect cleanup.

## Verification

```bash
yarn jest test/dateDraft.test.js test/androidPickerCoordinator.test.js
yarn jest
yarn lint
```

`test/dateDraft.test.js` encodes all five guarantees as scenarios, including
timezone rebasing, range shrinking, background restore via a fresh session,
two-session isolation with a stale commit, and unreadable persisted records.
