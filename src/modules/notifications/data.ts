import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/platform/data/supabase";
import type { NotificationRow } from "@/platform/data/types";

const KEY = ["notifications"];
const COLS = "id, kind, title, body, url, created_at, read_at";

/** Latest notifications, checked every minute while the app is open. */
export function useNotifications() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from("notifications").select(COLS).order("created_at", { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      return data as NotificationRow[];
    },
    refetchInterval: 60_000,
  });
}

/** Marks one notification read, or all of them. */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id?: string) => {
      const q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
      const { error } = await (id ? q.eq("id", id) : q);
      if (error) throw new Error(error.message);
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: KEY });
      const read_at = new Date().toISOString();
      qc.setQueryData<NotificationRow[]>(KEY, (rows) => rows?.map((n) => (n.read_at || (id && n.id !== id) ? n : { ...n, read_at })));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** Where a tapped push leads. Loaded by id, since the list on screen may be older than the push. */
export async function notificationUrl(id: string): Promise<string | null> {
  const { data } = await supabase.from("notifications").select("url").eq("id", id).maybeSingle();
  return (data?.url as string | undefined) ?? null;
}
