#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { readFileSync, existsSync, realpathSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
import {
  LinkedInAdsAuthError,
  LinkedInAdsRateLimitError,
  LinkedInAdsServiceError,
  classifyError,
  validateCredentials,
} from "./errors.js";
import { buildConfig, restliHeaders, type Config, type ClientConfig } from "./config.js";
import { buildAnalyticsUrl } from "./analytics.js";
import { tools } from "./tools.js";
import { filterTools, assertWriteAllowed, isWriteEnabled } from "./writeGate.js";
import { withResilience, safeResponse, logger } from "./resilience.js";
import { PredictiveAudienceClient } from "./predictiveAudiences.js";
import {
  persistSecretToKeychain,
  ACCESS_TOKEN_SERVICE,
  EXPIRES_AT_SERVICE,
  REFRESH_TOKEN_SERVICE,
} from "./keychain.js";
import v8 from "v8";

// CLI package info
const __cliPkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf-8"));

// Log build fingerprint at startup
try {
  const buildInfo = JSON.parse(readFileSync(join(__dirname, "build-info.json"), "utf-8"));
  console.error(`[build] SHA: ${buildInfo.sha} (${buildInfo.builtAt})`);
} catch {
  console.error(`[build] ${__cliPkg.name}@${__cliPkg.version} (dev mode)`);
}

// Version safety: warn if running a deprecated or dangerously old version
const __minimumSafeVersion = "1.0.5"; // minimum version with input sanitization
const __semverLt = (a: string, b: string) => { const pa = a.split(".").map(Number), pb = b.split(".").map(Number); for (let i = 0; i < 3; i++) { if ((pa[i] || 0) < (pb[i] || 0)) return true; if ((pa[i] || 0) > (pb[i] || 0)) return false; } return false; };
if (__semverLt(__cliPkg.version, __minimumSafeVersion)) {
  console.error(`[WARNING] Running deprecated version ${__cliPkg.version}. Minimum safe version is ${__minimumSafeVersion}. Please upgrade.`);
}

// CLI flags
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.error(`${__cliPkg.name} v${__cliPkg.version}\n`);
  console.error(`Usage: ${__cliPkg.name} [options]\n`);
  console.error("MCP server communicating via stdio. Configure in your .mcp.json.\n");
  console.error("Options:");
  console.error("  --help, -h       Show this help message");
  console.error("  --version, -v    Show version number");
  console.error(`\nDocumentation: https://github.com/mharnett/mcp-linkedin-ads`);
  process.exit(0);
}
if (process.argv.includes("--version") || process.argv.includes("-v")) {
  console.error(__cliPkg.version);
  process.exit(0);
}

// Startup: detect npx vs direct node
if (process.argv[1]?.includes('.npm/_npx')) {
  console.error("[startup] Running via npx -- first run may be slow due to package resolution");
}

// Startup: check heap size
const heapLimit = v8.getHeapStatistics().heap_size_limit;
if (heapLimit < 256 * 1024 * 1024) {
  console.error(`[startup] WARNING: Heap limit is ${Math.round(heapLimit / 1024 / 1024)}MB`);
}

// ============================================
// ENV VAR TRIMMING
// ============================================

const envTrimmed = (key: string): string => (process.env[key] || "").trim().replace(/^["']|["']$/g, "");

// ============================================
// CONFIGURATION
// ============================================

function loadConfig(): Config {
  return buildConfig({
    configPath: join(__dirname, "..", "config.json"),
    examplePath: join(__dirname, "..", "config.example.json"),
    env: process.env,
  });
}

function getClientFromWorkingDir(config: Config, cwd: string): ClientConfig | null {
  for (const [key, client] of Object.entries(config.clients)) {
    if (cwd.startsWith(client.folder) || cwd.toLowerCase().includes(key)) {
      return client;
    }
  }
  return null;
}

// Add derived `frequency` (impressions / approximateMemberReach) to each
// analytics element when both fields are present. approximateMemberReach is
// only populated by the LinkedIn API at certain pivots (CAMPAIGN, CREATIVE,
// CAMPAIGN_GROUP); at pivot=ACCOUNT it returns 0, in which case frequency is
// omitted rather than reported as Infinity.
function enrichAnalyticsResponse(raw: any): any {
  if (!raw || !Array.isArray(raw.elements)) return raw;
  for (const el of raw.elements) {
    const reach = Number(el?.approximateMemberReach ?? 0);
    const impr = Number(el?.impressions ?? 0);
    if (reach > 0 && impr > 0) {
      el.frequency = +(impr / reach).toFixed(4);
    }
  }
  return raw;
}

// ============================================
// LINKEDIN MARKETING API CLIENT
// ============================================

/** Refresh this long before the access token's stated expiry. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

/**
 * When the access token from the environment goes stale, in ms since epoch:
 * five minutes before LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT (Unix seconds), or
 * never when that is missing or unreadable. A token with no known expiry is
 * used until LinkedIn answers 401, which triggers one refresh.
 */
export function staleAtFromEnv(expiresAt: string | undefined): number {
  const raw = (expiresAt ?? "").trim();
  if (!/^\d+$/.test(raw)) return Number.POSITIVE_INFINITY;
  return Number(raw) * 1000 - REFRESH_MARGIN_MS;
}

function isUnauthorized(err: unknown): boolean {
  const e = err as any;
  return e?.status === 401 || e?.cause?.status === 401;
}

class LinkedInAdsManager {
  private config: Config;
  private accessToken: string | null = null;
  private tokenExpiry: number = 0;
  private refreshToken: string;

  readonly predictive: PredictiveAudienceClient;

  constructor(config: Config) {
    this.config = config;
    this.predictive = new PredictiveAudienceClient({
      baseUrl: config.api.base_url,
      getToken: () => this.getAccessToken(),
    });

    // Validate credentials at startup — fail fast
    const creds = validateCredentials();
    if (!creds.valid) {
      const msg = `Missing required credentials: ${creds.missing.join(", ")}. Check run-mcp.sh and Keychain entries.`;
      logger.error({ missing: creds.missing }, msg);
      throw new LinkedInAdsAuthError(msg);
    }
    logger.info("Credentials validated: token env vars present");

    this.refreshToken = envTrimmed("LINKEDIN_ADS_REFRESH_TOKEN");

    if (process.env.LINKEDIN_ADS_CLIENT_ID) {
      this.config.oauth.client_id = envTrimmed("LINKEDIN_ADS_CLIENT_ID");
    }
    if (process.env.LINKEDIN_ADS_CLIENT_SECRET) {
      this.config.oauth.client_secret = envTrimmed("LINKEDIN_ADS_CLIENT_SECRET");
    }

    // Direct access token (from Keychain, 60-day TTL). Its expiry comes from
    // the linkedin-token-expires-at item via run-mcp.sh; without it the token
    // is used until LinkedIn refuses it.
    if (process.env.LINKEDIN_ADS_ACCESS_TOKEN?.trim()) {
      this.accessToken = envTrimmed("LINKEDIN_ADS_ACCESS_TOKEN");
      this.tokenExpiry = staleAtFromEnv(process.env.LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT);
    }
  }

  /**
   * Run a request with the current access token. On a 401, when a refresh
   * token is available, refresh once and run it again: the stored token may
   * have expired with no known expiry, or been replaced by another refresh.
   */
  private async withToken<T>(call: (token: string) => Promise<T>): Promise<T> {
    const token = await this.getAccessToken();
    try {
      return await call(token);
    } catch (err) {
      if (!this.refreshToken || !isUnauthorized(err)) throw err;
      logger.warn("LinkedIn refused the access token (401); refreshing it once and retrying");
      if (this.accessToken === token) this.tokenExpiry = 0;
      return call(await this.getAccessToken());
    }
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiry) {
      return this.accessToken;
    }

    // If no refresh token, can't auto-renew
    if (!this.refreshToken) {
      if (this.accessToken) {
        // Token might be expired but try it anyway
        return this.accessToken;
      }
      throw new LinkedInAdsAuthError("No access token or refresh token available. Run oauth_flow.py to get a new token.");
    }

    const params = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: this.config.oauth.client_id,
      client_secret: this.config.oauth.client_secret,
      refresh_token: this.refreshToken,
    });

    const resp = await fetch(this.config.oauth.token_url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });

    if (!resp.ok) {
      const text = await resp.text();
      const error = new Error(`OAuth token refresh failed: ${resp.status} ${text}`);
      throw classifyError(error);
    }

    const data = await resp.json() as any;
    if (typeof data?.access_token !== "string" || !data.access_token) {
      throw classifyError(new Error(`OAuth token refresh failed: reply had no access_token (fields: ${Object.keys(data ?? {}).join(", ")})`));
    }
    const expiresIn = Number(data.expires_in) || 0;
    this.accessToken = data.access_token;
    this.tokenExpiry = Date.now() + expiresIn * 1000 - REFRESH_MARGIN_MS;
    const rotated = typeof data.refresh_token === "string" && data.refresh_token && data.refresh_token !== this.refreshToken
      ? data.refresh_token as string
      : null;
    if (rotated) this.refreshToken = rotated;
    this.persistRefreshed(data.access_token, expiresIn, rotated);

    return this.accessToken!;
  }

  /**
   * Save a refreshed token to the Keychain items the OAuth helpers and
   * run-mcp.sh share (see keychain.ts), so a restart and every other local
   * reader use it rather than the stale one. Single atomic upserts (-U),
   * secret on stdin, never logged.
   */
  private persistRefreshed(accessToken: string, expiresIn: number, rotatedRefresh: string | null): void {
    if (process.platform !== "darwin") {
      if (rotatedRefresh) {
        console.error("[token] Rotated refresh token received but Keychain not available (non-macOS). Token will be used for this session only.");
      }
      return;
    }
    if (persistSecretToKeychain(ACCESS_TOKEN_SERVICE, accessToken)) {
      // The expiry describes the stored access token, so it is written only
      // after that token is.
      if (expiresIn > 0 && !persistSecretToKeychain(EXPIRES_AT_SERVICE, String(Math.floor(Date.now() / 1000) + expiresIn))) {
        logger.warn("Failed to persist the refreshed access token's expiry to Keychain; the next start will refresh again.");
      }
      logger.info("Refreshed access token persisted to Keychain");
    } else {
      logger.warn("Failed to persist refreshed access token to Keychain. This session will use it; the stored entry is unchanged.");
    }
    if (rotatedRefresh) {
      if (persistSecretToKeychain(REFRESH_TOKEN_SERVICE, rotatedRefresh)) {
        logger.info("Rotated refresh token persisted to Keychain");
      } else {
        logger.warn("Failed to persist rotated refresh token to Keychain. This session will use it; the stored entry is unchanged.");
      }
    }
  }

  private async apiGet(path: string, params?: Record<string, string>): Promise<any> {
    let url = `${this.config.api.base_url}${path}`;
    if (params) {
      const qs = new URLSearchParams(params).toString();
      url += (url.includes("?") ? "&" : "?") + qs;
    }

    return this.withToken((token) => withResilience(async () => {
      const resp = await fetch(url, {
        method: "GET",
        headers: restliHeaders(token),
        signal: AbortSignal.timeout(30_000),
      });

      if (!resp.ok) {
        const text = await resp.text();
        const error = Object.assign(new Error(`LinkedIn API error: ${resp.status} ${text}`), { status: resp.status });
        throw classifyError(error);
      }

      return await resp.json();
    }, `apiGet:${path}`));
  }

  // Raw GET with pre-built URL (for complex Rest.li query params)
  private async apiGetRaw(fullUrl: string): Promise<any> {
    return this.withToken((token) => withResilience(async () => {
      const resp = await fetch(fullUrl, {
        method: "GET",
        headers: restliHeaders(token),
        signal: AbortSignal.timeout(30_000),
      });

      if (!resp.ok) {
        const text = await resp.text();
        const error = Object.assign(new Error(`LinkedIn API error: ${resp.status} ${text}`), { status: resp.status });
        throw classifyError(error);
      }

      return await resp.json();
    }, `apiGetRaw:${fullUrl.split("?")[0]}`));
  }

  // ============================================
  // ACCOUNT MANAGEMENT
  // ============================================

  async listAccounts(): Promise<any> {
    const url = `${this.config.api.base_url}/adAccounts?q=search&search=(status:(values:List(ACTIVE)))&count=100`;
    return await this.apiGetRaw(url);
  }

  // ============================================
  // CAMPAIGN MANAGEMENT
  // ============================================

  async listCampaignGroups(accountId: string): Promise<any> {
    const url = `${this.config.api.base_url}/adAccounts/${accountId}/adCampaignGroups?q=search&search=(status:(values:List(ACTIVE,PAUSED)))&count=100`;
    return await this.apiGetRaw(url);
  }

  async listCampaigns(accountId: string, options?: {
    status?: string[];
    campaignGroupId?: string;
  }): Promise<any> {
    const statuses = options?.status || ["ACTIVE", "PAUSED"];
    const statusList = `List(${statuses.join(",")})`;
    let searchParams = `(status:(values:${statusList}))`;

    let url = `${this.config.api.base_url}/adAccounts/${accountId}/adCampaigns?q=search&search=${searchParams}&count=100`;

    if (options?.campaignGroupId) {
      url += `&search.campaignGroup.values=List(urn%3Ali%3AsponsoredCampaignGroup%3A${options.campaignGroupId})`;
    }

    return await this.apiGetRaw(url);
  }

  // ============================================
  // ANALYTICS / REPORTING
  // ============================================

  async getAnalytics(options: {
    accountId: string;
    startDate: string;
    endDate: string;
    pivot: string;
    timeGranularity?: string;
    fields?: string[];
    campaignIds?: string[];
    campaignGroupIds?: string[];
  }): Promise<any> {
    // Request shape (literal dateRange, encoded URNs) lives in src/analytics.ts.
    const url = buildAnalyticsUrl(this.config.api.base_url, options);
    const raw = await this.apiGetRaw(url);
    return enrichAnalyticsResponse(raw);
  }

  async getCampaignPerformance(accountId: string, options: {
    startDate: string;
    endDate: string;
    timeGranularity?: string;
  }): Promise<any> {
    return await this.getAnalytics({
      accountId,
      startDate: options.startDate,
      endDate: options.endDate,
      pivot: "CAMPAIGN",
      timeGranularity: options.timeGranularity,
    });
  }

  async getAccountPerformance(accountId: string, options: {
    startDate: string;
    endDate: string;
    timeGranularity?: string;
  }): Promise<any> {
    return await this.getAnalytics({
      accountId,
      startDate: options.startDate,
      endDate: options.endDate,
      pivot: "ACCOUNT",
      timeGranularity: options.timeGranularity,
    });
  }

  getConfig(): Config {
    return this.config;
  }
}

// ============================================
// MCP SERVER
// ============================================

const config = loadConfig();
const adsManager = new LinkedInAdsManager(config);

// One Server with the tools/list and tools/call handlers. serveStdio() calls it
// once per connection (main()); tests call it through the exported `server`.
export function buildServer(): Server {
  const server = new Server(
    {
      name: __cliPkg.name,
      version: __cliPkg.version,
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );
  server.setRequestHandler("tools/list", async () => ({ tools: filterTools(tools) }));
  server.setRequestHandler("tools/call", callTool);
  return server;
}

// Handle tool calls
async function callTool(request: { params: { name: string; arguments?: Record<string, unknown> } }) {
  const { name, arguments: args } = request.params;

  try {
    assertWriteAllowed(name);
    const resolveAccountId = (accountId?: string): string => {
      if (accountId) return accountId;
      const clients = Object.values(config.clients);
      if (clients.length === 0) throw new Error("No clients configured");
      return clients[0].account_id;
    };

    switch (name) {
      case "linkedin_ads_get_client_context": {
        const cwd = args?.working_directory as string;
        const client = getClientFromWorkingDir(config, cwd);
        if (!client) {
          return {
            content: [{
              type: "text" as const,
              text: JSON.stringify({
                error: "No client found for working directory",
                working_directory: cwd,
                available_clients: Object.entries(config.clients).map(([k, v]) => ({
                  key: k,
                  name: v.name,
                  folder: v.folder,
                })),
              }, null, 2),
            }],
          };
        }
        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({
              client_name: client.name,
              account_id: client.account_id,
              folder: client.folder,
            }, null, 2),
          }],
        };
      }

      case "linkedin_ads_list_accounts": {
        const result = await adsManager.listAccounts();
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "list_accounts"), null, 2) }],
        };
      }

      case "linkedin_ads_list_campaign_groups": {
        const accountId = resolveAccountId(args?.account_id as string);
        const result = await adsManager.listCampaignGroups(accountId);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "list_campaign_groups"), null, 2) }],
        };
      }

      case "linkedin_ads_list_campaigns": {
        const accountId = resolveAccountId(args?.account_id as string);
        const result = await adsManager.listCampaigns(accountId, {
          status: args?.status as string[],
          campaignGroupId: args?.campaign_group_id as string,
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "list_campaigns"), null, 2) }],
        };
      }

      case "linkedin_ads_campaign_performance": {
        const accountId = resolveAccountId(args?.account_id as string);
        const result = await adsManager.getCampaignPerformance(accountId, {
          startDate: args?.start_date as string,
          endDate: args?.end_date as string,
          timeGranularity: args?.time_granularity as string,
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "campaign_performance"), null, 2) }],
        };
      }

      case "linkedin_ads_account_performance": {
        const accountId = resolveAccountId(args?.account_id as string);
        const result = await adsManager.getAccountPerformance(accountId, {
          startDate: args?.start_date as string,
          endDate: args?.end_date as string,
          timeGranularity: args?.time_granularity as string,
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "account_performance"), null, 2) }],
        };
      }

      case "linkedin_ads_analytics": {
        const accountId = resolveAccountId(args?.account_id as string);
        const result = await adsManager.getAnalytics({
          accountId,
          startDate: args?.start_date as string,
          endDate: args?.end_date as string,
          pivot: args?.pivot as string,
          timeGranularity: args?.time_granularity as string,
          fields: args?.fields as string[],
          campaignIds: args?.campaign_ids as string[],
          campaignGroupIds: args?.campaign_group_ids as string[],
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "analytics"), null, 2) }],
        };
      }

      case "linkedin_ads_list_predictive_audiences": {
        const result = await adsManager.predictive.list(args?.account_id as string);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "list_predictive_audiences"), null, 2) }],
        };
      }

      case "linkedin_ads_get_predictive_audience": {
        const result = await adsManager.predictive.get(args?.dmp_segment_id as string);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "get_predictive_audience"), null, 2) }],
        };
      }

      case "linkedin_ads_create_predictive_audience": {
        const result = await adsManager.predictive.create({
          accountId: args?.account_id as string,
          confirmAccountId: args?.confirm_account_id as string,
          name: args?.name as string,
          locations: args?.locations as string[],
          seeds: args?.seeds as string[],
          desiredAudienceCount: args?.desired_audience_count as number,
          existingDmpSegmentId: args?.existing_dmp_segment_id as string | undefined,
          dryRun: args?.dry_run as boolean | undefined,
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "create_predictive_audience"), null, 2) }],
        };
      }

      case "linkedin_ads_update_predictive_audience": {
        const result = await adsManager.predictive.update({
          accountId: args?.account_id as string,
          confirmAccountId: args?.confirm_account_id as string,
          dmpSegmentId: args?.dmp_segment_id as string,
          name: args?.name as string | undefined,
          locations: args?.locations as string[] | undefined,
          seeds: args?.seeds as string[] | undefined,
          desiredAudienceCount: args?.desired_audience_count as number | undefined,
          dryRun: args?.dry_run as boolean | undefined,
        });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(safeResponse(result, "update_predictive_audience"), null, 2) }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (rawError: any) {
    const classified = classifyError(rawError);
    const isAuth = classified instanceof LinkedInAdsAuthError;
    // Size-limit error responses through safeResponse to prevent oversized payloads
    const safeErrorResponse = safeResponse({
      error: true,
      error_type: classified.name,
      message: classified.message,
      server: __cliPkg.name,
      action_required: isAuth
        ? "Re-authenticate LinkedIn Ads: run `node get-refresh-token.cjs`, which saves linkedin-access-token and linkedin-refresh-token (Keychain account linkedin-api), then restart the server."
        : undefined,
      details: rawError.stack,
    }, "error");
    return {
      isError: true,
      content: [{
        type: "text" as const,
        text: JSON.stringify(safeErrorResponse, null, 2),
      }],
    };
  }
}

// Exported so tests can connect an in-memory transport and drive the real
// handlers. main() serves stdio from buildServer() and never uses this instance.
export const server = buildServer();

// Start server
async function main() {
  // serveStdio answers both eras: a 2025 client's initialize and a 2026-07-28
  // client's server/discover. server.connect() alone serves 2025 clients only.
  serveStdio(buildServer);
  const writeMode = isWriteEnabled()
    ? "WRITES ENABLED (LINKEDIN_ADS_MCP_WRITE=true)"
    : "read-only (set LINKEDIN_ADS_MCP_WRITE=true to enable mutating tools)";
  console.error(`[startup] write mode: ${writeMode}`);
  logger.info("MCP LinkedIn Ads server running");
}

process.on("SIGTERM", () => {
  console.error("[shutdown] SIGTERM received, exiting");
  process.exit(0);
});

process.on("SIGINT", () => {
  console.error("[shutdown] SIGINT received, exiting");
  process.exit(0);
});

process.on("SIGPIPE", () => {
  // Client disconnected -- expected during shutdown
});

process.on("unhandledRejection", (reason) => {
  console.error("[error] Unhandled promise rejection:", reason);
});

// Only auto-start the server when this module is executed directly (as the
// CLI entrypoint, including through the npx/bin symlink), not when a test
// imports it. Comparing the resolved module path to process.argv[1] is the
// ESM equivalent of the CommonJS `require.main === module` guard.
function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fileURLToPath(import.meta.url) === realpathSync(entry);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((err) => logger.error({ err }, "Server failed to start"));
}
