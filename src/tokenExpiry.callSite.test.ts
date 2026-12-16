/**
 * The access token is refreshed when it has expired or is about to, not only
 * when it is absent, and a refreshed token is saved to the same Keychain items
 * the shared OAuth helper (oauth_flow.py) reads and writes:
 *   -a linkedin-api -s linkedin-access-token / linkedin-token-expires-at / linkedin-refresh-token
 *
 * Containment: child_process is replaced by a recorder that never starts a
 * process, so the real `security` binary is not run. fetch is a fake, so
 * nothing reaches LinkedIn. process.platform is set to darwin so the Keychain
 * branch runs on every OS. Each case imports a fresh copy of the server,
 * because the manager reads its environment once, at construction.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";

import { connectInMemory } from "../tests/helpers/connect.js";

const runner = vi.hoisted(() => ({
  calls: [] as { file: string; args: string[]; input?: string }[],
  failService: "" as string,
}));

vi.mock("child_process", async (importOriginal) => {
  const refuse = () => {
    throw new Error("no process may be started in this test");
  };
  return {
    ...(await importOriginal<typeof import("child_process")>()),
    spawnSync: (file: string, args: string[], opts: any) => {
      runner.calls.push({ file, args, input: opts?.input });
      const fails = runner.failService !== "" && String(opts?.input).includes(`-s "${runner.failService}"`);
      return { status: fails ? 45 : 0 };
    },
    execFileSync: refuse,
    spawn: refuse,
    exec: refuse,
    execFile: refuse,
    execSync: refuse,
  };
});
vi.mock("./config.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./config.js")>();
  return { ...real, buildConfig: (opts: any) => real.buildConfig({ ...opts, configPath: "/nonexistent/config.json" }) };
});

const OLD_ACCESS = "Old4ccessTokenAAAAAAAAAAAAAAAAAAAAAA";
const NEW_ACCESS = "New4ccessTokenBBBBBBBBBBBBBBBBBBBBBB";
const REFRESH = "Refr3shTokenCCCCCCCCCCCCCCCCCCCCCCCC";
const ROTATED = "Rotat3dRefreshDDDDDDDDDDDDDDDDDDDDDD";

let tokenRequests = 0;
let refreshReply: Record<string, unknown> = {};
/** Status the API answers for a given bearer token (200 when absent). */
let statusFor: Record<string, number> = {};
const apiTokens: string[] = [];
const logged: unknown[] = [];
let client: Client | undefined;
const realPlatform = process.platform;
const setPlatform = (value: string) => Object.defineProperty(process, "platform", { value, configurable: true });
const nowS = () => Math.floor(Date.now() / 1000);

const logText = () =>
  JSON.stringify(logged, (_key, v) => (v instanceof Error ? { ...v, message: v.message, stack: v.stack } : v));

function expectNoTokenFragment(text: string, token: string) {
  for (let i = 0; i + 8 <= token.length; i++) expect(text).not.toContain(token.slice(i, i + 8));
}

/** The Keychain upserts, as {service: {account, secret}}. */
function writes(): Record<string, { account: string; secret: string }> {
  const out: Record<string, { account: string; secret: string }> = {};
  for (const c of runner.calls) {
    const m = /^add-generic-password -a "([^"]*)" -s "([^"]*)" -w "([^"]*)" -U\n$/.exec(c.input ?? "");
    expect(m, `unexpected security input shape`).not.toBeNull();
    out[m![2]] = { account: m![1], secret: m![3] };
  }
  return out;
}

beforeAll(() => {
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    if (/oauth/i.test(String(input))) {
      tokenRequests++;
      return new Response(JSON.stringify(refreshReply), { status: 200 });
    }
    const auth = String((init.headers as Record<string, string>)?.Authorization ?? "");
    const token = auth.replace(/^Bearer /, "");
    apiTokens.push(token);
    const status = statusFor[token] ?? 200;
    return new Response(JSON.stringify(status === 200 ? { elements: [] } : { message: "Invalid access token" }), { status });
  });
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void logged.push(args));
  setPlatform("darwin");
});

afterEach(async () => {
  await client?.close();
  client = undefined;
  vi.unstubAllEnvs();
  vi.resetModules();
  runner.calls.length = 0;
  runner.failService = "";
  tokenRequests = 0;
  statusFor = {};
  apiTokens.length = 0;
  logged.length = 0;
});

afterAll(() => {
  setPlatform(realPlatform);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function start(env: Record<string, string>) {
  const base = {
    LINKEDIN_ADS_ACCOUNT_ID: "500000001",
    LINKEDIN_ADS_CLIENT_ID: "fake-client-id-0001",
    LINKEDIN_ADS_CLIENT_SECRET: "fake-client-secret-0001",
    LINKEDIN_ADS_ACCESS_TOKEN: "",
    LINKEDIN_ADS_REFRESH_TOKEN: "",
    LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT: "",
  };
  for (const [k, v] of Object.entries({ ...base, ...env })) vi.stubEnv(k, v);
  refreshReply = { access_token: NEW_ACCESS, expires_in: 5184000 };
  // A fresh module graph per case: spy on the logger instance index.js uses.
  const { logger } = await import("./resilience.js");
  for (const method of ["debug", "info", "warn", "error"] as const) {
    vi.spyOn(logger, method).mockImplementation(((...args: unknown[]) => void logged.push(args)) as any);
  }
  const { server } = await import("./index.js");
  client = await connectInMemory(server);
}

const listAccounts = () => client!.callTool({ name: "linkedin_ads_list_accounts", arguments: {} }) as Promise<any>;

describe("access token expiry", () => {
  it("refreshes before the first call when the stored token has expired", async () => {
    await start({
      LINKEDIN_ADS_ACCESS_TOKEN: OLD_ACCESS,
      LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT: String(nowS() - 3600),
      LINKEDIN_ADS_REFRESH_TOKEN: REFRESH,
    });
    const result = await listAccounts();
    expect(result.isError, result.content[0].text).toBeFalsy();
    expect(tokenRequests).toBe(1);
    expect(apiTokens).toEqual([NEW_ACCESS]);
  });

  it("refreshes when the stored token expires within five minutes", async () => {
    await start({
      LINKEDIN_ADS_ACCESS_TOKEN: OLD_ACCESS,
      LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT: String(nowS() + 120),
      LINKEDIN_ADS_REFRESH_TOKEN: REFRESH,
    });
    await listAccounts();
    expect(tokenRequests).toBe(1);
    expect(apiTokens).toEqual([NEW_ACCESS]);
  });

  it("uses the stored token without refreshing while it has time left", async () => {
    await start({
      LINKEDIN_ADS_ACCESS_TOKEN: OLD_ACCESS,
      LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT: String(nowS() + 3 * 86400),
      LINKEDIN_ADS_REFRESH_TOKEN: REFRESH,
    });
    await listAccounts();
    expect(tokenRequests).toBe(0);
    expect(apiTokens).toEqual([OLD_ACCESS]);
    expect(runner.calls).toEqual([]);
  });

  it("with no known expiry, refreshes once and retries when LinkedIn answers 401", async () => {
    await start({ LINKEDIN_ADS_ACCESS_TOKEN: OLD_ACCESS, LINKEDIN_ADS_REFRESH_TOKEN: REFRESH });
    statusFor = { [OLD_ACCESS]: 401 };
    const result = await listAccounts();
    expect(result.isError, result.content[0].text).toBeFalsy();
    expect(tokenRequests).toBe(1);
    expect(apiTokens).toEqual([OLD_ACCESS, NEW_ACCESS]);
  });

  it("does not loop when the refreshed token is refused too", async () => {
    await start({ LINKEDIN_ADS_ACCESS_TOKEN: OLD_ACCESS, LINKEDIN_ADS_REFRESH_TOKEN: REFRESH });
    statusFor = { [OLD_ACCESS]: 401, [NEW_ACCESS]: 401 };
    const result = await listAccounts();
    expect(result.isError).toBe(true);
    expect(tokenRequests).toBe(1);
    expect(apiTokens).toEqual([OLD_ACCESS, NEW_ACCESS]);
  });

  it("without a refresh token, a 401 is reported and nothing is refreshed", async () => {
    await start({ LINKEDIN_ADS_ACCESS_TOKEN: OLD_ACCESS });
    statusFor = { [OLD_ACCESS]: 401 };
    const result = await listAccounts();
    expect(result.isError).toBe(true);
    expect(tokenRequests).toBe(0);
    expect(apiTokens).toEqual([OLD_ACCESS]);
  });
});

describe("a refreshed token is saved where oauth_flow.py reads it", () => {
  it("writes the access token, its expiry and a rotated refresh token under -a linkedin-api", async () => {
    await start({
      LINKEDIN_ADS_ACCESS_TOKEN: OLD_ACCESS,
      LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT: String(nowS() - 1),
      LINKEDIN_ADS_REFRESH_TOKEN: REFRESH,
    });
    refreshReply = { access_token: NEW_ACCESS, expires_in: 5184000, refresh_token: ROTATED };
    const before = nowS();
    await listAccounts();

    for (const c of runner.calls) {
      expect(c.file).toBe("security");
      expect(c.args).toEqual(["-i"]);
    }
    const w = writes();
    expect(Object.keys(w).sort()).toEqual(["linkedin-access-token", "linkedin-refresh-token", "linkedin-token-expires-at"]);
    for (const v of Object.values(w)) expect(v.account).toBe("linkedin-api");
    expect(w["linkedin-access-token"].secret).toBe(NEW_ACCESS);
    expect(w["linkedin-refresh-token"].secret).toBe(ROTATED);
    const expiresAt = Number(w["linkedin-token-expires-at"].secret);
    expect(expiresAt).toBeGreaterThanOrEqual(before + 5184000);
    expect(expiresAt).toBeLessThanOrEqual(nowS() + 5184000);
    for (const t of [NEW_ACCESS, ROTATED]) expectNoTokenFragment(logText(), t);
  });

  it("does not rewrite the refresh token when LinkedIn returns the same one", async () => {
    await start({ LINKEDIN_ADS_REFRESH_TOKEN: REFRESH });
    refreshReply = { access_token: NEW_ACCESS, expires_in: 5184000, refresh_token: REFRESH };
    await listAccounts();
    expect(Object.keys(writes()).sort()).toEqual(["linkedin-access-token", "linkedin-token-expires-at"]);
  });

  it("leaves the stored expiry alone when the access token write fails", async () => {
    await start({ LINKEDIN_ADS_REFRESH_TOKEN: REFRESH });
    runner.failService = "linkedin-access-token";
    const result = await listAccounts();
    expect(result.isError, result.content[0].text).toBeFalsy();
    expect(Object.keys(writes())).toEqual(["linkedin-access-token"]);
    expect(logText()).toMatch(/Failed to persist refreshed access token/);
    expectNoTokenFragment(logText(), NEW_ACCESS);
  });
});
