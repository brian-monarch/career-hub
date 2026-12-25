import { z } from "zod";

/** Search preferences, stored per user in public.search_profile. */
export const SearchProfileSchema = z.object({
  headline: z.string().nullish(),
  target_titles: z.array(z.string()).default([]),
  target_levels: z.array(z.string()).default([]),
  domains: z.array(z.string()).default([]),
  locations: z.array(z.string()).default([]),
  remote_ok: z.boolean().default(true),
  max_travel_pct: z.number().nullish(),
  comp_floor_ideal: z.number().nullish(),
  comp_floor_good: z.number().nullish(),
  must_haves: z.string().nullish(),
  deal_breakers: z.string().nullish(),
  boosts: z.string().nullish(),
});
export type SearchProfile = z.infer<typeof SearchProfileSchema>;

export const ScoreRequestSchema = z.object({
  profile: SearchProfileSchema,
  posting: z.object({
    title: z.string().max(300).optional(),
    company: z.string().max(200).optional(),
    url: z.string().max(2000).optional(),
    location: z.string().max(300).optional(),
    pay: z.string().max(200).optional().describe("Base pay the job board listed outside the description."),
    description: z.string().min(40).max(60000),
  }),
  dismissals: z
    .array(z.object({ title: z.string(), company: z.string(), reason: z.string().nullable() }))
    .max(30)
    .optional()
    .describe("Roles he recently dismissed and why, so scoring learns his taste."),
});
export type ScoreRequest = z.infer<typeof ScoreRequestSchema>;

export const FitSchema = z.object({
  parsed: z.object({
    title: z.string(),
    company: z.string(),
    level: z.string().describe("e.g. Director, Senior Director, Group PM, VP, Senior Manager"),
    location: z.string(),
    work_model: z.string().describe("remote, hybrid (with days if stated), or on-site"),
    comp_min: z.number().nullable().describe("Lowest posted base salary in USD, or null if not posted."),
    comp_max: z.number().nullable().describe("Highest posted base salary in USD, or null if not posted."),
    team_size: z.string().nullable().describe("Direct or indirect reports if stated, else null."),
    summary: z.string().describe("What the role owns, in one or two plain sentences."),
  }),
  fit_score: z.number().int().describe("Integer 1-10 against the anchors in the instructions."),
  verdict: z.enum(["strong", "worth_a_look", "stretch", "skip"]),
  headline: z.string().describe("One honest, constructive sentence on the fit."),
  why_you: z.array(z.string()).describe("2-4 specific reasons his background fits this role, and the angle to lead with."),
  gaps: z.array(z.string()).describe("Real gaps against the posting, each with how he could address or frame it. Empty if none."),
  checks: z.object({
    level: z.enum(["match", "above", "below", "unclear"]),
    comp: z.enum(["above_good", "between_floors", "below_ideal", "not_posted"]),
    location: z.enum(["ok", "not_ok", "unclear"]),
    domain: z.enum(["core", "adjacent", "outside"]),
  }),
  deal_breakers_hit: z.array(z.string()).describe("Any of his deal breakers this posting triggers. Empty if none."),
  score_drivers: z
    .array(
      z.object({
        factor: z.enum(["level", "comp", "location", "domain", "company", "role_scope", "requirements", "past_dismissals"]),
        effect: z.enum(["raised", "lowered", "neutral"]),
        reason: z.string().describe("One plain sentence: what in the posting, compared with which of his preferences, moved the score."),
      }),
    )
    .describe("Why the score landed where it did, one entry per factor that mattered, biggest effect first. Cover level, comp, location, domain and company at minimum."),
  preference_tips: z
    .array(z.string())
    .describe("0-2 concrete suggestions for his Preferences if this score shows his settings may not say what he means, e.g. 'If roles like this interest you, add this industry to Domains.' Empty when the settings worked."),
});
export type Fit = z.infer<typeof FitSchema>;

export type ScoreResponse = { fit: Fit; model: string; usage: { input_tokens: number; output_tokens: number } };

import type { ScannedJob } from "./jobs-util.js";
export * from "./jobs-util.js";

export const ScanRequestSchema = z.object({
  companies: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        ats: z.enum(["greenhouse", "lever", "ashby", "workday"]),
        ats_config: z.object({ slug: z.string().optional(), host: z.string().optional(), tenant: z.string().optional(), site: z.string().optional() }),
      }),
    )
    .max(40),
  titleKeywords: z.array(z.string()).max(30).optional(),
});
export type ScanRequest = z.infer<typeof ScanRequestSchema>;
export type ScanResponse = { results: { company_id: string; jobs: ScannedJob[]; scanned: number; error?: string }[] };
