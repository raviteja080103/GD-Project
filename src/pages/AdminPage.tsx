import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { AlertCircle, BadgeCheck, Building2, CircleDollarSign, LoaderCircle, MapPin, Plus, Save, ShieldCheck, Users, Wrench } from "lucide-react";
import { localDemoMode } from "../auth/AuthProvider";

interface AdminGarage {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  locality: string | null;
  city: string;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  contact_email: string | null;
  whatsapp_phone: string | null;
  is_demo: boolean;
  is_active: boolean;
}

interface AdminBenefit {
  id: string;
  title: string;
  description: string | null;
  max_uses_per_pass: number;
  is_redeemable: boolean;
  quantity_confirmed: boolean;
  display_order: number;
}

interface AdminOffer {
  id: string;
  garage_id: string;
  title: string;
  description: string;
  price_inr: number | null;
  validity_days: number;
  terms_and_conditions: string[];
  status: "draft" | "published" | "archived";
  is_featured: boolean;
  is_demo: boolean;
  offer_benefits: AdminBenefit[];
  offer_garages: { garage_id: string }[];
}

interface AdminPurchase {
  id: string;
  coupon_id: string;
  vehicle_registration: string;
  status: string;
  price_inr: number;
  paid_at: string | null;
  valid_until: string | null;
  customer_phone: string | null;
  garage_name: string | null;
  offer_title: string | null;
}

type AdminTab = "overview" | "garages" | "passes" | "purchases" | "staff";

const emptyGarage = {
  name: "",
  description: "",
  address: "",
  locality: "",
  city: "Hyderabad",
  postal_code: "",
  latitude: "",
  longitude: "",
  phone: "",
  contact_email: "",
  whatsapp_phone: "",
  is_active: false,
};

const emptyOffer: {
  title: string;
  description: string;
  price_inr: string;
  validity_days: string;
  terms_and_conditions: string;
  status: "draft" | "published" | "archived";
  is_featured: boolean;
} = {
  title: "",
  description: "",
  price_inr: "",
  validity_days: "365",
  terms_and_conditions: "",
  status: "draft" as const,
  is_featured: false,
};

function inputNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function AdminBenefitRow({ benefit, onSave }: { benefit: AdminBenefit; onSave: (id: string, values: Partial<AdminBenefit>) => Promise<void> }) {
  const [title, setTitle] = useState(benefit.title);
  const [uses, setUses] = useState(String(benefit.max_uses_per_pass));
  const [description, setDescription] = useState(benefit.description ?? "");
  const [redeemable, setRedeemable] = useState(benefit.is_redeemable);
  const [quantityConfirmed, setQuantityConfirmed] = useState(benefit.quantity_confirmed);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await onSave(benefit.id, {
        title,
        description: description || null,
        max_uses_per_pass: Math.max(1, Number(uses) || 1),
        is_redeemable: redeemable,
        quantity_confirmed: quantityConfirmed,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2 rounded-xl border border-slate-100 bg-[#fbfcf9] p-3 md:grid-cols-[1fr_1fr_70px_115px_120px_auto] md:items-center">
      <input className="field !py-2 text-xs" value={title} onChange={(event) => setTitle(event.target.value)} aria-label="Benefit title" />
      <input className="field !py-2 text-xs" value={description} onChange={(event) => setDescription(event.target.value)} aria-label="Benefit description" placeholder="Description" />
      <input className="field !py-2 text-xs" type="number" min={1} max={1000} value={uses} onChange={(event) => setUses(event.target.value)} aria-label="Uses per pass" />
      <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500"><input type="checkbox" checked={redeemable} onChange={(event) => setRedeemable(event.target.checked)} />Activate / redeem</label>
      <label className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500"><input type="checkbox" checked={quantityConfirmed} onChange={(event) => setQuantityConfirmed(event.target.checked)} />Garage confirmed</label>
      <button onClick={() => void save()} disabled={busy} className="flex items-center justify-center gap-1.5 rounded-lg bg-ink px-3 py-2 text-xs font-bold text-white"><Save size={13} />{busy ? "Saving" : "Save"}</button>
    </div>
  );
}

export function AdminPage() {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [garages, setGarages] = useState<AdminGarage[]>([]);
  const [offers, setOffers] = useState<AdminOffer[]>([]);
  const [purchases, setPurchases] = useState<AdminPurchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedGarageId, setSelectedGarageId] = useState("");
  const [selectedOfferId, setSelectedOfferId] = useState("");
  const [selectedGarageIds, setSelectedGarageIds] = useState<string[]>([]);
  const [garageForm, setGarageForm] = useState({ ...emptyGarage });
  const [offerForm, setOfferForm] = useState({ ...emptyOffer });
  const [benefitForm, setBenefitForm] = useState({ title: "", description: "", max_uses_per_pass: "1" });
  const [staffForm, setStaffForm] = useState({ phone: "", garage_id: "" });

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [garageRows, offerRows, purchaseRows] = await Promise.all([
        api<AdminGarage[]>("/admin/garages"),
        api<AdminOffer[]>("/admin/offers"),
        api<AdminPurchase[]>("/admin/purchases"),
      ]);
      setGarages(garageRows);
      setOffers(offerRows);
      setPurchases(purchaseRows);
      setStaffForm((current) => ({ ...current, garage_id: current.garage_id || garageRows[0]?.id || "" }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Admin data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  function chooseGarage(id: string) {
    setSelectedGarageId(id);
    const garage = garages.find((item) => item.id === id);
    setGarageForm(garage ? {
      name: garage.name,
      description: garage.description ?? "",
      address: garage.address ?? "",
      locality: garage.locality ?? "",
      city: garage.city,
      postal_code: garage.postal_code ?? "",
      latitude: garage.latitude === null ? "" : String(garage.latitude),
      longitude: garage.longitude === null ? "" : String(garage.longitude),
      phone: garage.phone ?? "",
      contact_email: garage.contact_email ?? "",
      whatsapp_phone: garage.whatsapp_phone ?? "",
      is_active: garage.is_active,
    } : { ...emptyGarage });
  }

  function chooseOffer(id: string) {
    setSelectedOfferId(id);
    const offer = offers.find((item) => item.id === id);
    setOfferForm(offer ? {
      title: offer.title,
      description: offer.description,
      price_inr: offer.price_inr === null ? "" : String(offer.price_inr),
      validity_days: String(offer.validity_days),
      terms_and_conditions: offer.terms_and_conditions.join("\n"),
      status: offer.status,
      is_featured: offer.is_featured,
    } : { ...emptyOffer });
    setSelectedGarageIds(offer ? offer.offer_garages.map((mapping) => mapping.garage_id) : garages[0] ? [garages[0].id] : []);
  }

  async function saveGarage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    let latitude = inputNumber(garageForm.latitude);
    let longitude = inputNumber(garageForm.longitude);
    if ((latitude === null || longitude === null) && garageForm.address.trim() && import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() && !localDemoMode) {
      try {
        const { geocodeLocation } = await import("../components/MapPanel");
        const point = await geocodeLocation(garageForm.address);
        latitude = point.lat;
        longitude = point.lon;
      } catch {
        if (!localDemoMode) {
          setBusy(false);
          setError("Could not find that garage address on the map. Edit the address or add a restricted Maps API key.");
          return;
        }
      }
    }
    if ((latitude === null || longitude === null) && localDemoMode) {
      const locationIndex = garages.findIndex((garage) => garage.id === selectedGarageId);
      const offset = locationIndex >= 0 ? locationIndex : garages.length;
      latitude = 17.385 + (offset % 9) * 0.006;
      longitude = 78.4867 + (offset % 9) * 0.007;
    }
    const values = {
      ...garageForm,
      latitude,
      longitude,
      postal_code: garageForm.postal_code || null,
      phone: garageForm.phone || null,
      contact_email: garageForm.contact_email || null,
      whatsapp_phone: garageForm.whatsapp_phone || null,
      description: garageForm.description || null,
      address: garageForm.address || null,
      locality: garageForm.locality || null,
    };
    try {
      const path = selectedGarageId ? `/admin/garages/${selectedGarageId}` : "/admin/garages";
      await api(path, { method: selectedGarageId ? "PATCH" : "POST", body: JSON.stringify(values) });
      setNotice(selectedGarageId ? "Garage listing updated." : "Garage listing created.");
      await loadAdminData();
      if (!selectedGarageId) {
        setSelectedGarageId("");
        setGarageForm({ ...emptyGarage });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Garage could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function saveOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const values = {
      garage_ids: selectedGarageIds,
      title: offerForm.title,
      description: offerForm.description,
      price_inr: inputNumber(offerForm.price_inr),
      validity_days: Number(offerForm.validity_days),
      terms_and_conditions: offerForm.terms_and_conditions.split("\n").map((line) => line.trim()).filter(Boolean),
      status: offerForm.status,
      is_featured: offerForm.is_featured,
    };
    if (selectedGarageIds.length === 0) {
      setBusy(false);
      setError("Select at least one garage where customers can use this coupon.");
      return;
    }
    try {
      const path = selectedOfferId ? `/admin/offers/${selectedOfferId}` : "/admin/offers";
      await api(path, { method: selectedOfferId ? "PATCH" : "POST", body: JSON.stringify(values) });
      setNotice(selectedOfferId ? "Pass details updated." : "Pass created as a draft.");
      await loadAdminData();
      if (!selectedOfferId) {
        setSelectedOfferId("");
        setOfferForm({ ...emptyOffer });
        setSelectedGarageIds(garages[0] ? [garages[0].id] : []);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Pass could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function saveBenefit(id: string, values: Partial<AdminBenefit>) {
    setError("");
    try {
      await api(`/admin/benefits/${id}`, { method: "PATCH", body: JSON.stringify(values) });
      setNotice("Benefit updated. Existing paid passes retain their original terms.");
      await loadAdminData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Benefit could not be updated.");
    }
  }

  async function createBenefit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOfferId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/admin/offers/${selectedOfferId}/benefits`, {
        method: "POST",
        body: JSON.stringify({
          title: benefitForm.title,
          description: benefitForm.description || null,
          max_uses_per_pass: Number(benefitForm.max_uses_per_pass),
          is_redeemable: true,
          display_order: (offers.find((offer) => offer.id === selectedOfferId)?.offer_benefits.length ?? 0) * 10 + 10,
        }),
      });
      setBenefitForm({ title: "", description: "", max_uses_per_pass: "1" });
      setNotice("Benefit added. Review the pass before publishing.");
      await loadAdminData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Benefit could not be added.");
    } finally {
      setBusy(false);
    }
  }

  async function assignStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/admin/staff", { method: "POST", body: JSON.stringify(staffForm) });
      setNotice("Garage staff access assigned.");
      setStaffForm((current) => ({ ...current, phone: "" }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Staff assignment failed.");
    } finally {
      setBusy(false);
    }
  }

  const selectedOffer = offers.find((offer) => offer.id === selectedOfferId);
  const paidCount = purchases.filter((purchase) => purchase.status === "paid").length;
  const draftCount = offers.filter((offer) => offer.status === "draft").length;
  const tabs: { id: AdminTab; label: string; icon: typeof Building2 }[] = [
    { id: "overview", label: "Overview", icon: Wrench },
    { id: "garages", label: "Garages", icon: Building2 },
    { id: "passes", label: "Passes & benefits", icon: BadgeCheck },
    { id: "purchases", label: "Purchases", icon: CircleDollarSign },
    { id: "staff", label: "Garage staff", icon: Users },
  ];

  return (
    <main className="page-width pb-20 pt-9 sm:pt-12">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow text-[#67864e]">Operations workspace</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Admin portal</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Manage garage listings, passes, benefits, staff access, and purchases. Drafts never appear in the customer catalog.</p>
        </div>
        <button onClick={() => void loadAdminData()} disabled={loading} className="rounded-xl border border-[#dfe5da] bg-white px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-[#f4f6f1]">{loading ? "Refreshing…" : "Refresh data"}</button>
      </div>

      <div className="mt-7 flex gap-2 overflow-x-auto pb-2 no-scrollbar">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => { setTab(id); setNotice(""); setError(""); }} className={`flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${tab === id ? "bg-ink text-white" : "border border-[#e2e7de] bg-white text-slate-500 hover:bg-[#f2f5ee]"}`}>
            <Icon size={15} />{label}
          </button>
        ))}
      </div>

      {(error || notice) && (
        <div role={error ? "alert" : "status"} className={`mt-5 flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${error ? "bg-red-50 text-red-700" : "bg-[#f0f7e9] text-[#456b26]"}`}>
          {error ? <AlertCircle size={17} className="mt-0.5 shrink-0" /> : <BadgeCheck size={17} className="mt-0.5 shrink-0" />}
          {error || notice}
        </div>
      )}
      {loading && <div className="mt-6 flex items-center gap-2 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin" /> Loading admin data…</div>}

      {!loading && tab === "overview" && (
        <div className="mt-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Garage listings", String(garages.length), "All managed partners"],
              ["Published passes", String(offers.filter((offer) => offer.status === "published").length), "Visible in the catalog"],
              ["Draft passes", String(draftCount), "Need review before publishing"],
              ["Paid purchases", String(paidCount), "Across all vehicles"],
            ].map(([label, value, caption]) => (
              <div key={label} className="rounded-2xl border border-[#e4e9df] bg-white p-5">
                <p className="text-xs font-semibold text-slate-500">{label}</p>
                <p className="mt-2 font-display text-3xl font-extrabold text-ink">{value}</p>
                <p className="mt-1 text-[11px] text-slate-400">{caption}</p>
              </div>
            ))}
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_.85fr]">
            <section className="rounded-2xl border border-[#e4e9df] bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div><h2 className="font-display text-lg font-extrabold text-ink">Launch checklist</h2><p className="mt-1 text-xs text-slate-500">Complete these before customers can buy.</p></div>
                <span className="rounded-full bg-[#f0f7e9] px-3 py-1 text-[10px] font-bold text-[#527a2e]">Rodeo VIP</span>
              </div>
              <ul className="mt-5 space-y-3">
                {[
                  ["Confirm ₹899 pass price and tax treatment", "The supplied launch price is seeded at ₹899; verify the total customer amount before publishing."],
                  ["Add garage address, contact and map pin", "Address and map pin power nearby search; phone and notification contacts are shown to customers and staff."],
                  ["Review benefit counts and legal terms", "Unspecified benefit quantities have draft defaults; confirm them with Rodeo."],
                  ["Publish the garage and pass", "The portal enforces listing requirements before publishing."],
                ].map(([title, detail], index) => (
                  <li key={title} className="flex gap-3 rounded-xl bg-[#f8f9f5] p-3.5">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-[#6b8754] ring-1 ring-[#e2e9db]">{index + 1}</span>
                    <div><p className="text-sm font-bold text-ink">{title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p></div>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-2xl bg-ink p-6 text-white">
              <p className="eyebrow text-leaf">Inventory rule</p>
              <h2 className="mt-3 font-display text-2xl font-extrabold">300 paid passes per garage, per month.</h2>
              <p className="mt-3 text-sm leading-6 text-white/65">Checkout reserves inventory atomically. Failed and abandoned payments release their reservation; only successfully captured payments count toward the monthly limit.</p>
              <div className="mt-6 flex items-center gap-2 border-t border-white/10 pt-5 text-xs text-white/55"><ShieldCheck size={15} className="text-leaf" /> Current month inventory is enforced server-side.</div>
            </section>
          </div>
        </div>
      )}

      {!loading && tab === "garages" && (
        <div className="mt-6 grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
          <section className="rounded-2xl border border-[#e4e9df] bg-white p-5">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="font-display text-lg font-extrabold text-ink">Garage listings</h2><p className="mt-1 text-xs text-slate-500">Choose a listing to edit or start a new one.</p></div>
              <button onClick={() => chooseGarage("")} className="flex items-center gap-1.5 rounded-lg bg-[#eef5e5] px-3 py-2 text-xs font-bold text-[#527a2e]"><Plus size={14} />New</button>
            </div>
            <div className="mt-4 space-y-2">
              {garages.map((garage) => (
                <button key={garage.id} onClick={() => chooseGarage(garage.id)} className={`w-full rounded-xl border p-3 text-left transition ${selectedGarageId === garage.id ? "border-[#b9d39f] bg-[#f4f8ef]" : "border-slate-100 hover:bg-[#fafbf8]"}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-ink">{garage.name}{garage.is_demo ? " · DEMO" : ""}</span>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold uppercase ${garage.is_active ? "bg-[#edf5e6] text-[#456b26]" : "bg-amber-50 text-amber-700"}`}>{garage.is_active ? "Active" : "Draft"}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} />{garage.locality || "Location missing"}{garage.city ? `, ${garage.city}` : ""}</span>
                </button>
              ))}
            </div>
          </section>
          <form onSubmit={saveGarage} className="rounded-2xl border border-[#e4e9df] bg-white p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-lg font-extrabold text-ink">{selectedGarageId ? "Edit garage details" : "Create garage listing"}</h2>
              <p className="mt-1 text-xs text-slate-500">Enter its street address and area. Map coordinates are filled automatically for this demo.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Garage name<input className="field mt-1.5" required minLength={2} maxLength={120} value={garageForm.name} onChange={(event) => setGarageForm({ ...garageForm, name: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Short description<textarea className="field mt-1.5 min-h-20" maxLength={2000} value={garageForm.description} onChange={(event) => setGarageForm({ ...garageForm, description: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Full address<input className="field mt-1.5" value={garageForm.address} onChange={(event) => setGarageForm({ ...garageForm, address: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Locality<input className="field mt-1.5" value={garageForm.locality} onChange={(event) => setGarageForm({ ...garageForm, locality: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">City<input className="field mt-1.5" value={garageForm.city} onChange={(event) => setGarageForm({ ...garageForm, city: event.target.value })} required /></label>
              <p className="rounded-xl bg-[#f7f7f8] p-3 text-[10px] leading-4 text-slate-500 sm:col-span-2">Map coordinates are found automatically from the address when Maps is configured. Local demo uses a clearly approximate Hyderabad pin.</p>
              <label className="text-xs font-bold text-slate-600">Postal code<input className="field mt-1.5" value={garageForm.postal_code} onChange={(event) => setGarageForm({ ...garageForm, postal_code: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Customer contact phone<input className="field mt-1.5" type="tel" value={garageForm.phone} onChange={(event) => setGarageForm({ ...garageForm, phone: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Garage notification email<input className="field mt-1.5" type="email" value={garageForm.contact_email} onChange={(event) => setGarageForm({ ...garageForm, contact_email: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Garage WhatsApp number<input className="field mt-1.5" type="tel" value={garageForm.whatsapp_phone} onChange={(event) => setGarageForm({ ...garageForm, whatsapp_phone: event.target.value })} placeholder="+91 98..." /></label>
            </div>
            <label className="mt-4 flex items-center gap-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={garageForm.is_active} onChange={(event) => setGarageForm({ ...garageForm, is_active: event.target.checked })} />
              Activate listing for customers
            </label>
            <button disabled={busy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white"><Save size={15} />{busy ? "Saving…" : "Save garage"}</button>
          </form>
        </div>
      )}

      {!loading && tab === "passes" && (
        <div className="mt-6 grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
          <section className="space-y-5">
            <div className="rounded-2xl border border-[#e4e9df] bg-white p-5">
              <div className="flex items-center justify-between gap-3">
                <div><h2 className="font-display text-lg font-extrabold text-ink">Pass catalog</h2><p className="mt-1 text-xs text-slate-500">Edit a pass or create a new draft.</p></div>
                <button onClick={() => chooseOffer("")} className="flex items-center gap-1.5 rounded-lg bg-[#eef5e5] px-3 py-2 text-xs font-bold text-[#527a2e]"><Plus size={14} />New</button>
              </div>
              <div className="mt-4 space-y-2">
                {offers.map((offer) => (
                  <button key={offer.id} onClick={() => chooseOffer(offer.id)} className={`w-full rounded-xl border p-3 text-left transition ${selectedOfferId === offer.id ? "border-[#b9d39f] bg-[#f4f8ef]" : "border-slate-100 hover:bg-[#fafbf8]"}`}>
                    <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-bold text-ink">{offer.title}{offer.is_demo ? " · DEMO" : ""}</span><span className="text-[9px] font-bold uppercase text-slate-500">{offer.status}{offer.is_featured ? " · featured" : ""}</span></span>
                    <span className="mt-1 block text-xs text-slate-500">{offer.offer_garages.length} garage{offer.offer_garages.length === 1 ? "" : "s"} · {offer.price_inr === null ? "Price not set" : `₹${offer.price_inr.toLocaleString("en-IN")}`}{offer.is_featured ? " · Featured" : ""}</span>
                  </button>
                ))}
              </div>
            </div>
            {selectedOffer && (
              <div className="rounded-2xl border border-[#e4e9df] bg-white p-5">
                <h3 className="font-display text-base font-extrabold text-ink">Benefit entitlements</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">These counts are copied onto each pass at purchase. Editing a benefit does not change already-issued passes.</p>
                <div className="mt-4 space-y-2">
                  {selectedOffer.offer_benefits.map((benefit) => <AdminBenefitRow key={`${benefit.id}-${benefit.quantity_confirmed}`} benefit={benefit} onSave={saveBenefit} />)}
                  {selectedOffer.offer_benefits.length === 0 && <p className="rounded-xl bg-[#f8f9f5] p-4 text-xs text-slate-500">Add at least one benefit before publishing.</p>}
                </div>
                <form onSubmit={createBenefit} className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-[1.2fr_1.2fr_100px_auto]">
                  <input className="field !py-2 text-xs" placeholder="Benefit name" required value={benefitForm.title} onChange={(event) => setBenefitForm({ ...benefitForm, title: event.target.value })} />
                  <input className="field !py-2 text-xs" placeholder="Description" value={benefitForm.description} onChange={(event) => setBenefitForm({ ...benefitForm, description: event.target.value })} />
                  <input className="field !py-2 text-xs" type="number" min={1} max={1000} required value={benefitForm.max_uses_per_pass} onChange={(event) => setBenefitForm({ ...benefitForm, max_uses_per_pass: event.target.value })} />
                  <button disabled={busy} className="flex items-center justify-center gap-1.5 rounded-lg bg-[#eef5e5] px-3 py-2 text-xs font-bold text-[#527a2e]"><Plus size={13} />Add</button>
                </form>
              </div>
            )}
          </section>

          <form onSubmit={saveOffer} className="rounded-2xl border border-[#e4e9df] bg-white p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-lg font-extrabold text-ink">{selectedOfferId ? "Edit pass" : "Create pass"}</h2>
              <p className="mt-1 text-xs text-slate-500">Coupons are shared offers. Choose every garage where this coupon is accepted.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset className="rounded-xl border border-[#e7e7ea] p-3 sm:col-span-2">
                <legend className="px-1 text-xs font-bold text-slate-600">Participating garages</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {garages.map((garage) => <label key={garage.id} className="flex items-center gap-2 rounded-lg bg-[#f7f7f8] p-2.5 text-xs font-semibold text-slate-700"><input type="checkbox" checked={selectedGarageIds.includes(garage.id)} onChange={(event) => setSelectedGarageIds((current) => event.target.checked ? [...current, garage.id] : current.filter((id) => id !== garage.id))} />{garage.name}</label>)}
                </div>
                {garages.length === 0 && <p className="text-xs text-slate-500">Create a garage first.</p>}
              </fieldset>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Pass title<input className="field mt-1.5" required minLength={2} maxLength={160} value={offerForm.title} onChange={(event) => setOfferForm({ ...offerForm, title: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Description<textarea className="field mt-1.5 min-h-20" maxLength={5000} value={offerForm.description} onChange={(event) => setOfferForm({ ...offerForm, description: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Total customer price (INR)<input className="field mt-1.5" type="number" min={1} step="0.01" value={offerForm.price_inr} onChange={(event) => setOfferForm({ ...offerForm, price_inr: event.target.value })} /><span className="mt-1 block font-normal leading-4 text-slate-400">Confirm tax and invoice treatment with the client; checkout charges this amount.</span></label>
              <label className="text-xs font-bold text-slate-600">Validity (days)<input className="field mt-1.5" type="number" min={1} max={3650} required value={offerForm.validity_days} onChange={(event) => setOfferForm({ ...offerForm, validity_days: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Rules and regulations <span className="font-normal text-slate-400">(one per line)</span><textarea className="field mt-1.5 min-h-32" value={offerForm.terms_and_conditions} onChange={(event) => setOfferForm({ ...offerForm, terms_and_conditions: event.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Publication status<select className="field mt-1.5" value={offerForm.status} onChange={(event) => setOfferForm({ ...offerForm, status: event.target.value as typeof offerForm.status })}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" checked={offerForm.is_featured} onChange={(event) => setOfferForm({ ...offerForm, is_featured: event.target.checked })} />Feature on home hero</label>
            </div>
            {selectedOffer && selectedOffer.offer_benefits.length === 0 && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Add at least one benefit to the pass before publishing.</p>}
            <button disabled={busy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white"><Save size={15} />{busy ? "Saving…" : "Save pass"}</button>
          </form>
        </div>
      )}

      {!loading && tab === "purchases" && (
        <section className="mt-6 overflow-hidden rounded-2xl border border-[#e4e9df] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
            <div><h2 className="font-display text-lg font-extrabold text-ink">All purchases</h2><p className="mt-1 text-xs text-slate-500">Payment and vehicle-linked pass history.</p></div>
            <span className="rounded-full bg-[#f2f5ee] px-3 py-1 text-xs font-bold text-[#53634a]">{purchases.length} orders</span>
          </div>
          {purchases.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">No purchases yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-[#f8f9f5] text-[10px] uppercase tracking-[.12em] text-slate-400"><tr><th className="px-5 py-3">Pass / garage</th><th className="px-5 py-3">Customer</th><th className="px-5 py-3">Vehicle</th><th className="px-5 py-3">Amount</th><th className="px-5 py-3">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {purchases.map((purchase) => <tr key={purchase.id}><td className="px-5 py-4"><p className="font-bold text-ink">{purchase.offer_title}</p><p className="mt-1 text-slate-400">{purchase.garage_name} · {purchase.coupon_id}</p></td><td className="px-5 py-4 text-slate-600">{purchase.customer_phone}</td><td className="px-5 py-4 font-mono font-bold text-slate-700">{purchase.vehicle_registration}</td><td className="px-5 py-4 font-bold text-ink">₹{purchase.price_inr.toLocaleString("en-IN")}</td><td className="px-5 py-4"><span className="rounded-full bg-[#f2f5ee] px-2.5 py-1 text-[10px] font-bold uppercase text-[#53634a]">{purchase.status.replaceAll("_", " ")}</span></td></tr>)}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!loading && tab === "staff" && (
        <section className="mt-6 max-w-2xl rounded-2xl border border-[#e4e9df] bg-white p-5 sm:p-6">
          <h2 className="font-display text-lg font-extrabold text-ink">Assign garage staff</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">The staff member must first create and verify a customer account. Assigning them here grants staff access only to the selected garage.</p>
          <form onSubmit={assignStaff} className="mt-5 space-y-4">
            <label className="block text-xs font-bold text-slate-600">Staff account phone<input className="field mt-1.5" type="tel" required minLength={10} maxLength={16} value={staffForm.phone} onChange={(event) => setStaffForm({ ...staffForm, phone: event.target.value })} placeholder="10-digit number" /></label>
            <label className="block text-xs font-bold text-slate-600">Garage<select className="field mt-1.5" required value={staffForm.garage_id} onChange={(event) => setStaffForm({ ...staffForm, garage_id: event.target.value })}><option value="">Select a garage</option>{garages.map((garage) => <option key={garage.id} value={garage.id}>{garage.name}</option>)}</select></label>
            <button disabled={busy} className="flex items-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-bold text-white"><Users size={15} />{busy ? "Assigning…" : "Assign staff access"}</button>
          </form>
        </section>
      )}
    </main>
  );
}
