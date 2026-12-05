/**
 * @format
 * @flow strict-local
 */
import {
  DATE_SET_ACTION,
  TIME_SET_ACTION,
  DISMISS_ACTION,
  NEUTRAL_BUTTON_ACTION,
  ANDROID_DISPLAY,
  ANDROID_MODE,
} from './constants';
import invariant from 'invariant';

import type {AndroidNativeProps} from './types';
import {
  getOpenPicker,
  validateAndroidProps,
  materialPickers,
} from './androidUtils';
import defaultPickers from './picker';
import {
  createDateTimeSetEvtParams,
  createDismissEvtParams,
  createNeutralEvtParams,
} from './eventCreators';
import {processColor} from 'react-native';
import {warnIfOnChangeIsUsed} from './utils';
import {resolveDraftValue} from './dateDraft';

type PickerSessionHandle = {|
  sessionId: string,
  cancel: () => void,
|};

type PickerSessionState = {|
  sessionId: string,
  cancelled: boolean,
|};

type PickerOpenTask = {|
  session: PickerSessionState,
  run: () => Promise<void>,
|};

// The native module owns a single dialog per picker tag. A second `open`
// while the first dialog is still showing makes the native side update the
// existing fragment and orphan the second promise, so both calls end up
// routed through the first caller's callbacks (the "two pages cross" bug).
// Serialize presentations per picker kind so every open gets its own dialog
// result and its own callbacks.
const openQueues: Map<string, Promise<void>> = new Map();
let androidSessionSequence = 0;

function queueKey(
  mode: AndroidNativeProps['mode'],
  design: AndroidNativeProps['design'],
): string {
  return `${design === 'material' ? 'material' : 'default'}:${
    mode ?? ANDROID_MODE.date
  }`;
}

function enqueueOpenTask(key: string, task: PickerOpenTask): void {
  const previous = openQueues.get(key) ?? Promise.resolve();
  const chain = previous
    .then(() => {
      if (task.session.cancelled) {
        return undefined;
      }
      return task.run();
    })
    .catch(() => {
      // Each task handles its own errors through `onError`; never let the
      // queue chain reject and block later picker opens.
    });
  openQueues.set(key, chain);
  chain.then(() => {
    if (openQueues.get(key) === chain) {
      openQueues.delete(key);
    }
  });
}

/**
 * Test-only: drop the serialized queues so tests start from a clean state.
 */
export function __resetAndroidPickerQueuesForTesting(): void {
  openQueues.clear();
}

function open(props: AndroidNativeProps): PickerSessionHandle {
  const {
    mode = ANDROID_MODE.date,
    display,
    value: originalValue,
    is24Hour,
    minimumDate,
    maximumDate,
    minuteInterval,
    timeZoneOffsetInMinutes,
    timeZoneName,
    onChange,
    onValueChange,
    onDismiss,
    onNeutralButtonPress,
    onError,
    positiveButton,
    negativeButton,
    neutralButton,
    testID,
    firstDayOfWeek,
    title,
    initialInputMode,
    design,
    fullscreen,
    startOnYearSelection,
  } = props;
  validateAndroidProps(props);
  warnIfOnChangeIsUsed(onChange);
  invariant(originalValue, 'A date or time must be specified as `value` prop.');

  androidSessionSequence += 1;
  const sessionId = `android-picker-session-${androidSessionSequence}`;
  const session: PickerSessionState = {
    sessionId,
    cancelled: false,
  };
  const key = queueKey(mode, design);
  const openPicker = getOpenPicker(mode, design);

  const runPresentation = async (): Promise<void> => {
    try {
      const dialogButtons = {
        positive: {
          ...positiveButton,
          textColor: processColor(positiveButton?.textColor),
        },
        neutral: {
          ...neutralButton,
          textColor: processColor(neutralButton?.textColor),
        },
        negative: {
          ...negativeButton,
          textColor: processColor(negativeButton?.textColor),
        },
      };

      const displayOverride =
        display === ANDROID_DISPLAY.spinner
          ? ANDROID_DISPLAY.spinner
          : ANDROID_DISPLAY.default;

      // A draft can be outside a freshly shrunk range; normalize the initial
      // value sent to the dialog so it never presents a disallowed date.
      const initialDate = resolveDraftValue(originalValue, {
        minimumDate,
        maximumDate,
        timeZoneOffsetInMinutes,
        timeZoneName,
      }).value;

      const {action, timestamp, utcOffset} = await openPicker({
        value: initialDate.getTime(),
        display: displayOverride,
        is24Hour,
        minimumDate,
        maximumDate,
        minuteInterval,
        timeZoneOffsetInMinutes,
        timeZoneName,
        dialogButtons,
        testID,
        firstDayOfWeek,
        title,
        initialInputMode,
        fullscreen,
        startOnYearSelection,
      });

      // The session was cancelled (its page unmounted or a newer lifecycle
      // took over): the native result belongs to a stale presentation and
      // must not reach this caller's callbacks or overwrite its draft.
      if (session.cancelled) {
        return;
      }

      switch (action) {
        case DATE_SET_ACTION:
        case TIME_SET_ACTION: {
          const date = resolveDraftValue(new Date(timestamp), {
            minimumDate,
            maximumDate,
            timeZoneOffsetInMinutes,
            timeZoneName,
          }).value;
          if (onValueChange) {
            onValueChange({nativeEvent: {timestamp, utcOffset}}, date);
          } else {
            const [event] = createDateTimeSetEvtParams(date, utcOffset);
            onChange?.(event, date);
          }
          break;
        }

        case NEUTRAL_BUTTON_ACTION: {
          if (onNeutralButtonPress) {
            onNeutralButtonPress();
          } else {
            const [event] = createNeutralEvtParams(originalValue, utcOffset);
            onChange?.(event, originalValue);
          }
          break;
        }
        case DISMISS_ACTION:
        default: {
          if (onDismiss) {
            onDismiss();
          } else {
            const [event] = createDismissEvtParams(originalValue, utcOffset);
            onChange?.(event, originalValue);
          }
          break;
        }
      }
    } catch (error) {
      if (!session.cancelled) {
        onError && onError(error);
      }
    }
  };

  enqueueOpenTask(key, {session, run: runPresentation});

  return {
    sessionId,
    cancel: () => {
      session.cancelled = true;
    },
  };
}

function dismiss(
  mode: AndroidNativeProps['mode'],
  design?: AndroidNativeProps['design'] = 'default',
): Promise<boolean> {
  const pickers = design === 'material' ? materialPickers : defaultPickers;
  // $FlowFixMe - `AbstractComponent` [1] is not an instance type.
  return pickers[mode].dismiss();
}

export const DateTimePickerAndroid = {open, dismiss};
