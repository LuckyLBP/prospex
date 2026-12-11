import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { handleAccessRequest } from "@/lib/admin-ops";
import { pool } from "@/lib/db";
import { cancelInvite, createOrganization, inviteMember, listInvites, listMembers, listOrganizations, listUsers, removeMember, setAgentAccess, setListAccess, setMemberRole, setOrgActive, setPlatformAdmin, setProfileAccess, setUserActive } from "@/lib/orgs";
import { slugify } from "@/lib/slug";
import { baseUrl } from "@/lib/url";
import { log, tool, ToolError } from "../tool";

// Bolag, användare och förfrågningar.

const org = z.string().describe("Bolagets slug, från list_organizations.");
const email = z.string().describe("E-postadress.");
const role = z.enum(["owner", "member"]);
const notify = async () => ({ inviter: null, loginUrl: `${await baseUrl()}/login` });

async function findOrg(slug: string) {
  const o = (await listOrganizations()).find((x) => x.slug === slug);
  if (!o) throw new ToolError(`Bolaget "${slug}" finns inte.`);
  return o;
}

async function findUser(address: string) {
  const { rows } = await pool.query(`select user_id as id, email::text as email, is_platform_admin, active from profiles where email = $1`, [address.trim().toLowerCase()]);
  if (!rows[0]) throw new ToolError(`Ingen användare med adressen ${address}.`);
  return rows[0] as { id: string; email: string; is_platform_admin: boolean; active: boolean };
}

async function findMember(orgId: string, address: string) {
  const m = (await listMembers(orgId)).find((x) => String(x.email).toLowerCase() === address.trim().toLowerCase());
  if (!m) throw new ToolError(`${address} är inte medlem i bolaget.`);
  return m;
}

export function registerPeople(server: McpServer): void {
  tool(server, { name: "list_organizations", kind: "read", description: "Alla bolag med medlemmar, ägare och samtal senaste 30 dagarna.", input: {}, run: () => listOrganizations() });

  tool(server, {
    name: "get_organization",
    kind: "read",
    description: "Ett bolag: medlemmar, inbjudningar och åtkomster.",
    input: { organization: org },
    async run(a) {
      const o = await findOrg(a.organization);
      const access = (await pool.query(`select profile_access, list_access, agent_access from organizations where id = $1`, [o.id])).rows[0];
      return { ...o, ...access, medlemmar: (await listMembers(o.id)).map((m) => ({ ...m, avatar_path: undefined })), inbjudningar: await listInvites(o.id) };
    },
  });

  tool(server, { name: "list_users", kind: "read", description: "Alla användare och väntande inbjudningar.", input: {}, run: () => listUsers() });

  tool(server, {
    name: "list_access_requests",
    kind: "read",
    description: "Förfrågningar om åtkomst från startsidan som inte är hanterade.",
    input: {},
    run: async () => (await pool.query(`select * from access_requests where handled_at is null order by created_at`)).rows,
  });

  tool(server, {
    name: "handle_access_request",
    kind: "write",
    description: "Markerar en förfrågan om åtkomst som hanterad. Skickar inget.",
    input: { id: z.string().uuid() },
    async run(a, actor) {
      const r = await handleAccessRequest(a.id);
      if (!r) throw new ToolError("Förfrågan finns inte eller är redan hanterad.");
      await log(actor, "request.handle", "request", { id: a.id, name: r.company, details: { email: r.email } });
      return { hanterad: r };
    },
  });

  tool(server, {
    name: "create_organization",
    kind: "confirm",
    description: "Skapar ett bolag och bjuder in ägaren. Ett mejl skickas.",
    input: { name: z.string(), owner_email: email },
    preview: (a) => ({ bolag: a.name, agare: a.owner_email, mejl_skickas: true }),
    async run(a, actor) {
      await createOrganization(a.name, a.owner_email, actor.id, await notify());
      await log(actor, "org.create", "org", { id: slugify(a.name.trim()), name: a.name.trim(), details: { owner: a.owner_email.trim().toLowerCase() } });
      return { skapat: slugify(a.name.trim()) };
    },
  });

  tool(server, {
    name: "set_organization_access",
    kind: "confirm",
    description: "Slår av eller på ett bolag (active), Spaning (spaning) bläddring i alla listor (all_lists) eller AI-assistenter för medlemmarna (agents).",
    input: { organization: org, access: z.enum(["active", "spaning", "all_lists", "agents"]), on: z.boolean() },
    preview: async (a) => ({ bolag: (await findOrg(a.organization)).name, andras: a.access, till: a.on }),
    async run(a, actor) {
      const o = await findOrg(a.organization);
      const [fn, action] = a.access === "active" ? [setOrgActive, a.on ? "org.activate" : "org.deactivate"] as const
        : a.access === "spaning" ? [setProfileAccess, a.on ? "org.profile_access_on" : "org.profile_access_off"] as const
        : a.access === "agents" ? [setAgentAccess, a.on ? "org.agent_access_on" : "org.agent_access_off"] as const
        : [setListAccess, a.on ? "org.list_access_on" : "org.list_access_off"] as const;
      await fn(o.id, a.on);
      await log(actor, action, "org", { id: o.slug, name: o.name });
      return { bolag: o.slug, [a.access]: a.on };
    },
  });

  tool(server, {
    name: "invite_member",
    kind: "confirm",
    description: "Bjuder in någon till ett bolag. Ett mejl skickas.",
    input: { organization: org, email, role: role.default("member") },
    preview: async (a) => ({ bolag: (await findOrg(a.organization)).name, adress: a.email, roll: a.role, mejl_skickas: true }),
    async run(a, actor) {
      const o = await findOrg(a.organization);
      const address = a.email.trim().toLowerCase();
      const result = await inviteMember(o.id, actor.id, address, a.role, await notify());
      await log(actor, result === "added" ? "member.add" : "member.invite", "org", { id: o.slug, name: o.name, details: { email: address, role: a.role, org: o.name } });
      return { resultat: result };
    },
  });

  tool(server, {
    name: "cancel_invite",
    kind: "confirm",
    description: "Tar tillbaka en väntande inbjudan.",
    input: { organization: org, email },
    preview: (a) => a,
    async run(a, actor) {
      const o = await findOrg(a.organization);
      const invite = (await listInvites(o.id)).find((i) => String(i.email).toLowerCase() === a.email.trim().toLowerCase());
      if (!invite) throw new ToolError("Ingen väntande inbjudan till den adressen.");
      await cancelInvite(o.id, invite.id);
      await log(actor, "invite.cancel", "invite", { id: o.slug, name: o.name, details: { email: invite.email, org: o.name } });
      return { avbruten: invite.email };
    },
  });

  tool(server, {
    name: "set_member_role",
    kind: "confirm",
    description: "Ändrar en medlems roll i ett bolag.",
    input: { organization: org, email, role },
    preview: async (a) => ({ ...a, confirm: undefined, nu: (await findMember((await findOrg(a.organization)).id, a.email)).role }),
    async run(a, actor) {
      const o = await findOrg(a.organization);
      const m = await findMember(o.id, a.email);
      await setMemberRole(o.id, m.user_id, a.role);
      await log(actor, "member.role", "org", { id: o.slug, name: o.name, details: { email: m.email, org: o.name, from: m.role, to: a.role } });
      return { roll: a.role };
    },
  });

  tool(server, {
    name: "remove_member",
    kind: "confirm",
    description: "Tar bort en medlem ur ett bolag.",
    input: { organization: org, email },
    preview: async (a) => ({ tas_bort: a.email, ur: (await findOrg(a.organization)).name }),
    async run(a, actor) {
      const o = await findOrg(a.organization);
      const m = await findMember(o.id, a.email);
      await removeMember(o.id, m.user_id);
      await log(actor, "member.remove", "org", { id: o.slug, name: o.name, details: { email: m.email, org: o.name } });
      return { borttagen: m.email };
    },
  });

  tool(server, {
    name: "set_user_active",
    kind: "confirm",
    description: "Stänger av eller aktiverar en användare.",
    input: { email, active: z.boolean() },
    preview: async (a) => ({ anvandare: await findUser(a.email), blir_aktiv: a.active }),
    async run(a, actor) {
      const u = await findUser(a.email);
      await setUserActive(u.id, a.active);
      await log(actor, a.active ? "user.activate" : "user.deactivate", "user", { id: u.id, name: u.email, details: { email: u.email } });
      return { aktiv: a.active };
    },
  });

  tool(server, {
    name: "set_platform_admin",
    kind: "confirm",
    description: "Ger eller tar bort plattformsadmin (full åtkomst till allt).",
    input: { email, admin: z.boolean() },
    preview: async (a) => ({ anvandare: await findUser(a.email), blir_admin: a.admin }),
    async run(a, actor) {
      const u = await findUser(a.email);
      await setPlatformAdmin(u.id, a.admin);
      await log(actor, a.admin ? "user.admin_grant" : "user.admin_revoke", "user", { id: u.id, name: u.email, details: { email: u.email } });
      return { admin: a.admin };
    },
  });
}
