import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/platform/data/supabase";
export { addRule, RULES_HEADING } from "@shared/voice";

async function userId() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Not signed in.");
  return data.session.user.id;
}

/** Saves the voice guide and/or writing samples without touching the rest of his profile. */
export function useSaveVoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { voice_guide?: string | null; voice_samples?: string | null }) => {
      const { error } = await supabase.from("search_profile").upsert({ user_id: await userId(), ...v });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["search_profile"] }),
  });
}
