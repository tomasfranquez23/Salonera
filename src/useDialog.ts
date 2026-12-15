import { useEffect, useRef } from 'react';
export function useDialog(onClose: () => void, busy = false, enabled = true) {
    const root = useRef<HTMLElement>(null), latest = useRef({ onClose, busy });
    latest.current = { onClose, busy };
    useEffect(() => {
        if (!enabled)
            return;
        const previous = document.activeElement;
        const controls = () => Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]') ?? []).filter(e => e.offsetParent !== null);
        controls()[0]?.focus();
        const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') {
            e.preventDefault();
            if (!latest.current.busy)
                latest.current.onClose();
        } if (e.key === 'Tab') {
            const nodes = controls(), first = nodes[0], last = nodes.at(-1);
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last?.focus();
            }
            else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first?.focus();
            }
        } };
        document.addEventListener('keydown', handler);
        return () => { document.removeEventListener('keydown', handler); if (previous instanceof HTMLElement)
            previous.focus(); };
    }, [enabled]);
    return root;
}
