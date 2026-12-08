// Runs the real resident app for the E2E suites that use tests/e2e/resident_app.resource, on the in-memory store,
// so it never touches the shared database. Test-only extras under /__e2e/:
//   GET /__e2e/last-reset-link   the link the last password reset email would have carried
//   GET /__e2e/files/<path>      photos "uploaded" to the fake storage
// Run: node tests/helpers/e2e-server.js   (E2E_PORT, default 4180)
import http from 'node:http';
import { createApp } from '../../src/server/app.js';
import { memoryStore } from './memoryStore.js';

const PORT = Number(process.env.E2E_PORT ?? 4180);
const ORIGIN = `http://localhost:${PORT}`;
export const MOCK_AIDE_KEY = 'e2e-mock-aide-key';

let lastResetLink = '';
const files = new Map();
const app = createApp({
  store: memoryStore(),
  secret: () => 'e2e-test-secret-e2e-test-secret-1234',
  authLimit: 1000,
  appUrl: ORIGIN,
  mailer: { sendPasswordReset: async (m) => void (lastResetLink = m.link) },
  storage: {
    origin: ORIGIN,
    upload: async (path, bytes, type) => void files.set(path, { bytes, type }),
    link: async (path) => `${ORIGIN}/__e2e/files/${path}`,
  },
  mockAide: true,
  mockAideKey: MOCK_AIDE_KEY,
});

http
  .createServer((req, res) => {
    if (req.url === '/__e2e/last-reset-link') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(lastResetLink);
    }
    if (req.url.startsWith('/__e2e/files/')) {
      const file = files.get(decodeURIComponent(req.url.slice('/__e2e/files/'.length)));
      if (!file) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': file.type });
      return res.end(file.bytes);
    }
    app(req, res);
  })
  .listen(PORT, () => console.log(`e2e server on ${ORIGIN}`));
