import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (vars: Record<string, string>) => {
  vi.resetModules();
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  return (await import('../src/config/env.js')).env;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('app address', () => {
  it('uses the local app when nothing is set', async () => {
    const env = await load({ APP_URL: '', CORS_ORIGINS: '', VERCEL_ENV: '', VERCEL_URL: '', VERCEL_BRANCH_URL: '', VERCEL_PROJECT_PRODUCTION_URL: '' });
    expect(env.APP_URL).toBe('http://localhost:5173');
    expect(env.corsOrigins).toEqual(['http://localhost:5173']);
  });

  it('uses the branch address on a Vercel preview, so links survive new pushes', async () => {
    const env = await load({ APP_URL: '', CORS_ORIGINS: '', VERCEL_ENV: 'preview', VERCEL_URL: 'worknest-abc123.vercel.app', VERCEL_BRANCH_URL: 'worknest-git-branch.vercel.app', VERCEL_PROJECT_PRODUCTION_URL: 'worknest.vercel.app' });
    expect(env.APP_URL).toBe('https://worknest-git-branch.vercel.app');
    expect(env.corsOrigins).toEqual(expect.arrayContaining(['https://worknest-git-branch.vercel.app', 'https://worknest-abc123.vercel.app']));
  });

  it('uses the production domain in production', async () => {
    const env = await load({ APP_URL: '', CORS_ORIGINS: '', VERCEL_ENV: 'production', VERCEL_URL: 'worknest-abc123.vercel.app', VERCEL_BRANCH_URL: 'worknest-git-main.vercel.app', VERCEL_PROJECT_PRODUCTION_URL: 'worknest.vercel.app' });
    expect(env.APP_URL).toBe('https://worknest.vercel.app');
  });

  it('lets APP_URL override, for a custom domain', async () => {
    const env = await load({ APP_URL: 'https://hr.example.com/', CORS_ORIGINS: '', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'worknest.vercel.app' });
    expect(env.APP_URL).toBe('https://hr.example.com');
    expect(env.corsOrigins).toContain('https://hr.example.com');
  });
});

describe('Cloudinary settings', () => {
  it('starts even with a display name in place of the cloud name', async () => {
    expect((await load({ CLOUDINARY_CLOUD_NAME: 'LeaveHub' })).CLOUDINARY_CLOUD_NAME).toBe('LeaveHub');
  });

  it('only uses Cloudinary with a real cloud name', async () => {
    const { validCloudName } = await import('../src/services/file.js');
    expect(validCloudName('dq3x9abcd')).toBe(true);
    expect(validCloudName('LeaveHub')).toBe(false);
    expect(validCloudName('')).toBe(false);
  });
});

describe('production security settings', () => {
  const prod = { NODE_ENV: 'production', JWT_ACCESS_SECRET: 'Xq9#vL2$kP7@mN4!rT8%wZ1^bH6&cJ3*', APP_URL: 'https://hr.example.com' };
  const warningsFor = async (vars: Record<string, string>, onVercel = false) => {
    vi.resetModules();
    for (const [k, v] of Object.entries({ ...prod, ...vars })) vi.stubEnv(k, v);
    const mod = await import('../src/config/env.js');
    return mod.productionConfigWarnings(mod.env, onVercel);
  };

  it('refuses to start with insecure cookies in production', async () => {
    await expect(load({ ...prod, COOKIE_SECURE: 'false' })).rejects.toThrow(/COOKIE_SECURE/);
  });

  it('names every protection a missing setting switches off', async () => {
    const warnings = await warningsFor({ SMTP_HOST: '', FIELD_ENCRYPTION_KEY: '', CLAMAV_HOST: '', ORIGIN_SECRET: '', CRON_SECRET: '' });
    expect(warnings.join('\n')).toMatch(/SMTP_HOST/);
    expect(warnings.join('\n')).toMatch(/FIELD_ENCRYPTION_KEY/);
    expect(warnings.join('\n')).toMatch(/CLAMAV_HOST/);
    expect(warnings.join('\n')).toMatch(/ORIGIN_SECRET/);
    const vercel = await warningsFor({ TRUST_PROXY: '0', CRON_SECRET: '' }, true);
    expect(vercel.join('\n')).toMatch(/TRUST_PROXY/);
    expect(vercel.join('\n')).toMatch(/CRON_SECRET/);
    expect(vercel.join('\n')).not.toMatch(/ORIGIN_SECRET/);
  });

  it('is quiet when production is fully configured, and outside production', async () => {
    expect(await warningsFor({ SMTP_HOST: 'smtp.example.com', FIELD_ENCRYPTION_KEY: 'a'.repeat(64), CLAMAV_HOST: 'clamd', ORIGIN_SECRET: 's'.repeat(40), CRON_SECRET: 'c'.repeat(40), TRUST_PROXY: '1' })).toEqual([]);
    expect(await warningsFor({ NODE_ENV: 'development', SMTP_HOST: '' })).toEqual([]);
  });
});
