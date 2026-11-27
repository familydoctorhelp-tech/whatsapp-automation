"use client";
// Generic error screen for the dashboards (database errors, failed actions).
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <h2>Something went wrong</h2>
        <p className="muted" style={{ marginTop: 8 }}>{error.message || "Unexpected error."}</p>
        {error.digest && <p className="small muted mono">Ref: {error.digest}</p>}
        <div className="actions"><button className="btn primary" onClick={reset}>Try again</button><a className="btn" href="/">Home</a></div>
      </div>
    </div>
  );
}
