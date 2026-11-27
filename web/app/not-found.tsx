import Link from "next/link";

export default function NotFound() {
  return (
    <div className="auth-wrap">
      <div className="card auth-card" style={{ textAlign: "center" }}>
        <h1>Not found</h1>
        <p className="muted" style={{ marginTop: 8 }}>That page doesn&apos;t exist, or you don&apos;t have access to it.</p>
        <Link className="btn" href="/">Home</Link>
      </div>
    </div>
  );
}
