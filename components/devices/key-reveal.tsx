"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, TriangleAlert } from "lucide-react";

interface KeyRevealProps {
  apiKey: string;
  macAddress: string;
  onDismiss: () => void;
}

/**
 * Shows a device API key exactly once, with a ready-to-run test command.
 * The key is never stored in readable form, so closing this loses it for good
 * (the fix is simply to rotate the key).
 */
export function KeyReveal({ apiKey, macAddress, onDismiss }: KeyRevealProps) {
  const [copied, setCopied] = useState<"key" | "curl" | null>(null);
  const origin = typeof window === "undefined" ? "https://your-travex-domain" : window.location.origin;
  const curl = `curl -X POST ${origin}/api/v1/ingest \\\n  -H "Authorization: Bearer ${apiKey}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"lat": 5.96, "lng": 10.15, "battery": 90}'`;

  async function copy(kind: "key" | "curl", value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard can be blocked; the text is selectable, so nothing is lost.
    }
  }

  return (
    <section
      aria-label="Device key"
      className="space-y-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4"
    >
      <p className="flex items-start gap-2 text-sm text-amber-200">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Copy this key now. It is shown <strong>once</strong> and cannot be recovered. If it is lost, rotate the key to get a new one.
        </span>
      </p>

      <div>
        <p className="mb-1 text-xs text-slate-400">API key for {macAddress}</p>
        <div className="flex items-center gap-2">
          <code data-testid="device-key" className="min-w-0 flex-1 select-all break-all rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-sm text-emerald-200">
            {apiKey}
          </code>
          <button
            type="button"
            onClick={() => copy("key", apiKey)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs text-slate-200 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {copied === "key" ? <Check className="size-3.5 text-emerald-300" aria-hidden="true" /> : <KeyRound className="size-3.5" aria-hidden="true" />}
            {copied === "key" ? "Copied" : "Copy key"}
          </button>
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs text-slate-400">Test it from a terminal</p>
        <div className="relative">
          <pre className="scroll-thin overflow-x-auto rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-xs leading-relaxed text-slate-300">{curl}</pre>
          <button
            type="button"
            onClick={() => copy("curl", curl)}
            aria-label="Copy test command"
            className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md border border-white/10 bg-slate-900 text-slate-300 outline-none hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {copied === "curl" ? <Check className="size-3.5 text-emerald-300" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onDismiss}
          className="h-9 rounded-lg bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300"
        >
          I have saved the key
        </button>
      </div>
    </section>
  );
}
