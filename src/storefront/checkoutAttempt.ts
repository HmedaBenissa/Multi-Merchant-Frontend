export interface Attempt {
    key: string;
    token: string;
    body: string;
}

export function startAttempt(body: string, previous: Attempt | null): Attempt {
    if (previous) {
        if (previous.body !== body) throw new Error("Check the existing order before changing the basket.");
        return previous;
    }
    return { key: crypto.randomUUID(), token: crypto.randomUUID(), body };
}

export function checkoutLink(value?: string): string | null {
    if (!value) return null;
    const url = new URL(value);
    return url.origin === "https://checkout.stripe.com" && !url.username && !url.password ? url.href : null;
}
