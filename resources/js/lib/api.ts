import { http, router } from '@inertiajs/react';

export interface Reply<T> {
    ok: boolean;
    status: number;
    body: T | null;
}

type Method = 'get' | 'post' | 'put' | 'delete';

export async function send<T>(
    method: Method,
    url: string,
    data?: unknown,
    headers: Record<string, string> = {},
    signal?: AbortSignal,
    onUploadProgress?: (event: { progress?: number }) => void,
    flush = method !== 'get',
): Promise<Reply<T>> {
    try {
        const response = await http.getClient().request({
            method,
            signal,
            url,
            data,
            headers: { Accept: 'application/json', ...headers },
            onUploadProgress,
        });
        if (response.headers['content-type']?.includes('text/html')) {
            return loadWhereTheServerSent();
        }
        return { ok: true, status: response.status, body: parse<T>(response.data) };
    } catch (error) {
        const response = (error as { response?: { status: number; data: string } }).response;
        return { ok: false, status: response?.status ?? 0, body: response ? parse<T>(response.data) : null };
    } finally {
        if (flush) {
            router.flushAll();
        }
    }
}

export function sendFile<T>(url: string, file: File, onSent: (share: number) => void): Promise<Reply<T>> {
    const form = new FormData();
    form.append('file', file);

    return send<T>('post', url, form, {}, undefined, (event) => onSent(event.progress ?? 0));
}

export function reread(): Promise<boolean> {
    return new Promise((resolve) => {
        let fresh = false;
        router.reload({
            onSuccess: () => {
                fresh = true;
            },
            onNetworkError: () => false,
            onFinish: () => {
                if (!fresh) {
                    router.clearHistory();
                }
                resolve(fresh);
            },
        });
    });
}

export type Problem = 'unconfirmed' | 'unanswered' | 'actionFailed';

export function problemOf(reply: { ok: boolean; status: number }, fresh: boolean): Problem | null {
    if (!fresh) {
        return 'unconfirmed';
    }
    if (reply.ok) {
        return null;
    }
    return reply.status === 0 ? 'unanswered' : 'actionFailed';
}

export async function change<T>(
    method: Method,
    url: string,
    data?: unknown,
    only?: string[],
): Promise<Reply<T> & { problem: Problem | null }> {
    const reply = await send<T>(method, url, data);
    router.clearHistory();
    const fresh = only ? (await refresh(only)) !== null : await reread();

    return { ...reply, problem: problemOf(reply, fresh) };
}

const WORD = 'ground.word';

export type Word = { line: string } | { problem: Problem };

export function land(url: string, word: Word | null = null): Promise<boolean> {
    if (word) {
        sessionStorage.setItem(WORD, JSON.stringify(word));
    }
    return new Promise((resolve) => {
        let arrived = false;
        router.visit(url, {
            fresh: true,
            replace: true,
            onSuccess: () => {
                arrived = true;
            },
            onNetworkError: () => false,
            onFinish: () => {
                if (!arrived) {
                    sessionStorage.removeItem(WORD);
                }
                resolve(arrived);
            },
        });
    });
}

export function takeWord(): Word | null {
    const word = parse<Word>(sessionStorage.getItem(WORD) ?? '');
    sessionStorage.removeItem(WORD);

    return word;
}

export async function changeAndLand(
    method: Method,
    url: string,
    destination: string,
    unanswered: 'stay' | 'land' = 'stay',
): Promise<Problem | null> {
    const reply = await send(method, url);
    router.clearHistory();
    if (reply.ok) {
        return (await land(destination)) ? null : 'unconfirmed';
    }
    if (reply.status === 0 && unanswered === 'land') {
        return (await land(destination, { problem: 'unanswered' })) ? null : 'unconfirmed';
    }

    return problemOf(reply, await reread());
}

export function refresh<T>(only: string[]): Promise<T | null> {
    return new Promise((resolve) => {
        let props: T | null = null;
        router.reload({
            only,
            onSuccess: (page) => {
                props = page.props as T;
            },
            onNetworkError: () => false,
            onFinish: () => resolve(props),
        });
    });
}

export function load(url: string): Promise<never> {
    window.location.replace(url);
    return new Promise(() => {});
}

function loadWhereTheServerSent(): Promise<never> {
    window.location.reload();
    return new Promise(() => {});
}

function parse<T>(data: string): T | null {
    if (!data) {
        return null;
    }
    try {
        return JSON.parse(data) as T;
    } catch {
        return null;
    }
}
