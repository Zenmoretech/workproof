import os from 'node:os';
import path from 'node:path';

// Test environment defaults. Integration tests that need a real database
// (e.g. tenant isolation) read DATABASE_URL from the environment / CI service.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://workproof:workproof@localhost:5432/workproof_test';
process.env.SESSION_SECRET ??= 'test-secret-test-secret-test-secret-123';
// Emails are kept in memory so tests can follow verification and reset links.
process.env.EMAIL_TRANSPORT ??= 'memory';
process.env.PUSH_TRANSPORT ??= 'memory';
// The fake push service the push tests subscribe to.
process.env.PUSH_EXTRA_HOSTS ??= 'push.example.com';
process.env.APP_URL ??= 'http://localhost:3000';
process.env.RATE_LIMIT_SCALE ??= '1000';
// Evidence files go to a throwaway folder (local storage driver).
process.env.STORAGE_DIR ??= path.join(os.tmpdir(), 'workproof-test-storage');
// AI calls use the deterministic test model.
process.env.AI_PROVIDER ??= 'mock';
