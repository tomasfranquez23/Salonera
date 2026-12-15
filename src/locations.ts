export function validClassUrl(value: unknown): boolean {
    if (value === undefined || value === null || value === '')
        return true;
    if (typeof value !== 'string' || value.length > 2048)
        return false;
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    }
    catch {
        return false;
    }
}
export function publicClassUrl(value: unknown): string {
    return typeof value === 'string' && validClassUrl(value) ? value : '';
}
