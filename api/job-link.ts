import { z } from "zod";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";
import { resolveJobLink } from "../server/jobLink.js";

export const config = { maxDuration: 180 };

const RequestSchema = z.object({ url: z.string().min(4).max(4000), hint: z.string().max(200).default("") });

/** Reads a job posting from its link so it can be scored. Changes nothing in the database. */
export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  try {
    return json(200, await resolveJobLink(parsed.data.url, parsed.data.hint));
  } catch (err) {
    return claudeErrorResponse(err);
  }
}
