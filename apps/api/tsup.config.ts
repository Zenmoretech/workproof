import { defineConfig } from 'tsup';

export default defineConfig({
  // server.js answers requests; worker.js runs the timed background work on its own.
  entry: ['src/server.ts', 'src/worker.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Workspace packages ship TypeScript source, so bundle them into the output.
  noExternal: [/^@workproof\//],
  // Prisma loads its query engine at runtime, so it must stay a real dependency.
  external: ['@prisma/client', '.prisma/client'],
});
