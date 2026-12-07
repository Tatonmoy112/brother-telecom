import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
export default function NotFound() {
  return (
    <div className="empty">
      <BrandLogo symbol className="standalone-logo" />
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
