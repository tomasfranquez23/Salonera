export const RESTORE_NOTICE = 'fic-salonera-restored';
export function clearEditorDrafts() {
    try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key?.startsWith('fic-dev-draft:'))
                localStorage.removeItem(key);
        }
    }
    catch { }
}
export function notifyRestored() {
    clearEditorDrafts();
    try {
        localStorage.setItem(RESTORE_NOTICE, crypto.randomUUID());
    }
    catch { }
}
