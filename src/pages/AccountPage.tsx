import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CarFront, Check, Clock3, Download, LoaderCircle, MapPin, Phone, QrCode, RefreshCw, ShieldCheck, TicketCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "../lib/api";
import type { Purchase } from "../lib/types";
import { useAuth } from "../auth/AuthProvider";

function scanUrl(token: string): string {
  return `${window.location.origin}/scan?token=${encodeURIComponent(token)}`;
}

function dateLabel(value: string | null): string {
  if (!value) return "Payment pending";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function directionsUrl(purchase: Purchase): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(purchase.garage_address ?? purchase.garage_name)}`;
}

interface RedemptionRequestResult {
  id: string;
  requested_at: string;
  email_status: string;
  whatsapp_status: string;
  email_error?: string | null;
  whatsapp_error?: string | null;
}

function PassPurchaseCard({ purchase, onRefresh }: { purchase: Purchase; onRefresh: () => void }) {
  const { localDemoMode } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [redemptionRequest, setRedemptionRequest] = useState<RedemptionRequestResult | null>(purchase.latest_redemption_request);

  useEffect(() => {
    setRedemptionRequest(purchase.latest_redemption_request);
  }, [purchase.latest_redemption_request]);

  const openVisit = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      await api<{ visit_id: string }>(`/purchases/${purchase.id}/visits`, { method: "POST" });
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start a visit.");
    } finally {
      setBusy(false);
    }
  }, [purchase.id, onRefresh]);

  const closeVisit = useCallback(async () => {
    if (!purchase.open_visit_id) return;
    setBusy(true);
    setError("");
    try {
      await api(`/visits/${purchase.open_visit_id}/close`, { method: "POST" });
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not close the visit.");
    } finally {
      setBusy(false);
    }
  }, [purchase.open_visit_id, onRefresh]);

  const activate = useCallback(async (entitlementId: string) => {
    if (!purchase.open_visit_id) return;
    setBusy(true);
    setError("");
    try {
      await api(`/visits/${purchase.open_visit_id}/activate`, {
        method: "POST",
        body: JSON.stringify({ entitlement_id: entitlementId }),
      });
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not activate this benefit.");
    } finally {
      setBusy(false);
    }
  }, [purchase.open_visit_id, onRefresh]);

  const requestRedemption = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const request = await api<RedemptionRequestResult>(`/purchases/${purchase.id}/redeem`, { method: "POST" });
      setRedemptionRequest(request);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The garage could not be notified.");
    } finally {
      setBusy(false);
    }
  }, [purchase.id, onRefresh]);

  const retryNotifications = useCallback(async () => {
    if (!redemptionRequest) return;
    setBusy(true);
    setError("");
    try {
      const request = await api<RedemptionRequestResult>(`/redemption-requests/${redemptionRequest.id}/retry`, { method: "POST" });
      setRedemptionRequest(request);
      onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Garage notifications could not be retried.");
    } finally {
      setBusy(false);
    }
  }, [onRefresh, redemptionRequest]);

  const activeRedemptions = purchase.redemptions.filter((item) => item.status === "active");
  const expired = purchase.valid_until ? new Date(purchase.valid_until) < new Date() : false;
  const remainingUses = purchase.entitlements
    .filter((entitlement) => entitlement.is_redeemable)
    .reduce((sum, entitlement) => sum + Math.max(0, entitlement.quantity_total - entitlement.quantity_used), 0);
  const passState = purchase.status !== "paid" ? "inactive" : expired ? "expired" : remainingUses === 0 ? "used" : "redeemable";
  const canRequestRedemption = purchase.status === "paid" && !expired && remainingUses > 0;
  const requestIsRecent = redemptionRequest ? Date.now() - new Date(redemptionRequest.requested_at).getTime() < 24 * 60 * 60 * 1000 : false;

  return (
    <article className={`overflow-hidden rounded-[24px] border shadow-[0_8px_28px_rgba(15,15,20,.05)] ${passState === "redeemable" ? "border-[#b8dfc2] bg-[#f7fcf8]" : passState === "expired" || passState === "used" ? "border-[#f0c2c6] bg-[#fff7f7]" : "border-[#e7e7ea] bg-white"}`}>
      <div className="grid lg:grid-cols-[1fr_auto]">
        <div className="p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-extrabold uppercase tracking-[.12em] ${passState === "redeemable" ? "bg-[#e6f5eb] text-[#16723a]" : passState === "expired" || passState === "used" ? "bg-[#ffe8e9] text-[#b32633]" : "bg-slate-100 text-slate-500"}`}>
                {passState === "redeemable" ? <Check size={12} /> : <Clock3 size={12} />}
                {passState === "inactive" ? purchase.status.replaceAll("_", " ") : passState}
              </span>
              <h3 className="mt-3 font-display text-xl font-extrabold text-ink">{purchase.offer_title}</h3>
              <p className="mt-1 text-sm text-slate-500">{purchase.garage_name}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-400">Pass ID</p>
              <p className="mt-1 font-mono text-sm font-bold text-ink">{purchase.coupon_id}</p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 rounded-2xl bg-[#f7f8f3] p-4 sm:grid-cols-3">
            <div className="flex items-center gap-2.5">
              <CarFront size={17} className="text-[#66834e]" />
              <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Vehicle</p><p className="font-mono text-sm font-bold tracking-wider text-ink">{purchase.vehicle_registration}</p></div>
            </div>
            <div className="flex items-center gap-2.5">
              <CalendarDays size={16} className="text-[#66834e]" />
              <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Purchased</p><p className="text-sm font-bold text-ink">{dateLabel(purchase.purchased_at)}</p></div>
            </div>
            <div className="flex items-center gap-2.5">
              <Clock3 size={16} className="text-[#66834e]" />
              <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Valid until</p><p className={`text-sm font-bold ${expired ? "text-red-600" : "text-ink"}`}>{dateLabel(purchase.valid_until)}</p></div>
            </div>
          </div>

          {purchase.status === "paid" && (
            <div className="mt-4 rounded-2xl border border-[#e8e8eb] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-slate-400">Garage contact</p>
                  <p className="mt-1 text-xs font-bold text-[#17181d]">{purchase.garage_address || purchase.garage_name}</p>
                </div>
                <div className="flex gap-2">
                  <a href={directionsUrl(purchase)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg border border-[#e5e5e8] px-3 py-2 text-[10px] font-extrabold text-[#33343a] hover:bg-[#f7f7f8]"><MapPin size={13} />Directions</a>
                  {purchase.garage_phone && <a href={`tel:${purchase.garage_phone}`} className="flex items-center gap-1.5 rounded-lg border border-[#e5e5e8] px-3 py-2 text-[10px] font-extrabold text-[#33343a] hover:bg-[#f7f7f8]"><Phone size={13} />Call</a>}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div>
                  <p className="text-sm font-extrabold text-[#17181d]">Planning a visit?</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Redeem to notify the garage by email and WhatsApp. They’ll expect you within the next 24 hours.</p>
                </div>
                {canRequestRedemption && (
                  <button disabled={busy || requestIsRecent} onClick={() => void requestRedemption()} className="rounded-xl bg-[#ef3340] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#d92030] disabled:opacity-50">
                    {busy ? "Sending…" : requestIsRecent ? "Request sent" : "Redeem pass"}
                  </button>
                )}
              </div>
              {redemptionRequest && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 text-[10px] font-bold">
                  <span className={`rounded-full px-2.5 py-1 ${redemptionRequest.email_status === "sent" ? "bg-[#e6f5eb] text-[#16723a]" : "bg-amber-50 text-amber-800"}`}>Email: {localDemoMode && redemptionRequest.email_status === "not_configured" ? "demo (not sent)" : redemptionRequest.email_status.replaceAll("_", " ")}</span>
                  <span className={`rounded-full px-2.5 py-1 ${redemptionRequest.whatsapp_status === "sent" ? "bg-[#e6f5eb] text-[#16723a]" : "bg-amber-50 text-amber-800"}`}>WhatsApp: {localDemoMode && redemptionRequest.whatsapp_status === "not_configured" ? "demo (not sent)" : redemptionRequest.whatsapp_status.replaceAll("_", " ")}</span>
                  {(redemptionRequest.email_status !== "sent" || redemptionRequest.whatsapp_status !== "sent") && (
                    <button disabled={busy} onClick={() => void retryNotifications()} className="rounded-full px-2 py-1 text-[#bd202e] underline decoration-dotted underline-offset-2">Retry notifications</button>
                  )}
                </div>
              )}
            </div>
          )}

          {purchase.status === "paid" && (
            <div className="mt-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h4 className="flex items-center gap-2 font-display text-base font-extrabold text-ink"><TicketCheck size={17} className="text-[#66834e]" /> Your benefits</h4>
                  <p className="mt-1 text-xs text-slate-500">Activate the benefits you plan to use before visiting the garage.</p>
                </div>
                {!purchase.open_visit_id && !expired && (
                  <button disabled={busy} onClick={openVisit} className="rounded-xl bg-ink px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#26372c]">
                    {busy ? "Starting…" : "Start a visit"}
                  </button>
                )}
              </div>
              {purchase.open_visit_id && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f1f7e9] px-4 py-3 text-xs font-semibold text-[#4f6c39]">
                  <span className="flex items-center gap-2"><ShieldCheck size={15} /> Visit started · choose up to two benefits to activate.</span>
                  <button disabled={busy} onClick={() => void closeVisit()} className="rounded-lg border border-[#d5e2c9] bg-white/70 px-3 py-1.5 text-[10px] font-bold text-[#4f6c39] hover:bg-white">End visit</button>
                </div>
              )}
              <div className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-100">
                {purchase.entitlements.map((entitlement) => {
                  const activated = activeRedemptions.filter((redemption) => redemption.entitlement_id === entitlement.id);
                  const remaining = Math.max(0, entitlement.quantity_total - entitlement.quantity_used);
                  return (
                    <div key={entitlement.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-ink">{entitlement.title_snapshot}</p>
                        <p className="mt-1 text-xs text-slate-500">{entitlement.is_redeemable ? `${remaining} of ${entitlement.quantity_total} use${entitlement.quantity_total === 1 ? "" : "s"} remaining` : "Subject to eligibility and provider terms · no QR activation"}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {activated.map((redemption) => (
                          <div key={redemption.id} className="flex items-center gap-2 rounded-lg bg-white p-2 ring-1 ring-[#e4e9df]">
                            <QRCodeSVG value={scanUrl(redemption.token)} size={42} level="M" />
                            <span className="max-w-24 text-[10px] font-bold leading-4 text-[#527a2e]">Ready to scan</span>
                          </div>
                        ))}
                        {purchase.open_visit_id && entitlement.is_redeemable && remaining > 0 && !expired && (
                          <button disabled={busy} onClick={() => void activate(entitlement.id)} className="rounded-lg border border-[#dce4d4] px-3 py-2 text-xs font-bold text-[#4f6c39] transition hover:bg-[#f1f7e9]">
                            {busy ? "Working…" : "Activate"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
              <p className="mt-3 text-xs leading-5 text-slate-400">Each activated QR is a one-time staff verification. Never share a pass QR publicly.</p>
            </div>
          )}

          {purchase.status === "paid" && purchase.terms_and_conditions.length > 0 && (
            <details className="mt-5 border-t border-slate-100 pt-4">
              <summary className="cursor-pointer text-xs font-bold text-slate-500">View pass terms</summary>
              <ul className="mt-3 space-y-1.5 text-xs leading-5 text-slate-500">
                {purchase.terms_and_conditions.map((term) => <li key={term}>• {term}</li>)}
              </ul>
            </details>
          )}
        </div>

        {purchase.status === "paid" && purchase.qr_token && (
          <aside className="flex flex-col items-center justify-center border-t border-slate-100 bg-[#fbfcf9] p-5 lg:w-[210px] lg:border-l lg:border-t-0">
            <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
              <QRCodeSVG value={scanUrl(purchase.qr_token)} size={132} level="M" includeMargin />
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-ink"><QrCode size={14} /> Garage verification</p>
            <p className="mt-1 max-w-[170px] text-center text-[10px] leading-4 text-slate-400">Staff can scan this pass to verify your vehicle and validity.</p>
            <button onClick={() => window.print()} className="mt-4 flex items-center gap-2 rounded-lg border border-[#dfe5da] px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-white">
              <Download size={14} /> Print / save as PDF
            </button>
            <div className="print-only print-pass mt-5 w-full rounded-2xl border border-slate-200 p-6 text-left">
              <p className="eyebrow text-[#628148]">Garage Deals · Digital pass</p>
              <h2 className="mt-3 font-display text-2xl font-extrabold">{purchase.offer_title}</h2>
              <p className="mt-1 text-sm">{purchase.garage_name}</p>
              <div className="mt-5 grid grid-cols-2 gap-3 border-y border-slate-200 py-4 text-sm">
                <div><p className="text-xs text-slate-500">Pass ID</p><p className="font-mono font-bold">{purchase.coupon_id}</p></div>
                <div><p className="text-xs text-slate-500">Vehicle registration</p><p className="font-mono font-bold">{purchase.vehicle_registration}</p></div>
                <div><p className="text-xs text-slate-500">Purchased</p><p className="font-semibold">{dateLabel(purchase.purchased_at)}</p></div>
                <div><p className="text-xs text-slate-500">Valid until</p><p className="font-semibold">{dateLabel(purchase.valid_until)}</p></div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-4">
                <ul className="space-y-1 text-xs">
                  {purchase.entitlements.map((entitlement) => <li key={entitlement.id}>• {entitlement.title_snapshot} ({entitlement.quantity_total})</li>)}
                </ul>
                <QRCodeSVG value={scanUrl(purchase.qr_token)} size={116} level="M" includeMargin />
              </div>
              <p className="mt-5 text-[10px] leading-4 text-slate-500">Activate each benefit in your account before your visit. Garage staff must verify this pass and the activated benefit.</p>
            </div>
          </aside>
        )}
      </div>
    </article>
  );
}

export function AccountPage() {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setPurchases(await api<Purchase[]>("/me/purchases"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Your purchases could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const vehicles = new Map<string, Purchase[]>();
  for (const purchase of purchases) {
    const vehiclePasses = vehicles.get(purchase.vehicle_registration) ?? [];
    vehiclePasses.push(purchase);
    vehicles.set(purchase.vehicle_registration, vehiclePasses);
  }

  return (
    <main className="page-width pb-20 pt-9 sm:pt-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-[#cf2634]">Your garage, all in one place</p>
          <h1 className="mt-2 font-display text-3xl font-black tracking-tight text-[#111216] sm:text-4xl">My vehicles & coupons</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">Green coupons have redeemable benefits. Red coupons are used or expired. Every pass is registered to its vehicle.</p>
        </div>
        <button onClick={() => void refresh()} disabled={loading} className="flex items-center gap-2 rounded-xl border border-[#dedee2] bg-white px-4 py-2.5 text-xs font-extrabold text-[#414249] transition hover:bg-[#f4f4f5]">
          {loading ? <LoaderCircle size={15} className="animate-spin" /> : <RefreshCw size={15} />} Refresh
        </button>
      </div>

      {error && <div role="alert" className="mt-7 rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {loading && purchases.length === 0 && <div className="mt-10 flex items-center gap-3 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading your passes…</div>}
      {!loading && !error && purchases.length === 0 && (
        <div className="mt-10 rounded-[24px] border border-dashed border-[#d5d5da] bg-white px-6 py-14 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#fff0f1] text-[#c72634]"><CarFront size={25} /></div>
          <h2 className="mt-4 font-display text-xl font-black text-[#111216]">No coupons yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">When you purchase a garage pass, it will appear here with its QR code and benefit activations.</p>
        </div>
      )}
      <div className="mt-7 space-y-8">
        {[...vehicles.entries()].map(([registration, vehiclePasses]) => (
          <section key={registration}>
            <div className="mb-3 flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#17181d] text-white"><CarFront size={17} /></span>
              <div><p className="text-[9px] font-extrabold uppercase tracking-[.13em] text-slate-400">Vehicle</p><h2 className="font-mono text-sm font-black tracking-[.12em] text-[#17181d]">{registration}</h2></div>
              <span className="ml-auto rounded-full bg-[#f0f0f2] px-3 py-1 text-[10px] font-extrabold text-slate-500">{vehiclePasses.length} coupon{vehiclePasses.length === 1 ? "" : "s"}</span>
            </div>
            <div className="space-y-4">
              {vehiclePasses.map((purchase) => <PassPurchaseCard key={purchase.id} purchase={purchase} onRefresh={() => void refresh()} />)}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
