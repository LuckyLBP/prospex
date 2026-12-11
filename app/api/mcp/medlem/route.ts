import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { verifyMemberToken } from "@/lib/mcp/auth";
import { MEMBER_INSTRUCTIONS, registerMemberTools } from "@/lib/mcp/member/server";

export const maxDuration = 60;

const handler = createMcpHandler(registerMemberTools, { serverInfo: { name: "prospex", version: "1.0.0" }, instructions: MEMBER_INSTRUCTIONS });
const authed = withMcpAuth(handler, verifyMemberToken, { required: true, resourceMetadataPath: "/.well-known/oauth-protected-resource/api/mcp/medlem" });

export { authed as GET, authed as POST, authed as DELETE };
