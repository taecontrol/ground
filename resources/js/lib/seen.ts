const KEPT = 60;

const seen = new Map<string, unknown>();

export function remember(path: string, shown: unknown) {
    seen.delete(path);
    seen.set(path, shown);
    if (seen.size > KEPT) seen.delete(seen.keys().next().value!);
}

export function recall<T>(path: string): T | undefined {
    return seen.get(path) as T | undefined;
}

export function forget(path: string) {
    seen.delete(path);
}

export function forgetSeen() {
    seen.clear();
}
