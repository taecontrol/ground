import { Button } from '@/components/ui/Button';
import { CopyableLink } from '@/components/ui/CopyableLink';
import { Dialog, dialogDetail, dialogNote } from '@/components/ui/Dialog';
import { Dotted } from '@/components/ui/Dotted';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { day } from '@/lib/dates';
import type { NewLink } from '@/types';

interface CreateProps {
    compact?: boolean;
    className?: string;
    onCreated: (link: NewLink | null) => void;
}

export function CreateLink({ compact = false, className, onCreated }: CreateProps) {
    const { copy } = useLocale();

    async function create() {
        const reply = await send<NewLink>('post', '/invites');
        onCreated(reply.ok ? reply.body : null);
    }

    return (
        <Button
            id="create"
            variant="primary"
            className={cn(
                compact && 'max-md:gap-1.5 max-md:px-3 max-md:text-[14px] max-[375px]:px-2 max-[375px]:text-[13px]',
                className,
            )}
            pendingAnnouncement={copy.createLink}
            onClick={create}
        >
            <Icon name="add" className={cn(compact && 'max-[375px]:hidden')} />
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
