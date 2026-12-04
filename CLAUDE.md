# Working on EcoStock with Claude Code

EcoStock is the Econet E-Novate Hackathon 2026 entry of team Tonkar Innovators (SME category). Read README.md first for the product and the six MVP features.

## Commands

- `npm install` then `npm run dev` (API on :3001, web on :5173 with /api proxied)
- `npm test` (Vitest: unit tests in tests/*.test.ts, API tests use an in-memory PGlite database and a fake CAIMEx)
- `npm run typecheck`
- `npm run build && npm start` (production: one server on :3001 serving API and built app)
- `python scripts/e2e_smoke.py http://localhost:3001` (browser test of all six features; app must be running)
- `npm run db:generate` after changing server/db/schema.ts (commit the generated migration)

## Layout and rules

- `shared/` holds pure business rules (no I/O, no clock). Put new rules here and unit test them.
- `server/app.ts` is thin: validate with zod (`shared/schemas.ts`), call `repo.ts` or `shared/`, return JSON.
- Anything that changes stock goes through a transaction in `server/repo.ts`.
- All CAIMEx calls go through `server/caimex.ts`; prompts live in `server/prompts.ts` (bump PROMPT_VERSION when you change one). Every AI feature needs a deterministic fallback and must validate model output before using it.
- Money is integer cents. Dates are YYYY-MM-DD in Africa/Harare (`server/clock.ts`).
- Never commit keys. CAIMEX_API_KEY comes from the environment only.
- Financing is a SIMULATION. Keep the banner, the fictional lender name and the consent step. EcoStock never lends; a registered bank would underwrite (RBZ 2026 MPS paragraph 255(iii)).
- Writing style for README and UI text: plain UK English, no em or en dashes.

## Definition of done for any change

1. `npm run typecheck` and `npm test` pass, with new tests for new behaviour.
2. `npm run build`, start the app, and `python scripts/e2e_smoke.py` passes.
3. README updated if features, setup or credits changed.
