// Run with node --test scripts/repnotch-rehearse.test.mjs. No Docker, network or user data.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { config, rehearse } from './repnotch-rehearse.mjs';
import { sample, readExport, compareExports, roundTrip } from './repnotch-rehearse-client.mjs';

const empty = {
  version: 22,
  user: { email: 'owner@example.invalid' },
  profile: {},
  machinePreferences: { plan: ['a', 'b'] },
  gyms: [],
  sessions: [],
  programs: [],
  exercises: [],
  bodyweightEntries: [],
  readinessCheckins: [],
  conversations: [],
  exerciseGoals: [],
  coachSessions: [],
  native: { devices: [], receipts: [], samples: [], reviews: [] },
};
const source = sample(empty);
const bytes = (value) => Buffer.from(JSON.stringify(value));

test('requires a complete v22 account export', () => {
  assert.deepEqual(readExport(bytes(source)), source);
  for (const malformed of [
    { ...source, version: 21 },
    { ...source, version: 23 },
    { ...source, native: {} },
    { ...source, sessions: null },
    {},
  ]) {
    assert.throws(() => readExport(bytes(malformed)), /v22/);
  }
  assert.throws(
    () => readExport(Buffer.from('{"password":"do not print')),
    /^Error: Invalid JSON or encoding\.$/,
  );
});
test('accepts reordered rows and a fresh owner, preserves all duplicate sets', () => {
  const copy = structuredClone(source);
  copy.user.email = 'changed@example.invalid';
  copy.gyms.reverse();
  copy.sessions.reverse();
  copy.sessions[0].sets.reverse();
  compareExports(source, copy);
  copy.sessions[0].sets.push(copy.sessions[0].sets[0]);
  assert.throws(() => compareExports(source, copy), /sessions/);
});
test('detects lost links, typed values, parent swaps, plan reorder, seat changes and native count loss', () => {
  for (const mutate of [
    (x) => x.sessions[0].sets.pop(),
    (x) => (x.sessions[0].sets[0].gymEquipmentName = null),
    (x) => (x.sessions[0].sets[0].enteredWeight = '50'),
    (x) => (x.sessions[0].sets[1].enteredDistanceUnit = 'km'),
    (x) => ([x.sessions[0].sets, x.sessions[1].sets] = [x.sessions[1].sets, x.sessions[0].sets]),
    (x) => x.machinePreferences.plan.reverse(),
    (x) => (x.gyms[0].equipment[0].seatPosition = '8'),
    (x) => x.native.samples.push({}),
  ]) {
    const copy = structuredClone(source);
    mutate(copy);
    assert.throws(() => compareExports(source, copy), /mismatch/);
  }
});
test('requires a newly registered account and confirms its email before replacing anything', async () => {
  let requests = 0;
  await assert.rejects(
    roundTrip(async (url, init) => {
      ++requests;
      assert.equal(init.redirect, 'error');
      assert.equal(new URL(url).origin, 'http://127.0.0.1:3000');
      if (requests === 1) {
        assert.equal(init.headers.cookie, undefined);
        assert.match(JSON.parse(init.body).email, /@example\.invalid$/);
        return Response.json(
          { ok: true },
          { headers: { 'set-cookie': 'gymcoach-session=temporary; HttpOnly' } },
        );
      }
      assert.equal(init.headers.cookie, 'gymcoach-session=temporary');
      assert.equal(init.method, 'GET');
      return Response.json(empty);
    }, source),
    /Unexpected account/,
  );
  assert.equal(requests, 2);
});
test('refuses to follow a failed signup or show private API errors', async () => {
  await assert.rejects(
    roundTrip(async () => Response.json({ error: 'private' }, { status: 403 }), source),
    /^Error: Disposable signup failed \(HTTP 403\)\.$/,
  );
});
test('matches self-host images and probe with an internal network and throwaway storage', () => {
  const {
    networks,
    services: { app, db },
  } = config();
  assert.equal(networks.default.internal, true);
  for (const service of [app, db]) {
    assert.equal(service.volumes, undefined);
    assert.equal(service.ports, undefined);
    assert.equal(service.pull_policy, 'never');
    assert.equal(service.logging.driver, 'none');
  }
  assert.equal(app.image, 'repnotch:local');
  assert.equal(db.image, 'postgres:16-alpine');
  assert.equal(db.tmpfs[0], '/var/lib/postgresql/data');
  assert.equal(app.healthcheck.test[2], '/app/healthcheck.cjs');
  assert.equal(
    app.environment.DATABASE_URL,
    'postgresql://gymcoach:' + db.environment.POSTGRES_PASSWORD + '@db:5432/gymcoach',
  );
  assert.notEqual(config().services.app.environment.JWT_SECRET, app.environment.JWT_SECRET);
});

function local(t) {
  const old = process.env.DOCKER_HOST;
  delete process.env.DOCKER_HOST;
  t.after(() => {
    if (old === undefined) delete process.env.DOCKER_HOST;
    else process.env.DOCKER_HOST = old;
  });
}
test('rejects remote contexts and caller-defined targets before Compose', async (t) => {
  local(t);
  let calls = 0;
  const remote = async () => {
    ++calls;
    return { code: 0, output: 'ssh://remote' };
  };
  await assert.rejects(rehearse(['--sample', '--url', 'https://server.invalid'], remote), /Usage/);
  await assert.rejects(rehearse(['--sample'], remote), /local Unix/);
  process.env.DOCKER_HOST = 'tcp://remote';
  await assert.rejects(rehearse(['--sample'], remote), /DOCKER_HOST/);
  assert.equal(calls, 1);
});

for (const failure of ['none', 'up', 'exec', 'down']) {
  test('drill lifecycle for ' + failure + ' failure', async (t) => {
    local(t);
    const dir = mkdtempSync(join(tmpdir(), 'repnotch-test-'));
    const file = join(dir, 'private.json');
    writeFileSync(file, bytes(source));
    let cwd, project;
    const steps = [];
    t.after(() => {
      rmSync(dir, { recursive: true, force: true });
      if (cwd) rmSync(cwd, { recursive: true, force: true });
    });
    const fake = async (args, opts, input) => {
      if (args[0] === 'context') return { code: 0, output: 'unix:///var/run/docker.sock' };
      const i = args.indexOf('--project-name');
      project ??= args[i + 1];
      assert.match(project, /^repnotch-drill-[0-9a-f]{20}$/);
      assert.equal(args[i + 1], project);
      cwd ??= opts.cwd;
      assert.equal(cwd, opts.cwd);
      assert.equal(readFileSync(join(cwd, 'empty.env'), 'utf8'), '');
      assert.ok(!readFileSync(join(cwd, 'compose.json'), 'utf8').includes('owner@example'));
      assert.ok(!args.join(' ').includes(file));
      assert.ok(!args.join(' ').includes('owner@example'));
      const stage = args[args.indexOf('compose.json') + 1];
      steps.push(stage);
      if (stage === 'exec') {
        assert.deepEqual(input, bytes(source));
        assert.match(args.at(-1), /await run\("file"\)/);
      } else assert.equal(input, undefined);
      if (stage === 'down') assert.equal(args.at(-1), '--volumes');
      return failure === stage ? { code: 1, output: 'private error' } : { code: 0, output: 'PASS' };
    };
    const attempt = rehearse(['--file', file], fake);
    if (failure === 'none') await attempt;
    else
      await assert.rejects(attempt, {
        message: {
          up: /Startup failed/,
          exec: /Account restore check failed/,
          down: /Cleanup incomplete/,
        }[failure],
      });
    assert.deepEqual(steps, failure === 'up' ? ['up', 'down'] : ['up', 'exec', 'down']);
    assert.equal(existsSync(cwd), failure === 'down');
    assert.deepEqual(readFileSync(file), bytes(source));
  });
}
