import { useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/react";
import { ArrowRight, Check, CreditCard, Landmark, LoaderCircle, ShieldCheck, Sparkles, Upload } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";

import AppLayout from "../Components/layout/AppLayout/AppLayout";
import { useMerchant } from "../Context/MerchantContext";
import {
    getBillingSummary,
    getSubscriptionBankDetails,
    getSubscriptionPlans,
    getSubscriptionPaymentHistory,
    startSubscriptionPayment,
    reconcileSubscriptionPayment,
    submitSubscriptionBankTransferProof,
    cancelSubscriptionPayment,
    cancelSubscriptionEzoneCheckout,
    type BillingSummary,
    type BankDetails,
    type SubscriptionPlan,
} from "../services/subscriptionApi";

function formatMoney(value: number, currency: string) {
    const amount = new Intl.NumberFormat("en-LY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(value);
    return `${currency} ${amount}`;
}

function planDisplayName(plan: Pick<SubscriptionPlan, "code" | "name">) {
    if (plan.code === "ThreeMonths") return "3 months";
    if (plan.code === "Yearly") return "Yearly";
    return plan.name;
}

function PlanCard({
    plan,
    busy,
    activePaidPlan,
    paymentPending,
    onChoose,
}: {
    plan: SubscriptionPlan;
    busy: string | null;
    activePaidPlan: boolean;
    paymentPending: boolean;
    onChoose: (method: "BankTransfer" | "EzonePay") => void;
}) {
    const annual = plan.code === "Yearly";
    const saving = annual ? 100 : 0;
    const benefits = [
        "Keep your storefront published",
        "Continue accepting new orders",
        "Secure subscription payment records",
    ];

    return (
        <article className={[
            "relative overflow-hidden rounded-3xl border p-6 text-start transition sm:p-7",
            annual
                ? "border-violet-400/45 bg-gradient-to-br from-violet-500/20 via-slate-900 to-slate-950 shadow-[0_20px_60px_-30px_rgba(139,92,246,.9)]"
                : "border-slate-800 bg-slate-900/75 hover:border-slate-700",
        ].join(" ")}>
            {annual && <>
                <div className="absolute -end-16 -top-16 h-48 w-48 rounded-full bg-violet-500/15 blur-3xl" />
                <span className="relative inline-flex items-center gap-1.5 rounded-full border border-violet-300/25 bg-violet-400/15 px-3 py-1 text-xs font-bold text-violet-100">
                    <Sparkles size={13} /> Best value
                </span>
            </>}
            <div className={annual ? "relative mt-5" : ""}>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-violet-300">
                    {`${plan.durationMonths} months of access`}
                </p>
                <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">{planDisplayName(plan)}</h2>
                <p className="mt-1 text-sm text-slate-400">
                    {annual ? "One payment, a full year of momentum." : "Flexible coverage for your store."}
                </p>

                <div className="mt-7">
                    <span className="text-4xl font-black tracking-tight text-white">{formatMoney(plan.price, plan.currency)}</span>
                </div>
                {annual ? (
                    <p className="mt-2 inline-flex rounded-lg bg-emerald-400/10 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                        Save {formatMoney(saving, plan.currency)} compared with four 3-month renewals
                    </p>
                ) : <p className="mt-2 text-xs text-slate-500">One secure renewal payment.</p>}

                <ul className="mt-6 space-y-2.5 border-t border-slate-800/80 pt-5 text-sm text-slate-300">
                    {benefits.map((benefit) => <li key={benefit} className="flex items-center gap-2.5"><Check size={15} className="shrink-0 text-emerald-400" />{benefit}</li>)}
                </ul>

                <div className="mt-7 grid gap-2 sm:grid-cols-2">
                    <button type="button" disabled={busy !== null || activePaidPlan || paymentPending} onClick={() => onChoose("EzonePay")}
                        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-55">
                        {busy === `${plan.code}:EzonePay` ? <LoaderCircle size={16} className="animate-spin" /> : <CreditCard size={16} />}
                        {activePaidPlan ? "Plan already active" : "Pay with Ezone"}
                    </button>
                    <button type="button" disabled={busy !== null || activePaidPlan || paymentPending} onClick={() => onChoose("BankTransfer")}
                        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950/20 px-4 text-sm font-bold text-slate-100 transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-55">
                        <Landmark size={16} /> Bank transfer
                    </button>
                </div>
            </div>
        </article>
    );
}

export default function MerchantBillingPage() {
    const { getToken } = useAuth();
    const { activeMerchant } = useMerchant();
    const location = useLocation();
    const navigate = useNavigate();
    const reconciledPayment = useRef<string | null>(null);
    const billingLoadStartedForMerchant = useRef<number | null>(null);
    const [summary, setSummary] = useState<BillingSummary | null>(null);
    const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
    const [paymentHistory, setPaymentHistory] = useState<import("../services/subscriptionApi").SubscriptionPayment[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [bankDetails, setBankDetails] = useState<BankDetails | null>(null);
    const [selectedBankPlan, setSelectedBankPlan] = useState<SubscriptionPlan | null>(null);

    useEffect(() => {
        if (!activeMerchant) return;

        /* React Strict Mode replays effects in development. One request per
         * merchant prevents the billing screen from calling every endpoint
         * twice while retaining a fresh load when the merchant changes. */
        if (billingLoadStartedForMerchant.current === activeMerchant.id) {
            return;
        }

        const merchantId = activeMerchant.id;
        billingLoadStartedForMerchant.current = merchantId;
        setLoading(true);
        setError(null);
        void Promise.all([
            getBillingSummary(getToken, merchantId),
            getSubscriptionPlans(getToken, merchantId),
            getSubscriptionPaymentHistory(getToken, merchantId),
        ]).then(([nextSummary, nextPlans, nextHistory]) => {
            if (billingLoadStartedForMerchant.current === merchantId) {
                setSummary(nextSummary);
                setPlans(nextPlans);
                setPaymentHistory(nextHistory);

                const hasPendingBankTransfer = nextHistory.some((payment) =>
                    payment.paymentMethod === "BankTransfer" &&
                    (payment.status === "AwaitingPayment" || payment.status === "AwaitingReview"),
                );

                if (hasPendingBankTransfer) {
                    void getSubscriptionBankDetails(getToken, merchantId)
                        .then((details) => setBankDetails(details))
                        .catch((reason: unknown) => setError(
                            reason instanceof Error
                                ? reason.message
                                : "Could not load the bank details.",
                        ));
                }
            }
        }).catch((reason: unknown) => {
            if (billingLoadStartedForMerchant.current === merchantId) {
                setError(reason instanceof Error ? reason.message : "Could not load subscription billing.");
            }
        }).finally(() => {
            if (billingLoadStartedForMerchant.current === merchantId) {
                setLoading(false);
            }
        });
    }, [activeMerchant?.id, getToken]);

    useEffect(() => {
        if (!activeMerchant) return;
        const paymentId = new URLSearchParams(location.search).get("subscriptionPayment");
        if (!paymentId || reconciledPayment.current === paymentId || !/^\d+$/.test(paymentId)) return;
        reconciledPayment.current = paymentId;
        void reconcileSubscriptionPayment(getToken, activeMerchant.id, Number(paymentId))
            .then((next) => setSummary(next))
            .catch((reason) => setError(reason instanceof Error ? reason.message : "Payment confirmation is still pending."))
            .finally(() => navigate("/merchant/billing", { replace: true }));
    }, [activeMerchant?.id, getToken, location.search, navigate]);

    async function begin(plan: SubscriptionPlan, method: "BankTransfer" | "EzonePay") {
        if (!activeMerchant) return;
        if (method === "BankTransfer") {
            setBusy(`${plan.code}:${method}`);
            setError(null);
            try {
                const details = bankDetails ?? await getSubscriptionBankDetails(
                    getToken,
                    activeMerchant.id,
                );
                setBankDetails(details);
                setSelectedBankPlan(plan);
            } catch (reason) {
                setError(
                    reason instanceof Error
                        ? reason.message
                        : "Could not load the bank details.",
                );
            } finally {
                setBusy(null);
            }
            return;
        }
        setBusy(`${plan.code}:${method}`);
        setError(null);
        try {
            const started = await startSubscriptionPayment(getToken, activeMerchant.id, plan.code, method);
            if (started.redirectUrl) { window.location.assign(started.redirectUrl); return; }
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not start the subscription payment.");
        } finally { setBusy(null); }
    }

    async function submitProof(file: File | null) {
        if (!file || !selectedBankPlan || !activeMerchant) return;
        setBusy("proof");
        setError(null);
        try {
            const payment = await submitSubscriptionBankTransferProof(
                getToken,
                activeMerchant.id,
                selectedBankPlan.code,
                file,
            );
            setPaymentHistory((current) => [payment, ...current]);
            setSummary((current) => current ? {
                ...current,
                pendingCheckout: {
                    id: payment.id,
                    paymentMethod: "BankTransfer",
                    planCode: payment.planCode,
                    planName: payment.planName,
                    amount: payment.amount,
                    currency: payment.currency,
                    expiresAt: payment.expiresAt,
                    redirectUrl: null,
                    cancellable: true,
                },
            } : current);
            setSelectedBankPlan(null);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not upload the payment proof.");
        } finally { setBusy(null); }
    }

    async function cancelPendingBankTransfer() {
        if (!activeMerchant || !pendingBankPayment) return;
        setBusy("cancel-bank-transfer");
        setError(null);
        try {
            const cancelled = await cancelSubscriptionPayment(
                getToken,
                activeMerchant.id,
                pendingBankPayment.id,
            );
            setPaymentHistory((current) => current.map((payment) =>
                payment.id === cancelled.id ? cancelled : payment,
            ));
            setSummary((current) => current ? { ...current, pendingCheckout: null } : current);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not cancel the pending payment.");
        } finally { setBusy(null); }
    }

    async function cancelPendingEzoneCheckout() {
        if (!activeMerchant || !pendingEzoneCheckout) return;
        setBusy("cancel-ezone-checkout");
        setError(null);
        try {
            const next = await cancelSubscriptionEzoneCheckout(
                getToken,
                activeMerchant.id,
                pendingEzoneCheckout.id,
            );
            setSummary(next);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not cancel the pending payment.");
        } finally { setBusy(null); }
    }

    const date = (value?: string | null) => value ? new Intl.DateTimeFormat("en-LY", { dateStyle: "medium" }).format(new Date(value)) : "";
    const statusTitle = summary?.status === "Trialing" ? "Your 2-month free trial is active" : summary?.status === "Active" ? "Your storefront access is active" : "Renew to restore your storefront";
    const statusCopy = summary?.status === "Trialing" ? `Trial ends ${date(summary.trialEndsAt)}. A paid plan activates immediately and replaces the free trial.` : summary?.currentPeriodEndsAt ? `Your paid access ends ${date(summary.currentPeriodEndsAt)}.` : "Your storefront is unpublished and customers cannot place orders until you renew.";
    const activePaidPlan = Boolean(summary?.status === "Active" && summary.currentPeriodEndsAt && new Date(summary.currentPeriodEndsAt).getTime() > Date.now());
    const currentPlanLabel = summary?.status === "Trialing" ? "Free trial" : summary?.status === "Active" ? "Paid access" : "No active plan";
    const pendingBankPayment = paymentHistory.find((payment) =>
        payment.paymentMethod === "BankTransfer" &&
        (payment.status === "AwaitingPayment" || payment.status === "AwaitingReview"),
    ) ?? null;
    const pendingEzoneCheckout = summary?.pendingCheckout?.paymentMethod === "EzonePay"
        ? summary.pendingCheckout
        : null;
    const paymentInProgress = Boolean(summary?.pendingCheckout || pendingBankPayment);
    const displayedBankPlan = pendingBankPayment
        ? plans.find((plan) => plan.code === pendingBankPayment.planCode) ?? null
        : selectedBankPlan;

    return (
        <AppLayout title={"Subscription & billing"} subtitle="Storefront access and renewal">
            <div className="mx-auto max-w-6xl space-y-7 pb-10 text-start">
                {error && <p role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-100">{error}</p>}
                {loading ? <div className="flex min-h-80 items-center justify-center gap-2 text-slate-400"><LoaderCircle className="animate-spin" size={18} /> Loading billing...</div> : <>
                    {summary && <section className={`overflow-hidden rounded-3xl border p-6 sm:p-8 ${summary.storefrontAccessAllowed ? "border-emerald-500/25 bg-gradient-to-br from-emerald-500/15 via-slate-900 to-slate-950" : "border-rose-500/30 bg-gradient-to-br from-rose-500/15 via-slate-900 to-slate-950"}`}>
                        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                            <div className="max-w-2xl"><span className="inline-flex items-center gap-2 rounded-full bg-slate-950/45 px-3 py-1.5 text-xs font-bold text-slate-200"><ShieldCheck size={14} className={summary.storefrontAccessAllowed ? "text-emerald-300" : "text-rose-300"} />Subscription status</span><h1 className="mt-4 text-2xl font-bold tracking-tight text-white sm:text-3xl">{statusTitle}</h1><p className="mt-2 text-sm leading-6 text-slate-300">{statusCopy}</p>{activePaidPlan && <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-sm font-semibold text-emerald-200"><Check size={16} />Your paid plan is active. Automatic renewal is not enabled.</p>}</div>
                            <div className="rounded-2xl border border-white/10 bg-slate-950/40 px-5 py-4 text-start sm:text-end"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Current plan</p><p className="mt-1 font-bold text-white">{currentPlanLabel}</p></div>
                        </div>
                    </section>}

                    <section><div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end"><div><p className="text-sm font-semibold text-violet-300">Simple, secure billing</p><h2 className="mt-1 text-3xl font-bold tracking-tight text-white">{activePaidPlan ? "Your paid plan is active" : "Choose the right plan"}</h2></div><p className="max-w-md text-sm text-slate-400">{activePaidPlan ? "Automatic renewal is disabled. You can choose a new plan only after the current paid plan ends." : "Pay online with Ezone or send a bank transfer and upload its proof for approval."}</p></div>{pendingEzoneCheckout && <div className="mt-5 flex flex-col gap-4 rounded-2xl border border-amber-400/20 bg-amber-400/10 p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold text-amber-100">An Ezone checkout is already in progress. Finish it or wait for it to expire before choosing another payment method.</p><p className="mt-1 text-sm text-amber-200/85">Plan: {planDisplayName(plans.find((plan) => plan.code === pendingEzoneCheckout.planCode) ?? { code: pendingEzoneCheckout.planCode, name: pendingEzoneCheckout.planName })} · {formatMoney(pendingEzoneCheckout.amount, pendingEzoneCheckout.currency)} · Expires {date(pendingEzoneCheckout.expiresAt)}</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={busy !== null || !pendingEzoneCheckout.redirectUrl} onClick={() => pendingEzoneCheckout.redirectUrl && window.location.assign(pendingEzoneCheckout.redirectUrl)} className="min-h-11 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50">Resume checkout</button><button type="button" disabled={busy !== null || !pendingEzoneCheckout.cancellable} onClick={() => void cancelPendingEzoneCheckout()} className="min-h-11 rounded-xl border border-rose-400/40 px-4 text-sm font-bold text-rose-200 transition hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50">{busy === "cancel-ezone-checkout" ? "Cancelling..." : "Cancel checkout"}</button></div></div>}<div className="mt-6 grid gap-5 lg:grid-cols-2">{plans.map((plan) => <PlanCard key={plan.code} plan={plan} busy={busy} activePaidPlan={activePaidPlan} paymentPending={paymentInProgress} onChoose={(method) => void begin(plan, method)} />)}</div></section>

                    {displayedBankPlan && bankDetails && <section className="rounded-3xl border border-sky-400/25 bg-gradient-to-br from-sky-500/10 via-slate-900 to-slate-950 p-6 sm:p-8"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-sm font-semibold text-sky-300">Bank transfer payment</p><h2 className="mt-1 text-2xl font-bold text-white">Transfer {formatMoney(pendingBankPayment?.amount ?? displayedBankPlan.price, pendingBankPayment?.currency ?? displayedBankPlan.currency)}</h2>{pendingBankPayment ? <p className="mt-2 text-sm text-slate-300">Use this reference so we can match your payment: <span dir="ltr" className="rounded bg-slate-950/60 px-2 py-1 font-mono text-xs text-white">{pendingBankPayment.reference}</span></p> : <p className="mt-2 text-sm text-slate-300">A payment is created only when you upload the transfer proof.</p>}</div><Landmark className="text-sky-300" size={30} /></div><dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[["Bank", bankDetails.bankName], ["Account holder", bankDetails.accountHolder], ["Account number", bankDetails.accountNumber], ["IBAN", bankDetails.iban || "Not provided"]].map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-700/70 bg-slate-950/40 p-4"><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</dt><dd dir={label === "Account number" || label === "IBAN" ? "ltr" : undefined} className="mt-2 break-words text-sm font-bold text-white">{value}</dd></div>)}</dl><p className="mt-5 text-sm leading-6 text-slate-300">{bankDetails.instructions}</p>{pendingBankPayment ? <div className="mt-6 flex flex-wrap items-center gap-3"><p className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm font-semibold text-amber-200">{pendingBankPayment.proofUploaded ? "Proof received. A platform administrator will review it before access is activated." : "A pending bank-transfer payment already exists. Cancel it before creating another payment."}</p><button type="button" disabled={busy !== null} onClick={() => void cancelPendingBankTransfer()} className="min-h-12 rounded-xl border border-rose-400/40 px-5 text-sm font-bold text-rose-200 transition hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50">{busy === "cancel-bank-transfer" ? "Cancelling..." : "Cancel pending payment"}</button></div> : <label className="mt-6 inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 text-sm font-bold text-slate-950 transition hover:bg-sky-400"><Upload size={16} /> {busy === "proof" ? <><LoaderCircle size={16} className="animate-spin" /> {"Uploading..."}</> : "Upload payment proof"}<input className="hidden" type="file" accept="image/png,image/jpeg" onChange={(event) => void submitProof(event.target.files?.[0] ?? null)} /></label>}</section>}

                    <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/70"><div className="flex items-end justify-between gap-4 border-b border-slate-800 p-6"><div><p className="text-sm font-semibold text-violet-300">Your account</p><h2 className="mt-1 text-xl font-bold text-white">Subscription history</h2></div><span className="text-sm text-slate-500">{paymentHistory.length} records</span></div>{paymentHistory.length === 0 ? <div className="p-8 text-center text-sm text-slate-400">Your future subscription payments will appear here.</div> : <div className="overflow-x-auto"><table className="min-w-full text-start text-sm"><thead className="bg-slate-950/50 text-xs uppercase tracking-wider text-slate-500"><tr><th className="px-6 py-4">Plan</th><th className="px-6 py-4">Method</th><th className="px-6 py-4">Amount</th><th className="px-6 py-4">Status</th><th className="px-6 py-4">Date</th></tr></thead><tbody>{paymentHistory.map((payment) => <tr key={payment.id} className="border-t border-slate-800/80"><td className="px-6 py-4 font-semibold text-white">{payment.planCode === "ThreeMonths" ? "3 months" : payment.planCode === "Yearly" ? "Yearly" : payment.planName}</td><td className="px-6 py-4 text-slate-300">{payment.paymentMethod === "EzonePay" ? "Ezone Pay" : "Bank transfer"}</td><td className="px-6 py-4 text-slate-200">{formatMoney(payment.amount, payment.currency)}</td><td className="px-6 py-4"><span className={payment.status === "Paid" ? "rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs font-bold text-emerald-300" : payment.status === "AwaitingReview" ? "rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-bold text-amber-300" : "rounded-full bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-300"}>{payment.status.replace(/([A-Z])/g, " $1").trim()}</span></td><td className="px-6 py-4 text-slate-400">{date(payment.createdAt)}</td></tr>)}</tbody></table></div>}</section>

                    <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm text-slate-500">Need help with a renewal? Keep your payment reference, then <Link className="inline-flex items-center gap-1 font-semibold text-violet-300 hover:text-violet-200" to="/merchant/settings">review your store settings <ArrowRight size={14} /></Link>.</p>
                </>}
            </div>
        </AppLayout>
    );
}
