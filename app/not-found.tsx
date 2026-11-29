import Link from "next/link";

export default function NotFound() {
  return (
    <main className="share-page">
      <h1>Page not found</h1>
      <p className="muted">The page or video you asked for does not exist.</p>
      <Link className="button" href="/dashboard">Go to dashboard</Link>
    </main>
  );
}
