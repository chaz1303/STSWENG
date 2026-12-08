// MCO4 automation test plan (Group 008): TC-05 and TC-06, the server API.
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../../src/server/app.js';

describe('MCO4 plan: server API', () => {
  it('TC-05: the health probe returns status ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('TC-06: an unrecognized API route returns 404', async () => {
    const res = await request(app).get('/api/nonexistent');
    expect(res.status).toBe(404);
  });
});
