import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite-plus';
import { playwright } from 'vite-plus/test/browser-playwright';
import { preview } from 'vite-plus/test/browser-preview';

export default defineConfig({
    plugins: [tailwindcss()],
    resolve: { tsconfigPaths: true },
    optimizeDeps: {
        entries: ['tests/browser/**/*.test.tsx'],
        include: [
            'react',
            'react-dom/client',
            '@inertiajs/react',
            '@ui-sdk/react/button',
            '@ui-sdk/react/toolbar',
            'tailwind-merge',
            'vite-plus/test/browser',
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
