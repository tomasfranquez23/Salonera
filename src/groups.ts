export function canonicalGroup(name: string): string {
    return ['intermedio', 'vespertino'].includes(name.trim().toLowerCase()) ? 'Vespertino' : name;
}
export function explicitTurn(name: string) {
    const label = canonicalGroup(name).trim().toLowerCase();
    if (['matutino', 'matutina'].includes(label))
        return 'Matutino';
    if (['vespertino', 'vespertina'].includes(label))
        return 'Vespertino';
    if (['nocturno', 'nocturna'].includes(label))
        return 'Nocturno';
}
