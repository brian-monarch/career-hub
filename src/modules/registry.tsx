import { lazy, type ReactNode } from "react";

// Each page is its own chunk, loaded the first time it is opened.
const CoachPage = lazy(() => import("@/modules/coach/CoachPage").then((m) => ({ default: m.CoachPage })));
const ProgressPage = lazy(() => import("@/modules/coach/ProgressPage").then((m) => ({ default: m.ProgressPage })));
const StoriesPage = lazy(() => import("@/modules/stories/StoriesPage").then((m) => ({ default: m.StoriesPage })));
const ApplyPage = lazy(() => import("@/modules/apply/ApplyPage").then((m) => ({ default: m.ApplyPage })));
const LibraryPage = lazy(() => import("@/modules/library/LibraryPage").then((m) => ({ default: m.LibraryPage })));
const HomePage = lazy(() => import("@/modules/search/HomePage").then((m) => ({ default: m.HomePage })));
const DiscoverPage = lazy(() => import("@/modules/search/DiscoverPage").then((m) => ({ default: m.DiscoverPage })));
const PipelinePage = lazy(() => import("@/modules/search/PipelinePage").then((m) => ({ default: m.PipelinePage })));
const WatchlistPage = lazy(() => import("@/modules/search/WatchlistPage").then((m) => ({ default: m.WatchlistPage })));
const PreferencesPage = lazy(() => import("@/modules/search/PreferencesPage").then((m) => ({ default: m.PreferencesPage })));

/**
 * Each job to be done is a module with its own folder under src/modules.
 * Modules share auth, data and the design system from src/platform, and can be
 * split into their own app later without touching the others.
 */
export type HubModule = {
  path: string;
  label: string;
  group: "Search" | "Apply" | "Prepare";
  status: "live" | "soon";
  element: ReactNode;
};

export const HOME_PATH = "/home";

export const modules: HubModule[] = [
  { path: "/home", label: "This week", group: "Search", status: "live", element: <HomePage /> },
  { path: "/discover", label: "Discover", group: "Search", status: "live", element: <DiscoverPage /> },
  { path: "/pipeline", label: "Pipeline", group: "Search", status: "live", element: <PipelinePage /> },
  { path: "/watchlist", label: "Watchlist", group: "Search", status: "live", element: <WatchlistPage /> },
  { path: "/preferences", label: "Preferences", group: "Search", status: "live", element: <PreferencesPage /> },
  { path: "/apply", label: "Tailor resume", group: "Apply", status: "live", element: <ApplyPage /> },
  { path: "/library", label: "Library", group: "Apply", status: "live", element: <LibraryPage /> },
  { path: "/coach", label: "Mock interview", group: "Prepare", status: "live", element: <CoachPage /> },
  { path: "/stories", label: "Story bank", group: "Prepare", status: "live", element: <StoriesPage /> },
  { path: "/progress", label: "Progress", group: "Prepare", status: "live", element: <ProgressPage /> },
];
