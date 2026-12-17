export function svgToJsx(svg: string) {
  return svg
    .replace(/\bclass=/g, 'className=')
    .replace(
      /\b(stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray|stroke-dashoffset|stroke-opacity|fill-rule|fill-opacity|clip-rule|clip-path|stop-color|stop-opacity|xmlns:xlink)=/g,
      (_, attr) => attr.replace(/[-:]([a-z])/g, (_m: string, c: string) => c.toUpperCase()) + '=',
    );
}

export function cssSnippet(family: { name: string; category?: string; provider?: string }) {
  const generic = family.category === 'Serif' ? 'serif'
    : family.category === 'Monospace' ? 'monospace'
    : family.category === 'Handwriting' ? 'cursive'
    : 'sans-serif';
  const rule = `font-family: '${family.name}', ${generic};`;
  if (family.provider === 'google') {
    const q = encodeURIComponent(family.name).replace(/%20/g, '+');
    return `@import url('https://fonts.googleapis.com/css2?family=${q}&display=swap');\n${rule}`;
  }
  return rule;
}
