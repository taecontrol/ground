import { extendTailwindMerge } from 'tailwind-merge';

export const cn = extendTailwindMerge({
    override: {
        conflictingClassGroups: {
            'font-size': [],
        },
    },
    extend: {
        theme: {
            radius: ['small', 'button', 'field', 'pane'],
        },
    },
});
