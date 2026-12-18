import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { onTestFinished } from 'vite-plus/test';
import { LocaleProvider } from '@/i18n/locale';

export function render(children: ReactNode) {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    onTestFinished(() => {
        root.unmount();
        container.remove();
    });
    function show(content: ReactNode) {
        flushSync(() => root.render(<LocaleProvider initial="en">{content}</LocaleProvider>));
    }
    show(children);
    return { container, show };
}

export function enter(field: HTMLInputElement, value: string) {
    flushSync(() => {
        field.setRangeText(value, 0, field.value.length, 'end');
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
