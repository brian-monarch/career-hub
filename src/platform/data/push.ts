import { callApi } from "./api";

/** What this device can do. iPhone allows web push only for an app opened from the Home Screen. */
export type PushState = "unsupported" | "install-first" | "blocked" | "off" | "on";

const API = "/api/notifications";
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as { standalone?: boolean }).standalone);

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array) {
  const x = new Uint8Array(a ?? new ArrayBuffer(0));
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

function saveDevice(sub: PushSubscription, fresh: boolean) {
  const keys = sub.toJSON().keys ?? {};
  return callApi(API, { op: "on", endpoint: sub.endpoint, p256dh: keys.p256dh ?? "", auth: keys.auth ?? "", fresh });
}

const publicKey = async () => keyBytes((await callApi<{ publicKey: string }>(API, { op: "key" })).publicKey);

async function subscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function checkPush(): Promise<PushState> {
  // Before "unsupported": Safari on iPhone has no PushManager until the app is on the Home Screen.
  if (isIos() && !installed()) return "install-first";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const sub = await subscription();
  if (!sub) return "off";
  if (!sameKey(sub.options.applicationServerKey, await publicKey())) {
    // Signed with an old key, so nothing can reach it. Start over.
    await sub.unsubscribe();
    return "off";
  }
  // Saved again on every visit, in case the server dropped this device.
  await saveDevice(sub, false);
  return "on";
}

/** Must run from a tap: browsers refuse the permission question otherwise. */
export async function turnOnPush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== "granted") return Notification.permission === "denied" ? "blocked" : "off";
  const applicationServerKey = await publicKey();
  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  await saveDevice(sub, true);
  return "on";
}

export async function turnOffPush(): Promise<void> {
  const sub = await subscription();
  if (!sub) return;
  await sub.unsubscribe();
  await callApi(API, { op: "off", endpoint: sub.endpoint });
}
