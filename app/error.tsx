"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="share-page">
      <h1>Something went wrong</h1>
      <p className="muted">The page could not be loaded. Your saved requests are not affected.</p>
      <button className="button" onClick={reset}>Try again</button>
    </main>
  );
}
