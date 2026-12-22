"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="login"><h1>This page did not load</h1><p>Your saved data is safe.</p><button className="btn main" onClick={reset}>Try again</button></main>;
}
