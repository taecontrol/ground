import { Button } from '@/components/ui/Button';
import { CopyableLink } from '@/components/ui/CopyableLink';
import { Dialog, dialogDetail, dialogNote } from '@/components/ui/Dialog';
import { Dotted } from '@/components/ui/Dotted';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { day } from '@/lib/dates';
import type { NewLink } from '@/types';

interface CreateProps {
    className?: string;
    onCreated: (link: NewLink | null) => void;
}

export function CreateLink({ className, onCreated }: CreateProps) {
    const { copy } = useLocale();

    async function create() {
        const reply = await send<NewLink>('post', '/invites');
        onCreated(reply.ok ? reply.body : null);
    }

    return (
        <Button variant="primary" className={className} pendingAnnouncement={copy.createLink} onClick={create}>
            <Icon name="add" />
            {copy.createLink}
        </Button>
    );
}

export function InviteDialog({ link, onClose }: { link: NewLink; onClose: () => void }) {
    const { copy, locale } = useLocale();

    return (
        <Dialog title={copy.newLink} icon="link" clearsClose staysOpen onClose={onClose}>
            <p className={dialogNote}>{copy.once}</p>
            <Dotted
                as="p"
                items={[copy.single, fill(copy.expires, { date: day(link.expires_at, locale) })]}
                className={dialogDetail}
                itemClassName="inline-block"
            />
            <CopyableLink url={link.url} onDone={onClose} />
        </Dialog>
    );
}
