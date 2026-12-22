export type Reader = typeof import('./NoteReader');

export let loadedReader: Reader | null = null;

export async function loadNoteReader(): Promise<Reader> {
    loadedReader = await import('./NoteReader');

    return loadedReader;
}
