import Link from "next/link";

export default function NotFound() {
  return (
    <section className="empty">
      <h1>Page not found</h1>
      <p>
        Go back to <Link href="/reports">Reports</Link> or <Link href="/blueprint">Blueprints</Link>.
      </p>
    </section>
  );
}
