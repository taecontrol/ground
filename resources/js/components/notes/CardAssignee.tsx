import { Avatar } from '@/components/ui/Avatar';
import type { Copy } from '@/i18n/en';
import { useLocale } from '@/i18n/locale';
import type { Assignee } from '@/types';
import { AgentBadge } from './Attribution';

export function assigneeLabel(assignee: Assignee, copy: Copy) {
    return assignee.kind === 'agent' ? assignee.name + ' · ' + copy.agentBadge : assignee.name;
}

const nameStyle = {
    board: 'min-w-0 flex-1 wrap-anywhere',
    list: undefined,
    note: 'min-w-0 wrap-anywhere',
};

interface Props {
    assignee: Assignee;
    lostAccess: boolean;
    view: keyof typeof nameStyle;
}

export function CardAssignee({ assignee, lostAccess, view }: Props) {
    const { copy } = useLocale();
    return (
        <>
            <Avatar name={assignee.name} className="size-6 text-[11px] max-md:size-6 max-md:text-[11px]" />
            <span className={nameStyle[view]}>
                {assignee.name} <AgentBadge writer={assignee} />
                {lostAccess &&
                    (view === 'note' ? (
                        <span className="ml-2 text-[13px] font-normal text-sub">{copy.noAccess}</span>
                    ) : (
                        ' · ' + copy.noAccess
                    ))}
            </span>
        </>
    );
}
