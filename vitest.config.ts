import { defineConfig } from 'vite-plus';
import { preview } from 'vite-plus/test/browser-preview';

export default defineConfig({
    resolve: { tsconfigPaths: true },
    optimizeDeps: {
        include: ['react', 'react-dom/client', '@inertiajs/react', '@ui-sdk/react/button', 'tailwind-merge'],
    },
    test: {
        browser: { enabled: true, provider: preview(), instances: [{ browser: 'chromium' }] },
    },
});
