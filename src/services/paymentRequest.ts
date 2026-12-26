import { ApiError, authenticatedRequest, type GetTokenFunction } from "./apiClient";

const pending = new Map<string, string>();

async function digest(bytes: ArrayBuffer) {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
}

async function attemptSlot(path: string, options: RequestInit) {
    let identity = String(options.body ?? "");
    if (options.body instanceof FormData) {
        const file = options.body.get("file");
        const hash = file instanceof Blob ? await digest(await file.arrayBuffer()) : "";
        identity = JSON.stringify([options.body.get("planCode"), hash]);
    }
    const bytes = new TextEncoder().encode(JSON.stringify([options.method, path, identity]));
    return "payment-attempt:" + await digest(bytes.buffer);
}

function remember(slot: string) {
    let key = pending.get(slot);
    try { key ??= sessionStorage.getItem(slot) ?? undefined; } catch { /* Storage may be blocked. */ }
    key ??= crypto.randomUUID();
    pending.set(slot, key);
    try { sessionStorage.setItem(slot, key); } catch { /* Keep in-memory retries working. */ }
    return key;
}

function finish(slot: string, key: string) {
    if (pending.get(slot) !== key) return;
    pending.delete(slot);
    try {
        if (sessionStorage.getItem(slot) === key) sessionStorage.removeItem(slot);
    } catch { /* No persistent storage to clear. */ }
}

/** A lost response must not turn a retry into a fresh financial command. */
export async function paymentRequest<T>(getToken: GetTokenFunction, path: string, options: RequestInit): Promise<T> {
    const slot = await attemptSlot(path, options);
    const key = remember(slot);
    const headers = new Headers(options.headers);
    headers.set("Idempotency-Key", key);
    try {
        const result = await authenticatedRequest<T>(getToken, path, { ...options, headers });
        finish(slot, key);
        return result;
    } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500 &&
            error.status !== 408 && error.status !== 429) finish(slot, key);
        throw error;
    }
}
