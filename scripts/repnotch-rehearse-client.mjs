// This module runs inside the disposable app container via docker compose exec.
// It uses only Node built-ins. Never pass a live URL or existing credentials.
import { createHash, randomUUID } from 'node:crypto';

const collections = [
  'gyms',
  'sessions',
  'exercises',
  'programs',
  'exerciseGoals',
  'bodyweightEntries',
  'readinessCheckins',
  'coachSessions',
  'conversations',
];
const nativeCollections = ['devices', 'receipts', 'samples', 'reviews'];
const cap = 50 * 1024 * 1024;

class DrillFailure extends Error {}
function requireCheck(ok, message) {
  if (!ok) throw new DrillFailure(message);
}

export function readExport(bytes) {
  requireCheck(bytes.length > 0 && bytes.length <= cap, 'Expected a nonempty export up to 50 MiB.');
  let dump;
  try {
    dump = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new DrillFailure('Invalid JSON or encoding.');
  }
  requireCheck(
    dump?.version === 22 &&
      dump.user?.email &&
      dump.profile &&
      dump.machinePreferences &&
      collections.every((key) => Array.isArray(dump[key])) &&
      nativeCollections.every((key) => Array.isArray(dump.native?.[key])),
    'Expected a complete Repnotch v22 export.',
  );
  requireCheck(
    Buffer.byteLength(JSON.stringify({ confirmReplace: true, payload: dump })) <= cap,
    'Export plus restore envelope exceeds the 50 MiB API limit.',
  );
  return dump;
}

// SQL may return rows in a different order. Keep duplicates and their parent
// links. Preserve order in tracks, preferences and all other ordered values.
function digest(value) {
  const stable = JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]]),
        )
      : v,
  );
  return createHash('sha256').update(stable).digest('hex');
}
const bag = (rows) => rows.map(digest).sort();

function section(data, key) {
  if (key === 'sessions')
    return bag(
      data.sessions.map((s) => ({
        ...s,
        exercises: bag(s.exercises),
        sets: bag(s.sets),
      })),
    );
  if (key === 'gyms')
    return bag(
      data.gyms.map((g) => ({
        ...g,
        exerciseConfigs: bag(g.exerciseConfigs),
        equipment: bag(g.equipment.map((e) => ({ ...e, exerciseNames: bag(e.exerciseNames) }))),
      })),
    );
  if (key === 'programs')
    return bag(
      data.programs.map((p) => ({
        ...p,
        workouts: bag(p.workouts.map((w) => ({ ...w, exercises: bag(w.exercises) }))),
      })),
    );
  if (key === 'native') return nativeCollections.map((k) => data.native[k].length);
  return collections.includes(key) ? bag(data[key]) : data[key];
}

export function compareExports(before, after) {
  for (const key of ['profile', 'machinePreferences', ...collections, 'native']) {
    requireCheck(
      digest(section(before, key)) === digest(section(after, key)),
      'Re-export mismatch in ' + key + '.',
    );
  }
}

// Two machines deliberately have the same number but different pins and seats.
export function sample(empty) {
  const source = structuredClone(empty);
  const exerciseName = 'Machine chest press';
  for (const [index, name] of ['East', 'West'].entries()) {
    const kg = [22.6796185, 35][index];
    source.gyms.push({
      name,
      dumbbellWeights: [],
      plateWeights: [],
      barWeights: [],
      exerciseConfigs: [],
      equipment: [
        {
          name: 'Press 4',
          equipmentType: 'MACHINE',
          description: null,
          manufacturer: null,
          modelName: null,
          quantity: 1,
          weightOptions: index ? [30, 35, 40] : [20, 25, 30],
          machineKey: 'chest-press:standard:4',
          seatPosition: String(2 + index),
          setupNotes: 'Blue pad',
          stepKg: 5,
          alias: '4',
          archivedAt: null,
          imageUrl: null,
          imageMimeType: null,
          imageBase64: null,
          exerciseNames: [exerciseName],
        },
      ],
    });
    const localDate = '2026-01-0' + (index + 1);
    const startedAt = localDate + 'T12:00:00.000Z';
    const finishedAt = localDate + 'T12:15:00.000Z';
    const base = {
      setNumber: 1,
      rir: null,
      durationSec: null,
      distanceM: null,
      cardioActivity: null,
      enteredDistance: null,
      enteredDistanceUnit: null,
      avgHr: null,
      maxHr: null,
      speedKmh: null,
      inclinePct: null,
      resistanceLevel: null,
      watchAvgHr: null,
      watchMaxHr: null,
      notes: null,
      isWarmup: false,
      isDropSet: false,
      block: null,
      equipmentLoadSnapshot: null,
      completedAt: finishedAt,
    };
    source.sessions.push({
      programName: null,
      workoutName: null,
      startedAt,
      finishedAt,
      notes: null,
      gymName: name,
      freestyle: true,
      avgHr: null,
      maxHr: null,
      hrTrack: null,
      importKey: null,
      localDate,
      timeZone: 'UTC',
      datePrecision: 'interval',
      exercises: [],
      sets: [
        {
          ...base,
          exerciseName,
          gymEquipmentName: 'Press 4',
          equipmentNameSnapshot: 'Press 4',
          weight: kg,
          enteredWeight: index ? '35' : '50.0',
          enteredUnit: index ? 'kg' : 'lb',
          reps: 10,
        },
        {
          ...base,
          exerciseName: 'Running',
          gymEquipmentName: null,
          equipmentNameSnapshot: null,
          weight: 0,
          enteredWeight: null,
          enteredUnit: null,
          reps: 0,
          durationSec: 600,
          cardioActivity: 'treadmill',
          distanceM: 1609.344,
          enteredDistance: '1.00',
          enteredDistanceUnit: 'mi',
        },
      ],
    });
  }
  source.profile.activeGymName = 'East';
  return source;
}

export async function roundTrip(request, supplied) {
  const email = 'drill-' + randomUUID() + '@example.invalid';
  let cookie;
  async function call(path, data, stage) {
    const response = await request('http://127.0.0.1:3000/api/' + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(150000),
      headers: {
        ...(data ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    requireCheck(response.status === 200, stage + ' failed (HTTP ' + response.status + ').');
    return response;
  }
  const signup = await call(
    'auth/register',
    { email, password: randomUUID() },
    'Disposable signup',
  );
  cookie = signup.headers
    .getSetCookie()
    .find((v) => v.startsWith('gymcoach-session='))
    ?.split(';')[0];
  requireCheck(
    cookie?.length > 'gymcoach-session='.length && (await signup.json()).ok === true,
    'Missing disposable session.',
  );
  async function download() {
    const response = await call('backup', undefined, 'Export');
    const dump = readExport(new Uint8Array(await response.arrayBuffer()));
    requireCheck(dump.user.email === email, 'Unexpected account. Stopped.');
    return dump;
  }
  const empty = await download();
  requireCheck(
    empty.sessions.length === 0 && empty.gyms.length === 0,
    'Expected an empty account.',
  );
  const source = supplied ?? sample(empty);
  const result = await call('backup', { payload: source, confirmReplace: true }, 'Restore');
  requireCheck((await result.json()).ok === true, 'Restore was not acknowledged.');
  compareExports(source, await download());
}

// Only a short, known diagnostic may reach the operator. Never print API errors,
// record counts, paths, cookies or input values.
export async function run(mode) {
  try {
    const parts = [];
    for await (const chunk of process.stdin) parts.push(chunk);
    const source = mode === 'sample' ? null : readExport(Buffer.concat(parts));
    await roundTrip(fetch, source);
    console.log('PASS');
  } catch (err) {
    console.log(
      err instanceof DrillFailure ? err.message : 'Failed to complete the API round trip.',
    );
    process.exitCode = 1;
  }
}
