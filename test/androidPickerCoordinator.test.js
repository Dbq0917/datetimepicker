/**
 * @format
 */

import {waitFor} from '@testing-library/react-native';
import {
  DateTimePickerAndroid,
  __resetAndroidPickerQueuesForTesting,
} from '../src/DateTimePickerAndroid.android';
import * as androidUtils from '../src/androidUtils';
import {DATE_SET_ACTION, DISMISS_ACTION} from '../src/constants';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

describe('DateTimePickerAndroid open coordination', () => {
  beforeEach(() => {
    __resetAndroidPickerQueuesForTesting();
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('validates props synchronously and never enqueues an invalid open', () => {
    expect(() => DateTimePickerAndroid.open({})).toThrow(
      'A date or time must be specified as `value` prop',
    );
    expect(() =>
      DateTimePickerAndroid.open({
        value: new Date('2026-06-15'),
        minimumDate: new Date('2026-12-31'),
        maximumDate: new Date('2026-01-01'),
      }),
    ).toThrow(/minimumDate .* is after maximumDate/);
  });

  it('serializes concurrent opens so results are routed to their own callbacks', async () => {
    const firstDialog = deferred();
    const secondDialog = deferred();
    const opener = jest
      .fn()
      .mockImplementationOnce(() => firstDialog.promise)
      .mockImplementationOnce(() => secondDialog.promise);
    jest.spyOn(androidUtils, 'getOpenPicker').mockReturnValue(opener);

    const onFirstValue = jest.fn();
    const onSecondValue = jest.fn();
    const firstValue = new Date('2026-01-15T12:00:00');
    const secondValue = new Date('2026-02-15T12:00:00');

    DateTimePickerAndroid.open({
      value: firstValue,
      mode: 'date',
      onValueChange: onFirstValue,
    });
    DateTimePickerAndroid.open({
      value: secondValue,
      mode: 'date',
      onValueChange: onSecondValue,
    });

    await Promise.resolve();
    await Promise.resolve();

    // The first dialog is presented immediately; the second waits its turn.
    expect(opener).toHaveBeenCalledTimes(1);
    expect(opener.mock.calls[0][0].value).toBe(firstValue.getTime());

    const firstPicked = new Date('2026-03-01T12:00:00');
    firstDialog.resolve({
      action: DATE_SET_ACTION,
      timestamp: firstPicked.getTime(),
      utcOffset: 480,
    });

    await waitFor(() => expect(onFirstValue).toHaveBeenCalledTimes(1));
    expect(onFirstValue).toHaveBeenCalledTimes(1);
    expect(onFirstValue.mock.calls[0][1].getTime()).toBe(firstPicked.getTime());
    expect(onSecondValue).not.toHaveBeenCalled();

    // Only after the first presentation settles does the second open reach
    // the native picker, with its own initial value.
    await waitFor(() => expect(opener).toHaveBeenCalledTimes(2));
    expect(opener.mock.calls[1][0].value).toBe(secondValue.getTime());

    const secondPicked = new Date('2026-04-01T12:00:00');
    secondDialog.resolve({
      action: DATE_SET_ACTION,
      timestamp: secondPicked.getTime(),
      utcOffset: 480,
    });

    await waitFor(() => expect(onSecondValue).toHaveBeenCalledTimes(1));
    expect(onSecondValue).toHaveBeenCalledTimes(1);
    expect(onSecondValue.mock.calls[0][1].getTime()).toBe(
      secondPicked.getTime(),
    );
    // The first caller never receives the second page's result.
    expect(onFirstValue).toHaveBeenCalledTimes(1);
  });

  it('discards the result of a cancelled session and still drains the queue', async () => {
    const dialog = deferred();
    const nextDialog = deferred();
    const opener = jest
      .fn()
      .mockImplementationOnce(() => dialog.promise)
      .mockImplementationOnce(() => nextDialog.promise);
    jest.spyOn(androidUtils, 'getOpenPicker').mockReturnValue(opener);

    const onStaleValue = jest.fn();
    const onNextDismiss = jest.fn();

    const staleSession = DateTimePickerAndroid.open({
      value: new Date('2026-01-01T12:00:00'),
      mode: 'date',
      onValueChange: onStaleValue,
    });
    DateTimePickerAndroid.open({
      value: new Date('2026-02-01T12:00:00'),
      mode: 'date',
      onDismiss: onNextDismiss,
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(opener).toHaveBeenCalledTimes(1);

    // The first page is torn down while its dialog is in flight.
    staleSession.cancel();
    dialog.resolve({
      action: DATE_SET_ACTION,
      timestamp: new Date('2026-05-05T12:00:00').getTime(),
      utcOffset: 0,
    });

    await waitFor(() => expect(opener).toHaveBeenCalledTimes(2));
    expect(onStaleValue).not.toHaveBeenCalled();

    nextDialog.resolve({action: DISMISS_ACTION});
    await waitFor(() => expect(onNextDismiss).toHaveBeenCalledTimes(1));
    expect(onNextDismiss).toHaveBeenCalledTimes(1);
  });

  it('normalizes an out-of-range initial value before presenting the dialog', async () => {
    const dialog = deferred();
    const opener = jest.fn().mockImplementationOnce(() => dialog.promise);
    jest.spyOn(androidUtils, 'getOpenPicker').mockReturnValue(opener);

    const maximumDate = new Date('2026-12-31T23:59:59');
    DateTimePickerAndroid.open({
      value: new Date('2031-06-01T12:00:00'),
      maximumDate,
      mode: 'date',
      onValueChange: jest.fn(),
    });

    await waitFor(() => expect(opener).toHaveBeenCalledTimes(1));
    expect(opener.mock.calls[0][0].value).toBe(maximumDate.getTime());
    dialog.resolve({action: DISMISS_ACTION});
  });
});
