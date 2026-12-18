type Json = Record<string, unknown>;

export const NAME_LIMIT = 60;

export function passkeyNameInput(value: string) {
    return value.replace(/\p{Cc}+/gu, ' ');
}

export function nameProblem(value: string): 'keyNameRequired' | 'keyNameLimit' | null {
    const name = value.trim();
    if (!name) {
        return 'keyNameRequired';
    }
    return Array.from(name).length > NAME_LIMIT ? 'keyNameLimit' : null;
}

export function passkeyIssue(address: string) {
    if (window.location.origin !== new URL(address).origin) {
        return 'wrongAddress';
    }
    if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials) {
        return 'noPasskeys';
    }
    return null;
}

interface CreationOptions {
    publicKey: Json & { challenge: string; user: Json & { id: string }; excludeCredentials?: Json[] };
}

interface RequestOptions {
    publicKey: Json & { challenge: string; allowCredentials?: Json[] };
}

export async function createPasskey(options: CreationOptions): Promise<Json> {
    const { publicKey } = options;
    const credential = (await navigator.credentials.create({
        publicKey: {
            ...publicKey,
            challenge: bytes(publicKey.challenge),
            user: { ...publicKey.user, id: bytes(publicKey.user.id) },
            excludeCredentials: (publicKey.excludeCredentials ?? []).map(withBytes),
        } as unknown as PublicKeyCredentialCreationOptions,
    })) as PublicKeyCredential | null;

    if (!credential) {
        throw new Error('No passkey was created');
    }
    const response = credential.response as AuthenticatorAttestationResponse;

    return {
        id: credential.id,
        rawId: text(credential.rawId),
        type: credential.type,
        extensions: credential.getClientExtensionResults(),
        response: {
            attestationObject: text(response.attestationObject),
            clientDataJSON: text(response.clientDataJSON),
            transports: response.getTransports?.() ?? [],
        },
    };
}

export async function getPasskey(options: RequestOptions): Promise<Json> {
    const { publicKey } = options;
    const credential = (await navigator.credentials.get({
        publicKey: {
            ...publicKey,
            challenge: bytes(publicKey.challenge),
            allowCredentials: (publicKey.allowCredentials ?? []).map(withBytes),
        } as unknown as PublicKeyCredentialRequestOptions,
    })) as PublicKeyCredential | null;

    if (!credential) {
        throw new Error('No passkey was used');
    }
    const response = credential.response as AuthenticatorAssertionResponse;

    return {
        id: credential.id,
        rawId: text(credential.rawId),
        type: credential.type,
        extensions: credential.getClientExtensionResults(),
        response: {
            authenticatorData: text(response.authenticatorData),
            clientDataJSON: text(response.clientDataJSON),
            signature: text(response.signature),
            userHandle: response.userHandle ? text(response.userHandle) : null,
        },
    };
}

function withBytes(descriptor: Json): Json {
    return { ...descriptor, id: bytes(String(descriptor.id)) };
}

function bytes(base64url: string): ArrayBuffer {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const buffer = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) {
        buffer[index] = binary.charCodeAt(index);
    }
    return buffer.buffer;
}

function text(buffer: ArrayBuffer): string {
    let binary = '';
    for (const byte of new Uint8Array(buffer)) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
