import Link from "next/link";
export default function NotFound() {
  return (
    <div className="empty">
      <h1>Page not found</h1>
      <p>Choose a page from your shop workspace.</p>
      <Link
        href="/dashboard"
        className="btn btn-primary"
        style={{ marginTop: 20 }}
      >
        Open dashboard
      </Link>
    </div>
  );
}
