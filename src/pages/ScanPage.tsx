import { useEffect, useRef, useState } from "react";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";
import { api } from "../lib/api";
import { Camera, Check, LoaderCircle, QrCode, ShieldAlert, XCircle } from "lucide-react";

interface ScanResult {
  kind: "pass" | "benefit";
  status: string;
  coupon_id: string;
  vehicle_registration: string;
  offer_title?: string | null;
  benefit?: string;
  valid_until?: string | null;
  customer_phone?: string | null;
  customer_name?: string | null;
}

function extractToken(value: string): string {
  try {
    const url = new URL(value);
    return url.searchParams.get("token") ?? value;
  } catch {
    return value.trim();
  }
}

export function ScanPage({ onSignIn }: { onSignIn: () => void }) {
  const [token, setToken] = useState(() => extractToken(new URLSearchParams(window.location.search).get("token") ?? ""));
  const [cameraOn, setCameraOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);

  useEffect(() => {
    if (!cameraOn || !videoRef.current) return;
    let active = true;
    const reader = new BrowserQRCodeReader();
    reader.decodeFromVideoDevice(undefined, videoRef.current, (decoded, _error, controls) => {
      if (decoded && active) {
        controls.stop();
        setToken(extractToken(decoded.getText()));
        setCameraOn(false);
        setError("");
      }
    }).then((controls) => {
      controlsRef.current = controls;
      if (!active) controls.stop();
    }).catch((reason: unknown) => {
      if (active) {
        setError(reason instanceof Error ? reason.message : "The camera could not be started.");
        setCameraOn(false);
      }
    });

    return () => {
      active = false;
      controlsRef.current?.stop();
    };
  }, [cameraOn]);

  async function verify() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await api<ScanResult>("/garage/scan", {
        method: "POST",
        body: JSON.stringify({ token: extractToken(token) }),
      }));
      window.history.replaceState({}, "", "/scan");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-width pb-20 pt-10 sm:pt-16">
      <div className="mx-auto max-w-2xl">
        <div className="text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#eaf2df] text-[#527a2e]"><QrCode size={25} /></div>
          <p className="eyebrow mt-5 text-[#67864e]">Garage partner tools</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Verify a Garage Deals pass</h1>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-500">Sign in with an assigned garage staff account. Scanning a benefit QR redeems it once; a pass QR shows vehicle and validity details.</p>
        </div>

        <section className="mt-8 rounded-[24px] border border-[#e4e9df] bg-white p-5 shadow-soft sm:p-7">
          {cameraOn ? (
            <div className="overflow-hidden rounded-2xl bg-ink">
              <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
              <div className="flex items-center justify-between p-3 text-xs text-white/70">
                <span>Point the camera at a Garage Deals QR.</span>
                <button onClick={() => setCameraOn(false)} className="rounded-lg bg-white/10 p-2 text-white"><XCircle size={16} /></button>
              </div>
            </div>
          ) : (
            <button onClick={() => { setError(""); setCameraOn(true); }} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#cbd8bd] bg-[#f7f9f3] px-4 py-4 text-sm font-bold text-[#527a2e] transition hover:bg-[#eff5e8]">
              <Camera size={18} /> Scan with camera
            </button>
          )}

          <div className="my-5 flex items-center gap-3 text-[10px] font-bold uppercase tracking-[.15em] text-slate-300"><span className="h-px flex-1 bg-slate-100" />or enter a code<span className="h-px flex-1 bg-slate-100" /></div>
          <label className="block text-xs font-bold text-slate-600">QR token or scanned link<input className="field mt-1.5 font-mono" value={token} onChange={(event) => setToken(event.target.value)} placeholder="Paste token or scan a QR code" /></label>
          <div className="mt-4 flex flex-wrap gap-3">
            <button disabled={busy || token.trim().length < 32} onClick={() => void verify()} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-bold text-white transition hover:bg-[#26372c]">
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <QrCode size={16} />} {busy ? "Verifying…" : "Verify pass"}
            </button>
            <button onClick={onSignIn} className="rounded-xl border border-[#dfe5da] px-5 py-3 text-sm font-bold text-slate-600 hover:bg-[#f7f8f3]">Staff sign in</button>
          </div>

          {error && <div role="alert" className="mt-4 flex gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700"><ShieldAlert size={17} className="mt-0.5 shrink-0" />{error}</div>}
          {result && (
            <div role="status" className="mt-5 rounded-2xl border border-[#cfe0bf] bg-[#f3f8ed] p-5">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.12em] text-[#527a2e]"><Check size={15} />{result.kind === "benefit" ? "Benefit redeemed" : "Valid pass"}</p>
              <h2 className="mt-3 font-display text-xl font-extrabold text-ink">{result.benefit ?? result.offer_title}</h2>
              <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Pass ID</p><p className="mt-1 font-mono font-bold text-ink">{result.coupon_id}</p></div>
                <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Vehicle</p><p className="mt-1 font-mono font-bold text-ink">{result.vehicle_registration}</p></div>
                {result.customer_phone && <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Customer phone</p><p className="mt-1 font-semibold text-ink">{result.customer_phone}</p></div>}
                {result.customer_name && <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Customer</p><p className="mt-1 font-semibold text-ink">{result.customer_name}</p></div>}
                {result.valid_until && <div><p className="text-[10px] uppercase tracking-[.1em] text-slate-400">Valid until</p><p className="mt-1 font-semibold text-ink">{new Date(result.valid_until).toLocaleDateString("en-IN")}</p></div>}
              </div>
            </div>
          )}
        </section>
        <p className="mt-4 text-center text-xs leading-5 text-slate-400">Verification is limited to the garage assigned to your staff account. Do not copy or share customer QR tokens.</p>
      </div>
    </main>
  );
}
