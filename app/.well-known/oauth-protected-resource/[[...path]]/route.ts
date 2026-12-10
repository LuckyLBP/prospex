import { metadataCorsOptionsRequestHandler, protectedResourceHandler } from "mcp-handler";
import { supabaseIssuer } from "@/lib/mcp/auth";

// Talar om för en MCP-klient var den loggar in (RFC 9728).
export const GET = (req: Request) => protectedResourceHandler({ authServerUrls: [supabaseIssuer()] })(req);
export const OPTIONS = metadataCorsOptionsRequestHandler();
