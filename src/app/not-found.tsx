import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col justify-center gap-4 px-6 py-10 text-center">
      <h1 className="text-[40px]">Nothing here.</h1>
      <p className="text-mute">This page doesn&apos;t exist, or it isn&apos;t yours to see.</p>
      <Link className="btn-main" href="/">
        Go home
      </Link>
    </main>
  );
}
