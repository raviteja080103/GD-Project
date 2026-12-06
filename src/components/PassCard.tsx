import { ArrowDownRight, ArrowUpRight, BadgeCheck, Sparkles } from "lucide-react";
import type { Offer } from "../lib/types";

interface PassCardProps {
  offer: Offer;
  onSelect: () => void;
  onBuy: () => void;
  selected?: boolean;
}

export function PassCard({ offer, onSelect, onBuy, selected = false }: PassCardProps) {
  const benefits = offer.benefits.slice(0, 3);

  return (
    <article className={`group w-[min(350px,86vw)] shrink-0 snap-start overflow-hidden rounded-[24px] border bg-white shadow-[0_12px_34px_rgba(14,14,18,.09)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_22px_48px_rgba(14,14,18,.15)] ${selected ? "border-[#ef3340] ring-2 ring-[#ef3340]/20" : "border-[#e8e8eb]"}`}>
      <div className="relative h-[180px] overflow-hidden bg-[#101114]">
        <img src="/images/garage-deals-hero.png" alt="" className="hero-image absolute inset-0 h-full w-full object-cover opacity-75 transition duration-500 group-hover:scale-105" loading="lazy" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#08090c]/90 via-[#08090c]/45 to-[#08090c]/10" />
        <div className="relative flex h-full flex-col justify-between p-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <span className={`rounded-full border px-3 py-1 text-[9px] font-extrabold uppercase tracking-[.16em] text-white ${offer.is_demo ? "border-amber-300/50 bg-amber-950/60" : "border-white/20 bg-black/25"}`}>{offer.is_demo ? "Demo coupon" : "Multi-garage coupon"}</span>
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[#ef3340] text-white shadow-lg shadow-red-950/30"><Sparkles size={16} /></span>
          </div>
          <div className="max-w-[84%]">
            <p className="text-[11px] font-semibold text-white/65">GARAGE DEALS COUPON</p>
            <h3 className="mt-1 font-display text-xl font-black leading-tight">{offer.title}</h3>
          </div>
          {offer.is_featured && <span className="absolute right-4 bottom-4 inline-flex items-center gap-1 rounded-full bg-[#ef3340] px-2.5 py-1 text-[9px] font-extrabold text-white"><BadgeCheck size={11} />TOP DEAL</span>}
        </div>
      </div>

      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="rounded-full bg-[#f2f2f4] px-2.5 py-1 text-[9px] font-bold text-slate-500">{offer.validity_days} days</span>
          <span className="text-[10px] font-bold text-[#5b5c62]">Use at {offer.garage_count} garage{offer.garage_count === 1 ? "" : "s"}</span>
        </div>
        <p className="mt-3 line-clamp-2 min-h-10 text-sm leading-5 text-slate-600">{offer.description}</p>

        {benefits.length > 0 && (
          <div className="mt-3 flex min-h-7 flex-wrap gap-1.5">
            {benefits.map((benefit) => (
              <span key={benefit.id} className="rounded-full bg-[#f5f5f6] px-2.5 py-1 text-[9px] font-bold text-[#42434a]">{benefit.title}</span>
            ))}
            {offer.benefits.length > benefits.length && (
              <span className="rounded-full bg-[#fff0f1] px-2.5 py-1 text-[9px] font-extrabold text-[#b61c2a]">+{offer.benefits.length - benefits.length} more</span>
            )}
          </div>
        )}

        <div className="mt-4 flex items-end justify-between border-t border-slate-100 pt-4">
          <div>
            <p className="text-[9px] font-extrabold uppercase tracking-[.14em] text-slate-400">Coupon price</p>
            <p className="mt-0.5 font-display text-2xl font-black text-[#111216]">₹{offer.price_inr.toLocaleString("en-IN")}<span className="ml-1 text-xs font-semibold text-slate-400">/ coupon</span></p>
          </div>
          <p className="text-[10px] font-semibold text-slate-400">{offer.benefits.length} benefits</p>
        </div>

        <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
          <button onClick={onBuy} className="flex items-center justify-center gap-2 rounded-xl bg-[#ef3340] px-4 py-3 text-xs font-extrabold text-white shadow-lg shadow-red-900/10 transition hover:bg-[#d92030]">
            Buy Now <ArrowDownRight size={15} />
          </button>
          <button onClick={onSelect} className="flex items-center gap-1 rounded-xl border border-[#e5e5e8] px-4 py-3 text-xs font-bold text-[#383940] transition hover:bg-[#f7f7f8]">More info <ArrowUpRight size={14} /></button>
        </div>
      </div>
    </article>
  );
}
