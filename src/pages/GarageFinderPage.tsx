import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowUpRight, LocateFixed, MapPin, Phone, Search } from "lucide-react";
import { MapPanel } from "../components/MapPanel";
import { api } from "../lib/api";
import { useAuth } from "../auth/AuthProvider";
import type { CatalogResponse, Garage } from "../lib/types";

const DEMO_LOCATION = { lat: 17.4238, lon: 78.4071 };
const HYDERABAD_CENTER = { lat: 17.385, lon: 78.4867 };

function directionsUrl(garage: Garage): string {
  const place = garage.latitude !== null && garage.longitude !== null
    ? `${garage.latitude},${garage.longitude}`
    : `${garage.name}, ${garage.address ?? garage.locality ?? garage.city}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`;
}

export function GarageFinderPage({ onFindCoupons }: { onFindCoupons: () => void }) {
  const { localDemoMode } = useAuth();
  const [catalog, setCatalog] = useState<CatalogResponse>({ coupons: [], nearby: [], other_garages: [], radius_km: 25 });
  const [position, setPosition] = useState<{ lat: number; lon: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState("");
  const [query, setQuery] = useState("");
  const [input, setInput] = useState("");
  const [selectedGarage, setSelectedGarage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadCatalog = useCallback(async () => {
    setError("");
    const params = new URLSearchParams({ radius_km: "25" });
    if (position) {
      params.set("lat", String(position.lat));
      params.set("lon", String(position.lon));
    }
    if (query.trim()) params.set("q", query.trim());
    try {
      setCatalog(await api<CatalogResponse>(`/catalog?${params}`));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Garages could not be loaded.");
    }
  }, [position, query]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const garages = useMemo(() => [...catalog.nearby, ...catalog.other_garages], [catalog]);
  const mapCenter = position ?? (localDemoMode ? DEMO_LOCATION : HYDERABAD_CENTER);

  const useCurrentLocation = useCallback(() => {
    setError("");
    if (localDemoMode) {
      setPosition(DEMO_LOCATION);
      setLocationLabel("Demo location · Jubilee Hills");
      setInput("");
      setQuery("");
      return;
    }
    if (!navigator.geolocation) {
      setError("Location access is unavailable. Search a Hyderabad locality instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPosition({ lat: coords.latitude, lon: coords.longitude });
        setLocationLabel("Current location");
        setQuery("");
      },
      () => setError("Could not access location. Check browser permission or search an area."),
      { timeout: 10000, maximumAge: 60000 },
    );
  }, [localDemoMode]);

  useEffect(() => {
    if (localDemoMode) {
      setPosition(DEMO_LOCATION);
      setLocationLabel("Demo location · Jubilee Hills");
      return;
    }
    if (sessionStorage.getItem("garage-deals-garages-location-asked") === "yes") return;
    sessionStorage.setItem("garage-deals-garages-location-asked", "yes");
    useCurrentLocation();
  }, [localDemoMode, useCurrentLocation]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = input.trim();
    if (!term) return;
    setBusy(true);
    setError("");
    try {
      if (localDemoMode) {
        const seeds: Record<string, { lat: number; lon: number; label: string }> = {
          "jubilee hills": { lat: 17.4238, lon: 78.4071, label: "Jubilee Hills · demo location" },
          "banjara hills": { lat: 17.4156, lon: 78.4347, label: "Banjara Hills · demo location" },
          "gachibowli": { lat: 17.4401, lon: 78.3489, label: "Gachibowli · demo location" },
          "madhapur": { lat: 17.4483, lon: 78.3915, label: "Madhapur · demo location" },
          "hitech city": { lat: 17.4435, lon: 78.3772, label: "HITEC City · demo location" },
          "hyderabad": { ...HYDERABAD_CENTER, label: "Hyderabad · demo location" },
        };
        const match = Object.keys(seeds).find((key) => key.includes(term.toLowerCase()) || term.toLowerCase().includes(key));
        if (match) {
          setPosition({ lat: seeds[match].lat, lon: seeds[match].lon });
          setLocationLabel(seeds[match].label);
          setQuery("");
        } else {
          setPosition(null);
          setQuery(term);
          setLocationLabel(`${term} · demo search`);
        }
      } else {
        const { geocodeLocation } = await import("../components/MapPanel");
        const location = await geocodeLocation(term);
        setPosition(location);
        setLocationLabel(term);
        setQuery("");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That area could not be found.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-width pb-16 pt-8 sm:pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="eyebrow text-[#cf2634]">Garage directory</p><h1 className="mt-2 font-display text-3xl font-black text-[#111216] sm:text-4xl">Find your garage.</h1><p className="mt-2 text-sm text-slate-500">See available locations, contact details, and directions.</p></div>
        <button onClick={onFindCoupons} className="rounded-full bg-[#ef3340] px-5 py-3 text-xs font-extrabold text-white">Browse coupons</button>
      </div>

      <section className="mt-6 grid gap-4 rounded-[28px] border border-[#e7e7ea] bg-white p-3 shadow-[0_14px_42px_rgba(12,12,16,.07)] lg:grid-cols-[.8fr_1.2fr] lg:p-4">
        <div className="flex flex-col justify-center rounded-[22px] bg-[#101115] p-5 text-white sm:p-7">
          <p className="eyebrow text-[#ff7079]">Nearby garage search</p>
          <h2 className="mt-2 font-display text-xl font-black sm:text-2xl">Where do you need us?</h2>
          <form onSubmit={search} className="mt-5">
            <label className="text-[10px] font-extrabold uppercase tracking-[.12em] text-white/55">Search area</label>
            <div className="mt-2 flex rounded-xl border border-white/15 bg-white/[.07] p-1.5">
              <Search size={16} className="ml-2 mt-2.5 shrink-0 text-white/40" />
              <input className="min-w-0 flex-1 border-0 bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-white/35" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Locality or pincode" />
              <button disabled={busy || !input.trim()} className="rounded-lg bg-[#ef3340] px-3 py-2 text-[10px] font-extrabold text-white">{busy ? "Searching…" : "Search"}</button>
            </div>
          </form>
          <button onClick={useCurrentLocation} className="mt-3 flex items-center gap-3 rounded-xl border border-white/15 bg-white/[.05] px-4 py-3 text-left hover:bg-white/10">
            <LocateFixed size={17} className="text-[#ff5965]" />
            <span><span className="block text-xs font-extrabold">Current location</span><span className="text-[10px] text-white/50">{localDemoMode ? "Spoofed demo location" : "Find garages within 25 km"}</span></span>
          </button>
          {locationLabel && <p className="mt-3 text-[10px] font-semibold text-[#ff9ca2]">{locationLabel}</p>}
          {error && <p role="alert" className="mt-3 rounded-lg bg-white/10 px-3 py-2 text-xs text-[#ffb9bd]">{error}</p>}
        </div>
        <div className="min-h-[300px]">
          <MapPanel garages={garages} center={mapCenter} selectedGarageId={selectedGarage} onSelectGarage={setSelectedGarage} />
        </div>
      </section>

      <div className="mt-8 flex items-end justify-between">
        <div><h2 className="font-display text-xl font-black text-[#111216]">Garages with coupons</h2><p className="mt-1 text-xs text-slate-500">{garages.length} participating location{garages.length === 1 ? "" : "s"}</p></div>
      </div>
      {garages.length === 0 && <p className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">No active garages yet. In demo mode, add an address and save it from the admin portal.</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {garages.map((garage) => (
          <article key={garage.id} className={`rounded-[22px] border bg-white p-5 shadow-sm ${selectedGarage === garage.id ? "border-[#ef3340] ring-2 ring-[#ef3340]/15" : "border-[#e8e8eb]"}`}>
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="font-display text-lg font-black text-[#17181d]">{garage.name}</h3><p className="mt-1 text-xs text-slate-500">{garage.locality || garage.city}</p>{garage.is_demo && <p className="mt-1 text-[9px] font-extrabold uppercase tracking-wide text-amber-700">Demo location · not a real service branch</p>}</div>
              <span className="rounded-full bg-[#fff0f1] px-2.5 py-1 text-[9px] font-extrabold text-[#b8212d]">{garage.offers.length} coupons</span>
            </div>
            <p className="mt-3 flex gap-2 text-xs leading-5 text-slate-600"><MapPin size={14} className="mt-0.5 shrink-0 text-[#c72634]" />{garage.address || "Address coming soon"}{garage.address?.toLowerCase().includes(garage.city.toLowerCase()) ? "" : `, ${garage.city}`}{garage.distance_km !== null ? ` · ${garage.distance_km} km` : ""}</p>
            <div className="mt-4 flex gap-2">
              {garage.phone && <a href={`tel:${garage.phone}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#e6e6e9] px-3 py-2.5 text-[10px] font-bold text-slate-600"><Phone size={13} />Contact</a>}
              <a href={directionsUrl(garage)} target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#e6e6e9] px-3 py-2.5 text-[10px] font-bold text-slate-600"><ArrowUpRight size={13} />Directions</a>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
