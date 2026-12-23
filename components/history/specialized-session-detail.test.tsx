// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CardioSessionDetail, MachineSessionDetail } from './specialized-session-detail';

afterEach(cleanup);

describe('Phase 6 specialized machine history', () => {
  const groups = [
    {
      key: 'eq:1',
      label: 'Chest press near window',
      unknown: false,
      sets: [
        {
          id: 's1',
          setNumber: 1,
          weightKg: 24.94758035,
          enteredWeight: '55',
          enteredUnit: 'lb' as const,
          reps: 10,
          rir: 2,
          isWarmup: false,
          isDropSet: false,
          notes: null,
        },
      ],
    },
    {
      key: 'unknown:chest',
      label: 'Chest press',
      unknown: true,
      sets: [
        {
          id: 's2',
          setNumber: 1,
          weightKg: 30,
          enteredWeight: null,
          enteredUnit: null,
          reps: 8,
          rir: null,
          isWarmup: false,
          isDropSet: false,
          notes: null,
        },
      ],
    },
  ];

  it('shows the exact recorded typed load, converts display only, and never shows generic volume', () => {
    render(
      <MachineSessionDetail groups={groups} defaultUnit="LB" locale="en-US" effortScale="RIR" />,
    );
    const detail = screen.getByTestId('machine-session-detail');
    expect(within(detail).getByText('55 lb')).toBeTruthy();
    expect(within(detail).queryByText(/24\.9 kg/)).toBeNull();
    // Toggle converts only the secondary line; the recorded value stays.
    fireEvent.click(within(detail).getByRole('button', { name: 'kg' }));
    expect(within(detail).getByText('55 lb')).toBeTruthy();
    expect(within(detail).getByText('≈ 24.95 kg')).toBeTruthy();
    expect(within(detail).getAllByText('Unidentified machine').length).toBeGreaterThan(0);
    expect(within(detail).getByText(/Unknown machine identity/)).toBeTruthy();
    expect(within(detail).queryByText(/Volume/i)).toBeNull();
    expect(within(detail).queryByText(/1RM/i)).toBeNull();
  });

  it('renders untyped legacy loads in the selected display unit without a typed claim', () => {
    render(
      <MachineSessionDetail
        groups={[groups[1]!]}
        defaultUnit="KG"
        locale="en-US"
        effortScale="RPE"
      />,
    );
    expect(screen.getByText('30.00 kg')).toBeTruthy();
  });
});

describe('Phase 6 specialized cardio history', () => {
  it('shows modality, actual duration, optional typed distance and source/precision with no strength metrics', () => {
    const sets = [
      {
        id: 'c1',
        setNumber: 1,
        activity: 'treadmill' as const,
        exerciseName: 'Treadmill',
        durationSec: 600,
        distanceM: 2500,
        enteredDistance: '2.5',
        enteredDistanceUnit: 'km' as const,
        avgHr: null,
        maxHr: null,
        speedKmh: 10,
        inclinePct: 2,
        resistanceLevel: null,
        notes: null,
      },
      {
        id: 'c2',
        setNumber: 2,
        activity: 'bike' as const,
        exerciseName: 'Stationary bike',
        durationSec: 1800,
        distanceM: null,
        enteredDistance: null,
        enteredDistanceUnit: null,
        avgHr: null,
        maxHr: null,
        speedKmh: null,
        inclinePct: null,
        resistanceLevel: 8,
        notes: null,
      },
    ];
    render(
      <CardioSessionDetail
        sets={sets}
        localDate="2026-12-22"
        timeZone="UTC"
        datePrecision="date-only"
        startedAtIso="2026-12-22T12:00:00.000Z"
        source="manual"
        review={null}
        defaultDistanceUnit="km"
        locale="en-US"
      />,
    );
    const detail = screen.getByTestId('cardio-session-detail');
    expect(within(detail).getByText('Treadmill')).toBeTruthy();
    expect(within(detail).getByText('Stationary bike')).toBeTruthy();
    expect(within(detail).getAllByText('10:00').length).toBeGreaterThan(0);
    expect(within(detail).getByText('2.5 km')).toBeTruthy();
    expect(within(detail).getAllByText('Dec 22, 2026').length).toBeGreaterThan(0);
    expect(
      within(detail)
        .getAllByText('Dec 22, 2026')
        .every((node) => node.textContent === 'Dec 22, 2026'),
    ).toBe(true);
    expect(within(detail).queryByText(/2026-12-22/)).toBeNull();
    expect(within(detail).getByText('No distance recorded')).toBeTruthy();
    expect(within(detail).getByText('Manual entry')).toBeTruthy();
    expect(within(detail).getByText('Date only · no start time recorded')).toBeTruthy();
    // Toggle converts only display; the typed primary remains.
    fireEvent.click(within(detail).getByRole('button', { name: 'mi' }));
    expect(within(detail).getByText('2.5 km')).toBeTruthy();
    expect(within(detail).getByText('≈ 1.55 mi')).toBeTruthy();
    // Machine settings are shown without any strength columns.
    const settingsText = within(detail)
      .getAllByTestId('cardio-machine-settings')
      .map((node) => node.textContent)
      .join(' | ');
    expect(settingsText).toMatch(/mph · 2% incline/);
    expect(settingsText).toMatch(/level 8/);
    expect(within(detail).queryByText('Reps')).toBeNull();
    expect(within(detail).queryByText('Load')).toBeNull();
    expect(within(detail).queryByText(/1RM/i)).toBeNull();
  });

  it('keeps inherited imported exercise names instead of guessing a subtype', () => {
    render(
      <CardioSessionDetail
        sets={[
          {
            id: 'imp',
            setNumber: 1,
            activity: null,
            exerciseName: 'Cycling',
            durationSec: 900,
            distanceM: 5000,
            enteredDistance: null,
            enteredDistanceUnit: null,
            avgHr: 130,
            maxHr: 150,
            speedKmh: null,
            inclinePct: null,
            resistanceLevel: null,
            notes: null,
          },
        ]}
        localDate={null}
        timeZone="UTC"
        datePrecision="interval"
        startedAtIso="2026-12-20T18:30:00.000Z"
        source="imported"
        review="resolved"
        defaultDistanceUnit="km"
        locale="en-US"
      />,
    );
    const detail = screen.getByTestId('cardio-session-detail');
    expect(within(detail).getByText('Cycling')).toBeTruthy();
    expect(within(detail).getByText('Imported activity')).toBeTruthy();
    expect(within(detail).getByText('Recorded time window')).toBeTruthy();
    expect(within(detail).getByText('Overlap reviewed')).toBeTruthy();
    expect(within(detail).queryByText('Stationary bike')).toBeNull();
  });
});
