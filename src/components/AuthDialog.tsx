import { useState, type FormEvent } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import { ArrowLeft, ArrowRight, KeyRound, ShieldCheck, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useModalLock } from "../hooks/useModalLock";
import { useAuth } from "../auth/AuthProvider";

interface AuthDialogProps {
  onClose: () => void;
  onComplete: (phone: string) => void;
  intent: "redeem" | "buy";
}

const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? "";

export function AuthDialog({ onClose, onComplete, intent }: AuthDialogProps) {
  const { localDemoMode, signInDemoCustomer } = useAuth();
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);

  useModalLock(true);

  async function sendOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (localDemoMode) {
      setStep("otp");
      setNotice("Demo mode: enter the code shown below. No SMS will be sent.");
      return;
    }
    if (!supabase) {
      setError("Phone sign-in is unavailable until Supabase is configured.");
      return;
    }
    if (!turnstileSiteKey || !captchaToken) {
      setError("Complete the CAPTCHA before requesting an OTP.");
      return;
    }

    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.signInWithOtp({
        phone: `+91${phone}`,
        options: { captchaToken, shouldCreateUser: true },
      });
      if (authError) throw authError;
      setCaptchaToken("");
      setStep("otp");
      setNotice("If this number is new, its account will be created after OTP verification.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The OTP could not be sent.");
      setCaptchaToken("");
      setCaptchaKey((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (localDemoMode) {
      setBusy(true);
      try {
        await signInDemoCustomer(`+91${phone}`, otp.trim());
        onComplete(`+91${phone}`);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "The demo code could not be verified.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!supabase) {
      setError("Phone sign-in is unavailable until Supabase is configured.");
      return;
    }
    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.verifyOtp({
        phone: `+91${phone}`,
        token: otp.trim(),
        type: "sms",
      });
      if (authError) throw authError;
      onComplete(`+91${phone}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That OTP could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  function resend() {
    setOtp("");
    setNotice("");
    setError("");
    setStep("phone");
    setCaptchaToken("");
    setCaptchaKey((value) => value + 1);
  }

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-scroll relative grid w-full max-w-[830px] overflow-hidden rounded-[28px] bg-white shadow-2xl md:grid-cols-[.9fr_1.1fr]">
        <button aria-label="Close dialog" onClick={onClose} className="absolute right-4 top-4 z-10 rounded-full bg-white/90 p-2 text-[#222328] shadow-sm md:hidden"><X size={18} /></button>
        <div className="relative hidden min-h-[530px] overflow-hidden bg-[#0b0c0f] p-9 text-white md:flex md:flex-col md:justify-between">
          <img src="/images/garage-deals-hero.png" alt="" className="absolute inset-0 h-full w-full object-cover opacity-45" />
          <div className="absolute inset-0 bg-gradient-to-br from-black/60 via-black/55 to-[#8f101b]/60" />
          <div className="relative flex items-center gap-2 font-display font-black">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#ef3340] text-white">G</span>
            garage deals
          </div>
          <div className="relative">
            <p className="eyebrow mb-4 text-[#ff747d]">Your car, your deal</p>
            <h2 className="max-w-sm font-display text-4xl font-black leading-tight">A better garage visit starts here.</h2>
            <p className="mt-4 max-w-sm text-sm leading-6 text-white/70">Sign in with a one-time code. Your vehicle passes stay securely linked to your phone.</p>
          </div>
          <div className="relative flex items-center gap-3 text-xs text-white/65">
            <ShieldCheck size={18} className="text-[#ff5662]" />
            Phone verification protected by CAPTCHA.
          </div>
        </div>

        <div className="relative p-6 sm:p-10 md:p-12">
          <button aria-label="Close dialog" onClick={onClose} className="absolute right-5 top-5 hidden rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-ink md:block"><X size={19} /></button>
          <div className="mb-7 mt-4">
            {step === "otp" && <button onClick={resend} className="mb-5 flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-ink"><ArrowLeft size={14} /> Change number or resend</button>}
            <div className="mb-4 grid h-11 w-11 place-items-center rounded-2xl bg-[#fff0f1] text-[#c72634]"><KeyRound size={20} /></div>
            <p className="eyebrow text-[#cf2634]">{step === "phone" ? "Secure access" : "Check your messages"}</p>
            <h1 className="mt-2 font-display text-3xl font-black tracking-tight text-[#111216]">{step === "phone" ? intent === "buy" ? "Verify to buy this deal." : "Redeem with your phone." : "Enter your OTP."}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {step === "phone"
                ? "Use your 10-digit Indian mobile number. We’ll find your account or create one after verification."
                : `We sent a one-time code to +91 ${phone}.`}
            </p>
          </div>

          {step === "phone" ? (
            <form onSubmit={sendOtp} className="space-y-4">
              <label className="block text-sm font-bold text-slate-700">
                Mobile number
                <span className="mt-2 flex overflow-hidden rounded-xl border border-[#dedee2] focus-within:border-[#ef3340] focus-within:ring-2 focus-within:ring-[#ef3340]/15">
                  <span className="flex items-center border-r border-[#dedee2] bg-[#f7f7f8] px-3 text-sm font-bold text-slate-600">+91</span>
                  <input className="min-w-0 flex-1 border-0 bg-white px-3 py-3 text-sm tracking-wider outline-none" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="10-digit number" value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, "").slice(0, 10))} required pattern="[6-9][0-9]{9}" minLength={10} maxLength={10} />
                </span>
              </label>
              <div>
                {localDemoMode ? (
                  <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">DEMO MODE · no SMS or CAPTCHA is sent. Use the displayed test code on the next step.</p>
                ) : turnstileSiteKey ? (
                  <Turnstile
                    key={captchaKey}
                    siteKey={turnstileSiteKey}
                    options={{ theme: "light", size: "flexible", action: "phone_otp" }}
                    onSuccess={setCaptchaToken}
                    onExpire={() => setCaptchaToken("")}
                    onError={() => { setCaptchaToken(""); setError("CAPTCHA could not be verified. Reload the challenge and try again."); }}
                  />
                ) : (
                  <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">CAPTCHA is not configured. Add VITE_TURNSTILE_SITE_KEY and enable Turnstile in Supabase Auth before allowing OTP sign-in.</p>
                )}
              </div>
              {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
              <button disabled={busy || phone.length !== 10 || (!localDemoMode && (!captchaToken || !turnstileSiteKey))} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ef3340] px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-[#d92030]">
                {busy ? "Sending OTP…" : "Send OTP"} {!busy && <ArrowRight size={16} />}
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="space-y-4">
              <label className="block text-sm font-bold text-slate-700">
                6-digit code
                <input className="field mt-2 text-center font-mono text-xl font-bold tracking-[.45em]" type="text" inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} required pattern="[0-9]{6}" minLength={6} maxLength={6} />
              </label>
              {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
              {notice && <p role="status" className="rounded-xl bg-[#f7f7f8] px-4 py-3 text-xs text-slate-600">{notice}</p>}
              {localDemoMode && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900">DEMO OTP: 123456</p>}
              <button disabled={busy || otp.length !== 6} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ef3340] px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-[#d92030]">
                {busy ? "Verifying…" : "Verify and continue"} {!busy && <ArrowRight size={16} />}
              </button>
              <button type="button" onClick={resend} className="w-full py-2 text-xs font-bold text-[#b8212d] hover:underline">Didn’t get a code? Resend OTP</button>
            </form>
          )}

          <p className="mt-7 border-t border-slate-100 pt-4 text-[10px] leading-5 text-slate-400">By continuing, you agree to the garage pass terms and our account verification flow. Standard SMS charges may apply.</p>
        </div>
      </section>
    </div>
  );
}
