import { useEffect } from 'react';
import { isEmail } from '@/lib/address';
import { send } from '@/lib/api';
import type { SetupStatus } from '@/types';

const KEY = 'ground.setup-draft';
const CLOCK_SKEW_MS = 5_000;

export interface Details {
    community: string;
    person: string;
    email: string;
}

export type FormStep = 'community' | 'person' | 'passkey';
export type Step = 'opening' | 'waiting' | FormStep;

interface Form {
    step: Step;
    details: Details;
}

export function initialSetup(request: SetupStatus | null, historyStep?: FormStep): Form {
    const details = { community: '', person: '', email: '' };
    if (!request) return { step: 'opening', details };
    if (request.state === 'waiting') return { step: 'waiting', details };
    return readDraft(request, historyStep) ?? { step: 'community', details };
}

function readDraft(request: SetupStatus, historyStep?: FormStep): Form | null {
    if (typeof window === 'undefined' || !(Date.parse(request.expires_at) > Date.now())) return null;
    try {
        const draft = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
        if (draft?.reference !== request.reference || draft.expiresAt !== request.expires_at) return null;
        const { community, person, email } = draft;
        const step = historyStep ?? draft.step;
        if (step !== 'community' && step !== 'person' && step !== 'passkey') return null;
        if (typeof community !== 'string' || typeof person !== 'string' || typeof email !== 'string') return null;
        if (community.length > 80 || person.length > 120 || email.length > 254) return null;
        const details = { community, person, email };
        if (step !== 'community' && !community.trim()) return historyStep ? { step: 'community', details } : null;
        if (step === 'passkey' && (!person.trim() || !isEmail(email.trim())))
            return historyStep ? { step: 'person', details } : null;
        return { step, details };
    } catch {
        return null;
    }
}

export function discardSetupDraft() {
    try {
        sessionStorage.removeItem(KEY);
    } catch {
        return;
    }
}

export function useSetupDraft(request: SetupStatus | null, step: Step, details: Details, onEnd: () => void) {
    const expiresAt = request?.state === 'approved' ? request.expires_at : null;
    const reference = request?.reference;

    useEffect(() => {
        if (!expiresAt) return;
        const controller = new AbortController();
        async function checkRequest() {
            if (document.hidden) return;
            const reply = await send<SetupStatus>('get', '/setup/request', undefined, {}, controller.signal);
            if (controller.signal.aborted) return;
            const status = reply.body;
            if (
                reply.status === 404 ||
                (reply.ok &&
                    status &&
                    (status.state !== 'approved' || status.reference !== reference || status.expires_at !== expiresAt))
            )
                onEnd();
        }
        void checkRequest();
        const remaining = Date.parse(expiresAt) - Date.now();
        const expiry = window.setTimeout(discardSetupDraft, remaining);
        const recheck = window.setTimeout(checkRequest, remaining + CLOCK_SKEW_MS);
        document.addEventListener('visibilitychange', checkRequest);
        return () => {
            controller.abort();
            window.clearTimeout(expiry);
            window.clearTimeout(recheck);
            document.removeEventListener('visibilitychange', checkRequest);
        };
    }, [expiresAt, reference, onEnd]);

    useEffect(() => {
        if (!expiresAt || !(Date.parse(expiresAt) > Date.now()) || !Object.values(details).some(Boolean)) {
            discardSetupDraft();
            return;
        }
        try {
            sessionStorage.setItem(KEY, JSON.stringify({ reference, expiresAt, step, ...details }));
        } catch {
            discardSetupDraft();
        }
    }, [expiresAt, reference, step, details]);
}
