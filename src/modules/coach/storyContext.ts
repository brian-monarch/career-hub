import type { Story } from "@/platform/data/types";
/** What the coach and story builder see of a saved story. */
export function storyContext(s: Story) {
  return {
    title: s.title,
    headline: s.headline,
    situation: s.situation,
    tradeoffs: s.tradeoffs,
    my_decision: s.my_decision,
    action: s.action,
    result: s.result,
    metrics: s.metrics,
    reflection: s.reflection,
    archetypes: s.archetypes ?? [],
  };
}

