import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";
import { resolveJobLink, type KnownBoard } from "../server/jobLink.js";

export const config = { maxDuration: 180 };

const RequestSchema = z.object({ url: z.string().min(4).max(4000), hint: z.string().max(200).default("") });

/** Job boards of companies already in his app, read as him so row-level security applies. Optional: none on failure. */
async function savedBoards(request: Request): Promise<KnownBoard[]> {
  const db = createClient(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
    global: { headers: { authorization: request.headers.get("authorization")! } },
  });
  const { data } = await db.from("companies").select("name, ats, ats_config").in("ats", ["greenhouse", "lever", "ashby", "workday"]).not("ats_config", "is", null);
  return (data ?? []) as KnownBoard[];
}

/** Reads a job posting from its link so it can be scored. Changes nothing in the database. */
export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  try {
    return json(200, await resolveJobLink(parsed.data.url, parsed.data.hint, await savedBoards(request)));
  } catch (err) {
    return claudeErrorResponse(err);
  }
}
