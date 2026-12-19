import { Component, type ReactNode } from "react";

/**
 * Catches a crash in one page so the rest of the app keeps working.
 * Also covers a page chunk that fails to load after a new deploy: Reload fetches the new one.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card mx-auto mt-10 max-w-md p-6" role="alert">
        <p className="text-stone-100">This page hit a problem.</p>
        <p className="mt-1 text-sm text-stone-400">{this.state.error.message || "Something went wrong."}</p>
        <button
          className="mt-4 cursor-pointer rounded-md bg-sage-400 px-3 py-1.5 text-sm text-navy-950 hover:bg-sage-300"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}

export function PageLoading() {
  return <p className="animate-fade pt-2 text-sm text-stone-400">Loading…</p>;
}
