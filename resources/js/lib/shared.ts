const SHARED = 'ground-shared';
const SHARE = '/share';

export interface Shared {
    title: string;
    text: string;
    files: File[];
}

export async function takeShared(): Promise<Shared | null> {
    try {
        const kept = await caches.match(SHARE, { cacheName: SHARED });
        const form = await kept?.formData();
        if (!form) return null;
        const field = (name: string) => {
            const value = form.get(name);
            return typeof value === 'string' ? value.trim() : '';
        };
        const text = field('text');
        const url = field('url');
        const files = form.getAll('files').filter((file) => file instanceof File && file.size > 0) as File[];
        const shared = {
            title: field('title'),
            text: url && !text.includes(url) ? [text, url].filter(Boolean).join('\n\n') : text,
            files,
        };

        return shared.title || shared.text || files.length > 0 ? shared : null;
    } catch {
        return null;
    }
}

export function forgetShared() {
    if ('caches' in globalThis) void caches.delete(SHARED);
}
