// Unknown capability is treated conservatively: never guess that a device is powerful.
export function selectRagMode(device = {}) {
  return Number(device.deviceMemory) >= 4 && Number(device.hardwareConcurrency) >= 4 && device.gpu
    ? 'semantic' : 'keyword';
}
export const ragMode = selectRagMode(typeof navigator === 'undefined' ? {} : navigator);
export const modeLabel = ragMode === 'semantic' ? 'Semantic Search' : 'Keyword Search';
