import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { verifyAdminToken } from "@/lib/mcp/auth";
import { INSTRUCTIONS, registerTools } from "@/lib/mcp/server";

export const maxDuration = 300;

const handler = createMcpHandler(registerTools, { serverInfo: { name: "prospex-admin", version: "1.0.0" }, instructions: INSTRUCTIONS });
const authed = withMcpAuth(handler, verifyAdminToken, { required: true, resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp" });

export { authed as GET, authed as POST, authed as DELETE };
