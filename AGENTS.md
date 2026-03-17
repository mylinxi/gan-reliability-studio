# AGENTS.md

This file provides guidance to agents when working with code in this repository.

- There is no build pipeline here: the app is a root-level static page served by a plain Node server in [`server/app.js`](server/app.js:16).
- The only validation script is [`scripts.check`](package.json:10); it hardcodes every checked JS file, so new root or [`server/`](server/app.js:1) files must be added manually or they will be skipped.
- No test framework or single-test command is configured in [`package.json`](package.json:7).
- Env loading is custom in [`getConfig()`](server/config.js:18): it reads `.env` then `.env.local`, but [`loadEnvFile()`](server/config.js:70) never overwrites existing shell environment variables.
- Static files are allowlisted by [`PUBLIC_FILES`](server/config.js:9); adding a browser asset without updating that set causes 404s even when the file exists.
- Frontend runtime detection in [`discoverRuntime()`](app.js:1450) only tries the current origin and `http://127.0.0.1:3000`; opening [`index.html`](index.html) directly makes AI features look broken because no backend is discovered.
- The relay client is Anthropic-shaped today: [`listModels()`](server/ai-client.js:13) calls `/v1/models`, [`createMessage()`](server/ai-client.js:27) calls `/v1/messages`, and [`request()`](server/ai-client.js:42) always sends `x-api-key` plus `anthropic-version`.
- Because [`request()`](server/ai-client.js:47) appends versioned paths itself, app-level [`AI_BASE_URL`](.env.example:6) should point at the host root such as `http://host:8080`, not a `/v1` suffix.
- The real upstream failure body is usually inside `payload.error.details.upstreamBody`, surfaced by [`sendError()`](server/http.js:91) and interpreted in [`readApiError()`](app.js:1429).
- Reliability task options come from [`RELIABILITY_TASKS`](server/prompts.js:13) through [`/api/runtime`](server/app.js:57); frontend task UI should stay aligned with backend task keys.
