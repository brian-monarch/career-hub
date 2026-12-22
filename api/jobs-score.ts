import { ScoreRequestSchema, type ScoreResponse } from "../shared/jobs.js";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";
import { ScoreError, scoreFit } from "../server/score.js";

export const config = { maxDuration: 180 };

/** Extracts a posting's details and scores fit 1-10 against the search profile. */
export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = ScoreRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  try {
    const body: ScoreResponse = await scoreFit(parsed.data);
    return json(200, body);
  } catch (err) {
    if (err instanceof ScoreError) return json(502, { error: err.message });
    return claudeErrorResponse(err);
  }
}
