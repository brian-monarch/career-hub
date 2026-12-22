export type Story = {
  id: string;
  title: string;
  pillar: string | null;
  situation: string | null;
  task: string | null;
  action: string | null;
  result: string | null;
  metrics: string | null;
  my_decision: string | null;
  headline: string | null;
  tradeoffs: string | null;
  reflection: string | null;
  archetypes: string[];
  script: string | null;
  probes: { probe: string; defense: string[] }[] | null;
  level_read: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
};

export type StoryInput = Omit<Story, "id" | "created_at" | "updated_at">;

export type Take = {
  id: string;
  session_id: string | null;
  question_text: string;
  story_id: string | null;
  is_probe: boolean;
  transcript: string;
  duration_s: number | null;
  words_per_min: number | null;
  filler_count: number | null;
  we_count: number | null;
  i_count: number | null;
  created_at: string;
};

export type FeedbackRow = {
  id: string;
  take_id: string;
  overall: number | null;
  score_structure: number | null;
  score_specificity: number | null;
  score_impact: number | null;
  score_ownership: number | null;
  score_relevance: number | null;
  score_length: number | null;
  rubric_version: number | null;
  s2_leveling: number | null;
  s2_structure: number | null;
  s2_rigor: number | null;
  s2_ownership: number | null;
  s2_presence: number | null;
  verdict: string | null;
  level_read: string | null;
  detail: unknown;
  model: string | null;
  created_at: string;
};

export type TakeWithFeedback = Take & { feedback: FeedbackRow[] };

export const STAGES = ["identified", "networking", "applied", "interviewing", "offer", "rejected"] as const;
export const ARCHIVE_STAGES = ["withdrawn", "closed"] as const;
export type Stage = (typeof STAGES)[number] | (typeof ARCHIVE_STAGES)[number];

export type Company = {
  id: string;
  name: string;
  /** Industry group on the Watchlist page. See shared/watchlist.ts for this and location_policy. */
  segment: string | null;
  location_policy: string | null;
  watchlist: boolean;
  careers_url: string | null;
  ats: "greenhouse" | "lever" | "ashby" | "workday" | "other" | null;
  ats_config: { slug?: string; host?: string; tenant?: string; site?: string } | null;
  last_scanned_at: string | null;
  notes: string | null;
  origin: "manual" | "suggested";
  suggest_reason: string | null;
  suggested_at: string | null;
};

export type Posting = {
  id: string;
  company_id: string | null;
  title: string;
  level: string | null;
  url: string | null;
  comp_min: number | null;
  comp_max: number | null;
  location: string | null;
  source: string | null;
  fit_score: number | null;
  fit_rationale: string | null;
  fit_detail: unknown;
  description: string | null;
  stage: Stage;
  stage_changed_at: string;
  notes: string | null;
  created_at: string;
  companies: { name: string } | null;
};

export type JobMatch = {
  id: string;
  company_id: string | null;
  company_name: string;
  source: string;
  external_id: string | null;
  title: string;
  url: string | null;
  location: string | null;
  posted_at: string | null;
  /** Not loaded in lists (it can be 60,000 characters); see description_len and loadDescription. */
  description?: string | null;
  /** Length of the description, from a generated column. */
  description_len?: number;
  comp_min: number | null;
  comp_max: number | null;
  fit_score: number | null;
  fit_summary: string | null;
  fit_detail: unknown;
  status: "held" | "new" | "promoted" | "dismissed";
  triage_score: number | null;
  released_at: string | null;
  via: string | null;
  dismiss_reason: string | null;
  posting_id: string | null;
  found_at: string;
};

export type NotificationRow = {
  id: string;
  kind: "jobs" | "email" | "status" | "task";
  title: string;
  body: string | null;
  url: string;
  created_at: string;
  read_at: string | null;
};

/** A follow-up is an interactions row with a next action and a due date. */
export type FollowUp = { id: string; posting_id: string | null; next_action: string; next_action_due: string };

export type SearchProfileRow = {
  headline: string | null;
  target_titles: string[];
  target_levels: string[];
  domains: string[];
  locations: string[];
  remote_ok: boolean;
  max_travel_pct: number | null;
  comp_floor_ideal: number | null;
  comp_floor_good: number | null;
  must_haves: string | null;
  deal_breakers: string | null;
  boosts: string | null;
  /** New roles released into the review queue per day. */
  daily_new_limit?: number;
  /** Lowest fit score a role needs to be released. */
  release_min_score?: number;
  /** How he writes: guide + excerpts of his own writing, sent with every tailoring request. */
  voice_guide?: string | null;
  voice_samples?: string | null;
  /** His lane, spike, signature proof points, risks to answer and wording limits. Sent with every draft and review. */
  positioning?: string | null;
  coach_notes?: string | null;
};

export type FeedRun = {
  id: string;
  trigger: "schedule" | "manual";
  started_at: string;
  finished_at: string | null;
  companies_scanned: number;
  found: number;
  added: number;
  duplicates: number;
  too_old: number;
  scored: number;
  triaged: number;
  released: number;
  pruned: number;
  sources: Record<string, number>;
  errors: string[];
};
