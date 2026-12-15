import { useEffect, useRef } from 'react';
import { Icon } from './Icon';

export function Message({ children, problem = false, id }: { children: string; problem?: boolean; id?: string }) {
    const fresh = useRef(true);

    useEffect(() => {
        fresh.current = false;
    }, []);

    return (
        <div
            id={id}
            className={`message${problem ? ' problem' : ''}${problem && fresh.current ? ' fresh' : ''}`}
            role={problem ? 'alert' : undefined}
        >
            <Icon name={problem ? 'error' : 'info'} />
            <span>{children}</span>
        </div>
    );
}
