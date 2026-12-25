import { describe, expect, it } from 'vitest';
import {
  constantTimeEqual,
  extractBearerToken,
  isAuthorizedWorker,
} from '../../supabase/functions/_shared/worker-auth.ts';

describe('constantTimeEqual', () => {
  it('compares equal and differing strings correctly', () => {
    expect(constantTimeEqual('secret', 'secret')).toBe(true);
    expect(constantTimeEqual('secret', 'secreT')).toBe(false);
    expect(constantTimeEqual('secret', 'secret-longer')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
    expect(constantTimeEqual('', 'x')).toBe(false);
  });
});

describe('extractBearerToken', () => {
  it('extracts case-insensitive bearer tokens and rejects malformed headers', () => {
    expect(extractBearerToken('Bearer abc.def')).toBe('abc.def');
    expect(extractBearerToken('bearer  token  ')).toBe('token');
    expect(extractBearerToken('Basic abc')).toBeNull();
    expect(extractBearerToken('')).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });
});

describe('isAuthorizedWorker', () => {
  const base = {
    expectedCronSecret: 'cron-secret-value',
    serviceRoleKey: 'service-role-key',
  };

  it('accepts the matching x-cron-secret header', () => {
    expect(
      isAuthorizedWorker({ ...base, cronSecretHeader: 'cron-secret-value', authorizationHeader: null }),
    ).toBe(true);
  });

  it('accepts the service-role bearer token', () => {
    expect(
      isAuthorizedWorker({ ...base, cronSecretHeader: null, authorizationHeader: 'Bearer service-role-key' }),
    ).toBe(true);
  });

  it('rejects missing, wrong or empty configured secrets', () => {
    expect(isAuthorizedWorker({ ...base, cronSecretHeader: null, authorizationHeader: null })).toBe(false);
    expect(isAuthorizedWorker({ ...base, cronSecretHeader: 'wrong', authorizationHeader: null })).toBe(false);
    expect(
      isAuthorizedWorker({ ...base, cronSecretHeader: null, authorizationHeader: 'Bearer not-the-key' }),
    ).toBe(false);
    // An unset CRON_SECRET must never match an empty header.
    expect(
      isAuthorizedWorker({
        cronSecretHeader: '',
        authorizationHeader: null,
        expectedCronSecret: '',
        serviceRoleKey: 'service-role-key',
      }),
    ).toBe(false);
    // A user JWT is not accepted as a worker credential.
    expect(
      isAuthorizedWorker({ ...base, cronSecretHeader: null, authorizationHeader: 'Bearer user-jwt' }),
    ).toBe(false);
  });
});
