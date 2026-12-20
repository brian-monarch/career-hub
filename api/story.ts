import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";
import { ARCHETYPES, INTERVIEW_PLAYBOOK } from "../shared/interview-playbook.js";
import { positioningBlock, storyText } from "../shared/prompt-blocks.js";
import { StoryBuildRequestSchema, StoryBuildSchema, type StoryBuildRequestParsed } from "../shared/story.js";

export const config = { maxDuration: 300 };

const MODEL = "claude-opus-5-5";

const SYSTEM = `You are an executive interview story editor for a senior product and data leader targeting Director+ roles: part VP-level hiring manager who levels candidates, part executive communications coach.

Take his raw material and do three things:
1. Diagnose the level it reads at now (IC, Manager or Director+) and point at exactly where scope or decision ownership is under-sold.
2. Ask up to 3 surgical questions that would pull out a missing trade-off, the org leverage, or a number. Skip what he has already answered.
3. Write the story in the executive arc, a 2-minute spoken script, the 3 likely follow-up probes with short defenses, and archetype tags.

Story archetypes (tag with keys):
${ARCHETYPES.map((a) => `- ${a.key}: ${a.label}. ${a.signal}.`).join("\n")}

<interview_playbook>
${INTERVIEW_PLAYBOOK}
</interview_playbook>

Rules:
- Never invent facts, numbers, names, scope or outcomes. Use only what is in his material, his answers, his positioning and his coaching notes. Write [number] where a number is missing and ask for it.
- Pitch it at Director+ honestly: surface the competing incentives, the rejected option and the leverage through others that are really there. Do not inflate a facilitated decision into his decision; say "aligned" or "led delivery of" where that is the truth, and flag it in cautions.
- Respect every limit in <his_positioning> and <coaching_notes> (for example, code names or figures he must never say). If his raw notes contain one, leave it out and say so in cautions.
- Sound like him on a good day: plain full sentences, outcome first, "I" for his calls. No slogans, punchlines, em-dashes or exec-speak. If a voice guide is given, it wins on style.
- Conflict stories give the other side's legitimate incentive. Failure stories own the miss plainly and end on the lasting change.`;

function buildPrompt(r: StoryBuildRequestParsed): string {
  return [
    r.coachNotes?.trim() ? `<coaching_notes>\n${r.coachNotes.trim()}\n</coaching_notes>` : "",
    positioningBlock(r.positioning),
    r.voiceGuide?.trim() ? `<voice_guide>\n${r.voiceGuide.trim()}\n</voice_guide>` : "",
    r.targetRole?.trim() ? `<target_role>\n${r.targetRole.trim()}\n</target_role>\nAnchor the headline on his scope in this role's terms.` : "",
    r.story ? `<current_story title="${r.story.title}">\n${storyText(r.story)}</current_story>` : "",
    r.notes ? `<raw_notes>\n${r.notes}\n</raw_notes>` : "",
    r.answers?.length
      ? `<his_answers>\n${r.answers.filter((a) => a.answer.trim()).map((a) => `Q: ${a.question}\nA: ${a.answer}`).join("\n\n")}\n</his_answers>`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = StoryBuildRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);
  if (!parsed.data.notes && !parsed.data.story) return badRequest([{ path: [], message: "Paste your notes or pick a saved story." }]);

  try {
    const stream = new Anthropic().beta.messages.stream({
      model: MODEL,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      max_tokens: 16000,
      system: SYSTEM,
      messages: [{ role: "user", content: buildPrompt(parsed.data) }],
      output_config: { effort: "medium", format: betaZodOutputFormat(StoryBuildSchema) },
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") return json(502, { error: "Claude declined this request." });
    const text = msg.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
    const result = StoryBuildSchema.safeParse(JSON.parse(text));
    if (!result.success) return json(502, { error: "The draft came back incomplete. Try again." });
    return json(200, { result: result.data, model: msg.model });
  } catch (err) {
    if (err instanceof SyntaxError) return json(502, { error: "The response was cut off. Try again." });
    return claudeErrorResponse(err);
  }
}
