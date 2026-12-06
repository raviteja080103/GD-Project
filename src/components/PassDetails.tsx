import { ArrowRight, BadgeCheck, CarFront, Check, Clock3, ShieldCheck, X } from "lucide-react";
import type { Offer } from "../lib/types";
import { useModalLock } from "../hooks/useModalLock";

interface PassDetailsProps {
  offer: Offer;
  onClose: () => void;
  onBuy: () => void;
}

export function PassDetails({ offer, onClose, onBuy }: PassDetailsProps) {
  useModalLock(true);

  return (
    <div className="modal-backdrop fixed inset-0 z-40 flex items-end justify-center p-0 sm:items-center sm:p-5" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-scroll relative w-full max-w-[980px] overflow-hidden rounded-t-[26px] bg-white shadow-2xl sm:rounded-[28px]">
        <button aria-label="Close coupon details" onClick={onClose} className="absolute right-4 top-4 z-10 rounded-full bg-white/90 p-2 text-[#222328] shadow-sm">
          <X size={18} />
        </button>
        <div className="relative h-[225px] overflow-hidden bg-[#0b0c0f] sm:h-[280px]">
          <img src="/images/garage-deals-hero.png" alt="Cars outside a multi-brand automotive workshop" className="hero-image absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#08090c]/90 via-[#08090c]/60 to-[#08090c]/15" />
          <div className="absolute bottom-6 left-6 right-14 text-white sm:bottom-8 sm:left-9">
            <p className="eyebrow flex items-center gap-2 text-[#ff727b]"><span className="h-px w-6 bg-[#ef3340]" />{offer.is_demo ? "DEMO COUPON · NOT FOR LIVE PURCHASE" : "GARAGE DEALS COUPON"}</p>
            <h2 className="mt-3 max-w-2xl font-display text-3xl font-black leading-tight sm:text-4xl">{offer.title}</h2>
            <p className="mt-2 text-sm text-white/70">Choose a participating garage after you select this coupon.</p>
          </div>
          <span className="absolute right-6 top-6 rounded-full bg-[#ef3340] px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[.15em] text-white">One vehicle · {offer.validity_days} days</span>
        </div>

        <div className="grid gap-8 p-5 sm:p-8 lg:grid-cols-[1.25fr_.75fr]">
          <div>
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[.12em] text-[#c72634]"><BadgeCheck size={16} />One coupon, your choice of garage</div>
            <h3 className="mt-3 font-display text-2xl font-black text-[#111216]">Everything included.</h3>
            <p className="mt-2 text-sm leading-6 text-slate-500">{offer.description}</p>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {offer.benefits.map((benefit) => (
                <div key={benefit.id} className="flex gap-3 rounded-xl border border-[#ebebed] bg-[#fbfbfc] p-3.5">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#fff0f1] text-[#c72634]"><Check size={14} /></span>
                  <div>
                    <p className="text-sm font-bold text-[#17181d]">{benefit.title}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-500">{benefit.description || `${benefit.max_uses_per_pass} use${benefit.max_uses_per_pass === 1 ? "" : "s"} per coupon`}</p>
                  </div>
                </div>
              ))}
            </div>
            {offer.terms_and_conditions.length > 0 && (
              <details className="mt-5 rounded-2xl bg-[#f7f7f8] p-4">
                <summary className="cursor-pointer text-xs font-extrabold text-[#27282e]">Coupon terms</summary>
                <ul className="mt-3 space-y-2 text-xs leading-5 text-slate-500">
                  {offer.terms_and_conditions.map((term) => <li key={term}>• {term}</li>)}
                </ul>
              </details>
            )}
          </div>

          <aside className="self-start rounded-[22px] border border-[#ececef] bg-[#fafafb] p-5">
            <div className="flex items-center justify-between border-b border-[#e7e7e9] pb-4">
              <div><p className="text-[9px] font-extrabold uppercase tracking-[.14em] text-slate-400">Coupon price</p><p className="mt-1 font-display text-3xl font-black text-[#111216]">₹{offer.price_inr.toLocaleString("en-IN")}<span className="ml-1 text-xs font-semibold text-slate-400">/ coupon</span></p></div>
              <span className="rounded-full bg-[#ef3340] px-3 py-1 text-[9px] font-extrabold text-white">{offer.garage_count} GARAGES</span>
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs leading-5 text-slate-600"><CarFront size={16} className="shrink-0 text-[#c72634]" />Choose a participating garage and register the coupon to one vehicle at checkout.</p>
            <p className="mt-3 flex items-center gap-2 text-xs leading-5 text-slate-600"><Clock3 size={15} className="shrink-0 text-[#c72634]" />Activate eligible benefits before you arrive.</p>
            <button onClick={onBuy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#ef3340] px-4 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-red-900/10 transition hover:bg-[#d92030]">Choose a garage <ArrowRight size={16} /></button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[10px] font-medium text-slate-400"><ShieldCheck size={12} />Secure payment after garage selection</p>
          </aside>
        </div>
      </section>
    </div>
  );
}
