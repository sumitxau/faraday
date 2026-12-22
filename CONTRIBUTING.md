# Contributing to Faraday

Thank you for helping keep Faraday minimal, fast, and strictly private.

## License & Contributions (AGPLv3)

Faraday contributions are accepted under **AGPLv3** (GNU Affero General Public License v3.0). By opening a pull request or submitting code, documentation, or design assets to this repository, you agree that your contributions may be distributed under the same license.

## Privacy & Architecture Guardrails

Before proposing a change, make sure it preserves all of Faraday's core invariants:

1. **Loopback-Only Networking** — Never add external endpoints, CDNs, remote fonts, remote scripts, telemetry, or analytics. All Ollama traffic must flow through `src/lib/ollama.ts` with strict `127.0.0.1` / `localhost` validation.
2. **Minimal Manifest Permissions** — Do not expand `manifest.permissions` or `manifest.host_permissions` in `wxt.config.ts` without strong justification and explicit maintainer approval.
3. **No Auto-Scraping** — Tab text extraction must remain strictly user-initiated via `activeTab` + `scripting.executeScript` on click.
4. **Minimal Visual Design** — Keep typography clean, stick to the three CSS-variable themes (`Paper Light`, `Carbon Dark`, `Mono Terminal`), and avoid decorative emojis or neon gradients.

## Local Setup

```bash
git clone https://github.com/sumitxau/faraday.git
cd faraday
npm install
npx wxt prepare
npm run dev
```

Load `.output/chrome-mv3-dev` (or `.output/chrome-mv3` after `npm run build`) via `chrome://extensions` or `brave://extensions` with **Developer mode** enabled.

## Submitting a Pull Request

1. Fork the repository and create a focused branch from `main`:
   ```bash
   git checkout -b feat/short-description
   ```
2. Keep changes scoped and well-typed (strict TypeScript, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`).
3. Verify your changes pass typecheck, production build, and archive build:
   ```bash
   npx tsc --noEmit && npm run build && npm run zip
   ```
4. Audit `.output/chrome-mv3/manifest.json` to confirm no unintended permissions or content scripts were introduced.
5. Use conventional commit messages (e.g., `feat(chat): ...`, `fix(ollama): ...`, `docs: ...`).
6. Open a PR describing the problem, your change, and how you tested it in Chrome or Brave.

## Reporting Issues

Open an issue on GitHub with:
- Browser name and version (Chrome / Brave)
- Ollama version and model name (if relevant)
- Steps to reproduce and any console errors
