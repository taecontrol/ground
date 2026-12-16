export function Email({ address, className }: { address: string; className?: string }) {
    return (
        <span className={className}>
            {address
                .split(/(?<=[@._-])/)
                .flatMap((part, index) => (index === 0 ? [part] : [<wbr key={index} />, part]))}
        </span>
    );
}
