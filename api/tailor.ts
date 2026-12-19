import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CoverLetterSchema, TailorRequestSchema, TailoredResumeSchema, type TailorRequest, type TailorResponse } from "../shared/apply.js";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";

export const config = { maxDuration: 300 };

const MODEL = "claude-opus-5-5";

const SHARED_RULES = `You write application materials for a senior product leader applying to Director-level product roles.

Non-negotiable:
- Use only facts in his base resume and notes. Never invent employers, titles, dates, numbers, tools or outcomes. Rewording, reordering, and choosing emphasis are fine; adding claims is not.
- Where he facilitated rather than decided, say so accurately ("led delivery of", "drove alignment across"), never "owned the decision".
- Plain, specific language. No buzzwords: avoid "results-driven", "passionate", "synergy", "leverage" as a verb, "spearheaded", "dynamic".
- First person in letters, implied first person in resume bullets.

Voice: he must sound like himself on a good day, not like someone else.
- When <his_voice> is given, follow its guide closely and match the rhythm, vocabulary and plainness of <his_writing>. Those are his real words. His voice guide wins over your own sense of good style.
- Improve within his voice: lead with the outcome, say "I" for his own calls, add the number where the resume has one, cut filler. Do not add flourish he wouldn't use.
- No rhetorical framing or slogans ("My work comes down to one idea", "one principle", "one thing", "Here's the thing", "That's the point"), no punchline contrasts ("I'd rather X than Y", "not A, but B" for effect), no colon reveals, no em-dashes.
- Every line must pass this test: could he say it out loud in an interview without it sounding rehearsed?
- List in voice_stretch any line where you pushed past how he normally writes, so he can decide.`;

const RESUME_TASK = `Tailor the base resume to this posting.
- Rewrite the summary (3 lines max) to lead with what this role needs most that he has done.
- In each role, reorder bullets so the most relevant come first; tighten wording to mirror the posting's language where it is truthful. You may drop weak, irrelevant bullets from older roles.
- Keep every role, title and date exactly. Keep it to two pages of content.
- Return the whole resume in clean Markdown (# name, contact line, ## sections, ### role headers, - bullets).`;

const LETTER_TASK = `Write a cover letter for this posting.
- Open with why this role at this company, in one or two specific sentences (from the posting, not generic praise).
- Middle: two short proof paragraphs, each tying one requirement of the role to something specific he did, with the number where the resume has one.
- Close with one sentence on what he would focus on first and a plain sign-off.
- 250-350 words. No "I am writing to apply". No restating the whole resume.`;

const REVISE_TASK = `This is a revision. <previous_version> is the last draft and <his_feedback> says what is wrong with it. Where these steps conflict with the first-draft steps above, these win.
- Make every change his feedback asks for. Where it names a problem without a fix, fix it in his voice.
- If the feedback points at a pattern (a phrase, a tone, a habit), fix every instance of it, not only the one he quoted.
- Keep the rest of the previous version unless the feedback implies it should change. Don't churn lines he didn't object to.
- The same rules apply: only facts from the base resume and notes, and every role, title and date exactly as in the base resume.
- In feedback_applied, say what you changed for each point. If his feedback is a general preference about how he writes, put it in voice_rule as one short rule.`;

function buildPrompt(r: TailorRequest): string {
  const voice = r.voice;
  return [
    voice?.guide || voice?.samples
      ? `<his_voice>\n${voice.guide ? `<voice_guide>\n${voice.guide}\n</voice_guide>\n` : ""}${voice.samples ? `<his_writing>\n${voice.samples}\n</his_writing>\n` : ""}</his_voice>`
      : "",
    `<base_resume>\n${r.baseResume}\n</base_resume>`,
    r.headline ? `<about_him>\n${r.headline}\n</about_him>` : "",
    `<posting company="${r.posting.company}" title="${r.posting.title}">\n${r.posting.description ?? "(no description saved; work from the title)"}\n</posting>`,
    r.posting.fitNotes ? `<fit_assessment>\n${r.posting.fitNotes}\n</fit_assessment>` : "",
    r.instructions ? `<his_instructions>\n${r.instructions}\n</his_instructions>` : "",
    r.revise ? `<previous_version>\n${r.revise.previous}\n</previous_version>\n\n<his_feedback>\n${r.revise.feedback}\n</his_feedback>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = TailorRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);
  const req = parsed.data;

  const client = new Anthropic();
  const common = {
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default" as const,
    max_tokens: 32000,
    messages: [{ role: "user" as const, content: buildPrompt(req) }],
  };

  try {
    let body: TailorResponse;
    if (req.kind === "resume") {
      const stream = client.beta.messages.stream({
        ...common,
        system: system(RESUME_TASK, req),
        output_config: { effort: "medium", format: betaZodOutputFormat(TailoredResumeSchema) },
      });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "refusal") return json(502, { error: "Claude declined this request." });
      const result = TailoredResumeSchema.safeParse(JSON.parse(textOf(msg.content)));
      if (!result.success) return json(502, { error: "The tailored resume came back incomplete. Try again." });
      body = { kind: "resume", result: result.data, model: msg.model };
    } else {
      const stream = client.beta.messages.stream({
        ...common,
        system: system(LETTER_TASK, req),
        output_config: { effort: "medium", format: betaZodOutputFormat(CoverLetterSchema) },
      });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "refusal") return json(502, { error: "Claude declined this request." });
      const result = CoverLetterSchema.safeParse(JSON.parse(textOf(msg.content)));
      if (!result.success) return json(502, { error: "The cover letter came back incomplete. Try again." });
      body = { kind: "cover_letter", result: result.data, model: msg.model };
    }
    return json(200, body);
  } catch (err) {
    if (err instanceof SyntaxError) return json(502, { error: "The response was cut off. Try again." });
    return claudeErrorResponse(err);
  }
}

function system(task: string, r: TailorRequest): string {
  return [SHARED_RULES, task, r.revise ? REVISE_TASK : ""].filter(Boolean).join("\n\n");
}

function textOf(content: Anthropic.Beta.BetaContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}
