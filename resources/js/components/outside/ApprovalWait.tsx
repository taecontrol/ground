import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Page } from '@/components/ui/Page';
import { useLocale } from '@/i18n/locale';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';
import { CopyButton } from './CopyButton';
import { Domain, Title } from './Title';

interface Props {
    domain: string;
    title: string;
    intro: string;
    reference: string;
    command: string;
    approved: boolean;
}

export function ApprovalWait({ domain, title, intro, reference, command, approved }: Props) {
    const { copy } = useLocale();
    const [announced, setAnnounced] = useState(false);
    const [copied, setCopied] = useState(false);
    const line = useRef<HTMLElement>(null);

    useEffect(() => {
        let second = 0;
        const first = window.requestAnimationFrame(() => {
            second = window.requestAnimationFrame(() => setAnnounced(true));
        });
        return () => {
            window.cancelAnimationFrame(first);
            window.cancelAnimationFrame(second);
        };
    }, []);

    async function copyCommand() {
        if (await copyText(command, line.current)) {
            setCopied(true);
        }
    }

    return (
        <Page className="max-w-[530px]">
            <Domain>{domain}</Domain>
            <Title>{title}</Title>
            <p
                className={cn(
                    'mx-auto mt-5 max-w-[490px] text-[18px] text-balance text-sky',
                    'max-md:mt-4 max-md:text-[17px] max-md:tracking-[0.01em]',
                )}
            >
                {intro}
            </p>
            <dl className="mt-8 mb-[22px] max-md:mt-6 max-md:mb-[18px]">
                <div>
                    <dt>{copy.reference}</dt>
                    <dd>
                        <code className="block min-h-[1.4em] text-[46px] tracking-[0.025em] max-md:text-[38px]">
                            {reference}
                        </code>
                    </dd>
                </div>
                <div className="mt-[18px] text-left max-md:relative max-md:mt-3">
                    <dt className="max-md:flex max-md:h-11 max-md:items-center">{copy.command}</dt>
                    <dd
                        className={cn(
                            'mt-1.5 flex items-center justify-between gap-2.5 rounded-[22px] bg-deep py-2.5 pr-2.5 pl-5',
                            'max-md:mt-2.5 max-md:justify-center max-md:rounded-field max-md:p-3.5',
                        )}
                    >
                        <code ref={line} className="text-[17px] wrap-anywhere select-all max-md:text-[min(4.1vw,17px)]">
                            {reference ? command : ''}
                        </code>
                        <CopyButton
                            copied={copied}
                            className="max-md:absolute max-md:top-0 max-md:right-0 max-md:bg-field max-md:text-white"
                            onPress={() => void copyCommand()}
                        />
                    </dd>
                </div>
            </dl>
            <div
                className={cn(
                    'mb-1.5 flex min-h-[27px] items-center justify-center gap-[13px] text-[18px] font-bold',
                    approved && 'gap-[7px]',
                    !approved &&
                        announced &&
                        "before:size-2.5 before:rounded-full before:bg-amber before:shadow-[0_0_0_5px_#ffdb7938] before:content-['']",
                    !approved && announced && 'motion-safe:before:animate-[pulse_2.4s_ease-in-out_infinite]',
                )}
                role="status"
                aria-live="polite"
                aria-atomic="true"
            >
                {approved ? <Approved reference={reference} /> : announced ? copy.waiting : null}
            </div>
            <p className="mx-auto max-w-[435px] text-balance text-sky max-md:tracking-[0.01em]">{copy.resume}</p>
        </Page>
    );
}

export function Approved({ reference }: { reference: string }) {
    const { copy } = useLocale();
    const [before, after] = copy.approved.split('{code}');

    return (
        <>
            <Icon name="approved" className="size-[22px] text-mint" />
            <span>
                {before}
                <code>{reference}</code>
                {after}
            </span>
        </>
    );
}
