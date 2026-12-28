import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// Use the app's TypeScript/JSX transforms without starting an HTTP listener.
const vite = await createServer({
    mode: "test",
    envDir: false,
    define: { "import.meta.env.VITE_API_BASE_URL": JSON.stringify("https://api.test.invalid/") },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());

const load = path => vite.ssrLoadModule("/src/" + path);
const cart = await load("storefront/Cart/cartStorage.ts");
const stock = await load("storefront/storefrontProduct.ts");
const phone = await load("utils/libyanPhone.ts");
const api = await load("services/apiClient.ts");
const { default: Gallery } = await load("Components/products/ProductImageGallery.tsx");

const orders = await load("services/orderApi.ts");
const billing = await load("services/subscriptionApi.ts");
const token = async () => "test-user";

test("stock and currency labels use English without browser language preferences", async () => {
    const { formatStorefrontMoney } = await load("storefront/storefrontMoney.ts");
    const item = { status: "Active", inStock: true, stockQuantity: 1, productType: "Digital" };
    assert.equal(stock.productAvailabilityLabel(item), "Only 1 code left");
    assert.equal(stock.productAvailabilityLabel({ ...item, stockQuantity: 0 }), "Out of stock");
    assert.equal(formatStorefrontMoney(1234.5, "LYD").replace(/\s/g, " "), "LYD 1,234.50");
});

test("printed receipts use English labels and escape customer input", async t => {
    const { printOrderReceipt } = await load("utils/orderReceipt.ts");
    let html = "";
    globalThis.window = { open: () => ({
        document: { open() {}, write(value) { html = value; }, close() {} },
        focus() {},
    }) };
    t.after(() => { delete globalThis.window; });
    assert.equal(printOrderReceipt({
        storeName: "Example", orderId: 7, createdAt: "2026-03-20T12:00:00Z",
        customerName: "<Buyer>", customerEmail: "buyer@example.test",
        items: [], subtotal: 12, shippingAmount: 2, totalAmount: 14, currency: "USD",
        paymentMethod: "Cash", paymentStatus: "Pending", orderStatus: "Confirmed",
    }), true);
    assert.match(html, /<html lang="en" dir="ltr">/);
    assert.match(html, /Cash on delivery/);
    assert.match(html, /&lt;Buyer&gt;/);
    assert.doesNotMatch(html, /<Buyer>/);
});

function storage(t) {
    const data = new Map();
    globalThis.window = { localStorage: {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key),
    }};
    t.after(() => { delete globalThis.window; });
    return data;
}

const item = { productId: 7, quantity: 2, colorHex: "#AA0033" };

test("cart keys encode slugs and isolate stores on a shared browser", t => {
    const data = storage(t);
    const key = cart.createCartStorageKey(" Shop/A ");
    assert.equal(key, "storefront-cart:shop%2Fa");
    cart.writeStoredCart(key, "SHOP/A", [item]);
    assert.deepEqual(cart.readStoredCart(key, "shop/a"), [item]);
    assert.deepEqual(cart.readStoredCart(key, "other"), []);
    assert.equal(data.has(key), false);
});

test("cart merges equivalent colors, caps quantities and skips malformed entries", () => {
    assert.deepEqual(cart.normalizeStoredCartItems([
        null, [], {}, { ...item, quantity: -1 }, { ...item, productId: NaN },
        item, { ...item, colorHex: " #aa0033 ", quantity: 98 },
        { ...item, colorHex: "#00FFFF" },
    ]), [{ ...item, quantity: 99 }, { ...item, colorHex: "#00FFFF" }]);
});

test("a full cart still accepts extra units for existing products", () => {
    const items = Array.from({ length: 101 }, (_, i) => ({ ...item, productId: i + 1 }));
    const result = cart.normalizeStoredCartItems([...items, item]);
    assert.equal(result.length, 100);
    assert.equal(result.find(row => row.productId === 7).quantity, 4);
});

for (const [reason, value] of [
    ["corrupt JSON", "{"],
    ["old version", JSON.stringify({ version: 1, merchantSlug: "shop", updatedAt: new Date().toISOString(), items: [item] })],
    ["expired timestamp", JSON.stringify({ version: 2, merchantSlug: "shop", updatedAt: "2001-01-01", items: [item] })],
]) {
    test("evicts stored carts with " + reason, t => {
        const data = storage(t);
        data.set("key", value);
        assert.deepEqual(cart.readStoredCart("key", "shop"), []);
        assert.equal(data.has("key"), false);
    });
}

test("a browser blocking access to localStorage does not break checkout", t => {
    globalThis.window = { get localStorage() { throw new Error("storage denied"); } };
    t.after(() => { delete globalThis.window; });
    assert.deepEqual(cart.readStoredCart("key", "shop"), []);
    cart.writeStoredCart("key", "shop", [item]);
    cart.clearStoredCart("key");
});

const product = { status: "Active", stockQuantity: 120, inStock: true, price: 35,
    colors: [{ hex: "#AA0033", stockQuantity: 4, price: 24 }] };

test("inactive, unavailable and depleted products cannot be ordered", () => {
    for (const change of [{ status: "Draft" }, { inStock: false }, { stockQuantity: 0 }]) {
        assert.equal(stock.productMaximumQuantity({ ...product, ...change }), 0);
    }
    assert.equal(stock.productMaximumQuantity(product), 99);
});

test("variant quantities respect both product and color inventory", () => {
    assert.equal(stock.colorMaximumQuantity(product, "#AA0033"), 4);
    assert.equal(stock.colorMaximumQuantity({ ...product, stockQuantity: 2 }, "#AA0033"), 2);
    assert.equal(stock.colorMaximumQuantity(product, null), 0);
    assert.equal(stock.colorMaximumQuantity(product, "#FFFFFF"), 0);
});

test("the selected variant price overrides the base price", () => {
    assert.equal(stock.productPriceForColor(product, "#AA0033"), 24);
    assert.equal(stock.productPriceForColor(product, null), 35);
    assert.equal(stock.productStartingPrice(product), 24);
});

test("national and international checkout numbers normalize to one API value", () => {
    for (const number of ["091 123 4567", "+218 91 123 4567"]) {
        assert.equal(phone.toLibyanInternationalPhone(number), "+218911234567");
    }
    assert.equal(phone.toLibyanInternationalPhone(""), "");
});

const renderGallery = images => renderToStaticMarkup(createElement(Gallery, { images, productName: "Scarf" }));

test("an empty gallery displays a placeholder without a broken image", () => {
    const html = renderGallery([]);
    assert.match(html, /No product image/);
    assert.doesNotMatch(html, /<img/);
});

test("gallery labels the current image and limits thumbnail controls to ten", () => {
    const html = renderGallery(Array.from({ length: 12 }, (_, i) => "/" + i + ".jpg"));
    assert.match(html, /alt="Scarf image 1"/);
    assert.equal(html.match(/aria-label="View Scarf image /g).length, 10);
    assert.doesNotMatch(html, /src="\/10.jpg"/);
});

test("missing authentication stops the request before fetch", async t => {
    const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"));
    await assert.rejects(api.authenticatedRequest(async () => null, "orders"), { status: 401 });
    assert.equal(fetch.mock.callCount(), 0);
});

test("only authenticated calls receive a bearer token", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
    assert.deepEqual(await api.requestWithToken("example", "orders", { method: "POST", body: "{}" }), { ok: true });
    await api.publicRequest("/store");
    const [privateCall, publicCall] = fetch.mock.calls.map(call => call.arguments);
    assert.equal(privateCall[0], "https://api.test.invalid/orders");
    assert.equal(privateCall[1].headers.get("Authorization"), "Bearer example");
    assert.equal(privateCall[1].headers.get("Content-Type"), "application/json");
    assert.equal(publicCall[1].headers.has("Authorization"), false);
});

test("multipart uploads leave the boundary to fetch and accept an empty response", async t => {
    const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
    assert.equal(await api.requestWithToken("example", "upload", { method: "POST", body: new FormData() }), undefined);
    assert.equal(fetch.mock.calls[0].arguments[1].headers.has("Content-Type"), false);
});

test("server errors hide internal details in the displayed message", async t => {
    t.mock.method(globalThis, "fetch", async () => Response.json({ message: "private details" }, { status: 503 }));
    await assert.rejects(api.publicRequest("store"), error => {
        assert.equal(error.status, 503);
        assert.doesNotMatch(error.message, /private details/);
        return true;
    });
});

test("a refund retry uses the original key, then a later action gets a new one", async t => {
    const keys = [];
    t.mock.method(globalThis, "fetch", async (_, options) => {
        keys.push(options.headers.get("Idempotency-Key"));
        if (keys.length === 1) throw new Error("response lost");
        return Response.json({ id: 21 });
    });
    const refund = () => orders.updatePaymentStatus(token, 2, 21, "Refunded");
    await assert.rejects(refund(), { status: 0 });
    await refund();
    await refund();
    assert.match(keys[0], /^[a-f0-9-]{36}$/);
    assert.equal(keys[0], keys[1]);
    assert.notEqual(keys[1], keys[2]);
});

test("billing, proof submission and payment reviews use separate keys", async t => {
    const keys = [];
    t.mock.method(globalThis, "fetch", async (_, options) => {
        keys.push(options.headers.get("Idempotency-Key"));
        return Response.json({});
    });
    await billing.startSubscriptionPayment(token, 2, "Yearly", "EzonePay");
    await billing.submitSubscriptionBankTransferProof(token, 2, "Yearly", new File(["proof"], "proof.pdf"));
    await billing.reviewSubscriptionPayment(token, 11, "approve");
    await orders.approveBankTransferPayment(token, 2, 21);
    await orders.rejectBankTransferPayment(token, 2, 22);
    assert.ok(keys.every(key => key && key.length === 36));
    assert.equal(new Set(keys).size, 5);
});

test("double clicks on one payment share a key while other merchants remain isolated", async t => {
    const keys = [];
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    t.mock.method(globalThis, "fetch", async (url, options) => {
        keys.push([url, options.headers.get("Idempotency-Key")]);
        if (keys.length === 3) release();
        await wait;
        return Response.json({});
    });
    await Promise.all([2, 2, 3].map(id => billing.startSubscriptionPayment(token, id, "Yearly", "EzonePay")));
    const sameShop = keys.filter(([url]) => url.includes("/merchants/2/"));
    assert.equal(sameShop[0][1], sameShop[1][1]);
    assert.equal(new Set(keys.map(([, key]) => key)).size, 2);
});

test("checkout keeps a separate status token and a stable retry key", async () => {
    const { startAttempt, checkoutLink } = await load("storefront/checkoutAttempt.ts");
    const first = startAttempt("a", null);
    assert.notEqual(first.key, first.token);
    assert.deepEqual(startAttempt("a", first), first);
    assert.throws(() => startAttempt("b", first));
    assert.notEqual(startAttempt("a", null).key, first.key);
    assert.equal(checkoutLink("https://checkout.stripe.com.example.org"), null);
    assert.equal(checkoutLink("https://checkout.stripe.com/pay/test"), "https://checkout.stripe.com/pay/test");
});
