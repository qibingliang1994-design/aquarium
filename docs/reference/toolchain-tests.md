# 参考：工具链、CI 与测试分组

> 2026-12-18 从 CLAUDE.md 下沉（指令瘦身）。正文保留原英文措辞，只改了已过时的远程说明；CLAUDE.md 只留不可违背的规则与链接。测试分组或工具链变动时同步更新本页。

## CI, hooks, toolchain

- Remotes: `origin` (GitHub, public) and `gitee`. `.github/workflows/pages.yml` (push to `main` on `origin` or manual dispatch) runs a `check` job (`npm ci` → lint → typecheck → `npm test`), then `build` (`npm ci` && `npm run build`) and `deploy` of `dist/` to GitHub Pages. Day-to-day verification is local: `npm run check` plus the browser.
- A git pre-commit hook in `.githooks/pre-commit` runs lint → typecheck → test; `npm install` enables it via the `prepare` script (`core.hooksPath=.githooks`). Skip once with `git commit --no-verify`.
- Node: `.nvmrc` pins 24.12.0; `package.json` `engines` is `^22.12.0 || ^24.0.0 || >=26.0.0` (vitest's requirement); the workflow installs the `.nvmrc` version, and `tests/toolchain.test.js` checks that it satisfies both `engines` and vitest's own range.
- No formatter on purpose: the code uses a dense, shader-like style; don't mass-reformat files. ESLint enforces no unused vars, no empty `catch`, `prefer-const`, `eqeqeq` (smart).
- Type coverage: every tracked `src/**/*.js` carries `// @ts-check` + JSDoc (`jsconfig.json` keeps `checkJs: false`; the headers opt everything in). The header must be the **first line** — placed after an `import` it is silently ignored (that is how `school.js` went unchecked until migration phase 5; `tests/ts-check-header.test.js` now guards it). `@types/three` (matching the three version) and `@types/chai` are installed — without `@types/three`, checking pulls three's own JS sources and explodes. Tests and `scripts/` are not type-checked. When annotating: `f(/** @type {X} */ x)` is the correct param form; never write `[x=default]` for a plain default param (that is destructuring) and never double-wrap an already-parenthesized param list.
- `tests/import-cycles.test.js` forbids static import cycles inside `src/` and any `systems/` / `entities/` / `scenes/` → `ui/` import.

## Tests

Unit tests (`tests/*.test.js`, 53 files / 374 cases at migration phase 9) cover pure logic only: utils, care, driftwood geometry, item reach, `Feeder`, fish pose baking, static merging, opaque sort, caustic waves, AO tiers, scene documents / store / presets, undo history, fish identity / steering / body axis, photo-fish gait, habits, backup, quality, tank bounds, weather, sky keys, reflection tiers, shadow fit — plus the migration guards:

- data safety: `backup-import`, `readonly` (zero writes from a read-only window), `readonly-version` (a newer-version scene save keeps care read-only too), `scene-switch` (failed persist stays on the old scene), `sw-cache` (service worker only touches its own caches), `arrival` (milestone fish at most once, recoverable);
- desktop tools: `desktop-tools` also runs the Python unit tests in `desktop/tools/test_tools.py` (cache keys, quiet guard, waivers, exit codes; skipped when Python is missing);
- structure: `import-cycles`, `toolchain`, `catalog` (19 species ids/order frozen, 22 GLBs audited), `model-fallback`, `fish-runtime`, `edit-session`, `frame-clock`, `time-random`;
- behavior baseline: `fish-sim` and `school-trajectory` hash 900 steps of every fish against `tests/fixtures/school-trajectory.json`. The fixture was recorded before the School split — never re-record it to make a refactor pass; a deliberate behavior change re-records it in its own commit (`UPDATE_FIXTURE=1`; Claude Code is denied this by `.claude/settings.json`, so the owner runs it);
- rendering without WebGL: `post-chain` (real passes + a drawing-free renderer, read/write audit incl. a negative case) and `shader-anchors` (every `onBeforeCompile` anchor still matches three's chunks), using `tests/fixtures/shader-env.js` (canvas/document stubs, fake renderer).

Browser globals are stubbed per test with `vi.stubGlobal` (`localStorage`, `addEventListener`, `document`) — vitest restores them between tests, so stub in `beforeEach`. Three.js geometry/material construction works in Node; modules that need a real canvas or WebGL (`fish/textures.js`, caustic texture generation) stay out of unit tests or go through the shader-env stubs.

## Running unbundled

`npm run dev` at the repo root starts the desktop tank (`desktop/vite.config.mjs`, port 5195); the WebGL app is `npm run dev:web`. `npm run build`, `preview`, `serve` and the Pages deployment still target the WebGL app, because the 1.5 GB desktop assets are not in Git.

`npm run serve` serves `index.html` and `src/` unbundled; bare `three` imports resolve through the `<script type="importmap">` in `index.html`, which points at the jsDelivr CDN (needs network). Vite ignores that importmap path and bundles the local `three` dependency. If you change the Three.js version, update both `package.json` and the importmap.
