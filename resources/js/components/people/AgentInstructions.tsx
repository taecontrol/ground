import { usePage } from '@inertiajs/react';
import { useState } from 'react';
import { CopyableBlock } from '@/components/ui/CopyableBlock';
import { Dialog, useDialogFocus } from '@/components/ui/Dialog';
import { ActionRow } from '@/components/ui/Row';
import { Tabs } from '@/components/ui/Tabs';
import { fill, useLocale } from '@/i18n/locale';
import type { SharedProps } from '@/types';

interface AgentSetup {
    instructions: string;
    config: string;
    edit: string;
    update: string;
    delete: string;
}

const clients = [
    { id: 'codex', label: 'Codex', file: 'AGENTS.md' },
    { id: 'claude', label: 'Claude Code', file: 'CLAUDE.md' },
];
const configFile = '~/.codex/config.toml';

export function AgentInstructions({ onClose }: { onClose: () => void }) {
    const { agent_setup: setup } = usePage<SharedProps & { agent_setup: AgentSetup }>().props;
    const { copy } = useLocale();
    const [client, select] = useState(clients[0]);
    const [approvals, showApprovals] = useState(false);
    useDialogFocus(approvals ? 'approvals' : 'instructions');

    return (
        <Dialog
            title={approvals ? copy.codexApprovals : copy.sessionInstructions}
            align="start"
            width="form"
            onBack={approvals ? () => showApprovals(false) : undefined}
            onClose={onClose}
        >
            {approvals ? (
                <>
                    <h3 className="mt-4 text-[14px] font-semibold text-sub">{copy.noPrompt}</h3>
                    <dl className="mt-1">
                        <Tool name={setup.edit} effect={copy.editNoteEffect} />
                        <Tool name={setup.update} effect={copy.updateCardEffect} />
                    </dl>
                    <h3 className="mt-3 text-[14px] font-semibold text-sub">{copy.stillPrompts}</h3>
                    <dl className="mt-1">
                        <Tool name={setup.delete} effect={copy.deleteNoteEffect} />
                    </dl>
                    <FileHint text={copy.configFile} file={configFile} />
                    <CopyableBlock
                        text={setup.config}
                        label={configFile}
                        action={copy.copyConfig}
                        hint={copy.configAlias}
                    />
                </>
            ) : (
                <>
                    <div className="mt-5 w-fit">
                        <Tabs
                            segmented
                            label={copy.clientApp}
                            controls="client-instructions"
                            tabs={clients}
                            selected={client.id}
                            onSelect={(id) => select(clients.find((item) => item.id === id)!)}
                        />
                    </div>
                    <div id="client-instructions" role="tabpanel" aria-labelledby={client.id}>
                        <FileHint text={fill(copy.instructionFile, { client: client.label })} file={client.file} />
                        <CopyableBlock
                            key={client.id}
                            text={setup.instructions}
                            label={client.file}
                            action={copy.copyInstructions}
                            hint={copy.serverAlias}
                        />
                        {client.id === 'codex' && (
                            <ActionRow icon="shield" title={copy.codexApprovals} onClick={() => showApprovals(true)}>
                                {copy.optionalConfig} · <code>{configFile}</code>
                            </ActionRow>
                        )}
                    </div>
                </>
            )}
        </Dialog>
    );
}

function FileHint({ text, file }: { text: string; file: string }) {
    const [before, after] = text.split('{file}');
    return (
        <p className="mt-4 leading-[1.45]">
            {before}
            <code className="inline-block max-w-full text-deep">{file}</code>
            {after}
        </p>
    );
}

function Tool({ name, effect }: { name: string; effect: string }) {
    return (
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-rule py-2">
            <dt className="w-28 font-mono text-[14px] leading-[1.55] font-medium text-deep max-md:w-full max-md:text-[13px]">
                {name}
            </dt>
            <dd className="min-w-0 flex-1 basis-48 text-[15px] leading-[1.45] text-pretty">{effect}</dd>
        </div>
    );
}
