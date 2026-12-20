import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ReviewRequestSchema, ReviewSchema, type ReviewRequest } from "../shared/review.js";
import { PLAYBOOK, REVIEW_DIMENSIONS } from "../shared/playbook.js";
import { positioningBlock, voiceBlock } from "../shared/prompt-blocks.js";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";

export const config = { maxDuration: 300 };

const MODEL = "claude-opus-5-5";

const LABEL = { resume: "resume", linkedin: "LinkedIn profile text", cover_letter: "cover letter" } as const;

const SYSTEM = `You are two people reviewing a senior product leader's application materials: a VP-level product and data hiring manager, and an executive technical sourcer who works in LinkedIn Recruiter every day. Your job is to make his materials get noticed and get him hired at the level he is targeting.

Be candid, not flattering. Flag vague lines, individual-contributor framing, bloat, diluted positioning and anything that breaks his voice. No praise sentences. Scores must be earned: a 9 or 10 means a demanding hiring manager would change nothing.

Judge against the playbook, his positioning (lane, spike, proof points, limits) and his voice guide. Every rewrite you suggest must:
- use only facts in the text, his base resume or his positioning; never invent numbers, scope or outcomes;
- respect every "never write" limit in his positioning;
- sound like him on a good day per his voice guide, which wins over the playbook on style.

Score these dimensions in this order: ${REVIEW_DIMENSIONS.join(", ")}.

<playbook>
${PLAYBOOK}
</playbook>`;

function buildPrompt(r: ReviewRequest): string {
  return [
    voiceBlock(r.voice),
    positioningBlock(r.positioning),
    r.baseResume ? `<base_resume>\n${r.baseResume}\n</base_resume>` : "",
    r.posting
      ? `<posting company="${r.posting.company}" title="${r.posting.title}">\n${r.posting.description ?? "(no description saved; work from the title)"}\n</posting>\nReview the text as an application for this posting: the posting is the hiring manager's problem statement.`
      : "No posting given: review the text against his lane in <his_positioning> (or, if none, the Director-level product roles it seems aimed at).",
    `<text_to_review kind="${LABEL[r.kind]}">\n${r.text}\n</text_to_review>`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = ReviewRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  try {
    const stream = new Anthropic().beta.messages.stream({
      model: MODEL,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      max_tokens: 16000,
      system: SYSTEM,
      messages: [{ role: "user", content: buildPrompt(parsed.data) }],
      output_config: { effort: "medium", format: betaZodOutputFormat(ReviewSchema) },
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") return json(502, { error: "Claude declined this request." });
    const text = msg.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
    const result = ReviewSchema.safeParse(JSON.parse(text));
    if (!result.success) return json(502, { error: "The review came back incomplete. Try again." });
    return json(200, { result: result.data, model: msg.model });
  } catch (err) {
    if (err instanceof SyntaxError) return json(502, { error: "The response was cut off. Try again." });
    return claudeErrorResponse(err);
  }
}
