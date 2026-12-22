import { useEffect, useState } from "react";
import { Button } from "@/platform/ui/Button";
import { checkPush, turnOffPush, turnOnPush, type PushState } from "@/platform/data/push";
import { Card } from "@/platform/ui/primitives";

const NOTE: Record<PushState, string> = {
  on: "This device gets a push for each of these. Nothing rings between 9 PM and 7 AM Central; it waits for the morning.",
  off: "Get a push on this device for new roles, company emails, status changes and follow-ups. Quiet from 9 PM to 7 AM Central.",
  "install-first": "On iPhone, add Career Hub to your Home Screen first (Share, then Add to Home Screen). Open it from there and turn on push.",
  blocked: "Push is blocked for Career Hub. Allow it in this device's notification settings, then come back.",
  unsupported: "This browser can't receive push notifications. Everything still shows up in this list.",
};

export function PushCard() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkPush()
      .then(setState)
      .catch((e: Error) => {
        setState("off");
        setError(e.message);
      });
  }, []);

  async function run(change: () => Promise<PushState>) {
    setBusy(true);
    setError(null);
    try {
      setState(await change());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!state) return null;
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="max-w-xl">
          <p className="font-medium text-stone-100">Push on this device{state === "on" && <span className="ml-2 font-mono text-xs text-sage-300">on</span>}</p>
          <p className="mt-1 text-sm text-stone-400">{NOTE[state]}</p>
        </div>
        {state === "off" && <Button disabled={busy} onClick={() => run(turnOnPush)}>{busy ? "Turning on…" : "Turn on push"}</Button>}
        {state === "on" && (
          <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await turnOffPush(); return "off"; })}>Turn off</Button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-terracotta-300">{error}</p>}
    </Card>
  );
}
