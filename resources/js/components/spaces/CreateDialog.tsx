import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, useDialogFocus } from '@/components/ui/Dialog';
import { Message } from '@/components/ui/Message';
import { StepCount } from '@/components/ui/StepCount';
import { TextField, fieldProblemInside } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { land, load, send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useCloseDialogs } from '@/lib/overlay';
import type { Visibility } from '@/types';
import { Access } from './Access';

const choices: Visibility[] = ['open', 'members_only'];

export function CreateDialog({ community }: { community: string }) {
    const { copy } = useLocale();
    const [step, setStep] = useState<1 | 2>(1);
    const [name, setName] = useState('');
    const [unnamed, setUnnamed] = useState(false);
    const [visibility, setVisibility] = useState<Visibility | null>(null);
    const [unchosen, setUnchosen] = useState(false);
    const [problem, setProblem] = useState<'spaceNotCreated' | 'unconfirmed' | null>(null);
    const close = useCloseDialogs();
    useDialogFocus(String(step));

    function next() {
        if (!name.trim()) {
            setUnnamed(true);
            document.getElementById('space-name')?.focus();
        } else {
            setStep(2);
        }
    }

    async function create() {
        if (!visibility) {
            setUnchosen(true);
            document.querySelector<HTMLElement>('input[name=visibility]')?.focus();
            return;
        }
        const reply = await send<{ id: string }>('post', '/spaces', { name: name.trim(), visibility });
        router.clearHistory();
        if (reply.ok && reply.body) {
            const made = `/spaces/${reply.body.id}`;
            if (!(await land(made))) {
                await load(made);
            }
        } else if (reply.status === 0) {
            setProblem((await land('/spaces', { problem: 'unanswered' })) ? null : 'unconfirmed');
        } else {
            setProblem('spaceNotCreated');
        }
    }

    return (
        <Dialog
            title={step === 1 ? copy.nameSpace : copy.whoSees}
            align="start"
            width="form"
            onBack={step === 2 ? () => setStep(1) : undefined}
            onClose={close}
        >
            <div className="mt-4 mb-4 flex items-start justify-between gap-4">
                <StepCount number={step} total={2} className="mb-0 flex-none text-blue" />
                {step === 2 && (
                    <span className="text-right text-[15px] leading-snug font-medium wrap-anywhere">{name.trim()}</span>
                )}
            </div>
            {step === 1 ? (
                <TextField
                    name="space-name"
                    label={<span className="sr-only">{copy.name}</span>}
                    autoComplete="off"
                    maxLength={80}
                    value={name}
                    error={unnamed ? copy.spaceNameRequired : null}
                    onChange={(value) => {
                        setName(value);
                        setUnnamed(false);
                    }}
                    onSubmit={next}
                />
            ) : (
                <fieldset className="grid gap-3">
                    <legend className="sr-only">{copy.spaceAccess}</legend>
                    {choices.map((choice) => (
                        <label
                            key={choice}
                            className={cn(
                                'group flex cursor-pointer items-start gap-3 rounded-field border border-edge px-4 py-3.5',
                                'hover:bg-tint has-checked:border-blue has-checked:bg-sky',
                                'has-focus-visible:outline-2 has-focus-visible:outline-blue md:has-focus-visible:outline-3 md:has-focus-visible:outline-offset-2',
                            )}
                        >
                            <input
                                type="radio"
                                name="visibility"
                                value={choice}
                                checked={visibility === choice}
                                onChange={() => {
                                    setVisibility(choice);
                                    setUnchosen(false);
                                }}
                                className="mt-[3px] size-[18px] min-h-0 min-w-0 flex-none cursor-pointer accent-blue outline-none"
                            />
                            <span>
                                <span className="flex font-semibold group-has-checked:text-deep">
                                    <Access visibility={choice} />
                                </span>
                                <span className="mt-1 block text-[15px] leading-[1.4] text-sub">
                                    {fill(choice === 'open' ? copy.openEffect : copy.membersOnlyEffect, { community })}
                                </span>
                            </span>
                        </label>
                    ))}
                    {unchosen && (
                        <p role="alert" className={cn(fieldProblemInside, 'mt-0')}>
                            {copy.spaceAccessRequired}
                        </p>
                    )}
                </fieldset>
            )}
            {problem && (
                <Message problem className="mt-4">
                    {copy[problem]}
                </Message>
            )}
            <Button
                variant="primary"
                className="mt-6 ml-auto flex"
                pendingAnnouncement={step === 1 ? undefined : copy.createSpace}
                onClick={step === 1 ? next : create}
            >
                {step === 1 ? copy.next : copy.createSpace}
            </Button>
        </Dialog>
    );
}
