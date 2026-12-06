import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, BadgeCheck, Check, Clock3, CreditCard, LoaderCircle, LockKeyhole, QrCode, RotateCw, ShieldCheck, Smartphone, TriangleAlert, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "../lib/api";
import { useAuth } from "../auth/AuthProvider";
import type { Garage, Offer } from "../lib/types";
import { useModalLock } from "../hooks/useModalLock";

type PaymentMethod = "upi_qr" | "hosted";
type CheckoutState = "ready" | "creating" | "pending" | "failed" | "paid";

interface CheckoutStart {
  purchase_id: string;
  payment_method: PaymentMethod | "demo";
  amount: number;
  currency: "INR";
  key_id?: string;
  razorpay_order_id?: string;
  qr_code_id?: string;
  qr_image_url?: string;
  qr_expires_at?: string;
  demo_qr_payload?: string;
  description: string;
  coupon_id?: string;
  qr_token?: string;
}

interface VerifyResponse {
  status: string;
  message: string;
}

interface DemoPaymentResponse {
  status: string;
  coupon_id?: string;
  qr_token?: string;
  garage_name?: string;
}

interface RazorpaySuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayFailure {
  error?: { description?: string };
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill: { contact?: string; email?: string };
  theme: { color: string };
  handler: (response: RazorpaySuccess) => void;
  modal: { ondismiss: () => void };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: "payment.failed", callback: (response: RazorpayFailure) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

interface CheckoutDialogProps {
  garage: Garage;
  offer: Offer;
  onClose: () => void;
  onGoDashboard: () => void;
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]') ?? document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Razorpay Checkout could not be loaded. Please try again."));
    if (!script.isConnected) document.body.appendChild(script);
  });
}

function secureRegistration(value: string): string {
  return value.replace(/[\s-]+/g, "").toUpperCase();
}

export function CheckoutDialog({ garage, offer, onClose, onGoDashboard }: CheckoutDialogProps) {
  const { profile, localDemoMode } = useAuth();
  const [registration, setRegistration] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("upi_qr");
  const [state, setState] = useState<CheckoutState>("ready");
  const [checkout, setCheckout] = useState<CheckoutStart | null>(null);
  const [error, setError] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [demoActionBusy, setDemoActionBusy] = useState(false);
  useModalLock(true);

  useEffect(() => {
    if (state !== "pending" || !checkout?.purchase_id) return;
    let active = true;
    const poll = async () => {
      try {
        const status = await api<{ status: string }>(`/checkout/${checkout.purchase_id}/status`);
        if (!active) return;
        if (status.status === "paid") {
          setState("paid");
          setPaymentMessage("Payment verified. Your vehicle-linked pass is ready.");
        } else if (["expired", "payment_failed", "refunded", "refund_required"].includes(status.status)) {
          setState("failed");
          setError(status.status === "expired" ? "This payment session expired. Try again to create a fresh checkout." : "Payment was not completed. You can try again.");
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not check the payment status.");
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [checkout?.purchase_id, state]);

  async function cancelPending(purchaseId: string): Promise<boolean> {
    try {
      await api(`/checkout/${purchaseId}/cancel`, { method: "POST" });
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The pending checkout could not be cancelled.");
      return false;
    }
  }

  async function closeCheckout() {
    if (state === "pending" && checkout && !(await cancelPending(checkout.purchase_id))) return;
    onClose();
  }

  async function startCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPaymentMessage("");
    setState("creating");
    let purchaseId: string | null = null;
    try {
      const started = await api<CheckoutStart>("/checkout/orders", {
        method: "POST",
        body: JSON.stringify({
          offer_id: offer.id,
          garage_id: garage.id,
          vehicle_registration: secureRegistration(registration),
          expected_offer_updated_at: offer.updated_at,
          payment_method: method,
        }),
      });
      purchaseId = started.purchase_id;
      setCheckout(started);
      if (started.payment_method === "demo") {
        setState("pending");
        return;
      }
      setState("pending");
      if (started.payment_method === "hosted") {
        await loadRazorpay();
        if (!window.Razorpay || !started.key_id || !started.razorpay_order_id) throw new Error("Razorpay Checkout was not initialized.");
        const instance = new window.Razorpay({
          key: started.key_id,
          amount: started.amount,
          currency: started.currency,
          name: "Garage Deals",
          description: started.description,
          order_id: started.razorpay_order_id,
          prefill: { contact: profile?.phone ?? undefined, email: profile?.email ?? undefined },
          theme: { color: "#ef3340" },
          handler: (response) => {
            void api<VerifyResponse>("/checkout/verify", {
              method: "POST",
              body: JSON.stringify({
                purchase_id: started.purchase_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            }).then((result) => {
              setState(result.status === "paid" ? "paid" : "failed");
              setPaymentMessage(result.message);
            }).catch((reason: unknown) => {
              setState("failed");
              setError(reason instanceof Error ? reason.message : "Payment verification failed.");
            });
          },
          modal: {
            ondismiss: () => setPaymentMessage("Checkout was closed. If you completed payment, keep this page open while Razorpay confirms it."),
          },
        });
        instance.on("payment.failed", (failure) => {
          void cancelPending(started.purchase_id).finally(() => {
            setState("failed");
            setError(failure.error?.description || "Payment failed. Please try again.");
          });
        });
        instance.open();
      }
    } catch (reason) {
      if (purchaseId) await cancelPending(purchaseId);
      setState("failed");
      setError(reason instanceof Error ? reason.message : "Secure checkout could not be started.");
    }
  }

  async function simulateDemoPayment(outcome: "paid" | "failed") {
    if (!checkout) return;
    setDemoActionBusy(true);
    setError("");
    try {
      const result = await api<DemoPaymentResponse>(`/demo/checkout/${checkout.purchase_id}/simulate`, {
        method: "POST",
        body: JSON.stringify({ outcome }),
      });
      if (result.status === "paid") {
        setCheckout((current) => current ? {
          ...current,
          coupon_id: result.coupon_id,
          qr_token: result.qr_token,
          description: result.garage_name ?? current.description,
        } : current);
        setPaymentMessage("Demo payment approved. No money was charged.");
        setState("paid");
      } else {
        setError("Demo payment declined. No money was charged.");
        setState("failed");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The simulated payment could not be completed.");
    } finally {
      setDemoActionBusy(false);
    }
  }

  function retry() {
    setCheckout(null);
    setError("");
    setPaymentMessage("");
    setState("ready");
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-[55] flex items-end justify-center p-0 sm:items-center sm:p-5" onMouseDown={(event) => {
      if (event.target === event.currentTarget && state !== "creating" && state !== "pending") onClose();
    }}>
      <section className="modal-scroll relative w-full max-w-[760px] overflow-hidden rounded-t-[26px] bg-white shadow-2xl sm:rounded-[28px]">
        <button aria-label="Close checkout" onClick={() => void closeCheckout()} disabled={state === "creating"} className="absolute right-4 top-4 z-10 rounded-full bg-white/90 p-2 text-[#26272d] shadow-sm"><X size={18} /></button>
        <div className="bg-[#0b0c0f] px-6 py-6 text-white sm:px-8">
          <p className="eyebrow flex items-center gap-2 text-[#ff747d]"><span className="h-px w-5 bg-[#ef3340]" />Secure checkout</p>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3 pr-7">
            <div><h2 className="font-display text-2xl font-black">{offer.title}</h2><p className="mt-1 text-xs text-white/60">{garage.name} · vehicle-linked for {offer.validity_days} days</p></div>
            <p className="font-display text-3xl font-black text-[#ff535f]">₹{offer.price_inr.toLocaleString("en-IN")}</p>
          </div>
        </div>

        <div className="p-5 sm:p-8">
          {state === "paid" ? (
            <div className="py-6 text-center">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[#e8f7ec] text-[#14833b]"><Check size={30} /></span>
              <p className="eyebrow mt-5 text-[#14833b]">{checkout?.payment_method === "demo" ? "Demo payment successful" : "Payment successful"}</p>
              <h3 className="mt-2 font-display text-2xl font-black text-[#111216]">Your pass is ready.</h3>
              <p className="mt-2 text-sm text-slate-500">{paymentMessage || "Payment confirmed by Razorpay."}</p>
              {checkout?.payment_method === "demo" && checkout.qr_token && (
                <div className="mx-auto mt-5 w-fit rounded-xl border border-slate-200 bg-white p-3">
                  <QRCodeSVG value={`${window.location.origin}/scan?token=${encodeURIComponent(checkout.qr_token)}`} size={160} level="M" />
                  <p className="mt-2 font-mono text-xs font-bold text-[#17181d]">{checkout.coupon_id}</p>
                </div>
              )}
              <button onClick={onGoDashboard} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#ef3340] px-6 py-3 text-sm font-extrabold text-white hover:bg-[#d92030]">Go to dashboard <ArrowRight size={16} /></button>
            </div>
          ) : state === "pending" && checkout?.payment_method === "upi_qr" ? (
            <div className="grid gap-6 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <p className="eyebrow text-[#bd202e]">Scan to pay with any UPI app</p>
                <h3 className="mt-2 font-display text-xl font-black text-[#111216]">Your QR is ready.</h3>
                <p className="mt-2 text-sm leading-6 text-slate-500">Scan the Razorpay QR, approve the payment in your UPI app, and keep this page open. We’ll confirm it automatically.</p>
                <p className="mt-4 flex items-center gap-2 text-xs font-bold text-slate-500"><Clock3 size={15} className="text-[#c72634]" />This QR expires after 15 minutes.</p>
                <div className="mt-5 flex items-center gap-2 text-xs font-semibold text-slate-500"><LoaderCircle size={15} className="animate-spin text-[#ef3340]" />Waiting for Razorpay confirmation…</div>
                <button onClick={() => void cancelPending(checkout.purchase_id).then((cancelled) => { if (cancelled) setState("failed"); })} className="mt-5 text-xs font-bold text-[#bd202e] hover:underline">Cancel this payment</button>
              </div>
              <div className="mx-auto rounded-2xl border border-[#eeeef0] bg-white p-3 shadow-[0_12px_35px_rgba(15,15,20,.1)]">
                {checkout.qr_image_url ? (
                  <img src={checkout.qr_image_url} alt="Razorpay UPI payment QR code" className="h-[210px] w-[210px] object-contain" />
                ) : (
                  <div className="grid h-[210px] w-[210px] place-items-center text-center text-xs text-red-700"><TriangleAlert size={18} /> QR unavailable</div>
                )}
              </div>
            </div>
          ) : state === "pending" && checkout?.payment_method === "hosted" ? (
            <div className="py-6 text-center">
              <LoaderCircle size={28} className="mx-auto animate-spin text-[#ef3340]" />
              <h3 className="mt-4 font-display text-xl font-black text-[#111216]">Complete payment in Razorpay</h3>
              <p className="mt-2 text-sm text-slate-500">{paymentMessage || "Keep this window open. The dashboard updates when payment is verified."}</p>
              <button onClick={() => void cancelPending(checkout.purchase_id).then((cancelled) => { if (cancelled) setState("failed"); })} className="mt-5 text-xs font-bold text-[#bd202e] hover:underline">Cancel payment</button>
            </div>
          ) : state === "pending" && checkout?.payment_method === "demo" ? (
            <div className="grid gap-6 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <p className="eyebrow text-amber-700">DEMO PAYMENT · NO CHARGE</p>
                <h3 className="mt-2 font-display text-xl font-black text-[#111216]">Complete the simulated payment.</h3>
                <p className="mt-2 text-sm leading-6 text-slate-500">This preview does not open a bank app or move money. Use one of the buttons to demonstrate either payment result.</p>
                <p className="mt-4 font-display text-2xl font-black text-[#17181d]">₹{offer.price_inr.toLocaleString("en-IN")}</p>
                <button disabled={demoActionBusy} onClick={() => void simulateDemoPayment("paid")} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#15803d] px-4 py-3 text-xs font-extrabold text-white disabled:opacity-60">
                  {demoActionBusy ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />} Simulate successful payment
                </button>
                <button disabled={demoActionBusy} onClick={() => void simulateDemoPayment("failed")} className="mt-2 w-full rounded-xl border border-[#e5e5e8] px-4 py-2.5 text-xs font-bold text-slate-600 disabled:opacity-60">Simulate payment failure</button>
              </div>
              <div className="mx-auto rounded-2xl border border-amber-200 bg-white p-3 shadow-sm">
                {checkout.demo_qr_payload ? <QRCodeSVG value={checkout.demo_qr_payload} size={180} level="M" /> : <div className="grid h-[180px] w-[180px] place-items-center text-xs text-amber-800">Demo QR preview</div>}
                <p className="mt-2 max-w-[180px] text-center text-[9px] font-bold leading-4 text-amber-800">DEMO QR — not payable; use the buttons</p>
              </div>
            </div>
          ) : (
            <form onSubmit={startCheckout}>
              <label className="block text-sm font-extrabold text-[#17181d]">
                Vehicle registration number
                <span className="mt-2 flex items-center gap-2 rounded-xl border border-[#dedee2] px-3 focus-within:border-[#ef3340] focus-within:ring-2 focus-within:ring-[#ef3340]/15">
                  <Smartphone size={17} className="text-[#c72634]" />
                  <input className="min-w-0 flex-1 border-0 bg-transparent py-3 text-sm uppercase tracking-[.13em] outline-none" value={registration} onChange={(event) => setRegistration(event.target.value.toUpperCase())} placeholder="e.g. TS09AB1234" autoComplete="off" required minLength={4} maxLength={20} />
                </span>
              </label>
              <p className="mt-1.5 text-[11px] leading-5 text-slate-400">This pass will be registered only to this vehicle. You can buy separate passes for other vehicles.</p>

              <details className="mt-4 rounded-xl border border-[#e9e9ec] bg-[#fafafb] p-3">
                <summary className="cursor-pointer text-xs font-extrabold text-[#292a30]">Review benefits and pass terms</summary>
                <ul className="mt-3 space-y-1.5 text-[11px] leading-5 text-slate-600">
                  {offer.benefits.map((benefit) => <li key={benefit.id}>• {benefit.title} · {benefit.max_uses_per_pass} use{benefit.max_uses_per_pass === 1 ? "" : "s"}</li>)}
                  {offer.terms_and_conditions.map((term) => <li key={term}>• {term}</li>)}
                </ul>
              </details>

              <h3 className="mt-6 text-sm font-extrabold text-[#17181d]">Choose a payment method</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <button type="button" onClick={() => setMethod("upi_qr")} className={`rounded-2xl border p-4 text-left transition ${method === "upi_qr" ? "border-[#ef3340] bg-[#fff5f5] ring-2 ring-[#ef3340]/10" : "border-[#e8e8eb] hover:border-[#c8c8cd]"}`}>
                  <span className="flex items-center justify-between"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#fff0f1] text-[#c72634]"><QrCode size={18} /></span>{method === "upi_qr" && <BadgeCheck size={17} className="text-[#c72634]" />}</span>
                  <span className="mt-3 block text-sm font-extrabold text-[#17181d]">UPI QR</span>
                  <span className="mt-1 block text-[11px] leading-4 text-slate-500">Scan and pay in your UPI app.</span>
                </button>
                <button type="button" onClick={() => setMethod("hosted")} className={`rounded-2xl border p-4 text-left transition ${method === "hosted" ? "border-[#ef3340] bg-[#fff5f5] ring-2 ring-[#ef3340]/10" : "border-[#e8e8eb] hover:border-[#c8c8cd]"}`}>
                  <span className="flex items-center justify-between"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f1f1f3] text-[#34353b]"><CreditCard size={18} /></span>{method === "hosted" && <BadgeCheck size={17} className="text-[#c72634]" />}</span>
                  <span className="mt-3 block text-sm font-extrabold text-[#17181d]">More payment options</span>
                  <span className="mt-1 block text-[11px] leading-4 text-slate-500">UPI, card, net banking and wallets via Razorpay.</span>
                </button>
              </div>
              {localDemoMode && <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">DEMO MODE · payment is simulated; no money will be charged.</p>}
              {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
              <button disabled={state === "creating" || secureRegistration(registration).length < 4} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#ef3340] px-5 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-red-900/10 transition hover:bg-[#d92030] disabled:opacity-55">
                {state === "creating" ? <LoaderCircle size={16} className="animate-spin" /> : <LockKeyhole size={15} />}
                {state === "creating" ? "Preparing secure payment…" : `Pay ₹${offer.price_inr.toLocaleString("en-IN")}`}
                {state !== "creating" && <ArrowRight size={16} />}
              </button>
            </form>
          )}

          {state === "failed" && (
            <div role="alert" className="mt-5 rounded-2xl border border-red-100 bg-[#fff6f6] p-4">
              <p className="text-sm font-extrabold text-[#a51e2a]">Payment not completed</p>
              <p className="mt-1 text-xs leading-5 text-[#9b5359]">{error || "No charge was confirmed. You can start a fresh payment attempt."}</p>
              <button onClick={retry} className="mt-3 flex items-center gap-2 rounded-lg bg-[#ef3340] px-4 py-2.5 text-xs font-extrabold text-white"><RotateCw size={14} /> Try again</button>
            </div>
          )}
          <p className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-slate-400"><ShieldCheck size={12} />Encrypted checkout · payment confirmation is verified server-side</p>
        </div>
      </section>
    </div>
  );
}
