import { useEffect, useMemo, useState } from "react";
import { ArrowRight, MapPin, Phone, Search, X } from "lucide-react";
import { api } from "../lib/api";
import type { CatalogResponse, Garage, Offer } from "../lib/types";
import { useModalLock } from "../hooks/useModalLock";

interface GaragePickerDialogProps {
  offer: Offer;
  garages: Garage[];
  onClose: () => void;
  onSelect: (garage: Garage) => void;
}

function directionsUrl(garage: Garage): string {
  const place = garage.latitude !== null && garage.longitude !== null
    ? `${garage.latitude},${garage.longitude}`
    : `${garage.name}, ${garage.address ?? garage.locality ?? garage.city}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`;
}

export function GaragePickerDialog({ offer, garages, onClose, onSelect }: GaragePickerDialogProps) {
  useModalLock(true);
  const [query, setQuery] = useState("");
  const [availableGarages, setAvailableGarages] = useState(garages);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<CatalogResponse>("/catalog")
      .then((catalog) => {
        if (active) setAvailableGarages([...catalog.nearby, ...catalog.other_garages]);
      })
      .catch((reason: unknown) => {
        if (active) {
          setAvailableGarages(garages);
          setError(reason instanceof Error ? reason.message : "Participating garages could not be loaded.");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const available = useMemo(() => {
    const text = query.trim().toLocaleLowerCase();
    return availableGarages
      .filter((garage) => garage.offers.some((item) => item.id === offer.id))
      .filter((garage) => !text || `${garage.name} ${garage.locality ?? ""} ${garage.address ?? ""}`.toLocaleLowerCase().includes(text))
      .sort((a, b) => (a.distance_km ?? Number.MAX_SAFE_INTEGER) - (b.distance_km ?? Number.MAX_SAFE_INTEGER));
  }, [availableGarages, offer.id, query]);

  return (
    <div className="modal-backdrop fixed inset-0 z-[45] flex items-end justify-center p-0 sm:items-center sm:p-5" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-scroll relative w-full max-w-[650px] overflow-hidden rounded-t-[26px] bg-white shadow-2xl sm:rounded-[28px]">
        <div className="bg-[#0b0c0f] px-5 py-5 text-white sm:px-7">
          <button aria-label="Close garage selection" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white/80 hover:bg-white/20"><X size={17} /></button>
          <p className="eyebrow text-[#ff747d]">{offer.is_demo ? "DEMO COUPON" : "COUPON"} · {offer.title}</p>
          <div className="mt-2 flex items-end justify-between gap-3 pr-9">
            <div><h2 className="font-display text-2xl font-black">Choose your garage</h2><p className="mt-1 text-xs text-white/60">This coupon works at any participating location.</p></div>
            <span className="font-display text-xl font-black text-[#ff5965]">₹{offer.price_inr.toLocaleString("en-IN")}</span>
          </div>
        </div>
        <div className="p-4 sm:p-6">
          <label className="relative block">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="field !pl-10" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search garage or area" />
          </label>
          {offer.is_demo && <p className="mt-2 text-[10px] font-bold text-amber-700">Demo locations are approximate and for preview only.</p>}
          {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <div className="mt-4 max-h-[52vh] space-y-2 overflow-auto overscroll-contain pr-1">
            {loading && <p className="rounded-xl bg-[#f7f7f8] px-4 py-8 text-center text-sm text-slate-500">Loading participating garages…</p>}
            {available.map((garage) => (
              <article key={garage.id} className="rounded-2xl border border-[#e7e7ea] bg-white p-4 transition hover:border-[#ed9ca2] hover:bg-[#fffafa]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-base font-black text-[#17181d]">{garage.name}</h3>
                    {garage.is_demo && <p className="mt-0.5 text-[9px] font-extrabold uppercase text-amber-700">Demo location · not a real service branch</p>}
                    <p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-slate-500"><MapPin size={14} className="mt-0.5 shrink-0 text-[#ce2634]" />{garage.address || garage.locality}{garage.address?.toLowerCase().includes(garage.city.toLowerCase()) ? "" : `, ${garage.city}`}{garage.distance_km !== null ? ` · ${garage.distance_km} km` : ""}</p>
                  </div>
                  <span className="rounded-full bg-[#f3f3f5] px-2.5 py-1 text-[9px] font-extrabold text-slate-500">{garage.offers.length} coupon{garage.offers.length === 1 ? "" : "s"}</span>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  {garage.phone ? <a href={`tel:${garage.phone}`} className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600"><Phone size={13} />{garage.phone}</a> : <span className="text-[11px] text-slate-400">{garage.is_demo ? "Demo contact unavailable" : "Contact unavailable"}</span>}
                  <div className="flex gap-2">
                    <a href={directionsUrl(garage)} target="_blank" rel="noreferrer" className="rounded-lg border border-[#e5e5e8] px-3 py-2 text-[10px] font-bold text-slate-600 hover:bg-[#f6f6f7]">Directions</a>
                    <button onClick={() => onSelect(garage)} className="flex items-center gap-1 rounded-lg bg-[#ef3340] px-3 py-2 text-[10px] font-extrabold text-white hover:bg-[#d92030]">Select <ArrowRight size={13} /></button>
                  </div>
                </div>
              </article>
            ))}
            {!loading && available.length === 0 && !error && <p className="rounded-xl bg-[#f7f7f8] px-4 py-8 text-center text-sm text-slate-500">No participating garages match that search.</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
