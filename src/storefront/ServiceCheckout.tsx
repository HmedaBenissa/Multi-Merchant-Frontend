import { useEffect, useRef, useState, type FormEvent } from "react";
import { useStorefrontRuntime } from "./StorefrontRuntime";
import { startAttempt, checkoutLink, type Attempt } from "./checkoutAttempt";

interface Status {
    state: string;
    id: number;
    checkoutUrl?: string;
}

export default function ServiceCheckout() {
    const { merchantSlug, cartItems, cartSubtotal, currency, clearCart, navigateTo } = useStorefrontRuntime();
    const slot = "pending-checkout:" + merchantSlug;
    const endpoint = "/gateway/api/public/storefronts/" + encodeURIComponent(merchantSlug) + "/orders";
    const [attempt, setAttempt] = useState<Attempt | null>(() =>
        JSON.parse(sessionStorage.getItem(slot) ?? "null"));
    const [result, setResult] = useState<Status | null>(null);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const inFlight = useRef(false);
    const clear = useRef(clearCart);
    useEffect(() => { clear.current = clearCart; }, [clearCart]);

    async function send(request: Attempt) {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setMessage("");
        try {
            const response = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Idempotency-Key": request.key,
                    "X-Checkout-Token": request.token },
                body: request.body,
                signal: AbortSignal.timeout(25000),
            });
            if (response.status === 400) {
                sessionStorage.removeItem(slot);
                setAttempt(null);
                setMessage("Check the delivery details and basket.");
            } else if (!response.ok && response.status !== 409) {
                throw new Error();
            }
        } catch {
            setMessage("No receipt yet. You can safely retry this order.");
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (inFlight.current || attempt) return;
        const delivery = Object.fromEntries(new FormData(event.currentTarget));
        const items = cartItems.map(({ product, quantity }) => ({ productId: product.id, quantity }));
        const request = startAttempt(JSON.stringify({ items, delivery }), null);
        sessionStorage.setItem(slot, JSON.stringify(request));
        sessionStorage.setItem("return-shop", merchantSlug);
        setAttempt(request);
        void send(request);
    }

    useEffect(() => {
        if (!attempt) return;
        let stopped = false;
        let timer: number | undefined;
        async function poll(request: Attempt) {
            try {
                const response = await fetch(endpoint + "/" + request.key, {
                    headers: { "X-Checkout-Token": request.token }, cache: "no-store",
                    signal: AbortSignal.timeout(8000),
                });
                if (!response.ok) throw new Error();
                const current: Status = await response.json();
                if (stopped) return;
                setResult(current);
                setMessage("");
                if (["CONFIRMED", "CANCELLED"].includes(current.state)) {
                    sessionStorage.removeItem(slot);
                    if (current.state === "CONFIRMED") clear.current();
                    return;
                }
            } catch {
                if (!stopped) setMessage("Waiting for order status. Keep this tab open.");
            }
            if (!stopped) timer = window.setTimeout(() => void poll(request), 3000);
        }
        void poll(attempt);
        return () => { stopped = true; window.clearTimeout(timer); };
    }, [attempt, endpoint, slot]);

    const link = checkoutLink(result?.checkoutUrl);
    const done = result && ["CONFIRMED", "CANCELLED"].includes(result.state);
    const button = "rounded-xl bg-slate-950 px-5 py-3 text-white disabled:opacity-50";
    return <section dir="ltr" className="mx-auto my-10 max-w-xl rounded-3xl bg-white p-8 text-slate-900 shadow-sm">
        <p className="text-sm text-slate-600">Test checkout · Use fictional delivery details</p>
        <h1 className="my-4 text-2xl font-semibold">{result ? "Order #" + result.id : "Checkout"}</h1>
        {message && <p role="status" className="mb-4">{message}</p>}
        {attempt ? <div className="grid gap-4" aria-live="polite">
            <p>{result?.state === "REVIEW" ? "Payment under review. Do not place another order."
                : result?.state.replaceAll("_", " ") ?? "Checking your order…"}</p>
            {link && <a className={button} href={link}>Continue to Stripe test checkout</a>}
            {!result && !busy && <button className={button} onClick={() => void send(attempt)}>Retry this order</button>}
            {done && <button className={button} onClick={() => navigateTo("/")}>Back to shop</button>}
        </div> : cartItems.length === 0 ? <button className={button} onClick={() => navigateTo("/products")}>Browse products</button>
            : <form onSubmit={submit} className="grid gap-4">
                {cartItems.map(item => <p key={item.product.id}>{item.quantity} × {item.product.name}</p>)}
                <p className="font-semibold">Products · {cartSubtotal.toFixed(2)} {currency}</p>
                <p className="text-sm">Delivery is arranged separately. Test checkout only.</p>
                {["name", "phone", "city", "area", "address"].map(field =>
                    <label className="grid gap-1 capitalize" key={field}>{field}
                        <input required name={field} maxLength={100} pattern={field === "phone" ? "[+][1-9][0-9]{7,14}" : ".*\\S.*"}
                            placeholder={field === "phone" ? "+12025550123" : undefined} autoComplete="off"
                            className="rounded-lg border border-slate-300 p-3" />
                    </label>)}
                <button className={button} disabled={busy}>Place test order</button>
            </form>}
    </section>;
}
