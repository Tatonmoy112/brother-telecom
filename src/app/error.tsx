"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="empty">
      <h1>We couldn’t open this view</h1>
      <p>Your saved workspace data is still in this browser.</p>
      <button
        className="btn btn-primary"
        onClick={reset}
        style={{ marginTop: 20 }}
      >
        Try again
      </button>
    </div>
  );
}
