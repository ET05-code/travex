"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, PawPrint } from "lucide-react";
import { loadSampleHerdAction } from "@/app/dashboard/actions";

interface EmptyStateProps {
  /** Sample data is a development aid: the server decides whether to offer it. */
  canLoadSample: boolean;
}

export function EmptyState({ canLoadSample }: EmptyStateProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleLoad(): void {
    setError(null);
    startTransition(async () => {
      const result = await loadSampleHerdAction();
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="pointer-events-auto max-w-sm rounded-xl border border-white/10 bg-slate-900/85 p-6 text-center backdrop-blur-md">
      <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-300 ring-1 ring-emerald-400/20">
        <PawPrint className="size-5" aria-hidden="true" />
      </span>
      <h2 className="text-base font-semibold text-white">Your workspace is empty</h2>
      <p className="mt-1.5 text-sm text-slate-400">
        Animals, trackers and fences you add will appear on this map.
        {canLoadSample ? " Load a sample herd to explore the platform, or start with your own data." : ""}
      </p>
      <p className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
        <Link href="/dashboard/devices" className="text-emerald-300 hover:underline">Register a tracker</Link>
        <Link href="/dashboard/livestock" className="text-emerald-300 hover:underline">Add an animal</Link>
      </p>
      {canLoadSample ? (
        <button
          type="button"
          onClick={handleLoad}
          disabled={pending}
          className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none transition-colors hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60"
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {pending ? "Loading sample herd…" : "Load sample herd"}
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
