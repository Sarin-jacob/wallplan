# Wallplan: notes for agents

- Go server (`main.go`, `store.go`): standard library only. Stores one JSON document per project plus images; it does not know the project's shape beyond `id`, `rev`, `createdAt`, `updatedAt`. Keep it that way: the browser owns the model.
- Web app in `web/`: Vite + plain JS + Tailwind v4. No framework. `h('div grid gap-2', attrs, ...children)` builds elements: tag then classes separated by **spaces** (Tailwind only sees space-separated class names; dot-joined specs silently lose their styles). Use `fill(el, ...)` instead of `replaceChildren` (it skips null).
- Pure logic with tests: `web/src/lib/layouts.js` (generators, `placeOnWall`), `hanging.js` (nail maths), `homography.js`. Run `npm test` in `web/` and `go test ./...` at the root.
- All lengths are cm. Wall coordinates: x from the left of the wall image, y down from its top; heights for people are `floorOffsetCm + heightCm - y`.
- Tunable values go in `web/src/config.js` (client) or environment variables (server), with comments, not in code.
- Things drawn on the wall (plain wall, mats, guide lines) use fixed `CONFIG.paint` colours, not theme tokens: a wall does not change in dark mode.
- Theme: `web/src/theme.css` is the Tailwind export of the Atelier theme `salon` (with the font import moved to `index.html`). Regenerate from Atelier rather than editing tokens by hand.
- `compose.yml` here is a plain generic example (no proxy labels). Real deployments keep their own compose outside this repo.
- Never commit `data/`, real photos or `.env`.
