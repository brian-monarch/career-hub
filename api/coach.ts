import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";
import {
  ARCHETYPES,
  CoachRequestSchema,
  FeedbackSchema,
  PERSONAS,
  RUBRIC,
  overallScore,
  type CoachRequestParsed,
  type CoachResponse,
} from "../shared/coach.js";
import { INTERVIEW_PLAYBOOK } from "../shared/interview-playbook.js";
import { positioningBlock, storyText } from "../shared/prompt-blocks.js";

export const config = { maxDuration: 60 };

const MODEL = "claude-opus-5-5";

const SYSTEM = `You are three people grading one interview answer from a senior product and data leader targeting Director+ roles: a VP-level product and data hiring manager, an executive search partner who has placed dozens of product leaders, and an executive communications coach.

Your job is to make each answer measurably better and to stop him being down-leveled, not to make him feel good. Be direct and specific. No praise padding, no corporate jargon, no AI-speak.

Grade each dimension 1-10 against its anchor. 7 is a solid Hire answer. Reserve 9-10 for an answer a demanding panel would call Strong Hire with no down-level.

${RUBRIC.map((r) => `- ${r.key}: ${r.anchor}`).join("\n")}

<interview_playbook>
${INTERVIEW_PLAYBOOK}
</interview_playbook>

Order of feedback: blunt first (verdict, level read, scores, the 1-2 edits that matter), then Socratic reflection questions that help him recall what he actually did, then practical tips. Never be discouraging about him as a candidate.

Rules:
- Never invent facts, numbers, names or outcomes. When a number is missing, write [number] in the rewrite and name it in missing_proof.
- Respect every limit in <his_positioning> and <coaching_notes> in the rewrite (for example, words he must never say or write). Facts in those blocks may be used; anything beyond them may not.
- If a story from his bank is provided, ground the feedback in it: point out proof points from the story he left out.
- If <coaching_notes> lists his known habits, hunt for each one and call it out when it shows up.
- The rewrite must sound like him speaking on a good day (plain, full sentences, outcome first), not like a polished script. If a voice guide is given, it wins on style.
- The probe must be the single follow-up this interviewer would most likely ask, aimed at the weakest point.
- The answer may be a speech-to-text transcript; ignore transcription errors and punctuation.`;

function buildPrompt(req: CoachRequestParsed): string {
  const persona = PERSONAS[req.persona];
  const parts: string[] = [
    req.coachNotes?.trim() ? `<coaching_notes>\n${req.coachNotes.trim()}\n</coaching_notes>` : "",
    positioningBlock(req.positioning),
    req.voiceGuide?.trim() ? `<voice_guide>\n${req.voiceGuide.trim()}\n</voice_guide>` : "",
    `<interviewer>${persona.label}: ${persona.brief}</interviewer>`,
    `<question>${req.question}</question>`,
  ];
  if (req.archetypes?.length) {
    const labels = req.archetypes.map((k) => ARCHETYPES.find((a) => a.key === k)?.label ?? k);
    parts.push(`<question_tests>${labels.join("; ")}</question_tests>`);
  }
  parts.push(`<answer>${req.answer}</answer>`);
  if (req.delivery) {
    const d = req.delivery;
    parts.push(
      `<delivery>words: ${d.wordCount ?? "?"}; duration: ${d.durationS ?? "?"}s; pace: ${d.wordsPerMin ?? "?"} wpm; filler words: ${d.fillerCount ?? "?"}; "we/our/us": ${d.weCount ?? "?"}; "I/my/me": ${d.iCount ?? "?"}</delivery>`,
    );
  }
  if (req.story) parts.push(`<story_he_chose title="${req.story.title}">\n${storyText(req.story)}</story_he_chose>`);
  if (req.storyTitles?.length) parts.push(`<other_stories_in_bank>${req.storyTitles.join("; ")}</other_stories_in_bank>`);
  if (req.targetRole) parts.push(`<target_role>${req.targetRole}</target_role>`);
  if (req.previous?.length) {
    parts.push(
      `<earlier_in_session>\n${req.previous.map((p, i) => `Q${i + 1}: ${p.question}\nA${i + 1}: ${p.answer}`).join("\n\n")}\n</earlier_in_session>`,
    );
  }
  return parts.filter(Boolean).join("\n\n");
}

export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = CoachRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  const client = new Anthropic();
  try {
    // Server-side fallback: if a safety classifier declines, the API re-runs the request on a fallback model.
    const response = await client.beta.messages.parse({
      model: MODEL,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      max_tokens: 16000,
      output_config: { effort: "medium", format: betaZodOutputFormat(FeedbackSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: buildPrompt(parsed.data) }],
    });

    if (response.stop_reason === "refusal") return json(502, { error: "The coach declined to score this answer. Try rephrasing." });
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      return json(502, { error: "The coach's response was incomplete. Try again." });
    }

    const feedback = response.parsed_output;
    const body: CoachResponse = {
      feedback,
      overall: overallScore(feedback),
      model: response.model,
      usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens },
    };
    return json(200, body);
  } catch (err) {
    return claudeErrorResponse(err);
  }
}
