import { defineConfig } from 'vite-plus';
import { playwright } from 'vite-plus/test/browser-playwright';
import { preview } from 'vite-plus/test/browser-preview';

export default defineConfig({
    resolve: { tsconfigPaths: true },
    optimizeDeps: {
        entries: ['tests/browser/**/*.test.tsx'],
        include: [
            'react',
            'react-dom/client',
            '@inertiajs/react',
            '@ui-sdk/react/button',
            'tailwind-merge',
            '@tiptap/pm/transform',
        ],
    },
    test: {
        browser: {
            enabled: true,
            provider: process.env.CI ? playwright() : preview(),
            instances: [{ browser: 'chromium' }],
        },
    },
});
