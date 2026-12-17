import { Head, usePage } from '@inertiajs/react';
import { BrowseDialog } from '@/components/spaces/BrowseDialog';
import { CreateDialog } from '@/components/spaces/CreateDialog';
import { TrashDialog, UnattendedDialog } from '@/components/spaces/ListDialogs';
import { EmptyState } from '@/components/ui/EmptyState';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { Browsing, SharedProps, TrashedSpace, Unclaimed } from '@/types';

interface Props extends SharedProps {
    view: 'browse' | 'new' | 'deleted' | 'unattended';
    is_admin: boolean;
    browsing?: Browsing;
    trash?: TrashedSpace[];
    purging?: string;
    unclaimed?: Unclaimed;
}

export default function Spaces() {
    const { view, is_admin: admin, community, browsing, trash, purging, unclaimed } = usePage<Props>().props;
    const { copy } = useLocale();
    const name = community ?? '';
    const titles = {
        browse: copy.browseSpaces,
        new: copy.createSpace,
        deleted: copy.deletedSpaces,
        unattended: copy.unattended,
    };

    return (
        <Inside admin={admin}>
            <Head title={`${titles[view]} · Ground`} />
            <EmptyState title={name} layers={3} />
            {view === 'browse' && browsing && <BrowseDialog browsing={browsing} />}
            {view === 'new' && <CreateDialog community={name} />}
            {view === 'deleted' && trash && <TrashDialog trash={trash} purging={purging ?? null} />}
            {view === 'unattended' && unclaimed && <UnattendedDialog unclaimed={unclaimed} />}
        </Inside>
    );
}
