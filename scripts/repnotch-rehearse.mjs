#!/usr/bin/env node
// A restore drill, never a live importer. No caller-supplied endpoint, Compose
// project, credentials, database URL or volume. See docs/repnotch/own-server.md.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readExport } from './repnotch-rehearse-client.mjs';

const random = () => randomBytes(24).toString('hex');

export function config() {
  const password = random();
  return {
    networks: { default: { internal: true } },
    services: {
      db: {
        image: 'postgres:16-alpine',
        pull_policy: 'never',
        logging: { driver: 'none' },
        environment: {
          POSTGRES_USER: 'gymcoach',
          POSTGRES_DB: 'gymcoach',
          POSTGRES_PASSWORD: password,
        },
        tmpfs: ['/var/lib/postgresql/data'],
        healthcheck: {
          test: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'gymcoach', '-d', 'gymcoach'],
          interval: '2s',
          timeout: '5s',
          retries: 30,
        },
      },
      app: {
        image: 'repnotch:local',
        pull_policy: 'never',
        logging: { driver: 'none' },
        depends_on: { db: { condition: 'service_healthy' } },
        environment: {
          DATABASE_URL: 'postgresql://gymcoach:' + password + '@db:5432/gymcoach',
          JWT_SECRET: random(),
          LLM_PROVIDER: 'demo',
          NODE_ENV: 'production',
        },
        healthcheck: {
          test: ['CMD', 'node', '/app/healthcheck.cjs'],
          interval: '3s',
          timeout: '5s',
          retries: 50,
        },
      },
    },
  };
}

async function docker(args, options, input) {
  // Ignore inherited COMPOSE_FILE/project/up flags, repository .env and all
  // ambient database and provider credentials.
  const env = {};
  for (const key of ['PATH', 'HOME', 'DOCKER_CONFIG', 'DOCKER_CONTEXT', 'XDG_RUNTIME_DIR']) {
    if (key === 'DOCKER_CONTEXT' && args[0] !== 'context') continue;
    if (process.env[key]) env[key] = process.env[key];
  }
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { ...options, env, stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 1024) stdout += chunk;
    });
    child.stdin.on('error', () => {}); // exec can fail before opening stdin
    child.once('error', () => reject(new Error('Docker unavailable or interrupted.')));
    child.once('close', (code) => resolve({ code, output: stdout.trim() }));
    child.stdin.end(input);
  });
}

export async function rehearse(argv, execute = docker) {
  const sample = argv.length === 1 && argv[0] === '--sample';
  if (!sample && !(argv.length === 2 && argv[0] === '--file')) {
    throw new Error(
      'Usage: node scripts/repnotch-rehearse.mjs --sample | --file /path/to/export.json',
    );
  }
  let input;
  if (!sample) {
    try {
      const stat = statSync(argv[1]);
      if (!stat.isFile() || stat.size > 50 * 1024 * 1024) throw new Error();
      input = readFileSync(argv[1]);
    } catch {
      throw new Error('Expected a readable regular file up to 50 MiB.');
    }
    readExport(input);
  }
  if (process.env.DOCKER_HOST)
    throw new Error('Use a local Docker context with DOCKER_HOST unset.');
  const { code, output: socket } = await execute(
    ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
    { timeout: 15000 },
  );
  if (code !== 0 || !/^unix:\/\/\/[^\r\n]+$/.test(socket))
    throw new Error('Select a local Unix-socket Docker context.');
  const project = 'repnotch-drill-' + random().slice(0, 20);
  const cwd = mkdtempSync(join(tmpdir(), 'repnotch-drill-'));
  const args = [
    '--host',
    socket,
    'compose',
    '--env-file',
    'empty.env',
    '--project-name',
    project,
    '-f',
    'compose.json',
  ];
  const abort = new AbortController();
  const cancel = () => abort.abort();
  let started = false,
    clean = true;
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    writeFileSync(join(cwd, 'empty.env'), '', { mode: 0o600 });
    writeFileSync(join(cwd, 'compose.json'), JSON.stringify(config()), { mode: 0o600 });
    const client = readFileSync(new URL('./repnotch-rehearse-client.mjs', import.meta.url), 'utf8');
    const script = client + '\nawait run("' + (sample ? 'sample' : 'file') + '");';
    const options = { cwd, signal: abort.signal, timeout: 240000 };
    console.error('Disposable project ' + project + ' in ' + cwd);
    started = true;
    const up = await execute(
      [...args, 'up', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '180'],
      options,
    );
    if (up.code !== 0)
      throw new Error('Startup failed. Check both local images, resources and Compose version.');
    const result = await execute(
      [...args, 'exec', '-T', 'app', 'node', '--input-type=module', '-e', script],
      options,
      input,
    );
    if (result.code !== 0 || result.output !== 'PASS') {
      if (
        /^(Re-export mismatch in [a-zA-Z]+\.|(Disposable signup|Export|Restore) failed \(HTTP \d{3}\)\.)$/.test(
          result.output,
        )
      ) {
        throw new Error(result.output);
      }
      throw new Error('Account restore check failed. Check the sample and your v22 export.');
    }
  } finally {
    try {
      if (started) {
        const down = await execute([...args, 'down', '--volumes'], { cwd, timeout: 90000 }).catch(
          () => null,
        );
        clean = down?.code === 0;
        if (!clean)
          throw new Error(
            'Cleanup incomplete. Inspect only ' +
              project +
              ' using the retained config in ' +
              cwd +
              '.',
          );
      }
    } finally {
      process.off('SIGINT', cancel);
      process.off('SIGTERM', cancel);
      if (clean) rmSync(cwd, { recursive: true, force: true });
    }
  }
  console.log(
    'PASS — ' +
      (sample ? 'Synthetic' : 'File') +
      ' v22 records matched. Native data checked by count. Disposable project removed.',
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  rehearse(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
