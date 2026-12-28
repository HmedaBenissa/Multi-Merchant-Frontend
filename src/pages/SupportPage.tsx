import { useMemo, useState } from "react";
import { Bug, Copy, LifeBuoy, Mail, MessageSquareText, Send } from "lucide-react";

import AppLayout from "../Components/layout/AppLayout/AppLayout";
import { useMerchant } from "../Context/MerchantContext";

const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL || "support@smartmasar.net";

const categories = [
    { value: "technical", label: "Technical issue" },
    { value: "setup", label: "Store setup" },
    { value: "billing", label: "Payments and billing" },
    { value: "shipping", label: "Shipping and delivery" },
    { value: "other", label: "Other" },
] as const;

export default function SupportPage() {
    const { activeMerchant } = useMerchant();
    const [category, setCategory] = useState<(typeof categories)[number]["value"]>("technical");
    const [subject, setSubject] = useState("");
    const [details, setDetails] = useState("");
    const [copied, setCopied] = useState(false);
    const selectedCategory = categories.find((item) => item.value === category) ?? categories[0];

    const diagnosticSummary = useMemo(() => [
        `Store: ${activeMerchant?.name ?? "Unknown"}`,
        `Store ID: ${activeMerchant?.id ?? "Unknown"}`,
        `Page: ${window.location.href}`,
        `Browser: ${navigator.userAgent}`,
    ].join("\n"), [activeMerchant]);

    const mailto = `mailto:${supportEmail}?subject=${encodeURIComponent(`[${selectedCategory.label}] ${subject || "Merchant support request"}`)}&body=${encodeURIComponent(`${details || "Please describe what happened."}\n\n--- Diagnostic details ---\n${diagnosticSummary}`)}`;

    async function copyDiagnostics() {
        try {
            await navigator.clipboard.writeText(diagnosticSummary);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2_500);
        } catch {
            setCopied(false);
        }
    }

    return (
        <AppLayout title="Support" subtitle="Help and issue reporting">
            <div className="mx-auto max-w-5xl space-y-6">
                <section className="overflow-hidden rounded-3xl border border-violet-500/25 bg-gradient-to-br from-violet-500/18 via-slate-900 to-slate-950 p-6 sm:p-8">
                    <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-start">
                        <div>
                            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/20 text-violet-200"><LifeBuoy size={25} /></span>
                            <h1 className="mt-5 text-3xl font-black tracking-tight text-white">How can we help?</h1>
                            <p className="mt-3 max-w-2xl leading-7 text-slate-300">Get help with your store, payments, shipping, or report a technical issue to the Smart Masar team.</p>
                        </div>
                        <a href={`mailto:${supportEmail}`} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500"><Mail size={17} />Contact support</a>
                    </div>
                    <a
                        href={`mailto:${supportEmail}`}
                        dir="ltr"
                        className="mt-5 inline-flex items-center gap-2 rounded-lg border border-violet-300/25 bg-slate-950/35 px-3 py-2 text-sm font-semibold text-violet-100 transition hover:border-violet-300/55 hover:text-white"
                    >
                        <Mail size={15} aria-hidden="true" />
                        {supportEmail}
                    </a>
                </section>

                <section className="grid gap-4 md:grid-cols-2">
                    {[
                        { icon: MessageSquareText, title: "Store help", body: "Need help publishing, adding products, or managing orders?" },
                        { icon: Bug, title: "Report an issue", body: "Send the team the steps and details needed to investigate." },
                    ].map(({ icon: Icon, title, body }) => <article key={title} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"><Icon size={20} className="text-violet-300" /><h2 className="mt-4 font-bold text-white">{title}</h2><p className="mt-2 text-sm leading-6 text-slate-400">{body}</p></article>)}
                </section>

                <section className="rounded-3xl border border-slate-800 bg-slate-900/60 p-5 sm:p-7">
                    <div><h2 className="text-xl font-bold text-white">Send a support request</h2><p className="mt-2 text-sm text-slate-400">Include what you were doing, what you expected, and what happened. Your email app will open with the report ready to send.</p></div>
                    <div className="mt-6 grid gap-4 sm:grid-cols-2">
                        <label className="text-sm font-medium text-slate-300">Category
                            <select value={category} onChange={(event) => setCategory(event.target.value as (typeof categories)[number]["value"])} className="mt-2 block w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white">
                                {categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                            </select>
                        </label>
                        <label className="text-sm font-medium text-slate-300">Subject
                            <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={120} placeholder="Briefly describe the issue" className="mt-2 block w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white placeholder:text-slate-600" />
                        </label>
                    </div>
                    <label className="mt-4 block text-sm font-medium text-slate-300">What happened?
                        <textarea value={details} onChange={(event) => setDetails(event.target.value)} maxLength={4_000} rows={7} placeholder="Tell us what you were trying to do and what happened instead." className="mt-2 block w-full resize-y rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-white placeholder:text-slate-600" />
                    </label>
                    <div className="mt-5 flex flex-wrap gap-3">
                        <a href={mailto} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white transition hover:bg-violet-500"><Send size={16} />Open email report</a>
                        <button type="button" onClick={() => void copyDiagnostics()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 px-4 text-sm font-bold text-slate-200 transition hover:bg-slate-800"><Copy size={16} />{copied ? "Copied" : "Copy diagnostic details"}</button>
                    </div>
                    <p className="mt-4 text-xs leading-5 text-slate-500">Support reports include your store ID, current page, and browser details. Do not include passwords, card details, or payment secrets.</p>
                </section>
            </div>
        </AppLayout>
    );
}
