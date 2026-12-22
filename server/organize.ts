import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { GROUPS, isSorted, writePlaces } from "../shared/watchlist.js";

const MODEL = "claude-opus-5-5";
const MAX_PER_RUN = 60;

/** What a company needs to be filed on the Watchlist page. Shared with company suggestions. */
export const FilingFields = {
  group: z.enum(GROUPS).describe("The industry group he would look under for this company."),
  twin_cities: z.boolean().describe("True only if it has its headquarters or a real corporate office in the Minneapolis-St. Paul area. Stores, warehouses, airports and field sales do not count."),
  us_remote: z.boolean().describe("True only if it is known to hire corporate or product roles that are fully remote in the US. Hybrid does not count. False when unsure."),
};

export const FILING_RULES = `Groups are by what the company mainly does for customers. Use these rules for close calls:
- Sports, Golf & Outdoor wins over Retail for sporting goods stores, athletic and golf brands, and outdoor equipment
- Ad Tech & Retail Media covers ad platforms, retail media, marketing technology, and shopper data businesses that sell media
- Data & Analytics is for data platforms and analytics products sold to businesses
- Delivery & Marketplaces is for apps that connect buyers with shoppers, drivers or couriers
- Software & Fintech is for other business software and financial products
- Other only when nothing else fits`;

const OrganizeSchema = z.object({
  companies: z.array(z.object({ n: z.number().int().describe("The company's number from the list."), ...FilingFields })),
});

export type OrganizeResult = { organized: number; remaining: number };

/** Gives watchlist companies without a group or location tags both. Anything already set, by him or earlier, is kept. */
export async function organizeCompanies(db: SupabaseClient, userId: string): Promise<OrganizeResult> {
  const { data, error } = await db
    .from("companies")
    .select("id, name, careers_url, segment, location_policy")
    .eq("user_id", userId)
    .eq("watchlist", true)
    .order("name");
  if (error) throw new Error(error.message);
  const unsorted = (data ?? []).filter((c) => !isSorted(c));
  const batch = unsorted.slice(0, MAX_PER_RUN);
  if (!batch.length) return { organized: 0, remaining: 0 };

  const res = await new Anthropic().beta.messages.parse({
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    max_tokens: 16000,
    output_config: { effort: "low", format: betaZodOutputFormat(OrganizeSchema) },
    system: `You file companies on one person's job-search watchlist. He wants Twin Cities or fully remote work, so a wrong location tag costs him time: be conservative. File every company in the list.\n${FILING_RULES}`,
    messages: [{ role: "user", content: batch.map((c, i) => `${i + 1}. ${c.name}${c.careers_url ? ` (${c.careers_url})` : ""}`).join("\n") }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("Couldn't sort the companies. Try again later.");

  const saved = new Set<string>();
  for (const f of res.parsed_output.companies) {
    const c = batch[f.n - 1];
    if (!c || saved.has(c.id)) continue;
    const { error: upErr } = await db
      .from("companies")
      .update({
        segment: (GROUPS as readonly string[]).includes(c.segment ?? "") ? c.segment : f.group,
        location_policy: c.location_policy ?? writePlaces({ local: f.twin_cities, remote: f.us_remote }),
      })
      .eq("id", c.id)
      .eq("user_id", userId);
    if (upErr) throw new Error(upErr.message);
    saved.add(c.id);
  }
  return { organized: saved.size, remaining: unsorted.length - saved.size };
}
