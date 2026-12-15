export function Email({ address }: { address: string }) {
    return (
        <span className="email">
            {address
                .split(/(?<=[@._-])/)
                .flatMap((part, index) => (index === 0 ? [part] : [<wbr key={index} />, part]))}
        </span>
    );
}
