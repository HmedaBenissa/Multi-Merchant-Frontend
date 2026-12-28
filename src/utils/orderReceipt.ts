export interface OrderReceiptLine {
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
}

export interface OrderReceiptDigitalDelivery {
    productName: string;
    instructions?: string | null;
    codes: string[];
}

export interface OrderReceiptData {
    storeName: string;
    orderId: number;
    createdAt: string;
    customerName: string;
    customerEmail: string;
    customerPhone?: string | null;
    items: OrderReceiptLine[];
    subtotal: number;
    shippingAmount: number;
    totalAmount: number;
    amountDueNow?: number;
    cashDueOnDelivery?: number;
    currency: string;
    paymentMethod: string;
    paymentStatus: string;
    orderStatus: string;
    destinationCity?: string | null;
    destinationArea?: string | null;
    destinationAddress?: string | null;
    notes?: string | null;
    digitalDeliveries?: OrderReceiptDigitalDelivery[];
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function orderNumber(orderId: number): string {
    return `#${orderId.toString().padStart(6, "0")}`;
}

function formatMoney(
    value: number,
    currency: string,
): string {
    try {
        return new Intl.NumberFormat(
            "en-US",
            {
                style: "currency",
                currency,
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            },
        ).format(value);
    } catch {
        return `${value.toFixed(2)} ${currency}`;
    }
}

function formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }

    return new Intl.DateTimeFormat(
        "en-US",
        {
            dateStyle: "long",
            timeStyle: "short",
        },
    ).format(date);
}

function paymentMethodLabel(
    value: string,
): string {
    if (value === "BankTransfer") {
        return "Bank transfer";
    }
    if (value === "Cash") {
        return "Cash on delivery";
    }
    if (value === "EzonePay") {
        return "Ezone Pay";
    }
    return value;
}

function statusClass(value: string): string {
    if (value === "Paid" || value === "Completed" || value === "Confirmed") {
        return "status-good";
    }
    if (value === "Failed" || value === "Cancelled") {
        return "status-bad";
    }
    return "status-pending";
}

function initials(value: string): string {
    const parts = value
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (parts.length === 0) return "S";
    if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function printOrderReceipt(
    receipt: OrderReceiptData,
): boolean {
    const popup = window.open(
        "",
        "_blank",
        "width=980,height=1080,noopener=no,noreferrer=no",
    );

    if (!popup) {
        return false;
    }

    const destination = [
        receipt.destinationCity,
        receipt.destinationArea,
        receipt.destinationAddress,
    ]
        .filter((value): value is string => Boolean(value?.trim()))
        .join(", ");

    const rows = receipt.items
        .map(
            (item, index) => `<tr>
                <td class="item-index">${index + 1}</td>
                <td class="item-name"><strong>${escapeHtml(item.name)}</strong></td>
                <td class="number">${item.quantity}</td>
                <td class="number">${escapeHtml(
                    formatMoney(item.unitPrice, receipt.currency),
                )}</td>
                <td class="number line-total">${escapeHtml(
                    formatMoney(item.lineTotal, receipt.currency),
                )}</td>
            </tr>`,
        )
        .join("");

    const digitalDeliverySection = (receipt.digitalDeliveries ?? []).length > 0
        ? `<section class="digital-delivery">
            <div class="section-title">Digital delivery</div>
            <p class="digital-warning">Keep these codes private. They are the delivered goods for this order.</p>
            ${(receipt.digitalDeliveries ?? []).map((delivery) => `
                <div class="digital-product">
                    <strong>${escapeHtml(delivery.productName)}</strong>
                    <div class="digital-codes">
                        ${delivery.codes.map((code) => `<code>${escapeHtml(code)}</code>`).join("")}
                    </div>
                    ${delivery.instructions?.trim()
                        ? `<p class="digital-instructions"><b>Redemption instructions:</b><br>${escapeHtml(delivery.instructions.trim()).replace(/\n/g, "<br>")}</p>`
                        : ""}
                </div>
            `).join("")}
        </section>`
        : "";

    const notes = receipt.notes?.trim()
        ? `<section class="notes">
            <div class="section-title">Order note</div>
            <p>${escapeHtml(receipt.notes.trim()).replace(/\n/g, "<br>")}</p>
        </section>`
        : "";

    const amountDueNow =
        receipt.amountDueNow ??
        (receipt.paymentMethod === "Cash" ? 0 : receipt.subtotal);
    const cashDueOnDelivery =
        receipt.cashDueOnDelivery ??
        (receipt.paymentMethod === "Cash"
            ? receipt.totalAmount
            : receipt.shippingAmount);

    const hasDeliveryCharge = cashDueOnDelivery > 0 || receipt.shippingAmount > 0;
    const paymentMessage =
        receipt.paymentMethod === "BankTransfer"
            ? receipt.paymentStatus === "Paid"
                ? hasDeliveryCharge
                          ? "The product payment was confirmed by the merchant. Delivery remains payable in cash."
                          : "The product payment was confirmed by the merchant. Digital products are available below."
                : hasDeliveryCharge
                          ? "Transfer the product total only and send the receipt to the merchant through WhatsApp. Delivery is paid in cash when the order arrives."
                          : "Transfer the product total and send the receipt to the merchant through WhatsApp. Digital products are delivered after the merchant confirms payment."
            : receipt.paymentMethod === "EzonePay"
              ? receipt.paymentStatus === "Paid"
                  ? hasDeliveryCharge
                            ? "The product payment was confirmed through Ezone Pay. Delivery remains payable in cash."
                            : "Payment was confirmed through Ezone Pay. Your digital products are available below."
                  : hasDeliveryCharge
                            ? "The Ezone Pay product payment is awaiting confirmation. Delivery is paid in cash when the order arrives."
                            : "The Ezone Pay payment is awaiting confirmation. Digital products are delivered as soon as payment is confirmed."
              : "The product total and delivery fee are due in cash when the order is delivered.";

    const generatedAt = formatDate(new Date().toISOString());

    popup.document.open();
    popup.document.write(`<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Order receipt ${orderNumber(receipt.orderId)}</title>
<style>
:root { color-scheme: light; --ink: #111827; --muted: #64748b; --line: #e2e8f0; --soft: #f8fafc; --accent: #6d28d9; }
* { box-sizing: border-box; }
body { margin: 0; background: #e9eef5; color: var(--ink); font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, Tahoma, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.toolbar { position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px; padding: 13px 18px; background: rgba(15, 23, 42, .97); box-shadow: 0 6px 22px rgba(15, 23, 42, .18); }
.toolbar button { min-height: 42px; border: 0; border-radius: 10px; padding: 10px 18px; font-size: 14px; font-weight: 750; cursor: pointer; }
.toolbar .primary { background: #7c3aed; color: white; }
.toolbar .secondary { background: #e2e8f0; color: #111827; }
.toolbar-note { width: 100%; color: #94a3b8; font-size: 11px; text-align: center; }
.document { width: min(850px, calc(100% - 30px)); margin: 28px auto; overflow: hidden; border: 1px solid rgba(148, 163, 184, .35); border-radius: 20px; background: white; box-shadow: 0 24px 70px rgba(15, 23, 42, .14); }
.topbar { height: 8px; background: linear-gradient(90deg, #4c1d95, #7c3aed 48%, #a78bfa); }
.receipt { padding: 42px 46px 34px; }
.header { display: flex; justify-content: space-between; align-items: flex-start; gap: 28px; padding-bottom: 26px; border-bottom: 1px solid var(--line); }
.brand { display: flex; align-items: center; gap: 15px; min-width: 0; }
.brand-mark { display: grid; width: 58px; height: 58px; flex: 0 0 auto; place-items: center; border-radius: 17px; background: linear-gradient(145deg, #4c1d95, #7c3aed); color: white; font-size: 19px; font-weight: 850; letter-spacing: .04em; box-shadow: 0 10px 24px rgba(109, 40, 217, .24); }
.brand h1 { max-width: 430px; margin: 0; overflow-wrap: anywhere; font-size: 25px; line-height: 1.15; letter-spacing: -.025em; }
.brand p { margin: 6px 0 0; color: var(--muted); font-size: 12px; font-weight: 650; letter-spacing: .09em; text-transform: uppercase; }
.receipt-heading { min-width: 190px; text-align: right; }
.receipt-heading .label { color: var(--accent); font-size: 12px; font-weight: 850; letter-spacing: .13em; text-transform: uppercase; }
.receipt-heading .number { margin-top: 6px; color: var(--ink); font-size: 26px; font-weight: 850; letter-spacing: -.025em; }
.receipt-heading .date { margin-top: 7px; color: var(--muted); font-size: 12px; line-height: 1.45; }
.status-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 22px 0; }
.status { display: inline-flex; align-items: center; gap: 7px; border: 1px solid; border-radius: 999px; padding: 7px 11px; font-size: 11px; font-weight: 750; }
.status::before { width: 7px; height: 7px; border-radius: 50%; background: currentColor; content: ""; }
.status-good { border-color: #bbf7d0; background: #f0fdf4; color: #15803d; }
.status-bad { border-color: #fecdd3; background: #fff1f2; color: #be123c; }
.status-pending { border-color: #fde68a; background: #fffbeb; color: #b45309; }
.info-grid { display: grid; grid-template-columns: 1.1fr .9fr; gap: 14px; margin-bottom: 24px; }
.info-card { min-width: 0; border: 1px solid var(--line); border-radius: 15px; padding: 17px 18px; background: #fff; }
.section-title { margin-bottom: 10px; color: var(--muted); font-size: 10px; font-weight: 850; letter-spacing: .12em; text-transform: uppercase; }
.info-card p { margin: 4px 0; overflow-wrap: anywhere; font-size: 13px; line-height: 1.5; }
.info-card .primary-text { color: var(--ink); font-size: 15px; font-weight: 800; }
.ltr { direction: ltr; unicode-bidi: embed; display: inline-block; }
.payment-callout { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 25px; border: 1px solid #ddd6fe; border-radius: 14px; background: #f5f3ff; padding: 14px 16px; color: #4c1d95; }
.payment-callout .icon { display: grid; width: 30px; height: 30px; flex: 0 0 auto; place-items: center; border-radius: 50%; background: #ede9fe; font-weight: 900; }
.payment-callout p { margin: 0; font-size: 12px; font-weight: 650; line-height: 1.6; }
.table-wrap { overflow: hidden; border: 1px solid var(--line); border-radius: 15px; }
table { width: 100%; border-collapse: collapse; }
thead { background: var(--soft); }
th { padding: 12px 13px; color: #475569; font-size: 10px; font-weight: 850; letter-spacing: .08em; text-align: left; text-transform: uppercase; }
td { padding: 14px 13px; border-top: 1px solid var(--line); font-size: 12.5px; vertical-align: middle; }
.item-index { width: 38px; color: #94a3b8; text-align: center; }
.item-name { min-width: 180px; }
.number { direction: ltr; text-align: right; white-space: nowrap; }
.line-total { font-weight: 800; }
.summary-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, .72fr); gap: 24px; align-items: start; margin-top: 22px; }
.order-reference { border: 1px dashed #cbd5e1; border-radius: 14px; padding: 15px 16px; background: var(--soft); }
.order-reference strong { display: block; font-size: 13px; }
.order-reference p { margin: 5px 0 0; color: var(--muted); font-size: 11px; line-height: 1.55; }
.totals { border: 1px solid var(--line); border-radius: 15px; padding: 13px 17px; }
.totals div { display: flex; justify-content: space-between; gap: 20px; padding: 8px 0; color: #475569; font-size: 12.5px; }
.totals strong { color: var(--ink); }
.totals .grand { margin-top: 5px; padding-top: 14px; border-top: 1px solid #cbd5e1; color: var(--ink); font-size: 17px; font-weight: 850; }
.digital-delivery { margin-top: 22px; border: 1px solid #c4b5fd; border-radius: 15px; padding: 17px; background: #f5f3ff; }
.digital-warning { margin: -2px 0 13px; color: #6d28d9; font-size: 11px; line-height: 1.55; }
.digital-product { margin-top: 12px; border-top: 1px solid #ddd6fe; padding-top: 12px; }
.digital-product:first-of-type { margin-top: 0; }
.digital-product > strong { font-size: 13px; }
.digital-codes { display: grid; gap: 7px; margin-top: 9px; }
.digital-codes code { direction: ltr; unicode-bidi: isolate; display: block; border: 1px solid #ddd6fe; border-radius: 9px; background: white; padding: 10px 12px; color: #312e81; font: 700 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; text-align: left; }
.digital-instructions { margin: 10px 0 0; color: #4c1d95; font-size: 11.5px; line-height: 1.6; }
.notes { margin-top: 22px; border: 1px solid var(--line); border-radius: 14px; padding: 16px; background: #fff; }
.notes p { margin: 0; color: #334155; font-size: 12px; line-height: 1.65; }
.footer { display: flex; justify-content: space-between; gap: 18px; margin-top: 30px; padding-top: 17px; border-top: 1px solid var(--line); color: #94a3b8; font-size: 10.5px; line-height: 1.55; }
.footer span:last-child { text-align: right; }
@media (max-width: 680px) {
  .document { width: 100%; margin: 0; border: 0; border-radius: 0; box-shadow: none; }
  .receipt { padding: 26px 17px 24px; }
  .header { flex-direction: column; }
  .receipt-heading { text-align: left; }
  .info-grid, .summary-grid { grid-template-columns: 1fr; }
  .brand h1 { font-size: 21px; }
  .table-wrap { overflow-x: auto; }
  table { min-width: 610px; }
  .footer { flex-direction: column; }
  .footer span:last-child { text-align: start; }
}
@media print {
  body { background: white; }
  .toolbar { display: none !important; }
  .document { width: 100%; margin: 0; border: 0; border-radius: 0; box-shadow: none; }
  .receipt { padding: 0; }
  .topbar { height: 6px; }
  .table-wrap, .info-card, .totals, .notes, .payment-callout, .digital-delivery, .digital-product { break-inside: avoid; }
  @page { size: A4; margin: 12mm; }
}
</style>
</head>
<body>
<div class="toolbar">
    <button class="primary" onclick="window.print()">Print / Save as PDF</button>
    <button class="secondary" onclick="window.close()">Close</button>
    <div class="toolbar-note">On iPhone: open the print preview, share it, then choose Save to Files.</div>
</div>
<article class="document">
    <div class="topbar"></div>
    <div class="receipt">
        <header class="header">
            <div class="brand">
                <div class="brand-mark">${escapeHtml(initials(receipt.storeName))}</div>
                <div>
                    <h1>${escapeHtml(receipt.storeName)}</h1>
                    <p>Order receipt</p>
                </div>
            </div>
            <div class="receipt-heading">
                <div class="label">Receipt</div>
                <div class="number">${orderNumber(receipt.orderId)}</div>
                <div class="date">${escapeHtml(formatDate(receipt.createdAt))}</div>
            </div>
        </header>

        <div class="status-row">
            <span class="status ${statusClass(receipt.orderStatus)}">Order: ${escapeHtml(receipt.orderStatus)}</span>
            <span class="status ${statusClass(receipt.paymentStatus)}">Payment: ${escapeHtml(receipt.paymentStatus)}</span>
        </div>

        <section class="info-grid">
            <div class="info-card">
                <div class="section-title">Billed to</div>
                <p class="primary-text">${escapeHtml(receipt.customerName)}</p>
                <p class="ltr">${escapeHtml(receipt.customerEmail)}</p>
                ${receipt.customerPhone ? `<p class="ltr">${escapeHtml(receipt.customerPhone)}</p>` : ""}
                ${destination ? `<p>${escapeHtml(destination)}</p>` : ""}
            </div>
            <div class="info-card">
                <div class="section-title">Payment information</div>
                <p>Method: <strong>${escapeHtml(paymentMethodLabel(receipt.paymentMethod))}</strong></p>
                <p>Status: <strong>${escapeHtml(receipt.paymentStatus)}</strong></p>
                <p>Currency: <strong>${escapeHtml(receipt.currency)}</strong></p>
            </div>
        </section>

        <section class="payment-callout">
            <div class="icon">i</div>
            <p>${escapeHtml(paymentMessage)}</p>
        </section>

        <section class="table-wrap">
            <table>
                <thead><tr>
                    <th>#</th>
                    <th>Item</th>
                    <th class="number">Qty</th>
                    <th class="number">Unit price</th>
                    <th class="number">Amount</th>
                </tr></thead>
                <tbody>${rows}</tbody>
            </table>
        </section>

        ${digitalDeliverySection}

        <section class="summary-grid">
            <div class="order-reference">
                <strong>Order reference: ${orderNumber(receipt.orderId)}</strong>
                <p>Use this reference when contacting the merchant about this order.</p>
            </div>
            <div class="totals">
                <div><span>Subtotal</span><strong>${escapeHtml(formatMoney(receipt.subtotal, receipt.currency))}</strong></div>
                ${receipt.shippingAmount > 0 ? `<div><span>Delivery</span><strong>${escapeHtml(formatMoney(receipt.shippingAmount, receipt.currency))}</strong></div>` : ""}
                <div><span>${escapeHtml(receipt.paymentMethod === "Cash" ? "Pay now" : "Product payment")}</span><strong>${escapeHtml(formatMoney(amountDueNow, receipt.currency))}</strong></div>
                ${cashDueOnDelivery > 0 ? `<div><span>Cash due on delivery</span><strong>${escapeHtml(formatMoney(cashDueOnDelivery, receipt.currency))}</strong></div>` : ""}
                <div class="grand"><span>Total</span><strong>${escapeHtml(formatMoney(receipt.totalAmount, receipt.currency))}</strong></div>
            </div>
        </section>

        ${notes}

        <footer class="footer">
            <span>Thank you for your order. Keep this document for your records.</span>
            <span>Generated: ${escapeHtml(generatedAt)}</span>
        </footer>
    </div>
</article>
<script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 450); });</script>
</body>
</html>`);
    popup.document.close();
    popup.focus();
    return true;
}
