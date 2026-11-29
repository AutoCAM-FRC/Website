import { describe, expect, test } from 'vitest';
import { accountAuthClient, authClient } from '@/lib/auth/client';
describe('Guest-aware client preserves lazy account endpoints', () => {
 test('login, signup, verification and reset remain callable', () => {
  expect(typeof authClient.signIn.email).toBe('function');
  expect(typeof authClient.signUp.email).toBe('function');
  expect(typeof authClient.sendVerificationEmail).toBe('function');
  expect(typeof authClient.requestPasswordReset).toBe('function');
 });
 test('only session and logout use guest overrides', () => {
  expect(authClient.getSession).not.toBe(accountAuthClient.getSession);
  expect(authClient.signOut).not.toBe(accountAuthClient.signOut);
 });
});
