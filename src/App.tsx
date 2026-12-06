import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowRight, LoaderCircle, Menu, X,
} from "lucide-react";
import { useAuth, localAdminPreviewEnabled } from "./auth/AuthProvider";
import { AuthDialog } from "./components/AuthDialog";
import { CheckoutDialog } from "./components/CheckoutDialog";
import { GarageCouponCard } from "./components/GarageCouponCard";
import { GaragePickerDialog } from "./components/GaragePickerDialog";
import { PassCard } from "./components/PassCard";
import { PassDetails } from "./components/PassDetails";
import { api } from "./lib/api";
import type { CatalogResponse, Garage, Offer } from "./lib/types";

const AccountPage = lazy(() => import("./pages/AccountPage").then((module) => ({ default: module.AccountPage })));
const AdminPage = lazy(() => import("./pages/AdminPage").then((module) => ({ default: module.AdminPage })));
const GarageFinderPage = lazy(() => import("./pages/GarageFinderPage").then((module) => ({ default: module.GarageFinderPage })));
const ScanPage = lazy(() => import("./pages/ScanPage").then((module) => ({ default: module.ScanPage })));

type View = "marketplace" | "deals" | "garages" | "account" | "admin" | "garage";
type AuthIntent = "redeem" | "buy";
type Category = "all" | "care" | "repair" | "finish";

const categories: { id: Category; label: string }[] = [
  { id: "all", label: "All coupons" },
  { id: "care", label: "Everyday care" },
  { id: "repair", label: "Repairs" },
  { id: "finish", label: "Premium finish" },
];

function BrandMark() {
  return <span className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-[#ef3340] font-display font-black text-white">G</span><span className="font-display text-sm font-black text-white">GARAGE <span className="text-[#ff5662]">DEALS</span></span></span>;
}

function Header({
  view,
  profile,
  isAuthenticated,
  onNavigate,
  onRedeem,
  onSignOut,
}: {
  view: View;
  profile: ReturnType<typeof useAuth>["profile"];
  isAuthenticated: boolean;
  onNavigate: (target: View) => void;
  onRedeem: () => void;
  onSignOut: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const isAdmin = profile?.role === "admin";
  const isGarage = profile?.role === "garage_staff" || isAdmin;
  const showAdmin = isAdmin || localAdminPreviewEnabled;

  function navigate(target: View) {
    onNavigate(target);
    setMenuOpen(false);
  }

  const navClass = (active: boolean) =>
    `rounded-full px-3.5 py-2 text-xs font-extrabold transition ${active ? "bg-[#ef3340] text-white" : "text-white/75 hover:bg-white/10 hover:text-white"}`;

  return (
    <header className="fixed inset-x-0 top-0 z-30 border-b border-white/10 bg-[#090a0d]/55 text-white backdrop-blur-xl">
      <div className="page-width flex h-[68px] items-center justify-between gap-3">
        <button aria-label="Garage Deals home" onClick={() => navigate("marketplace")}><BrandMark /></button>
        <nav className="hidden items-center gap-1 md:flex">
          <button onClick={() => navigate("deals")} className={navClass(view === "deals")}>Best Deals</button>
          <button onClick={() => navigate("garages")} className={navClass(view === "garages")}>Find Garages</button>
          {isAuthenticated && <button onClick={() => navigate("account")} className={navClass(view === "account")}>Profile</button>}
          {isGarage && <button onClick={() => navigate("garage")} className={navClass(view === "garage")}>Garage portal</button>}
          {showAdmin && <button onClick={() => navigate("admin")} className={navClass(view === "admin")}>Admin</button>}
        </nav>
        <div className="hidden items-center gap-2 sm:flex">
          {isAuthenticated && <button onClick={onSignOut} className="rounded-full px-3 py-2 text-[10px] font-bold text-white/60 hover:bg-white/10 hover:text-white">Sign out</button>}
          <button onClick={onRedeem} className="rounded-full bg-[#ef3340] px-5 py-2.5 text-xs font-extrabold text-white shadow-md shadow-red-950/20 transition hover:bg-[#d92030]">Redeem</button>
        </div>
        <button aria-label={menuOpen ? "Close menu" : "Open menu"} className="rounded-full p-2 text-white md:hidden" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
      </div>
      {menuOpen && (
        <div className="border-t border-white/10 bg-[#101115] px-4 py-4 md:hidden">
          <div className="page-width flex flex-col gap-1">
            <button onClick={() => navigate("deals")} className="rounded-xl px-4 py-3 text-left text-xs font-extrabold text-white">Best Deals</button>
            <button onClick={() => navigate("garages")} className="rounded-xl px-4 py-3 text-left text-xs font-extrabold text-white">Find Garages</button>
            {isAuthenticated && <button onClick={() => navigate("account")} className="rounded-xl px-4 py-3 text-left text-xs font-extrabold text-white">Profile</button>}
            {isGarage && <button onClick={() => navigate("garage")} className="rounded-xl px-4 py-3 text-left text-xs font-extrabold text-white">Garage portal</button>}
            {showAdmin && <button onClick={() => navigate("admin")} className="rounded-xl px-4 py-3 text-left text-xs font-extrabold text-white">Admin</button>}
            {isAuthenticated && <button onClick={onSignOut} className="rounded-xl px-4 py-3 text-left text-xs font-bold text-white/60">Sign out</button>}
            <button onClick={() => { setMenuOpen(false); onRedeem(); }} className="mt-1 rounded-xl bg-[#ef3340] px-4 py-3 text-left text-xs font-extrabold text-white">Redeem</button>
          </div>
        </div>
      )}
    </header>
  );
}

function offerMatches(offer: Offer, category: Category): boolean {
  if (category === "all") return true;
  const text = `${offer.title} ${offer.description} ${offer.benefits.map((benefit) => benefit.title).join(" ")}`.toLowerCase();
  if (category === "care") return /wash|health|checkup|alignment|service|electrical|towing/.test(text);
  if (category === "repair") return /repair|labour|engine|denting|painting|scan/.test(text);
  return /teflon|coating|interior|premium|rust/.test(text);
}

function Hero({ offer, onBuy, demoMode }: { offer?: Offer; onBuy: (offer: Offer) => void; demoMode: boolean }) {
  return (
    <section className="page-width pt-2 sm:pt-3">
      <div className="relative min-h-[330px] overflow-hidden rounded-[28px] bg-[#090a0d] text-white shadow-[0_24px_70px_rgba(9,10,13,.22)] sm:min-h-[350px]">
        <img src="/images/garage-deals-hero.png" alt="Cars outside a modern automotive workshop" className="hero-image absolute inset-0 h-full w-full object-cover" fetchPriority="high" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#08090c]/95 via-[#08090c]/70 to-[#08090c]/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#08090c]/45 via-transparent to-[#08090c]/10" />
        <div className="hero-grid absolute inset-0 opacity-50" />
        <div className="relative flex min-h-[330px] flex-col justify-center px-5 py-5 sm:min-h-[350px] sm:px-10 sm:py-5 lg:px-14">
          <p className="eyebrow flex items-center gap-2 text-[#ff727b]"><span className="h-px w-7 bg-[#ef3340]" />HYDERABAD COUPONS{demoMode ? " · DEMO LOCATIONS" : ""}</p>
          <h1 className="mt-2 max-w-[640px] font-display text-[34px] font-black leading-[1] tracking-[-.045em] sm:text-[44px] lg:text-[48px]">Care for your car.<br /><span className="text-[#ff4b57]">Deals for every drive.</span></h1>
          {offer ? (
            <div className="mt-3 max-w-lg rounded-2xl border border-white/20 bg-black/35 p-3 backdrop-blur-md sm:p-3.5">
              <p className="eyebrow text-[#ff727b]">{offer.is_demo ? "DEMO · TRENDING COUPON" : "TRENDING COUPON"}</p>
              <div className="mt-1.5 flex items-end justify-between gap-4">
                <div><h2 className="font-display text-lg font-black sm:text-xl">{offer.title}</h2><p className="mt-1 text-[11px] text-white/60">{offer.benefits.length} benefits · valid {offer.validity_days} days</p></div>
                <p className="font-display text-xl font-black text-[#ff5965]">₹{offer.price_inr.toLocaleString("en-IN")}</p>
              </div>
              <button onClick={() => onBuy(offer)} className="mt-3 flex items-center gap-2 rounded-xl bg-[#ef3340] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#d92030]">Buy Now <ArrowRight size={15} /></button>
            </div>
          ) : (
            <p className="mt-3 max-w-lg text-sm leading-6 text-white/70">Trusted workshop offers, one clear coupon at a time.</p>
          )}
        </div>
      </div>
    </section>
  );
}

function HomeFooter({ onHome, onCoupons, onAbout, onVehiclePortal }: { onHome: () => void; onCoupons: () => void; onAbout: () => void; onVehiclePortal: () => void }) {
  return (
    <footer className="mt-8 border-t border-white/10 bg-[#090a0d] py-9 text-white sm:py-12">
      <div className="page-width grid gap-8 sm:grid-cols-[1.4fr_.6fr]">
        <div id="about" className="scroll-mt-24">
          <BrandMark />
          <h2 className="mt-5 font-display text-xl font-black sm:text-2xl">A quieter, clearer way to buy trusted workshop offers.</h2>
          <p className="mt-3 max-w-xl text-xs leading-6 text-white/60 sm:text-sm">
            Garage Deals helps Hyderabad drivers discover better-value service passes, buy in fewer steps, and access every coupon through a secure vehicle-linked portal.
          </p>
        </div>
        <nav aria-label="Explore Garage Deals" className="sm:justify-self-end">
          <h3 className="text-xs font-extrabold uppercase tracking-[.14em] text-white/45">Explore</h3>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-3 sm:flex-col sm:gap-3">
            <button onClick={onHome} className="text-left text-xs font-bold text-white/75 hover:text-white">Home</button>
            <button onClick={onCoupons} className="text-left text-xs font-bold text-white/75 hover:text-white">Coupons</button>
            <button onClick={onAbout} className="text-left text-xs font-bold text-white/75 hover:text-white">About</button>
            <button onClick={onVehiclePortal} className="text-left text-xs font-bold text-white/75 hover:text-white">Vehicle Portal</button>
          </div>
        </nav>
      </div>
      <div className="page-width mt-8 border-t border-white/10 pt-5 text-[10px] text-white/40">© 2026 Garage Deals. All rights reserved.</div>
    </footer>
  );
}

function BestDealsPage({
  onSelectOffer,
  onBuyOffer,
  isAdmin,
  onHome,
  onCoupons,
  onAbout,
  onVehiclePortal,
}: {
  onSelectOffer: (offer: Offer) => void;
  onBuyOffer: (offer: Offer) => void;
  isAdmin: boolean;
  onHome: () => void;
  onCoupons: () => void;
  onAbout: () => void;
  onVehiclePortal: () => void;
}) {
  const [catalog, setCatalog] = useState<CatalogResponse>({ coupons: [], nearby: [], other_garages: [], radius_km: 25 });
  const [category, setCategory] = useState<Category>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<CatalogResponse>("/catalog")
      .then((result) => { if (active) setCatalog(result); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Coupons could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const coupons = useMemo(() => catalog.coupons.filter((offer) => offerMatches(offer, category)), [catalog.coupons, category]);

  return (
    <>
      <main className="page-width min-h-[65vh] pb-14 pt-7 sm:pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><p className="eyebrow text-[#cf2634]">Coupon collection</p><h1 className="mt-2 font-display text-3xl font-black text-[#111216] sm:text-4xl">Best deals. One garage choice.</h1><p className="mt-1 text-sm text-slate-500">Pick a coupon, then choose a participating garage.</p></div>
          <span className="rounded-full bg-[#fff0f1] px-3 py-1.5 text-[10px] font-extrabold text-[#b8212d]">{coupons.length} coupons</span>
        </div>
        <div className="mt-5 flex gap-2 overflow-x-auto pb-2 no-scrollbar">
          {categories.map((item) => <button key={item.id} onClick={() => setCategory(item.id)} className={`shrink-0 rounded-full px-4 py-2 text-xs font-extrabold ${category === item.id ? "bg-[#111216] text-white" : "border border-[#e2e2e6] bg-white text-slate-500"}`}>{item.label}</button>)}
        </div>
        {loading && <p className="mt-6 flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin text-[#ef3340]" />Loading coupons…</p>}
        {error && <div role="alert" className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</div>}
        {!loading && !error && coupons.length > 0 && (
          <div className="deal-rail mt-4 flex gap-4 overflow-x-auto pb-5">
            {coupons.map((offer) => <PassCard key={offer.id} offer={offer} onSelect={() => onSelectOffer(offer)} onBuy={() => onBuyOffer(offer)} />)}
          </div>
        )}
        {!loading && !error && coupons.length === 0 && (
          <div className="mt-5 grid gap-5 overflow-hidden rounded-[24px] border border-[#e8e8eb] bg-white sm:grid-cols-[.8fr_1.2fr]">
            <img src="/images/garage-deals-hero.png" alt="Cars at a partner garage" className="h-52 w-full object-cover" />
            <div className="flex flex-col justify-center p-6"><p className="eyebrow text-[#cf2634]">Getting ready</p><h3 className="mt-2 font-display text-xl font-black">Coupons are being tuned up.</h3><p className="mt-2 text-sm text-slate-500">New offers appear here as soon as the admin publishes them.</p>{isAdmin && <button onClick={() => window.dispatchEvent(new CustomEvent("garage-deals:navigate-admin"))} className="mt-4 self-start rounded-lg bg-[#ef3340] px-4 py-2 text-xs font-extrabold text-white">Manage coupons</button>}</div>
          </div>
        )}
      </main>
      <HomeFooter onHome={onHome} onCoupons={onCoupons} onAbout={onAbout} onVehiclePortal={onVehiclePortal} />
    </>
  );
}

function HomePage({
  onSelectOffer,
  onBuyAtGarage,
  onBuyCommon,
  onOpenDeals,
  onOpenProfile,
  isAdmin,
}: {
  onSelectOffer: (offer: Offer) => void;
  onBuyAtGarage: (garage: Garage, offer: Offer) => void;
  onBuyCommon: (offer: Offer) => void;
  onOpenDeals: () => void;
  onOpenProfile: () => void;
  isAdmin: boolean;
}) {
  const { localDemoMode } = useAuth();
  const [catalog, setCatalog] = useState<CatalogResponse>({ coupons: [], nearby: [], other_garages: [], radius_km: 25 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<CatalogResponse>("/catalog")
      .then((result) => { if (active) setCatalog(result); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Garage coupons could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const garages = useMemo(() => [...catalog.nearby, ...catalog.other_garages], [catalog]);
  const garageDeals = useMemo(
    () => garages.flatMap((garage) => garage.offers.map((offer) => ({ garage, offer }))),
    [garages],
  );
  const trending = catalog.coupons.find((offer) => offer.is_featured) ?? catalog.coupons[0];

  return (
    <>
      <Hero offer={trending} onBuy={onBuyCommon} demoMode={localDemoMode} />
      <main className="page-width pb-9 pt-6 sm:pt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="eyebrow text-[#cf2634]">Garage picks</p><h2 className="mt-1.5 font-display text-2xl font-black text-[#111216] sm:text-3xl">Coupons near your garages.</h2><p className="mt-1 text-xs text-slate-500">Choose a garage coupon and head straight to secure checkout.</p></div>
          <button onClick={onOpenDeals} className="text-xs font-extrabold text-[#c72634] hover:underline">Browse all deals <ArrowRight size={13} className="ml-1 inline" /></button>
        </div>
        {loading && <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={15} className="animate-spin text-[#ef3340]" />Loading garage coupons…</p>}
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</p>}
        {!loading && !error && garageDeals.length > 0 && (
          <div className="deal-rail mt-4 flex gap-3 overflow-x-auto pb-5">
            {garageDeals.map(({ garage, offer }) => (
              <GarageCouponCard
                key={`${garage.id}-${offer.id}`}
                garage={garage}
                offer={offer}
                onBuy={() => onBuyAtGarage(garage, offer)}
                onDetails={() => onSelectOffer(offer)}
              />
            ))}
          </div>
        )}
        {!loading && !error && garageDeals.length === 0 && (
          <div className="mt-4 rounded-2xl border border-dashed border-[#d6d6da] bg-white px-5 py-7">
            <p className="font-display text-lg font-black text-[#17181d]">Garage coupons are warming up.</p>
            <p className="mt-1 text-xs text-slate-500">Open Find Garages to explore locations, or browse all shared coupons.</p>
            {isAdmin && <button onClick={() => window.dispatchEvent(new CustomEvent("garage-deals:navigate-admin"))} className="mt-3 rounded-lg bg-[#ef3340] px-3 py-2 text-xs font-extrabold text-white">Manage coupons</button>}
          </div>
        )}
        <section id="about" className="mt-4 grid gap-3 rounded-2xl bg-[#101115] p-4 text-white sm:grid-cols-3">
          <div><p className="text-xs font-extrabold">Clear coupons</p><p className="mt-1 text-[10px] leading-4 text-white/55">See the offer before choosing a service location.</p></div>
          <div><p className="text-xs font-extrabold">Your garage choice</p><p className="mt-1 text-[10px] leading-4 text-white/55">Select from participating garages at checkout.</p></div>
          <div><p className="text-xs font-extrabold">Vehicle-linked</p><p className="mt-1 text-[10px] leading-4 text-white/55">Keep each coupon with the vehicle it belongs to.</p></div>
        </section>
      </main>
      <HomeFooter onHome={() => window.scrollTo({ top: 0, behavior: "smooth" })} onCoupons={onOpenDeals} onAbout={() => document.getElementById("about")?.scrollIntoView({ behavior: "smooth" })} onVehiclePortal={onOpenProfile} />
    </>
  );
}

function DemoAdminLogin({ onSuccess }: { onSuccess: () => void }) {
  const { signInDemoAdmin, localDemoMode } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signInDemoAdmin(username, password);
      onSuccess();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Admin sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-width py-14 sm:py-20">
      <section className="mx-auto max-w-md rounded-[26px] border border-[#e7e7ea] bg-white p-6 shadow-soft sm:p-8">
        <p className="eyebrow text-[#cf2634]">Administrator access</p>
        <h1 className="mt-2 font-display text-2xl font-black text-[#111216]">Sign in to manage deals.</h1>
        <p className="mt-2 text-sm text-slate-500">{localDemoMode ? "Local demo credentials are validated by the development API." : "Use your configured administrator account."}</p>
        {localDemoMode ? (
          <form onSubmit={submit} className="mt-5 space-y-3">
            <label className="block text-xs font-bold text-slate-600">Admin username<input className="field mt-1.5" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required /></label>
            <label className="block text-xs font-bold text-slate-600">Password<input className="field mt-1.5" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</p>}
            <button disabled={busy} className="w-full rounded-xl bg-[#ef3340] px-4 py-3 text-sm font-extrabold text-white">{busy ? "Signing in…" : "Open admin portal"}</button>
            <p className="text-[10px] leading-4 text-amber-800">Development demo only. Never deploy with demo access enabled.</p>
          </form>
        ) : <p className="mt-5 rounded-xl bg-[#f7f7f8] p-4 text-xs leading-5 text-slate-600">Admin sign-in requires Supabase phone OTP.</p>}
      </section>
    </main>
  );
}

export default function App() {
  const { profile, loading: authLoading, error: authError, isAuthenticated, signOut } = useAuth();
  const [view, setView] = useState<View>(window.location.pathname === "/scan" ? "garage" : "marketplace");
  const [authOpen, setAuthOpen] = useState(false);
  const [authIntent, setAuthIntent] = useState<AuthIntent>("redeem");
  const [pendingBuy, setPendingBuy] = useState<{ garage: Garage; offer: Offer } | null>(null);
  const [selectedOffer, setSelectedOffer] = useState<Offer | null>(null);
  const [garagePickOffer, setGaragePickOffer] = useState<Offer | null>(null);
  const [checkoutPass, setCheckoutPass] = useState<{ garage: Garage; offer: Offer } | null>(null);
  const [garages, setGarages] = useState<Garage[]>([]);

  useEffect(() => {
    let active = true;
    api<CatalogResponse>("/catalog")
      .then((catalog) => { if (active) setGarages([...catalog.nearby, ...catalog.other_garages]); })
      .catch(() => { if (active) setGarages([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onNavigate = () => setView("admin");
    window.addEventListener("garage-deals:navigate-admin", onNavigate);
    return () => window.removeEventListener("garage-deals:navigate-admin", onNavigate);
  }, []);

  function navigate(next: View) {
    setView(next);
  }

  function redeem() {
    if (isAuthenticated) {
      navigate("account");
      return;
    }
    setAuthIntent("redeem");
    setAuthOpen(true);
  }

  function buyCouponAtGarage(offer: Offer, garage: Garage) {
    setSelectedOffer(null);
    setGaragePickOffer(null);
    if (isAuthenticated) {
      setCheckoutPass({ garage, offer });
      return;
    }
    setPendingBuy({ garage, offer });
    setAuthIntent("buy");
    setAuthOpen(true);
  }

  function beginBuy(offer: Offer) {
    setSelectedOffer(null);
    setGaragePickOffer(offer);
  }

  function authComplete() {
    setAuthOpen(false);
    if (authIntent === "buy" && pendingBuy) {
      setCheckoutPass(pendingBuy);
      setPendingBuy(null);
    } else {
      navigate("account");
    }
  }

  async function exitDemo() {
    await signOut();
    navigate("marketplace");
  }

  return (
    <div className="app-shell">
      <Header view={view} profile={profile} isAuthenticated={isAuthenticated} onNavigate={navigate} onRedeem={redeem} onSignOut={() => void exitDemo()} />
      {localAdminPreviewEnabled && <div className="demo-strip fixed right-3 top-[76px] z-20 hidden sm:block">LOCAL DEMO</div>}
      {authError && <p role="alert" className="page-width pt-2 text-xs text-amber-700">{authError}</p>}
      {view === "marketplace" && <HomePage
        onSelectOffer={setSelectedOffer}
        onBuyAtGarage={(garage, offer) => buyCouponAtGarage(offer, garage)}
        onBuyCommon={beginBuy}
        onOpenDeals={() => navigate("deals")}
        onOpenProfile={redeem}
        isAdmin={profile?.role === "admin"}
      />}
      {view === "deals" && <BestDealsPage
        onSelectOffer={setSelectedOffer}
        onBuyOffer={beginBuy}
        isAdmin={profile?.role === "admin"}
        onHome={() => navigate("marketplace")}
        onCoupons={() => navigate("deals")}
        onAbout={() => document.getElementById("about")?.scrollIntoView({ behavior: "smooth" })}
        onVehiclePortal={redeem}
      />}
      {view === "garages" && <Suspense fallback={<div className="page-width py-20 text-sm">Loading garage directory…</div>}><GarageFinderPage onFindCoupons={() => navigate("marketplace")} /></Suspense>}
      {view === "account" && (
        isAuthenticated ? <Suspense fallback={<div className="page-width py-20 text-sm text-slate-500">Loading your vehicles…</div>}><AccountPage /></Suspense> : <section className="page-width py-20 text-center"><h1 className="font-display text-2xl font-black">Your coupons, in one place.</h1><button onClick={redeem} className="mt-4 rounded-xl bg-[#ef3340] px-5 py-3 text-sm font-bold text-white">Sign in to profile</button></section>
      )}
      {view === "admin" && (
        profile?.role === "admin" ? <Suspense fallback={<div className="page-width py-20 text-sm">Loading admin portal…</div>}><AdminPage /></Suspense> : <DemoAdminLogin onSuccess={() => navigate("admin")} />
      )}
      {view === "garage" && <Suspense fallback={<div className="page-width py-20 text-sm">Loading garage tools…</div>}><ScanPage onSignIn={redeem} /></Suspense>}
      {selectedOffer && <PassDetails offer={selectedOffer} onClose={() => setSelectedOffer(null)} onBuy={() => beginBuy(selectedOffer)} />}
      {garagePickOffer && <GaragePickerDialog offer={garagePickOffer} garages={garages} onClose={() => setGaragePickOffer(null)} onSelect={(garage) => buyCouponAtGarage(garagePickOffer, garage)} />}
      {checkoutPass && <Suspense fallback={<div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"><div className="rounded-xl bg-white px-5 py-4 text-sm font-bold">Preparing checkout…</div></div>}><CheckoutDialog garage={checkoutPass.garage} offer={checkoutPass.offer} onClose={() => setCheckoutPass(null)} onGoDashboard={() => { setCheckoutPass(null); navigate("account"); }} /></Suspense>}
      {authOpen && <Suspense fallback={<div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"><div className="rounded-xl bg-white px-5 py-4 text-sm font-bold">Preparing sign-in…</div></div>}><AuthDialog intent={authIntent} onClose={() => setAuthOpen(false)} onComplete={authComplete} /></Suspense>}
      {authLoading && <div className="sr-only" aria-live="polite">Checking your account</div>}
    </div>
  );
}
