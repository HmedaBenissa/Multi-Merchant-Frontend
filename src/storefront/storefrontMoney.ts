export function formatStorefrontMoney(
    amount: number,
    currency: string,
): string {
    const normalizedCurrency =
        currency.trim().toUpperCase() || "LYD";

    try {
        return new Intl.NumberFormat(
            "en-US",
            {
                style: "currency",
                currency: normalizedCurrency,
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            },
        ).format(amount);
    } catch {
        return `${normalizedCurrency} ${amount.toFixed(2)}`;
    }
}
