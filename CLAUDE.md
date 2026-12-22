# CLAUDE.md

@AGENTS.md

AGENTS.md (imported above) is the workflow shared with other agents: handoff, verification, and the index of reference docs. This file adds what the code and those docs do not show.

## Project

A "healing" desktop aquarium toy: Three.js 0.187.0, plain ES modules, Vite — no UI framework, no TypeScript. Code comments and docs are in Chinese; keep that convention. `DESIGN.md` holds the design red lines (no quests, no hard economy, no IAP).

Current constraints after the r187 upgrade (`docs/架构迁移与Agent交接.md`): keep Three.js 0.187.0, Vite, native DOM, offline support, species ids/order, scene ids and storage keys, because existing saves and the offline cache depend on them. Don't mix behavior tuning, directory moves and visual upgrades in one change — a regression can then no longer be attributed.

`src/main.js` is the composition root. Modules receive dependencies as explicit parameters rather than importing shared mutable state.

`desktop/` is a separate WebGPU + TSL sub-project. It imports pure logic from `src/` but never the other way round. Iterate with the `smoke` commands listed in AGENTS.md; reserve `python -X utf8 desktop/tools/check.py quick|full|perf|flicker` for targeted integration checks and sign-off. Keep thresholds and the evidence checks in `desktop/tools/waivers.json` intact.

Architecture log: a structural change gets an entry appended to the volume matching its main subject in `docs/architecture/NN-*.md`, plus one summary line at the top of "最近 10 条关键变更" in `ARCHITECTURE.md`. That digest stays at 10 lines, newest first; each addition drops the oldest, which then lives only in its volume.

## Commands

```bash
npm run serve     # node _serve.cjs → http://127.0.0.1:8791/, raw source, no-cache (three comes from the CDN importmap)
npm run dev       # desktop tank (WebGPU) → http://127.0.0.1:5195/ ; needs the gitignored desktop assets
npm run dev:web   # WebGL app, Vite dev server
npm run lint      # ESLint, correctness rules only
npm run typecheck # tsc -p jsconfig.json — only files with `// @ts-check`
npm test          # Vitest, tests/**/*.test.js, Node environment
npx vitest run tests/care.test.js -t "离线"   # one file / one test by name
npm run check     # lint + typecheck + test + build; the first three run again on commit
```

The pre-commit hook (`.githooks/pre-commit`) runs lint → typecheck → test. Pushing `main` to `origin` deploys `dist/` to public GitHub Pages, so push only when the user asks.

## Enforced by `.claude/settings.json`

These are deny or ask rules rather than instructions, because one mistake cannot be undone:

- `git clean`, `git reset --hard`, `git checkout --`, `git restore`, `git stash drop` are denied. Gitignored source assets and local evidence (`_koi_build/`, `desktop/.assets-src/`, `desktop/public/assets/`, `.tmp/`) and any uncommitted work cannot be recovered from git.
- Editing or re-recording `tests/fixtures/school-trajectory.json` is denied. It was recorded before the School split and is the behavior baseline; a deliberate behavior change re-records it in its own commit, run by the owner.
- Editing `desktop/tools/waivers.json` asks first, because a waiver needs the owner's sign-off.

## Long-running commands

Run anything over about two minutes with `run_in_background` and wait for its completion notice while doing independent work. Do not hold the turn with `sleep` or `tail -f`; foreground waiting used to take several hours of a week's work here.

## Verifying in a browser

Visual and behavioral checks run the app and use the `window.__aqDebug` hooks. `requestAnimationFrame` does not fire in a hidden or background page, so the sim only advances while the page is visible. For headless checks, replace `window.requestAnimationFrame` with a `setTimeout` shim and call `__aqDebug.restartLoop()`; this also trips the 6 s auto low-quality fallback. For reproducible runs use `__aqDebug.seed(n)` + `__aqDebug.fixedStep(1/60)`.

## Code conventions the tools don't check

- No formatter on purpose: the code uses a dense, shader-like style, so files are not mass-reformatted.
- JSDoc params: `f(/** @type {X} */ x)` is the correct form. `[x=default]` on a plain default param means destructuring, and an already-parenthesized param list is not wrapped again.
- `@types/three` must match the three version; without it, type checking pulls three's own JS sources and explodes.
- Unit tests cover pure logic. Browser globals are stubbed with `vi.stubGlobal` in `beforeEach`, because vitest restores them between tests. Modules that need a real canvas or WebGL stay out of unit tests or go through `tests/fixtures/shader-env.js`.
- If the Three.js version changes, update both `package.json` and the importmap in `index.html`.

## Invariants that bite

- `scene-runtime` mutates the shared `obstacles` and `schools` arrays **in place**; other modules hold those references.
- `School` never imports game state; tank-wide behavior is another field on the per-frame `ctx`. A new per-fish feature lives in `FishSim` and must work with every view (photo, VAT, legacy skinned, procedural).
- Shadows: `renderer.shadowMap.autoUpdate=false`; `quality-effects` `shadowTick(rawDt)`, called from `chain.render`, sets `needsUpdate` at the tier's `shadowHz` and resizes the shadow map.
- Never sample a render target you are writing (feedback loop = black screen; `post-chain.test.js` audits it). Glass and the water surface keep `depthWrite:false`. Any NaN/Inf pixel gets smeared by bloom into black rectangles — guard `Math.pow` on values that can dip below 0.
- `Material.clone()` does not copy `onBeforeCompile`; `injectSurfaceDetail` goes after `injectCaustics`; don't `#include <tonemapping_pars_fragment>` in the grading shader.
- GLB fish blend `swim` / `fast` / `bite` by setting weights every frame — no `crossFadeTo` / `fadeIn`.
- localStorage has no cross-key transactions: the scene document is the commit point for milestone fish; a read-only window (`write-lock.js`) and an in-progress backup import (`suspendWrites`) must not write anything.
- Adding a species or an item type touches several registries that unit tests only partly cover; follow the lists in `docs/reference/fish-pipeline.md` and `docs/reference/scenes-editor.md`.
