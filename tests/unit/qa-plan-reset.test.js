// MCO4 automation test plan (Group 008): TC-04, password reset email validation.
// The rest of the plan is in qa-plan-services.test.js. This case was left out until the reset feature
// existed; it checks validateForgot in src/services/auth.js, which POST /api/auth/forgot-password uses.
import { describe, expect, it } from 'vitest';
import { validateForgot } from '../../src/services/auth.js';

describe('MCO4 plan: password reset', () => {
  it('TC-04: password reset rejects an email without an @ sign', () => {
    const invalidEmail = 'juan.email.com';

    const result = validateForgot({ email: invalidEmail });

    expect(result.fields.email).toBe('Enter the email you signed up with.');
  });
});
