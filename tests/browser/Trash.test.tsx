import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vite-plus/test';
import { TrashedBand } from '@/components/notes/Trash';
import { LocaleProvider } from '@/i18n/locale';
import '../../resources/css/app.css';

test('a long agent name fits beside the trash controls without overflowing', () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const name = 'AcmeBillingAgent'.repeat(7);
    try {
        container.style.width = '320px';
        flushSync(() =>
            root.render(
                <LocaleProvider initial="en">
                    <TrashedBand
                        number={12}
                        mover={{ name, kind: 'agent' }}
                        at="2026-12-01T10:00:00Z"
                        onRestore={vi.fn()}
                        onPurge={vi.fn()}
                    />
                </LocaleProvider>,
            ),
        );
        const attribution = container.querySelector('p')!;
        expect(attribution.innerText).toContain(name);
        expect(attribution.scrollWidth).toBeLessThanOrEqual(attribution.clientWidth);
    } finally {
        root.unmount();
        container.remove();
    }
});
