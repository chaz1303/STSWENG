// The resident PWA's pure helpers (src/web/js/model.js): what the ticket says and when it nudges.
import { describe, it, expect } from 'vitest';
import {
  isLive,
  stage,
  updates,
  mobile,
  slots,
  strongPassword,
  canCancel,
} from '../../src/web/js/model.js';

const NOW = Date.parse('2026-12-07T10:00:00');

describe('web model', () => {
  it('keeps a completed job live for a day so it can be rated', () => {
    const done = {
      id: 1,
      status: 'Completed',
      aide_id: 7,
      updated_at: new Date(NOW - 3600e3).toISOString(),
    };
    expect(isLive(done, NOW)).toBe(true);
    expect(isLive({ ...done, reviewed_at: 'x' }, NOW)).toBe(false);
    expect(isLive(done, NOW, new Set([1]))).toBe(false);
    expect(isLive({ ...done, updated_at: new Date(NOW - 25 * 3600e3).toISOString() }, NOW)).toBe(
      false,
    );
    expect(isLive({ status: 'Requested' }, NOW)).toBe(true);
    expect(isLive({ status: 'Cancelled' }, NOW)).toBe(false);
  });

  it('reads the stage from status and aide status', () => {
    expect(stage({ status: 'Requested' })).toMatchObject({ label: 'Finding a Manong', step: 0 });
    expect(stage({ status: 'Accepted', aide_status: 'on_the_way' })).toMatchObject({
      label: 'On the way',
      step: 2,
    });
    expect(stage({ status: 'Completed', payment_status: 'paid' })).toMatchObject({
      label: 'Paid',
      step: 4,
    });
    expect(stage({ status: 'Declined' }).step).toBe(-1);
  });

  it('turns poll diffs into updates', () => {
    const a = { id: 1, status: 'Accepted', aide_id: 7 };
    expect(updates(a, { ...a, aide_status: 'on_the_way', eta_minutes: 12 }, 'Juan')).toEqual([
      'Juan is on the way, about 12 min',
    ]);
    expect(updates(a, { ...a, aide_id: null, status: 'Requested' })[0]).toMatch(/can't make it/);
    expect(updates(a, { ...a, id: 2 })).toEqual([]);
  });

  it('only lets an unstarted booking be cancelled', () => {
    expect(canCancel({ status: 'Accepted' })).toBe(true);
    expect(canCancel({ status: 'Accepted', aide_status: 'arrived' })).toBe(false);
    expect(canCancel({ status: 'In Progress' })).toBe(false);
  });

  it('normalises PH mobile numbers', () => {
    expect(mobile('0917 123 4567')).toBe('+639171234567');
    expect(mobile('+63 917-123-4567')).toBe('+639171234567');
    expect(mobile('12345')).toBeNull();
  });

  it('offers half-hour slots from 7 AM to 8 PM at least 30 minutes ahead', () => {
    const day = new Date(NOW);
    day.setHours(0, 0, 0, 0);
    const s = slots(day, new Date(NOW));
    expect(s[0].getHours() * 60 + s[0].getMinutes()).toBe(10 * 60 + 30);
    expect(s.at(-1).getHours()).toBe(20);
    expect(slots(new Date(day.getTime() + 86400e3), new Date(NOW))).toHaveLength(27);
  });

  it('checks password strength like the server', () => {
    expect(strongPassword('Abcdef1!')).toBe(true);
    expect(strongPassword('abcdef1!')).toBe(false);
    expect(strongPassword('Abc1!')).toBe(false);
  });
});
