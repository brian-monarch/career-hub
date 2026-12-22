import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
// Fonts are bundled with the app (no third-party font requests). Latin subset only.
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-600.css";
import "./index.css";
import { AuthProvider, useAuth } from "@/platform/auth/AuthProvider";
import { LoginPage, SetupNeeded } from "@/platform/auth/LoginPage";
import { supabaseConfigured } from "@/platform/data/supabase";
import { AppShell } from "@/platform/ui/AppShell";
import { HOME_PATH, modules } from "@/modules/registry";

const NotificationsPage = lazy(() => import("@/modules/notifications/NotificationsPage").then((m) => ({ default: m.NotificationsPage })));

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

function App() {
  const { session, loading } = useAuth();
  if (!supabaseConfigured) return <SetupNeeded />;
  if (loading) return <div className="min-h-screen" />;
  if (!session) return <LoginPage />;
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to={HOME_PATH} replace />} />
        {modules.map((m) => (
          <Route key={m.path} path={m.path} element={m.element} />
        ))}
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="*" element={<Navigate to={HOME_PATH} replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
