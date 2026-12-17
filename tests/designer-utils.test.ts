import test from 'node:test';
import assert from 'node:assert/strict';
import { svgToJsx, cssSnippet } from '../src/designer-utils.ts';

test('svgToJsx convierte atributos SVG kebab-case y class a JSX', () => {
  const input = '<svg class="ico" stroke-width="2" fill-rule="evenodd" stroke-linecap="round"></svg>';
  const out = svgToJsx(input);
  assert.equal(out, '<svg className="ico" strokeWidth="2" fillRule="evenodd" strokeLinecap="round"></svg>');
});

test('cssSnippet genera @import de Google Fonts y genérico según categoría', () => {
  assert.equal(
    cssSnippet({ name: 'Playfair Display', category: 'Serif', provider: 'google' }),
    "@import url('https://fonts.googleapis.com/css2?family=Playfair+Display&display=swap');\nfont-family: 'Playfair Display', serif;",
  );
  assert.equal(
    cssSnippet({ name: 'JetBrains Mono', category: 'Monospace' }),
    "font-family: 'JetBrains Mono', monospace;",
  );
});
