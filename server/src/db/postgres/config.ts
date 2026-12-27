export const postgresTargets = {
  dev: { variable: 'POSTGRES_DATABASE_URL', database: 'priyopet_dev', user: 'priyopet_dev_app' },
  test: { variable: 'POSTGRES_TEST_DATABASE_URL', database: 'priyopet_test', user: 'priyopet_test_app' },
} as const;

export type PostgresTarget = keyof typeof postgresTargets;

export interface PostgresConfig {
  target: PostgresTarget;
  host: '127.0.0.1';
  port: number;
  database: string;
  user: string;
  password: string;
  max: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
  statementTimeoutMillis: number;
  lockTimeoutMillis: number;
}

export function parsePostgresTarget(value: string | undefined): PostgresTarget {
  if (value === 'dev' || value === 'test') return value;
  throw new Error('Select a PostgreSQL target explicitly: dev or test.');
}

function integerSetting(env: NodeJS.ProcessEnv, key: string, fallback: number, max: number) {
  const value = env[key];
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw new Error(`${key} must be an integer between 1 and ${max}.`);
  }
  return parsed;
}

export function readPostgresConfig(target: PostgresTarget, env = process.env): PostgresConfig {
  const spec = postgresTargets[parsePostgresTarget(target)];
  const raw = env[spec.variable];
  if (!raw) throw new Error(`${spec.variable} is required for the selected PostgreSQL target.`);

  const invalid = () => new Error(
    `${spec.variable} must use 127.0.0.1, an explicit port, ${spec.database} and ${spec.user} with a password and no URL options.`,
  );
  let url: URL;
  let password: string;
  try {
    url = new URL(raw);
    password = decodeURIComponent(url.password);
  } catch {
    throw invalid();
  }
  const port = Number(url.port);
  if (!/^(postgresql|postgres):$/.test(url.protocol) || url.hostname !== '127.0.0.1' ||
      !Number.isInteger(port) || port < 1 || port > 65535 || url.pathname !== `/${spec.database}` ||
      url.username !== spec.user || !password || url.search || url.hash) {
    throw invalid();
  }

  return {
    target,
    host: '127.0.0.1',
    port,
    database: spec.database,
    user: spec.user,
    password,
    max: integerSetting(env, 'POSTGRES_POOL_MAX', 8, 32),
    connectionTimeoutMillis: integerSetting(env, 'POSTGRES_CONNECT_TIMEOUT_MS', 3000, 60000),
    idleTimeoutMillis: integerSetting(env, 'POSTGRES_IDLE_TIMEOUT_MS', 10000, 120000),
    statementTimeoutMillis: integerSetting(env, 'POSTGRES_STATEMENT_TIMEOUT_MS', 10000, 120000),
    lockTimeoutMillis: integerSetting(env, 'POSTGRES_LOCK_TIMEOUT_MS', 5000, 120000),
  };
}
