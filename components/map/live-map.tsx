"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Map as MapLibreMap, Popup as MapLibrePopup } from "maplibre-gl";
import { Check, Crosshair, Loader2, PenLine, Radio, Undo2, X } from "lucide-react";
import { createDrawnFenceAction } from "@/app/dashboard/geofences/actions";
import { AnimalCard } from "@/components/map/animal-card";
import { EmptyState } from "@/components/dashboard/empty-state";
import { HerdPanel } from "@/components/map/herd-panel";
import { KpiStrip } from "@/components/map/kpi-strip";
import { MapLegend, type LayerToggles } from "@/components/map/map-legend";
import { INTERACTIVE_ANIMAL_LAYER, FENCE_LAYER, installLayers, installQgisOverlay, setSourceData } from "@/components/map/map-layers";
import { useLiveSnapshot, useNow } from "@/components/map/use-live-snapshot";
import { buildRing, type Vertex } from "@/lib/map/draw";
import { animalsToGeoJSON, boundsOf, fencesToGeoJSON, trackToGeoJSON } from "@/lib/map/geojson";
import { DEFAULT_CENTER, DEFAULT_ZOOM, buildStyle, qgisOverlayTileUrl, readMapConfig } from "@/lib/map/style";
import type { LiveSnapshot, MapAnimal } from "@/lib/map/types";
import { cn } from "@/lib/utils";
import type { FeatureCollection } from "geojson";

const ANIMAL_LAYERS = ["animals-halo", "animals-pulse", "animals-selected", "animals-dot", "animals-label"];
const FENCE_LAYERS = ["fences-fill", "fences-glow", "fences-line", "fences-line-inactive"];

/** Room to leave around the herd so nothing hides under the floating panels. */
function fitPadding(panelOpen: boolean): { top: number; bottom: number; left: number; right: number } {
  const wide = typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
  const tall = typeof window !== "undefined" && window.innerHeight >= 700;
  return { top: tall ? 200 : 150, bottom: tall ? 140 : 100, left: wide && panelOpen ? 370 : 90, right: 110 };
}

type Mode = "idle" | "drawing" | "naming";

interface LiveMapProps {
  initial: LiveSnapshot;
  canEdit: boolean;
  canLoadSample: boolean;
}

const mapConfig = readMapConfig();
const qgisTiles = qgisOverlayTileUrl(mapConfig.qgisOverlayLayers);

export function LiveMap({ initial, canEdit, canLoadSample }: LiveMapProps) {
  const router = useRouter();
  const { snapshot, link, lastOkAt, refresh } = useLiveSnapshot(initial);
  const now = useNow(5000);

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const hoverPopupRef = useRef<MapLibrePopup | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showTrail, setShowTrail] = useState(false);
  const [trail, setTrail] = useState<Array<{ lng: number; lat: number }>>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [toggles, setToggles] = useState<LayerToggles>({ fences: true, animals: true });
  const [satellite, setSatellite] = useState(false);

  const [mode, setMode] = useState<Mode>("idle");
  const [vertices, setVertices] = useState<Vertex[]>([]);
  const [cursor, setCursor] = useState<Vertex | null>(null);
  const [drawMessage, setDrawMessage] = useState<string | null>(null);
  const [fenceName, setFenceName] = useState("");
  const [fenceType, setFenceType] = useState<"KEEP_IN" | "KEEP_OUT">("KEEP_IN");
  const [saving, startSaving] = useTransition();

  // Event handlers are registered once, so they read the latest state through refs.
  const live = useRef({ mode, selectedId, animals: snapshot.animals, panelOpen });
  live.current = { mode, selectedId, animals: snapshot.animals, panelOpen };
  const verticesRef = useRef<Vertex[]>([]);
  verticesRef.current = vertices;

  const selected = useMemo(
    () => snapshot.animals.find((animal) => animal.id === selectedId) ?? null,
    [snapshot.animals, selectedId],
  );

  // ── Map creation ───────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | null = null;

    void (async () => {
      const maplibre = await import("maplibre-gl");
      if (cancelled || !containerRef.current) return;
      // Served from /public by scripts/copy-map-worker.mjs: the bundler moves MapLibre's
      // main file, so the library cannot find its own worker.
      maplibre.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      try {
        map = new maplibre.Map({
          container: containerRef.current,
          style: buildStyle(mapConfig, "dark"),
          center: DEFAULT_CENTER,
          zoom: DEFAULT_ZOOM,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          maxZoom: 19,
        });
      } catch (error) {
        console.error("map failed to start", error);
        setMapError("The map could not start. Your browser needs WebGL enabled.");
        return;
      }

      map.touchZoomRotate.disableRotation();
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
      map.addControl(new maplibre.ScaleControl({ unit: "metric" }), "bottom-right");
      mapRef.current = map;

      const hover = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 14 });
      hoverPopupRef.current = hover;

      // A style change (basemap switch) wipes custom layers, so install them on every style load.
      map.on("style.load", () => {
        installLayers(map!, !mapConfig.styleUrl && mapConfig.glyphsUrl !== null);
        installQgisOverlay(map!, qgisTiles);
        setMapReady(true);
      });

      map.on("click", (event) => {
        const state = live.current;
        if (state.mode === "drawing") {
          setVertices((current) => [...current, [event.lngLat.lng, event.lngLat.lat]]);
          setDrawMessage(null);
          return;
        }
        if (state.mode === "naming") return;

        const animalHit = map!.queryRenderedFeatures(event.point, { layers: [INTERACTIVE_ANIMAL_LAYER] })[0];
        if (animalHit) {
          setSelectedId(String(animalHit.properties?.id ?? ""));
          return;
        }
        const fenceHit = map!.queryRenderedFeatures(event.point, { layers: [FENCE_LAYER] })[0];
        if (fenceHit) {
          const body = document.createElement("div");
          const title = document.createElement("strong");
          title.textContent = String(fenceHit.properties?.name ?? "Fence");
          const detail = document.createElement("div");
          detail.className = "text-slate-400";
          detail.textContent = fenceHit.properties?.type === "KEEP_OUT" ? "Keep-out zone" : "Keep-in paddock";
          body.append(title, detail);
          new maplibre.Popup({ closeButton: false, offset: 8 }).setLngLat(event.lngLat).setDOMContent(body).addTo(map!);
          return;
        }
        setSelectedId(null);
      });

      map.on("dblclick", (event) => {
        if (live.current.mode !== "drawing") return;
        event.preventDefault();
        // The two clicks of a double-click each added a point at the same spot: keep one.
        setVertices((current) => (current.length >= 2 ? current.slice(0, -1) : current));
        setMode("naming");
      });

      map.on("mousemove", (event) => {
        const state = live.current;
        if (state.mode === "drawing") {
          setCursor([event.lngLat.lng, event.lngLat.lat]);
          return;
        }
        const hit = map!.queryRenderedFeatures(event.point, { layers: [INTERACTIVE_ANIMAL_LAYER] })[0];
        map!.getCanvas().style.cursor = hit ? "pointer" : "";
        if (hit) {
          const label = document.createElement("span");
          label.textContent = `${String(hit.properties?.tag ?? "")}${hit.properties?.name ? ` · ${String(hit.properties.name)}` : ""}`;
          const coordinates = (hit.geometry as GeoJSON.Point).coordinates as [number, number];
          hover.setLngLat(coordinates).setDOMContent(label).addTo(map!);
        } else {
          hover.remove();
        }
      });

      if (process.env.NODE_ENV !== "production") Object.assign(window, { __travexMap: map });
    })();

    return () => {
      cancelled = true;
      hoverPopupRef.current?.remove();
      map?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // ── Data → map sources ────────────────────────────────────────────────────
  const visibleAnimals = snapshot.animals;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    setSourceData(map, "animals", animalsToGeoJSON(visibleAnimals, selectedId));
    setSourceData(map, "fences", fencesToGeoJSON(snapshot.fences));
    setSourceData(map, "trail", trackToGeoJSON(showTrail && selectedId ? trail : []));
  }, [mapReady, visibleAnimals, snapshot.fences, selectedId, showTrail, trail]);

  // Layer visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const id of ANIMAL_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", toggles.animals ? "visible" : "none");
    for (const id of FENCE_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", toggles.fences ? "visible" : "none");
  }, [mapReady, toggles]);

  // Basemap switch.
  const firstBase = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (firstBase.current) {
      firstBase.current = false;
      return;
    }
    map.setStyle(buildStyle(mapConfig, satellite ? "satellite" : "dark"));
  }, [satellite, mapReady]);

  // Fit the view to the herd the first time there is something to show (on load, or
  // after the first animal or fence is added to an empty workspace).
  const fittedToData = useRef(false);
  const fitToData = useCallback((animate: boolean) => {
    const map = mapRef.current;
    if (!map) return false;
    const box = boundsOf(live.current.animals, snapshot.fences);
    if (!box) return false;
    map.fitBounds(
      [[box.minLng, box.minLat], [box.maxLng, box.maxLat]],
      { padding: fitPadding(live.current.panelOpen), maxZoom: 16, duration: animate ? 800 : 0 },
    );
    return true;
  }, [snapshot.fences]);
  useEffect(() => {
    if (!mapReady || fittedToData.current) return;
    fittedToData.current = fitToData(false);
  }, [mapReady, fitToData, snapshot.animals.length, snapshot.fences.length]);

  // Open the herd list by default on wide screens.
  useEffect(() => {
    setPanelOpen(window.matchMedia("(min-width: 1024px)").matches);
  }, []);

  // ── Breach pulse ─────────────────────────────────────────────────────────
  const hasBreach = snapshot.animals.some((animal) => animal.status === "breach");
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !hasBreach) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let last = 0;
    const loop = (time: number): void => {
      frame = requestAnimationFrame(loop);
      if (time - last < 33 || !map.getLayer("animals-pulse")) return;
      last = time;
      const t = (time % 1600) / 1600;
      map.setPaintProperty("animals-pulse", "circle-radius", 8 + t * 20);
      map.setPaintProperty("animals-pulse", "circle-stroke-opacity", 0.7 * (1 - t));
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [mapReady, hasBreach]);

  // ── Trail of the selected animal ─────────────────────────────────────────
  const selectedPing = selected?.lastPingAt ?? null;
  useEffect(() => {
    if (!showTrail || !selectedId) {
      setTrail([]);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/map/track?animalId=${encodeURIComponent(selectedId)}&hours=24`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const body = (await response.json()) as { points: Array<{ lng: number; lat: number }> };
        setTrail(body.points);
      } catch {
        // Aborted or offline: keep whatever trail is shown.
      }
    })();
    return () => controller.abort();
  }, [showTrail, selectedId, selectedPing]);

  // ── Drawing ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const features: FeatureCollection["features"] = [];
    if (mode !== "idle" && vertices.length > 0) {
      const path = mode === "drawing" && cursor ? [...vertices, cursor] : vertices;
      if (vertices.length >= 3) {
        features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[...vertices, vertices[0]!]] } });
      }
      if (path.length >= 2) features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: path } });
      vertices.forEach((vertex, index) =>
        features.push({ type: "Feature", properties: { first: index === 0 }, geometry: { type: "Point", coordinates: vertex } }),
      );
    }
    setSourceData(map, "draw", { type: "FeatureCollection", features });
  }, [mapReady, mode, vertices, cursor]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (mode === "drawing") {
      map.doubleClickZoom.disable();
      map.getCanvas().style.cursor = "crosshair";
    } else {
      map.doubleClickZoom.enable();
      if (mode === "idle") map.getCanvas().style.cursor = "";
    }
  }, [mapReady, mode]);

  const cancelDrawing = useCallback(() => {
    setMode("idle");
    setVertices([]);
    setCursor(null);
    setDrawMessage(null);
    setFenceName("");
  }, []);

  const finishDrawing = useCallback(() => {
    const check = buildRing(verticesRef.current);
    if (!check.ok) {
      setDrawMessage(check.message);
      return;
    }
    setDrawMessage(null);
    setCursor(null);
    setMode("naming");
  }, []);

  const undoVertex = useCallback(() => {
    setVertices((current) => current.slice(0, -1));
    setDrawMessage(null);
  }, []);

  useEffect(() => {
    if (mode !== "drawing") return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") cancelDrawing();
      else if (event.key === "Enter") finishDrawing();
      else if (event.key === "Backspace" || event.key === "Delete") undoVertex();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, cancelDrawing, finishDrawing, undoVertex]);

  function saveFence(): void {
    startSaving(async () => {
      const result = await createDrawnFenceAction({ name: fenceName, type: fenceType, vertices });
      if (!result.ok) {
        setDrawMessage(result.message);
        return;
      }
      cancelDrawing();
      await refresh();
      router.refresh();
    });
  }

  // ── Selection helpers ────────────────────────────────────────────────────
  const centerOn = useCallback((animal: MapAnimal) => {
    mapRef.current?.flyTo({ center: [animal.lng, animal.lat], zoom: Math.max(mapRef.current.getZoom(), 15.5), speed: 1.4 });
  }, []);

  function selectAnimal(animal: MapAnimal): void {
    setSelectedId(animal.id);
    centerOn(animal);
    if (window.matchMedia("(max-width: 639px)").matches) setPanelOpen(false);
  }

  const isEmpty = snapshot.animals.length === 0 && snapshot.fences.length === 0 && snapshot.unlocated === 0;
  const secondsSince = Math.max(0, Math.round((now.getTime() - lastOkAt) / 1000));

  return (
    <div
      data-testid="live-map"
      data-map-ready={mapReady}
      data-animals={snapshot.animals.length}
      data-fences={snapshot.fences.length}
      data-mode={mode}
      className="relative isolate min-h-[36rem] flex-1 overflow-hidden bg-slate-950"
    >
      {/* MapLibre gives its container `position: relative`, which would cancel `absolute inset-0`,
          so the sized wrapper and the container MapLibre owns are separate elements. */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="h-full w-full" aria-label="Interactive map of the herd" role="application" />
      </div>

      {mapError ? (
        <div role="alert" className="glass absolute left-1/2 top-1/2 z-20 w-80 -translate-x-1/2 -translate-y-1/2 p-5 text-center text-sm text-slate-300">
          {mapError}
        </div>
      ) : null}

      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col gap-3 p-3 sm:p-4">
        <KpiStrip summary={snapshot.summary} />

        <div className="flex min-h-0 flex-1 items-start justify-between gap-3">
          <div className="flex max-h-full min-h-0 flex-col">
            <HerdPanel
              animals={snapshot.animals}
              unlocated={snapshot.unlocated}
              selectedId={selectedId}
              now={now}
              open={panelOpen}
              onToggle={() => setPanelOpen((open) => !open)}
              onSelect={selectAnimal}
            />
          </div>

          <div className="flex min-w-0 flex-col items-end gap-3">
            <p
              role="status"
              className={cn(
                "glass pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 text-xs",
                link === "live" ? "text-emerald-300" : "text-amber-300",
              )}
            >
              <Radio className={cn("size-3.5", link === "live" && "animate-pulse")} aria-hidden="true" />
              {link === "live" ? `Live · updated ${secondsSince} s ago` : link === "signed_out" ? "Signed out" : "Reconnecting…"}
            </p>
            {selected && mode === "idle" ? (
              <AnimalCard
                animal={selected}
                now={now}
                showTrail={showTrail}
                onToggleTrail={() => setShowTrail((value) => !value)}
                onCenter={() => centerOn(selected)}
                onClose={() => setSelectedId(null)}
              />
            ) : null}
          </div>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <MapLegend
              toggles={toggles}
              onToggle={(key) => setToggles((current) => ({ ...current, [key]: !current[key] }))}
              satelliteAvailable={mapConfig.satelliteUrl !== null && !mapConfig.styleUrl}
              satellite={satellite}
              onToggleSatellite={() => setSatellite((value) => !value)}
            />
            <div className="pointer-events-auto flex gap-2">
              <button
                type="button"
                onClick={() => fitToData(true)}
                className="glass inline-flex h-10 items-center gap-2 px-3 text-sm text-slate-200 outline-none hover:bg-slate-900/80 focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Crosshair className="size-4" aria-hidden="true" /> Fit herd
              </button>
              {canEdit && mode === "idle" ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setVertices([]);
                    setMode("drawing");
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-2xl border border-cyan-400/40 bg-cyan-400/15 px-3 text-sm font-medium text-cyan-100 shadow-lg shadow-cyan-500/10 outline-none backdrop-blur-xl hover:bg-cyan-400/25 focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  <PenLine className="size-4" aria-hidden="true" /> Draw fence
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {mode === "drawing" ? (
        <div role="region" aria-label="Drawing a fence" className="glass pointer-events-auto absolute left-1/2 top-24 z-20 flex w-[min(92vw,34rem)] -translate-x-1/2 flex-wrap items-center gap-3 p-3">
          <p className="min-w-0 flex-1 text-sm text-slate-200">
            Click the map to place corners. <span className="text-slate-500">Enter finishes · Esc cancels · Backspace undoes</span>
            <span className="ml-2 rounded-full bg-white/10 px-2 py-0.5 text-xs tabular-nums">{vertices.length} pts</span>
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={undoVertex} disabled={vertices.length === 0} aria-label="Undo last point" className="inline-flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-40">
              <Undo2 className="size-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={finishDrawing} disabled={vertices.length < 3} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-40">
              <Check className="size-4" aria-hidden="true" /> Finish
            </button>
            <button type="button" onClick={cancelDrawing} aria-label="Cancel drawing" className="inline-flex size-9 items-center justify-center rounded-lg border border-white/10 text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {drawMessage ? <p role="alert" className="basis-full text-sm text-red-300">{drawMessage}</p> : null}
        </div>
      ) : null}

      {mode === "naming" ? (
        <form
          aria-label="Save fence"
          onSubmit={(event) => {
            event.preventDefault();
            saveFence();
          }}
          className="glass pointer-events-auto absolute left-1/2 top-24 z-20 w-[min(92vw,26rem)] -translate-x-1/2 space-y-3 p-4"
        >
          <h2 className="text-sm font-semibold text-white">Save this fence</h2>
          <div className="space-y-1.5">
            <label htmlFor="drawn-fence-name" className="text-xs text-slate-400">Name</label>
            <input
              id="drawn-fence-name"
              value={fenceName}
              onChange={(event) => setFenceName(event.target.value)}
              maxLength={80}
              required
              autoFocus
              placeholder="North paddock"
              className="h-10 w-full rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20"
            />
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-slate-400">Rule</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["KEEP_IN", "Keep in", "Alert when animals leave"],
                  ["KEEP_OUT", "Keep out", "Alert when animals enter"],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={cn(
                    "cursor-pointer rounded-lg border p-2.5 text-sm",
                    fenceType === value ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-100" : "border-white/10 text-slate-300 hover:bg-white/5",
                  )}
                >
                  <input type="radio" name="drawn-fence-type" value={value} checked={fenceType === value} onChange={() => setFenceType(value)} className="sr-only" />
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-slate-400">{hint}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {drawMessage ? <p role="alert" className="text-sm text-red-300">{drawMessage}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setMode("drawing")} className="h-9 rounded-lg border border-white/10 px-3 text-sm text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">
              Back
            </button>
            <button type="button" onClick={cancelDrawing} className="h-9 rounded-lg border border-white/10 px-3 text-sm text-slate-300 outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">
              Discard
            </button>
            <button type="submit" disabled={saving || fenceName.trim() === ""} className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-500 px-4 text-sm font-medium text-slate-950 outline-none hover:bg-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-60">
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} Save fence
            </button>
          </div>
        </form>
      ) : null}

      {isEmpty ? (
        <div className="pointer-events-none absolute inset-x-4 top-[55%] z-10 flex -translate-y-1/2 justify-center">
          <EmptyState canLoadSample={canLoadSample} />
        </div>
      ) : null}
    </div>
  );
}
