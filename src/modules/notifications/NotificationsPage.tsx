import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { NotificationRow } from "@/platform/data/types";
import { Button } from "@/platform/ui/Button";
import { Empty, PageHeader } from "@/platform/ui/primitives";
import { notificationUrl, useMarkRead, useNotifications } from "./data";
import { PushCard } from "./PushCard";

const KIND: Record<NotificationRow["kind"], { label: string; tone: string }> = {
  jobs: { label: "New roles", tone: "text-sage-300" },
  email: { label: "Company email", tone: "text-steel-300" },
  status: { label: "Status change", tone: "text-brass-300" },
  task: { label: "To do", tone: "text-terracotta-300" },
};

const when = (iso: string) => {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(undefined, today ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export function NotificationsPage() {
  const { data = [], isLoading, error } = useNotifications();
  const { mutate: markRead } = useMarkRead();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const opening = params.get("open");

  // A tapped push lands here: mark it read and go to what it's about.
  useEffect(() => {
    if (!opening) return;
    let left = false;
    markRead(opening);
    notificationUrl(opening)
      .catch(() => null)
      .then((url) => !left && navigate(url ?? "/notifications", { replace: true }));
    return () => {
      left = true;
    };
  }, [opening, markRead, navigate]);
  if (opening) return null;

  const unread = data.some((n) => !n.read_at);
  return (
    <div className="max-w-3xl">
      <PageHeader title="Notifications">
        {unread && <Button variant="secondary" onClick={() => markRead(undefined)}>Mark all read</Button>}
      </PageHeader>
      <PushCard />
      {error && <p className="text-sm text-terracotta-300">Notifications didn&apos;t load: {error.message}</p>}
      {!isLoading && !error && !data.length && (
        <Empty title="Nothing yet">New roles, company emails, status changes and follow-ups will show up here.</Empty>
      )}
      {data.length > 0 && (
        <ul className="card divide-y divide-stone-700/60 overflow-hidden">
          {data.map((n) => (
            <li key={n.id}>
              <Link to={n.url} onClick={() => !n.read_at && markRead(n.id)} className="flex gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-navy-800/60">
                <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? "" : "bg-terracotta-400"}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className={KIND[n.kind].tone}>{KIND[n.kind].label}</span>
                    <time dateTime={n.created_at} className="shrink-0 font-mono text-stone-500">{when(n.created_at)}</time>
                  </div>
                  <p className={`mt-0.5 text-sm ${n.read_at ? "text-stone-400" : "font-medium text-stone-100"}`}>
                    {n.title}
                    {!n.read_at && <span className="sr-only"> (unread)</span>}
                  </p>
                  {n.body && <p className="mt-0.5 text-sm text-stone-400">{n.body}</p>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
