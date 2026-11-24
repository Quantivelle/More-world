/* Native OpenRouter fallback policy. No hard-coded model IDs or implicit paid use. */
function buildFallbackModels({ requested = [], catalog = [], paidModel = '', vision = false, tools = false }) {
  const primary = requested.find(id => typeof id === 'string' && id.trim()) || catalog.find(m => m.id.endsWith(':free'))?.id;
  if (!primary) return [];
  const info = catalog.find(m => m.id === primary);
  const compatible = m => info && info.ctx > 0 && m.ctx >= info.ctx && (!vision || m.vision) && (!tools || m.tools);
  const free = catalog.filter(m => m.id !== primary && m.id.endsWith(':free') && compatible(m));
  const provider = primary.split('/')[0];
  const secondary = free.find(m => requested.slice(1).includes(m.id)) || free.find(m => m.id.split('/')[0] !== provider) || free[0];
  const result = [primary];
  if (secondary) result.push(secondary.id);
  const paid = catalog.find(m => m.id === paidModel && !m.id.endsWith(':free') && m.id !== primary && compatible(m));
  if (paid) result.push(paid.id);
  return result;
}
module.exports = { buildFallbackModels };
