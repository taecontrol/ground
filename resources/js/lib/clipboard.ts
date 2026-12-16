export async function copyText(text: string, shown: HTMLElement | null): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const selection = window.getSelection();
        if (!shown || !selection) {
            return false;
        }
        selection.selectAllChildren(shown);
        if (!document.execCommand('copy')) {
            return false;
        }
        selection.removeAllRanges();
        return true;
    }
}
