"use client";

import { useActionState, useState, useTransition, type FormEvent } from "react";
import { Check, Copy, Loader2, Network, Plus, TriangleAlert } from "lucide-react";
import { createGatewayAction, revokeGatewayAction } from "@/app/dashboard/devices/gateway-actions";
import { GATEWAY_INITIAL, type GatewayActionState } from "@/app/dashboard/devices/state";
import { formatAgo } from "@/lib/devices/status";

export interface GatewayRow {
  id: string;
  kind: "TRACCAR" | "CHIRPSTACK";
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

const inputClass =
  "h-10 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20";

const KIND_LABEL = { TRACCAR: "Traccar", CHIRPSTACK: "ChirpStack (LoRaWAN)" } as const;

/** Ready-to-paste configuration for the bridge. */
function setupSnippet(kind: "TRACCAR" | "CHIRPSTACK", origin: string, key: string): string {
  if (kind === "TRACCAR") {
    return [
      "<!-- traccar.xml -->",
      "<entry key='forward.enable'>true</entry>",
      "<entry key='forward.type'>json</entry>",
      `<entry key='forward.url'>${origin}/api/v1/adapters/traccar</entry>`,
      `<entry key='forward.header'>Authorization: Bearer ${key}</entry>`,
    ].join("\n");
  }
  return [
    "ChirpStack > Application > Integrations > HTTP",
    "  Payload encoding:   JSON",
    `  Event endpoint URL: ${origin}/api/v1/adapters/chirpstack`,
    `  Header (if offered): Authorization: Bearer ${key}`,
    "",
    "If your ChirpStack has no header option, use this URL instead",
    "(URLs appear in access logs, so prefer the header):",
    `  ${origin}/api/v1/adapters/chirpstack?key=${key}`,
  ].join("\n");
}

function CreatedKey({ state, onDone }: { state: GatewayActionState; onDone: () => void }) {
  const [copied, setCopied] = useState<"key" | "setup" | null>(null);
  const origin = typeof window === "undefined" ? "https://your-travex-domain" : window.location.origin;
  const key = state.apiKey ?? "";
  const snippet = setupSnippet(state.kind ?? "TRACCAR", origin, key);

  async function copy(which: "key" | "setup", value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard may be blocked; the text is selectable.
    }
  }

  return (
    <section aria-label="Connection key" className="space-y-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4">
      <p className="flex items-start gap-2 text-sm text-amber-200">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Copy this key now. It is shown <strong>once</strong>. If it is lost, revoke the connection and create a new one.
        </span>
      </p>
      <div className="flex items-center gap-2">
        <code data-testid="gateway-key" className="min-w-0 flex-1 select-all break-all rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-sm text-emerald-200">{key}</code>
        <button type="button" onClick={() => copy("key", key)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs text-slate-200 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">
          {copied === "key" ? <Check className="size-3.5 text-emerald-300" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
          {copied === "key" ? "Copied" : "Copy key"}
        </button>
      </div>
      <div>
        <p className="mb-1 text-xs text-slate-400">
          Paste into {KIND_LABEL[state.kind ?? "TRACCAR"]}. Register each tracker here first, using the same ID the bridge reports
          ({state.kind === "CHIRPSTACK" ? "its DevEUI" : "Traccar's “identifier”, usually the IMEI"}).
        </p>
        <div className="relative">
          <pre className="scroll-thin overflow-x-auto rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-xs leading-relaxed text-slate-300">{snippet}</pre>
          <button type="button" onClick={() => copy("setup", snippet)} aria-label="Copy setup" className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md border border-white/10 bg-slate-900 text-slate-300 outline-none hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-emerald-400">
            {copied === "setup" ? <Check className="size-3.5 text-emerald-300" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
          </button>
        </div>
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={onDone} className="h-9 rounded-lg bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300">I have saved the key</button>
      </div>
    </section>
  );
}

function RevokeButton({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<GatewayActionState, FormData>(revokeGatewayAction, GATEWAY_INITIAL);
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} aria-label={`Revoke ${name}`} className="h-8 rounded-md px-2 text-xs text-red-300 outline-none hover:bg-red-500/10 focus-visible:ring-2 focus-visible:ring-red-400">Revoke</button>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-2 text-xs">
      <input type="hidden" name="gatewayId" value={id} />
      <span className="text-red-200">The bridge stops working.</span>
      <button type="submit" disabled={pending} className="h-8 rounded-md bg-red-500 px-2.5 font-medium text-white outline-none hover:bg-red-400 focus-visible:ring-2 focus-visible:ring-red-300 disabled:opacity-60">
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : "Revoke"}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="h-8 rounded-md border border-white/10 px-2.5 text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">Cancel</button>
      {!state.ok && state.message ? <span role="alert" className="text-red-300">{state.message}</span> : null}
    </form>
  );
}

export function GatewayPanel({ gateways, canEdit, now }: { gateways: GatewayRow[]; canEdit: boolean; now: string }) {
  const [state, formAction] = useActionState<GatewayActionState, FormData>(createGatewayAction, GATEWAY_INITIAL);
  const [pending, startTransition] = useTransition();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const nowDate = new Date(now);
  const active = gateways.filter((g) => !g.revokedAt);
  const revealing = state.ok && state.apiKey && dismissed !== state.apiKey;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <section aria-labelledby="gateways-heading" className="space-y-3 rounded-xl border border-white/10 bg-slate-950/60 p-4 backdrop-blur">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-8 items-center justify-center rounded-lg bg-sky-400/10 text-sky-300"><Network className="size-4" aria-hidden="true" /></span>
        <div>
          <h2 id="gateways-heading" className="text-sm font-semibold text-white">Bridges (Traccar, LoRaWAN)</h2>
          <p className="text-xs text-slate-400">
            Already run a Traccar server or a ChirpStack network? Connect it once here and every tracker it knows can report to Travex.
          </p>
        </div>
      </div>

      {revealing ? <CreatedKey state={state} onDone={() => setDismissed(state.apiKey ?? null)} /> : null}

      {canEdit ? (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <label htmlFor="gw-kind" className="text-xs text-slate-400">Bridge</label>
            <select id="gw-kind" name="kind" defaultValue="TRACCAR" className={inputClass}>
              <option value="TRACCAR">Traccar</option>
              <option value="CHIRPSTACK">ChirpStack (LoRaWAN)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="gw-name" className="text-xs text-slate-400">Name</label>
            <input id="gw-name" name="name" required minLength={2} maxLength={80} placeholder="Main Traccar server" className={inputClass} />
          </div>
          <button type="submit" disabled={pending} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-sky-500 px-4 text-sm font-medium text-slate-950 outline-none transition-colors hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-60">
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
            Create connection
          </button>
        </form>
      ) : null}
      {!state.ok && state.message ? <p role="alert" className="text-sm text-red-300">{state.message}</p> : null}

      {active.length > 0 ? (
        <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
          {active.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
              <span className="text-slate-100">
                {g.name} <span className="ml-1 rounded-full bg-white/5 px-2 py-0.5 text-xs text-slate-400">{KIND_LABEL[g.kind]}</span>
              </span>
              <span className="text-xs text-slate-500">
                <span className="font-mono">{g.keyPrefix}…</span>
                {" · "}
                {g.lastUsedAt ? `last used ${formatAgo(g.lastUsedAt, nowDate)}` : "not used yet"}
              </span>
              {canEdit ? <RevokeButton id={g.id} name={g.name} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-500">No bridges connected yet.</p>
      )}
    </section>
  );
}
