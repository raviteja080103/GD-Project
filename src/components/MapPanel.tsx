import { useEffect, useRef, useState } from "react";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { LocateFixed, MapPin, TriangleAlert } from "lucide-react";
import type { Garage } from "../lib/types";

const mapsKey = import.meta.env.VITE_DEMO_MODE === "true" ? "" : import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
let mapsConfigured = false;

async function loadMaps(): Promise<void> {
  if (!mapsKey) throw new Error("Add VITE_GOOGLE_MAPS_API_KEY to enable the interactive map.");
  if (!mapsConfigured) {
    setOptions({ key: mapsKey, v: "weekly", language: "en", region: "IN" });
    mapsConfigured = true;
  }
  await importLibrary("maps");
}

export async function geocodeLocation(query: string): Promise<{ lat: number; lon: number }> {
  await loadMaps();
  const { Geocoder } = await importLibrary("geocoding") as google.maps.GeocodingLibrary;
  const response = await new Geocoder().geocode({
    address: query,
    componentRestrictions: { country: "IN" },
  });
  const point = response.results[0]?.geometry.location;
  if (!point) throw new Error("We couldn’t find that location. Try a Hyderabad locality or pincode.");
  return { lat: point.lat(), lon: point.lng() };
}

interface MapPanelProps {
  garages: Garage[];
  center: { lat: number; lon: number };
  selectedGarageId: string | null;
  onSelectGarage: (garageId: string) => void;
}

export function MapPanel({ garages, center, selectedGarageId, onSelectGarage }: MapPanelProps) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<google.maps.Map | null>(null);
  const markerInstances = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const [mapError, setMapError] = useState("");

  useEffect(() => {
    if (!mapsKey || !mapElement.current) return;
    let active = true;

    async function renderMap() {
      try {
        await loadMaps();
        const [{ Map }, { AdvancedMarkerElement }] = await Promise.all([
          importLibrary("maps") as Promise<google.maps.MapsLibrary>,
          importLibrary("marker") as Promise<google.maps.MarkerLibrary>,
        ]);
        if (!active || !mapElement.current) return;

        const map = mapInstance.current ?? new Map(mapElement.current, {
          center: { lat: center.lat, lng: center.lon },
          zoom: 12,
          mapId: import.meta.env.VITE_GOOGLE_MAP_ID?.trim() || "DEMO_MAP_ID",
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
        });
        mapInstance.current = map;
        map.setCenter({ lat: center.lat, lng: center.lon });
        markerInstances.current.forEach((marker) => { marker.map = null; });
        markerInstances.current = garages.flatMap((garage) => {
          if (garage.latitude === null || garage.longitude === null) return [];
          const pin = document.createElement("div");
          pin.className = `garage-map-pin${selectedGarageId === garage.id ? " garage-map-pin-selected" : ""}`;
          pin.setAttribute("aria-label", garage.name);
          const marker = new AdvancedMarkerElement({
            map,
            position: { lat: garage.latitude, lng: garage.longitude },
            title: garage.name,
            content: pin,
          });
          marker.addListener("click", () => onSelectGarage(garage.id));
          return [marker];
        });
        setMapError("");
      } catch (reason) {
        if (active) setMapError(reason instanceof Error ? reason.message : "The Google Map could not be loaded.");
      }
    }

    void renderMap();
    return () => {
      active = false;
    };
  }, [center.lat, center.lon, garages, onSelectGarage, selectedGarageId]);

  if (mapsKey && !mapError) {
    return (
      <div className="relative h-full min-h-[310px] overflow-hidden rounded-[24px] bg-[#ececee]">
        <div ref={mapElement} className="absolute inset-0" aria-label="Map of garages with live passes" />
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-white/95 px-3 py-2 text-[10px] font-bold text-[#3d3e43] shadow-lg">
          <span className="h-2 w-2 rounded-full bg-[#ef3340]" />{garages.length} garage{garages.length === 1 ? "" : "s"} with live deals
        </div>
      </div>
    );
  }

  return (
    <div className="map-street relative h-full min-h-[310px] overflow-hidden rounded-[24px]">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_68%_36%,rgba(255,255,255,.2),transparent_35%)]" />
      <div className="absolute left-[8%] top-[15%] h-16 w-16 rounded-full border border-white/60 bg-white/35" />
      <div className="absolute bottom-[13%] right-[8%] h-24 w-24 rounded-full border border-white/60 bg-white/35" />
      {garages.slice(0, 7).map((garage, index) => {
        const left = 17 + ((index * 31 + 9) % 70);
        const top = 18 + ((index * 23 + 13) % 62);
        return (
          <button key={garage.id} onClick={() => onSelectGarage(garage.id)} className={`garage-map-fallback-pin absolute z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full py-1.5 pl-2 pr-3 shadow-lg transition ${selectedGarageId === garage.id ? "scale-110 bg-[#b51624] text-white" : "bg-white text-[#17181d] hover:scale-105"}`} style={{ left: `${left}%`, top: `${top}%` }}>
            <MapPin size={14} fill="currentColor" />
            <span className="max-w-24 truncate text-[9px] font-extrabold">{garage.name}</span>
          </button>
        );
      })}
      <div className="absolute bottom-3 left-3 right-3 z-20 flex items-start gap-2 rounded-2xl border border-white/70 bg-white/95 p-3 shadow-lg">
        {mapError ? <TriangleAlert size={16} className="mt-0.5 shrink-0 text-[#c72634]" /> : <LocateFixed size={16} className="mt-0.5 shrink-0 text-[#c72634]" />}
        <div>
          <p className="text-[11px] font-extrabold text-[#17181d]">{mapError ? "Google Maps needs setup" : "Garage map preview"}</p>
          <p className="mt-0.5 text-[10px] leading-4 text-slate-500">{mapError || "Add a restricted Maps JavaScript API key to show live Google Maps and precise garage pins."}</p>
        </div>
      </div>
    </div>
  );
}
