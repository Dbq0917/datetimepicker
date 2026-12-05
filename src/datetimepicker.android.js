/**
 * @format
 * @flow strict-local
 */
import {ANDROID_DISPLAY, ANDROID_MODE} from './constants';
import {useEffect, useRef} from 'react';

import type {AndroidNativeProps} from './types';
import {validateAndroidProps} from './androidUtils';
import {DateTimePickerAndroid} from './DateTimePickerAndroid';

export default function RNDateTimePickerAndroid(
  props: AndroidNativeProps,
): null {
  validateAndroidProps(props);
  const {
    mode = ANDROID_MODE.date,
    display = ANDROID_DISPLAY.default,
    value,
    onChange,
    onValueChange,
    is24Hour,
    minimumDate,
    maximumDate,
    minuteInterval,
    onDismiss,
    onNeutralButtonPress,
    onError,
    timeZoneOffsetInMinutes,
    timeZoneName,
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
  const valueTimestamp = value.getTime();

  // Keep the latest callbacks in a ref so inline callback identities do not
  // tear down and reopen the native dialog on every parent render.
  const callbacksRef = useRef({
    onChange,
    onValueChange,
    onDismiss,
    onNeutralButtonPress,
    onError,
  });
  callbacksRef.current = {
    onChange,
    onValueChange,
    onDismiss,
    onNeutralButtonPress,
    onError,
  };

  useEffect(() => {
    // This effect runs on unmount / with mode change, and will ensure the picker is closed.
    // This allows for controlling the opening state of the picker through declarative logic in jsx.
    return () => DateTimePickerAndroid.dismiss(mode, design);
  }, [mode, design]);

  useEffect(
    function showOrUpdatePicker() {
      const params = {
        mode,
        value: new Date(valueTimestamp),
        display,
        is24Hour,
        minimumDate,
        maximumDate,
        minuteInterval,
        timeZoneOffsetInMinutes,
        timeZoneName,
        onValueChange: (event, date) =>
          callbacksRef.current.onValueChange?.(event, date),
        onDismiss: () => callbacksRef.current.onDismiss?.(),
        onNeutralButtonPress: () =>
          callbacksRef.current.onNeutralButtonPress?.(),
        onError: (error) => callbacksRef.current.onError?.(error),
        onChange: (event, date) => callbacksRef.current.onChange?.(event, date),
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
      };
      const session = DateTimePickerAndroid.open(params);
      return () => {
        // Cancel a queued/stale presentation for this component instance so an
        // unmounted page cannot receive a later picker result.
        if (session && typeof session.cancel === 'function') {
          session.cancel();
        }
      };
    },
    // the android dialog, when presented, will actually ignore updates to all props other than `value`
    // as an alternative, use the DateTimePickerAndroid whose reason for existence is described in
    // https://github.com/react-native-datetimepicker/datetimepicker/pull/327#issuecomment-723160992
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [valueTimestamp, mode, design],
  );

  return null;
}
