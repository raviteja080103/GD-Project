import { ArrowRight, CarFront, MapPin, Sparkles } from "lucide-react";
import type { Garage, Offer } from "../lib/types";

interface GarageCouponCardProps {
  garage: Garage;
  offer: Offer;
  onBuy: () => void;
  onDetails: () => void;
}

export function GarageCouponCard({ garage, offer, onBuy, onDetails }: GarageCouponCardProps) {
  return (
    <article className="group w-[min(360px,88vw)] shrink-0 snap-start overflow-hidden rounded-[22px] border border-[#e7e7ea] bg-white shadow-[0_12px_34px_rgba(14,14,18,.07)] transition hover:-translate-y-1 hover:shadow-[0_20px_44px_rgba(14,14,18,.13)]">
      <div className="relative h-36 overflow-hidden bg-[#101115]">
        <img src="/images/garage-deals-hero.png" alt="" className="absolute inset-0 h-full w-full object-cover opacity-65 transition duration-500 group-hover:scale-105" loading="lazy" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#08090c]/90 via-[#08090c]/50 to-transparent" />
        <div className="relative flex h-full flex-col justify-between p-4 text-white">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full border border-white/20 bg-black/30 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[.13em]">Garage coupon</span>
            <span className="rounded-full bg-[#ef3340] px-2.5 py-1 text-[9px] font-extrabold">{offer.validity_days} DAYS</span>
          </div>
          <div>
            <p className="flex items-center gap-1 text-[10px] font-semibold text-white/65"><MapPin size={11} />{garage.locality || garage.city}{garage.distance_km !== null ? ` · ${garage.distance_km} km` : ""}</p>
            <h3 className="mt-1 truncate font-display text-base font-black">{offer.title}</h3>
          </div>
        </div>
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-extrabold text-[#17181d]">{garage.name}{garage.is_demo ? " · DEMO" : ""}</p>
            <p className="mt-1 line-clamp-2 min-h-8 text-xs leading-4 text-slate-500">{offer.description}</p>
          </div>
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#fff0f1] text-[#c72634]"><Sparkles size={15} /></span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {offer.benefits.slice(0, 3).map((benefit) => <span key={benefit.id} className="rounded-full bg-[#f4f4f6] px-2 py-1 text-[9px] font-bold text-[#4c4d53]">{benefit.title}</span>)}
          {offer.benefits.length > 3 && <span className="rounded-full bg-[#fff0f1] px-2 py-1 text-[9px] font-extrabold text-[#b8212d]">+{offer.benefits.length - 3} more</span>}
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
          <p className="font-display text-xl font-black text-[#111216]">₹{offer.price_inr.toLocaleString("en-IN")}<span className="ml-1 text-[10px] font-semibold text-slate-400">/ coupon</span></p>
          <p className="flex items-center gap-1 text-[9px] font-bold text-slate-400"><CarFront size={12} />One vehicle</p>
        </div>
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <button onClick={onBuy} className="flex items-center justify-center gap-2 rounded-lg bg-[#ef3340] px-3 py-2.5 text-[11px] font-extrabold text-white hover:bg-[#d92030]">Buy Now <ArrowRight size={14} /></button>
          <button onClick={onDetails} className="rounded-lg border border-[#e5e5e8] px-3 py-2.5 text-[10px] font-bold text-slate-600 hover:bg-[#f7f7f8]">Details</button>
        </div>
      </div>
    </article>
  );
}
