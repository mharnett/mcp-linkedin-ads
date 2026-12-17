import { registerMcpTests } from "@drak-marketing/mcp-test-harness";
import { fileURLToPath } from "url";
import path from "path";
import { WRITE_TOOLS } from "./writeGate.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

registerMcpTests({
  name: "mcp-linkedin-ads",
  repoRoot: path.resolve(__dirname, ".."),
  toolPrefix: "linkedin_ads_",
  minTools: 5,
  requiredTools: ["linkedin_ads_get_client_context", "linkedin_ads_list_campaigns"],
  binEntries: { "mcp-linkedin-ads": "dist/index.js" },
  hasAuthCli: false,
  hasCredentials: false,
  hasResilience: true,
  hasPlatform: false,
  // A refresh token starts the server only with the OAuth client pair
  // (src/config.ts buildConfig), the same trio run-mcp.sh exports.
  requiredEnvVars: ["LINKEDIN_ADS_REFRESH_TOKEN", "LINKEDIN_ADS_CLIENT_ID", "LINKEDIN_ADS_CLIENT_SECRET"],
  envPrefix: "LINKEDIN_ADS_",
  sourceLintIgnore: ["index.ts"], // index.ts uses execFileSync for Keychain + new URL for path resolution
  // Harness 0.3.2: the built server, started without LINKEDIN_ADS_MCP_WRITE, must
  // list no write tool (by verb, annotations or WRITE_TOOLS); with it set,
  // the control must list at least one.
  readMode: {
    writeEnv: { LINKEDIN_ADS_MCP_WRITE: "true" },
    writeTools: WRITE_TOOLS,
  },
});
