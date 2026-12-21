import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vite-plus/test';
import { Avatar, MemberAvatar } from '@/components/ui/Avatar';

test('initials keep whole characters in the directory and in a Space', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const name = 'A\u0301ngela 𠮷田';
    try {
        flushSync(() =>
            root.render(
                <>
                    <MemberAvatar member={{ id: 1, name, agent: false }} />
                    <MemberAvatar member={{ id: 2, name, agent: true }} />
                    <Avatar name={name} />
                </>,
            ),
        );
        expect([...container.children].map((avatar) => avatar.textContent?.normalize())).toEqual(['Á𠮷', 'Á𠮷', 'Á𠮷']);
    } finally {
        root.unmount();
    }
});
