# Changelog

## [2.0.0](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.2.5...mcp-linkedin-ads-v2.0.0) (2026-12-22)


### ⚠ BREAKING CHANGES

* requires Node 20 or later.

### Features

* move to MCP TypeScript SDK v2 (@modelcontextprotocol/server 2.6) and zod 4 ([#51](https://github.com/mharnett/mcp-linkedin-ads/issues/51)) ([79a81b7](https://github.com/mharnett/mcp-linkedin-ads/commit/79a81b7fdca9a35a695ad95a62b3a12f3527d319))

## [1.2.5](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.2.4...mcp-linkedin-ads-v1.2.5) (2026-12-17)


### Bug Fixes

* read the shared LinkedIn Keychain items and refresh before the access token expires ([#49](https://github.com/mharnett/mcp-linkedin-ads/issues/49)) ([a6154a2](https://github.com/mharnett/mcp-linkedin-ads/commit/a6154a2775fdf1c9b7701289696b1efd571f8f68))

## [1.2.4](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.2.3...mcp-linkedin-ads-v1.2.4) (2026-11-26)


### Bug Fixes

* keep the rotated refresh token out of arguments and logs ([#45](https://github.com/mharnett/mcp-linkedin-ads/issues/45)) ([7df8752](https://github.com/mharnett/mcp-linkedin-ads/commit/7df8752457f59e4d7b9b8b9c3b81e44f741bb2c3))
* token helper listens on loopback only and prints no token ([#44](https://github.com/mharnett/mcp-linkedin-ads/issues/44)) ([d6cbf79](https://github.com/mharnett/mcp-linkedin-ads/commit/d6cbf7932ca4287da4d6efbc47ee7463d97b2be0))

## [1.2.3](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.2.2...mcp-linkedin-ads-v1.2.3) (2026-11-25)


### Bug Fixes

* **server.json:** list the LINKEDIN_ADS_* env vars the server reads ([#36](https://github.com/mharnett/mcp-linkedin-ads/issues/36)) ([da92002](https://github.com/mharnett/mcp-linkedin-ads/commit/da92002dd5756b9dd158f93e8a6be0bf2e083e61))

## [1.2.2](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.2.1...mcp-linkedin-ads-v1.2.2) (2026-11-22)


### Bug Fixes

* send one LinkedIn-Version from src/config.ts on every request path ([#26](https://github.com/mharnett/mcp-linkedin-ads/issues/26)) ([2b4aba5](https://github.com/mharnett/mcp-linkedin-ads/commit/2b4aba59863a1a227c4988b3581405989f6d1cdc))
* send pino logs to stderr under piped stdio ([#29](https://github.com/mharnett/mcp-linkedin-ads/issues/29)) ([80da618](https://github.com/mharnett/mcp-linkedin-ads/commit/80da6184086722dc21e4dc30d69fcc4ebb3a4d9a))

## [1.2.1](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.2.0...mcp-linkedin-ads-v1.2.1) (2026-11-14)


### Bug Fixes

* default LinkedIn-Version 202607 with one source of truth ([#24](https://github.com/mharnett/mcp-linkedin-ads/issues/24)) ([aade286](https://github.com/mharnett/mcp-linkedin-ads/commit/aade286b172e9e6d4165e45d60071410343b1120))
* start from env vars alone when config.json is absent ([#22](https://github.com/mharnett/mcp-linkedin-ads/issues/22)) ([96ead87](https://github.com/mharnett/mcp-linkedin-ads/commit/96ead873317e47535dfe777ffd239d34e8e8bc8d))
* start from env vars alone when config.json is absent (npx path) ([96ead87](https://github.com/mharnett/mcp-linkedin-ads/commit/96ead873317e47535dfe777ffd239d34e8e8bc8d))

## [1.2.0](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.1.5...mcp-linkedin-ads-v1.2.0) (2026-11-12)


### Features

* predictive audience (lookalike) list/get/create/update tools ([#18](https://github.com/mharnett/mcp-linkedin-ads/issues/18)) ([03f0955](https://github.com/mharnett/mcp-linkedin-ads/commit/03f095593cebe145dabb3e58a2092ea53e76b8f4))

## [1.1.5](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.1.4...mcp-linkedin-ads-v1.1.5) (2026-10-31)


### Miscellaneous Chores

* release 1.1.5 ([#16](https://github.com/mharnett/mcp-linkedin-ads/issues/16)) ([2b59128](https://github.com/mharnett/mcp-linkedin-ads/commit/2b59128d12c3c9d04a846b5e26e4dbcf1866c50e))

## [1.1.4](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.1.3...mcp-linkedin-ads-v1.1.4) (2026-10-30)


### Bug Fixes

* ship Keychain access-token fallback and run-mcp.sh keychain_get.sh migration ([#12](https://github.com/mharnett/mcp-linkedin-ads/issues/12)) ([bcd55d2](https://github.com/mharnett/mcp-linkedin-ads/commit/bcd55d21266304bf894e1de60075c519b64cd889))

## [1.1.3](https://github.com/mharnett/mcp-linkedin-ads/compare/mcp-linkedin-ads-v1.1.2...mcp-linkedin-ads-v1.1.3) (2026-07-09)


### Bug Fixes

* error server prefix, isError consistency, validateCredentials, CHANGELOG ([a0088ad](https://github.com/mharnett/mcp-linkedin-ads/commit/a0088ad737c4d374893e4ffe7fb18d476ea211f4))
* error size limits, safeResponse mutation, budget docs, CHANGELOG, security warnings ([9e7a890](https://github.com/mharnett/mcp-linkedin-ads/commit/9e7a8900bcc76c95768c98e6f415d12b66732b4a))
* ID validation, path resolution, health tools, descriptions ([0c7acb5](https://github.com/mharnett/mcp-linkedin-ads/commit/0c7acb537959c57f1dc89bf152c534f18895ed8b))
* Node 18.18 minimum, env var trimming, unhandledRejection, TTY guard ([5b23548](https://github.com/mharnett/mcp-linkedin-ads/commit/5b23548fffc49c853c9d5dd5dcfafbbe61508447))
* re-export WRITE_TOOLS and drop orphaned updateNotifier test ([#4](https://github.com/mharnett/mcp-linkedin-ads/issues/4)) ([b26fe13](https://github.com/mharnett/mcp-linkedin-ads/commit/b26fe13db5aa36507905a270df2fc50b11a5c983))
* README accuracy, env var docs, dependency cleanup ([4d6bdca](https://github.com/mharnett/mcp-linkedin-ads/commit/4d6bdca4a1025506c015b92ee16dfc4c5da4acf8))
* startup checks, credential redaction, schema hardening, format validation ([3375b28](https://github.com/mharnett/mcp-linkedin-ads/commit/3375b285bae9205c24dfe0a025d1c1d968a1c64a))
* stderr logging, Linux/Docker compat, SIGPIPE, version fallback ([38c1419](https://github.com/mharnett/mcp-linkedin-ads/commit/38c1419f2f60cd0ad43ca6f36b3d74410e3d0463))
* use fileURLToPath for cross-platform __dirname ([529b32b](https://github.com/mharnett/mcp-linkedin-ads/commit/529b32b4895370a2b42d2121dc1b2051b3048e53))
* version field, safeResponse loop, auth retry, SIGTERM handling ([01a79dc](https://github.com/mharnett/mcp-linkedin-ads/commit/01a79dcbd28f9d6db5b4179a695f312c93d4d000))

## [1.1.1] - 2026-04-18

### Added
- **Startup npm outdated check.** At server boot, fires a fire-and-forget
  HTTP request to `registry.npmjs.org/mcp-linkedin-ads/latest` (2s timeout)
  and logs a stderr notice when a newer version is available. stdout stays
  reserved for MCP JSON-RPC. Silent on network error, timeout, or when
  installed version matches registry. Opt out with
  `MCP_DISABLE_UPDATE_CHECK=1`. Tests cover up-to-date, outdated, offline,
  dev-build, and both opt-out modes.

## [1.1.0] - 2026-04-18

### Security
- **Read-only by default.** Mutating tools are now hidden from `ListTools` and refused at call time unless `LINKEDIN_ADS_MCP_WRITE=true` is set in the MCP server environment. Read-only tools are unaffected.
- Added `src/writeGate.ts` module with `filterTools`, `assertWriteAllowed`, and a `WRITE_TOOLS` set. Wired into the `ListToolsRequestSchema` and `CallToolRequestSchema` handlers.
- Added drift-alarm test: every tool registered in `src/tools.ts` must be classified as either WRITE or in the local `READ_TOOLS` fixture, so adding a new tool without classifying it fails CI.
- Startup log line now reports write-mode status.

Mirrors the Google Ads MCP gate; Bing / Reddit / Meta receiving the same treatment. The current LinkedIn Ads tool surface is read-only, so this change is a no-op at runtime but locks in the default for any future write tools.

## [1.0.12] - 2026-04-04

### Security
- Error responses now pass through `safeResponse` to prevent oversized error payloads
- `safeResponse` deep-clones before truncation to avoid mutating original data

## [1.0.8] - 2026-04-09

### Added
- Published to npm
- CLI flags (--help, --version)
- SIGTERM/SIGINT graceful shutdown
- Env var trimming and validation

### Security
- Shell injection fix in token rotation
- All logging to stderr (stdout reserved for MCP protocol)
- Auth errors not retried (fail fast on 401/403)
