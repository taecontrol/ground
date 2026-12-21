import type { ReactNode } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';

interface Step {
    action: ReactNode;
    help?: ReactNode;
}

function around(text: string, mark: ReactNode): ReactNode {
    const [before, after] = text.split('{icon}');

    return (
        <>
            {before}
            {mark}
            {after}
        </>
    );
}

export function InstallSteps({ on, onClose }: { on: 'phone' | 'mac'; onClose: () => void }) {
    const { copy } = useLocale();
    const steps: Step[] =
        on === 'mac'
            ? [
                  { action: copy.installMacOpen, help: copy.installMacWhere },
                  { action: copy.installMacChoose },
                  { action: copy.installMacAdd },
              ]
            : [
                  {
                      action: around(
                          copy.installPhoneShare,
                          <span
                              role="img"
                              aria-label={copy.pageMenu}
                              className="mx-1 inline-flex size-[30px] items-center justify-center rounded-full bg-tint align-middle inset-ring-1 inset-ring-edge"
                          >
                              <Icon name="more" className="size-[19px]" />
                          </span>,
                      ),
                      help: around(
                          copy.installPhoneShareHelp,
                          <span role="img" aria-label={copy.share}>
                              <Icon name="share" className="mx-0.5 inline size-[18px] align-[-3px]" />
                          </span>,
                      ),
                  },
                  { action: copy.installPhoneChoose, help: copy.installPhoneWhere },
                  { action: copy.installPhoneAdd },
              ];

    return (
        <Dialog title={copy.installTitle} align="start" onClose={onClose}>
            <ol className="mt-4 mb-1 divide-y divide-rule">
                {steps.map((step, index) => (
                    <li key={index} className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 py-4 first:pt-2">
                        <span className="grid size-[30px] place-items-center rounded-small bg-sky font-mono text-[15px] font-semibold text-deep">
                            {index + 1}
                        </span>
                        <div>
                            <p className="text-[17px] leading-[30px] font-semibold text-ink">{step.action}</p>
                            {step.help && <p className="mt-0.5 text-[15px]">{step.help}</p>}
                        </div>
                    </li>
                ))}
            </ol>
        </Dialog>
    );
}
