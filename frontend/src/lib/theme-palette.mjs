export const accents = Object.freeze([
  { name: 'Royal Caramel', color: '#A88462' },
  { name: 'Roasted Mocha', color: '#6B4A2E' },
  { name: 'Dark Espresso', color: '#3A2418' },
  { name: 'Warm Oat', color: '#D5C4AE' },
  { name: 'Slate Cocoa', color: '#4A4A46' },
  { name: 'Forest', color: '#25764A' },
]);

export function normalizeColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : null;
}

function luminance(channels) {
  return channels.reduce((total, channel, index) => {
    const value = channel / 255;
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return total + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
}

export function accentTokens(value) {
  const source = normalizeColor(value);
  if (!source) return null;
  let channels = [1, 3, 5].map((index) => parseInt(source.slice(index, index + 2), 16));
  while (1.05 / (luminance(channels) + 0.05) < 4.5) {
    channels = channels.map((channel) => Math.floor(channel * 0.92));
  }
  const solid = '#' + channels.map((channel) => channel.toString(16).padStart(2, '0')).join('');
  return {
    '--flo-accent-source': source,
    '--flo-accent-solid': solid,
    '--flo-accent-hover': `color-mix(in srgb, ${solid}, black 16%)`,
    '--flo-accent-tint': `color-mix(in srgb, ${source} 12%, white)`,
    '--flo-accent-ring': `${source}80`,
    '--flo-accent-dark-tint': `color-mix(in srgb, ${source} 26%, #1A120E)`,
    '--flo-accent-dark-text': `color-mix(in srgb, ${source} 52%, #D5C4AE)`,
  };
}
