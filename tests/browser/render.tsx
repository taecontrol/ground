import { App, router } from '@inertiajs/react';
import { createContext, useContext, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { onTestFinished } from 'vite-plus/test';
import { LocaleProvider } from '@/i18n/locale';
import { watchDetails } from '@/lib/detail';
import { forgetSeen } from '@/lib/seen';

declare const navigation: { currentEntry: { key: string } };

watchDetails();

export function historyKey() {
    return navigation.currentEntry.key;
}

export function render(children: ReactNode) {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    onTestFinished(() => {
        root.unmount();
        container.remove();
        forgetSeen();
    });
    function show(content: ReactNode) {
        flushSync(() => root.render(<LocaleProvider initial="en">{content}</LocaleProvider>));
    }
    show(children);
    return { container, show };
}

const Content = createContext<ReactNode>(null);

function Screen() {
    return useContext(Content);
}

export function renderPage(children: ReactNode, url: string, props: Record<string, unknown> = {}) {
    const page = {
        component: 'Screen',
        url,
        version: null,
        props: { errors: {}, ...props },
        flash: {},
        rescuedProps: [],
        rememberedState: {},
    };
    const inside = (content: ReactNode) => (
        <Content value={content}>
            <App initialPage={page} initialComponent={Screen} resolveComponent={() => Screen} />
        </Content>
    );
    const { container, show } = render(inside(children));
    const opened = new Promise<void>((resolve) =>
        router.replace({ ...page, preserveState: true, onFinish: () => resolve() }),
    );
    return { container, opened, show: (content: ReactNode) => show(inside(content)) };
}

export function enter(field: HTMLInputElement, value: string) {
    flushSync(() => {
        field.setRangeText(value, 0, field.value.length, 'end');
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
