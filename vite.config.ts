import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { defineConfig, lazyPlugins } from 'vite-plus';

const mergeThroughCn = {
    group: ['tailwind-merge', 'tailwind-merge/**'],
    message: 'Merge classes with cn from @/lib/cn.',
};

const baseStyleStaysInComponents = {
    group: ['**/components/ui/Button'],
    importNames: ['pressable'],
    message: 'Pages and layouts compose components. Build a new control in resources/js/components.',
};

const headlessPartsStayInComponents = {
    group: ['@ui-sdk/**'],
    message: 'Pages and layouts compose components. Wrap a headless part in resources/js/components/ui.',
};

const utilitiesNotInlineStyle = {
    propName: 'style',
    message: 'Style an element with Tailwind utilities.',
};

const sharedControls = [
    { element: 'button', message: 'Use Button or IconButton from @/components/ui, or add a component.' },
    { element: 'input', message: 'Use TextField from @/components/ui.' },
    { element: 'dialog', message: 'Use Dialog from @/components/ui.' },
];

export default defineConfig({
    lint: {
        ignorePatterns: ['public/**', 'bootstrap/ssr/**', 'storage/**', 'target/**'],
        options: { denyWarnings: true, typeAware: true, typeCheck: true },
        plugins: ['typescript', 'unicorn', 'oxc', 'react'],
        rules: {
            'react/button-has-type': 'error',
            'react/refs': 'off',
            'react/set-state-in-effect': 'off',
            'no-restricted-imports': ['error', { patterns: [mergeThroughCn] }],
            'react/forbid-component-props': ['error', { forbid: [utilitiesNotInlineStyle] }],
        },
        overrides: [
            { files: ['resources/js/lib/cn.ts'], rules: { 'no-restricted-imports': 'off' } },
            {
                files: ['resources/js/pages/**', 'resources/js/components/**'],
                rules: { 'react/forbid-dom-props': ['error', { forbid: [utilitiesNotInlineStyle] }] },
            },
            {
                files: ['resources/js/pages/**', 'resources/js/layouts/**'],
                rules: {
                    'react/forbid-elements': ['error', { forbid: sharedControls }],
                    'no-restricted-imports': [
                        'error',
                        {
                            patterns: [mergeThroughCn, baseStyleStaysInComponents, headlessPartsStayInComponents],
                        },
                    ],
                },
            },
        ],
    },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        sortTailwindcss: { stylesheet: 'resources/css/app.css', functions: ['cn'] },
        ignorePatterns: ['**/*.md', 'resources/views/**'],
    },
    plugins: lazyPlugins(() => [
        laravel({
            input: 'resources/js/app.tsx',
            refresh: ['resources/views/**'],
            detectTls: false,
        }),
        inertia(),
        react(),
        tailwindcss(),
    ]),
    server: {
        host: 'localhost',
        watch: { ignored: ['**/storage/**', '**/target/**'] },
    },
});
