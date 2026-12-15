export function checkRuntime() {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major !== 24 || minor < 24)
        throw new Error('Salonera requiere Node.js 24 LTS, versión 24.24.0 o posterior dentro de la rama 24.');
}
