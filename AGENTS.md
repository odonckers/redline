# Notes for coding agents

Follow [odonckers/conventions](https://github.com/odonckers/conventions) and read
CONTRIBUTING.md and docs/design.md first. Redline's own rules:

- Node.js 24+. Run `npm run typecheck` and `npm test` before you finish.
  Run `npm run build:native` when you change imports or use new syntax:
  scriptc compiles a subset of TypeScript and fails on things Node runs.
- Source is TypeScript that Node runs directly: only erasable syntax (no
  enums, no parameter properties), and relative imports end in `.ts`.
- Requests go through a provider and `src/core/transport.ts`. Never call
  `fetch` from the TUI.
- Keys are defined once, in `BINDINGS` in `src/tui/keymap.ts`. The help
  screen reads that table, and the docs list the same keys.
- User-facing behaviour is described in docs/design.md and site/content/.
  Change them with the code.
