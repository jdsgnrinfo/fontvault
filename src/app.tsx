import { memo, startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@/components/arc/foundation.css';
import './app.css';
import { SearchField } from '@/components/arc/search-field/search-field';
import { Slider } from '@/components/arc/slider/slider';
import SegmentedControl from '@/components/arc/segmented-control/segmented-control';
import { Button } from '@/components/arc/button/button';
import { Select } from '@/components/arc/select/select';
import { Input } from '@/components/arc/input/input';
import { Switch } from '@/components/arc/switch/switch';
import { TextFont16Filled, Heart16Filled, CheckmarkCircle16Filled, Circle16Filled, Folder16Filled, FolderOpen16Filled,
  Shapes16Filled, WeatherMoon16Filled, Eye16Filled, TextQuote16Filled, Settings16Filled, ChevronDown12Filled, ChevronRight12Filled, ChevronUp16Filled, Checkmark16Filled, Globe16Filled, Delete16Filled, ArrowSync16Filled, DrinkCoffee16Filled, Code16Filled, ArrowSwap16Filled } from '@fluentui/react-icons';
import { IconBack, IconReset, IconHeart, IconGear, LoadMore, NavItem, GlobalTooltip, Toast, ResizeHandles, playFavoriteSound, useScrollTicks, playTick, showToast } from './shared';
import { IconsSidebar, IconsMain, useIcons } from './icons';
import { VersusView } from './versus';
import { cssSnippet } from './designer-utils';

declare global { interface Window { api: any } }

type FontFile = { file: string; folder: string; format: string; family: string; style: string; designer?: string };
type ProviderId = 'google' | 'fontshare' | 'fontsource' | 'libres';
type Family = { name: string; files: FontFile[]; formats: string; folders: Set<string>; designer: string; provider?: ProviderId; category?: string; popularity?: number; alts?: Family[] };
type CatalogEntry = { family: string; category: string; designers: string[]; popularity: number; styles: string[]; names?: Record<string, string> };
type Filter = { kind: 'all' | 'favorites' | 'active' | 'inactive' } | { kind: 'folder'; folder: string } | { kind: 'provider'; id: ProviderId };

const PAGE = 60;
const DEFAULT_TEXT = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789!@#$%^&()';
const REGULAR = /^(regular|book|normal|roman)$/i;
// Fuentes cargadas para la vista previa. Cada componente que muestra una fuente la "adquiere" y la "suelta"
// al salir de pantalla; las que nadie usa se liberan cuando hay más de MAX_IDLE, empezando por la más antigua.
// Antes se quedaban todas en memoria y la interfaz llegaba a ~500 MB tras recorrer la lista.
const MAX_IDLE = 40;
type Loaded = { name: Promise<string | null>; face?: FontFace; refs: number };
const loaded = new Map<string, Loaded>();
let faceId = 0;
// Cola de carga: máximo 4 fuentes decodificándose a la vez para no congelar al cambiar a Cuadrícula
let loadingFaces = 0;
const faceQueue: (() => void)[] = [];
function runFaceLoad<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      loadingFaces++;
      fn().then(resolve, reject).finally(() => {
        loadingFaces--;
        faceQueue.shift()?.();
      });
    };
    if (loadingFaces < 4) start();
    else faceQueue.push(start);
  });
}

function loadFace(file: string) {
  let entry = loaded.get(file);
  if (!entry) {
    const id = 'fv' + faceId++;
    const e: Loaded = { refs: 0, name: Promise.resolve(null) };
    e.name = runFaceLoad(() => window.api.readFont(file)
      .then((buf: ArrayBuffer) => new FontFace(id, buf).load())
      .then((face: FontFace) => { e.face = face; document.fonts.add(face); return id; })
      .catch(() => null));
    loaded.set(file, entry = e);
  } else {
    // Al reutilizarla pasa al final del orden (la más reciente)
    loaded.delete(file);
    loaded.set(file, entry);
  }
  entry.refs++;
  return entry.name;
}

// Al minimizar se liberan todas las fuentes que no están en pantalla
window.api.window.onTrim(() => {
  for (const [f, e] of [...loaded]) if (e.refs === 0) { if (e.face) document.fonts.delete(e.face); loaded.delete(f); }
});

function releaseFace(file: string) {
  const entry = loaded.get(file);
  if (entry) entry.refs = Math.max(0, entry.refs - 1);
  let idle = [...loaded].filter(([, e]) => e.refs === 0);
  for (const [f, e] of idle.slice(0, Math.max(0, idle.length - MAX_IDLE))) {
    if (e.face) document.fonts.delete(e.face);
    loaded.delete(f);
  }
}


// "400" → Regular, "700i" → Bold Italic (claves de estilo de los proveedores)
const WEIGHT_NAMES: Record<string, string> = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
const providerStyleName = (key: string) => {
  const italic = key.endsWith('i'), w = WEIGHT_NAMES[parseInt(key, 10)] ?? key;
  return italic ? (w === 'Regular' ? 'Italic' : `${w} Italic`) : w;
};
// Proveedores en línea: nombre visible y prefijo de sus claves de archivo ("gf:Roboto:400")
const PROVIDERS: { id: ProviderId; name: string; prefix: string; popularity: boolean }[] = [
  { id: 'google', name: 'Google Fonts', prefix: 'gf', popularity: true },
  { id: 'fontshare', name: 'Fontshare', prefix: 'fsh', popularity: true },
  { id: 'fontsource', name: 'Fontsource', prefix: 'fso', popularity: false },
  { id: 'libres', name: 'Fuentes libres', prefix: 'fl', popularity: false },
];
const providerName = (id?: ProviderId) => PROVIDERS.find((p) => p.id === id)?.name ?? '';
const CATEGORIES: Record<string, string> = { 'Sans Serif': 'Sans Serif', Serif: 'Serif', Display: 'Display', Handwriting: 'Manuscrita', Monospace: 'Monoespaciada' };

const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const SEP = '\\';
const inside = (file: string, dir: string) => file.startsWith(dir + SEP);

type FolderNode = { path: string; name: string; children: FolderNode[]; families: Set<string> };

// Reconstruye el árbol de subcarpetas de una carpeta raíz a partir de sus archivos
function buildTree(root: string, fonts: FontFile[]): FolderNode {
  const tree: FolderNode = { path: root, name: folderName(root), children: [], families: new Set() };
  for (const f of fonts) {
    if (f.folder !== root) continue;
    tree.families.add(f.family);
    const parts = f.file.slice(root.length + 1).split(SEP).slice(0, -1);
    let node = tree;
    for (const part of parts) {
      let child = node.children.find((c) => c.name === part);
      if (!child) node.children.push(child = { path: node.path + SEP + part, name: part, children: [], families: new Set() });
      child.families.add(f.family);
      node = child;
    }
  }
  const sort = (n: FolderNode) => { n.children.sort((a, b) => a.name.localeCompare(b.name)); n.children.forEach(sort); };
  sort(tree);
  return tree;
}

// Carpetas desplegadas en la barra lateral: empiezan cerradas y se recuerda cómo se dejaron al cerrar la app
const openFolders = new Set<string>((() => { try { return JSON.parse(localStorage.getItem('fv-open-folders') ?? '[]'); } catch { return []; } })());
function toggleFolder(path: string) {
  const open = !openFolders.has(path);
  if (open) openFolders.add(path); else openFolders.delete(path);
  try { localStorage.setItem('fv-open-folders', JSON.stringify([...openFolders])); } catch {}
  return open;
}

function FolderTree({ node, depth, selected, onSelect, onRemove }: {
  node: FolderNode; depth: number; selected: string | null; onSelect: (path: string) => void; onRemove?: () => void;
}) {
  const [open, setOpen] = useState(() => openFolders.has(node.path));
  const hasChildren = node.children.length > 0;
  return (
    <>
      <div className={'nav-item' + (selected === node.path ? ' selected' : '')} style={{ paddingLeft: depth * 14 }}>
        <button className="nav-caret" onClick={() => setOpen(toggleFolder(node.path))} aria-label={open ? 'Contraer' : 'Expandir'}
          aria-expanded={open} style={{ visibility: hasChildren ? 'visible' : 'hidden' }}>{open ? <ChevronDown12Filled /> : <ChevronRight12Filled />}</button>
        <button className="nav-main" onClick={() => onSelect(node.path)}>
          <span className="nav-icon" aria-hidden="true">{open && hasChildren ? <FolderOpen16Filled /> : <Folder16Filled />}</span>
          <span className="nav-label" data-tip={node.path}>{node.name}</span>
          <span className="nav-count">{node.families.size}</span>
        </button>
        {onRemove && <button className="nav-remove" onClick={onRemove} aria-label={'Quitar ' + node.name}>×</button>}
      </div>
      {open && node.children.map((c) => (
        <FolderTree key={c.path} node={c} depth={depth + 1} selected={selected} onSelect={onSelect} />
      ))}
    </>
  );
}

// Un único IntersectionObserver compartido para todas las filas de fuentes
const rowCallbacks = new WeakMap<Element, (visible: boolean) => void>();
const rowObserver = new IntersectionObserver((entries) => {
  for (const e of entries) rowCallbacks.get(e.target)?.(e.isIntersecting);
}, { rootMargin: '600px' });

const FamilyRow = memo(function FamilyRow({ family, isActive, busy, error, showSource, grid, text, onToggle, onOpen }: {
  family: Family; isActive: boolean; busy?: boolean; error?: boolean; showSource?: boolean; grid?: boolean; text: string; onToggle: (fam: Family) => void; onOpen: (fam: Family) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [face, setFace] = useState<string | null>(null);
  const preview = family.files.find((f) => REGULAR.test(f.style)) ?? family.files[0];

  // La fuente se carga al acercarse a la pantalla y se suelta al alejarse, para no acumular memoria
  useEffect(() => {
    const el = ref.current!;
    let held = false;
    rowCallbacks.set(el, (visible) => {
      if (visible && !held) { held = true; loadFace(preview.file).then((n) => held && setFace(n)); }
      else if (!visible && held) { held = false; setFace(null); releaseFace(preview.file); }
    });
    rowObserver.observe(el);
    return () => { rowObserver.unobserve(el); rowCallbacks.delete(el); if (held) releaseFace(preview.file); };
  }, [preview.file]);

  return (
    <div className="row family-row" ref={ref} onClick={() => onOpen(family)}>
      <div className="row-meta">
        <button type="button" className={'dot' + (isActive ? ' on' : '') + (busy ? ' busy' : '')} disabled={busy} onClick={(e) => { e.stopPropagation(); onToggle(family); }}
          aria-label={(isActive ? 'Desactivar ' : 'Activar ') + family.name} aria-pressed={isActive} />
        <button type="button" className="row-name" onClick={(e) => { e.stopPropagation(); onOpen(family); }}>{family.name}</button>
        <span className="row-vars">{family.files.length} {family.files.length === 1 ? "variable" : "variables"}</span>
        {/* En las vistas que mezclan orígenes, una etiqueta indica si la fuente es local o de un proveedor */}
        {showSource && (
          <span className="row-tags">
            {[family, ...(family.alts ?? [])].map((f) => f.provider
              ? <span key={f.provider} className="source-tag provider">{providerName(f.provider)}</span>
              : <span key="local" className="source-tag local">Local</span>)}
          </span>
        )}
        {error && <span className="row-error" role="alert">No se pudo descargar</span>}
      </div>
      <div className="sample" style={{ fontFamily: face ? `"${face}"` : 'inherit', opacity: face ? 1 : 0.25 }}>
        {grid ? 'Aa' : (text || DEFAULT_TEXT)}
      </div>
    </div>
  );
});

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789ÁÉÍÓÚÑáéíóúñüç.,:;¡!¿?"\'()[]{}@#$%&*+-=/\\<>€£¥©®™';
const weightOrder = (s: string) => {
  const w = ['thin', 'hairline', 'extralight', 'ultralight', 'light', 'regular', 'book', 'medium', 'semibold', 'demibold', 'bold', 'extrabold', 'heavy', 'black'];
  const k = s.toLowerCase().replace(/[\s-]/g, '');
  const i = w.findIndex((x) => k.startsWith(x));
  return (i < 0 ? 5 : i) * 2 + (/italic|oblique/i.test(s) ? 1 : 0);
};

function useFace(file: string) {
  const [face, setFace] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadFace(file).then((n) => alive && setFace(n));
    return () => { alive = false; releaseFace(file); };
  }, [file]);
  return face;
}

function StyleRow({ font, isActive, text, size, onToggle }: {
  font: FontFile; isActive: boolean; text: string; size: number; onToggle?: () => void;
}) {
  const face = useFace(font.file);
  return (
    <div className="row">
      <div className="row-meta">
        {onToggle && <button className={'dot' + (isActive ? ' on' : '')} onClick={onToggle}
          aria-label={(isActive ? 'Desactivar ' : 'Activar ') + font.style} aria-pressed={isActive} />}
        <span className="row-name static">{font.style}</span>
        <span>{font.format}</span>
      </div>
      <div className="sample" style={{ fontFamily: face ? `"${face}"` : 'inherit', fontSize: size, opacity: face ? 1 : 0.25 }}>
        {text || DEFAULT_TEXT}
      </div>
    </div>
  );
}

function GlyphGrid({ file }: { file: string }) {
  const face = useFace(file);
  // Usamos los caracteres reales de la fuente; si no se pueden leer, un conjunto básico
  const [chars, setChars] = useState<string[] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    setChars(null);
    window.api.fontInfo(file).then((info: any) =>
      setChars(info?.chars?.length ? info.chars.map((c: number) => String.fromCodePoint(c)) : [...GLYPHS]));
  }, [file]);
  const copyGlyph = (ch: string) => {
    navigator.clipboard?.writeText(ch).catch(() => {});
    setCopied(ch);
    window.setTimeout(() => setCopied((c) => (c === ch ? null : c)), 900);
  };
  if (!chars) return <p className="empty">Leyendo glifos…</p>;
  return (
    <div className="glyphs">
      <p className="glyph-count">{chars.length} caracteres · clic para copiar</p>
      <div className="glyph-grid" style={{ fontFamily: face ? `"${face}"` : 'inherit', opacity: face ? 1 : 0.25 }}>
        {chars.map((ch) => (
          <button type="button" key={ch} className={copied === ch ? 'copied' : undefined} onClick={() => copyGlyph(ch)}
            data-tip={copied === ch ? 'Copiado' : 'U+' + ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') + ' · clic para copiar'}>{ch}</button>
        ))}
      </div>
    </div>
  );
}

const WATERFALL: [number, string][] = [
  [72, 'Elegir y combinar tipografías'],
  [48, 'Cada letra cuenta una historia distinta según su tamaño y su peso.'],
  [32, 'Una buena familia tipográfica se mantiene legible tanto en un titular enorme como en una nota al pie diminuta.'],
  [24, 'El ritmo de un texto depende del espacio entre letras, palabras y líneas. Cuando ese equilibrio funciona, el lector deja de ver la tipografía y solo percibe el mensaje.'],
  [16, 'Para textos largos conviene revisar la altura de la x, la apertura de los ojos de las letras y el contraste entre trazos finos y gruesos. Estos detalles deciden si una página se lee con comodidad o cansa a los pocos párrafos. Pruébala siempre con contenido real: números, signos de puntuación y palabras largas.'],
  [12, 'Los tamaños pequeños son la prueba más exigente. Aquí se notan los problemas de espaciado, los glifos que se empastan y las cifras demasiado estrechas. Si una fuente sigue siendo clara a este tamaño, es una buena candidata para interfaces, formularios y notas al pie. 0123456789 · ¿Qué tal? ¡Perfecto!'],
];

function Waterfall({ file }: { file: string }) {
  const face = useFace(file);
  return (
    <div className="waterfall" style={{ fontFamily: face ? `"${face}"` : 'inherit', opacity: face ? 1 : 0.25 }}>
      {WATERFALL.map(([px, line]) => (
        <div className="wf-row" key={px}>
          <p style={{ fontSize: px }}>{line}</p>
          <span>{px}px</span>
        </div>
      ))}
    </div>
  );
}

const NAME_LABELS: Record<string, string> = {
  copyright: 'Copyright', designer: 'Diseñador', designerURL: 'URL del diseñador', fontFamily: 'Familia',
  fontSubfamily: 'Subfamilia', fullName: 'Nombre completo', license: 'Licencia', licenseURL: 'URL de la licencia',
  manufacturer: 'Fabricante', manufacturerURL: 'URL del fabricante', postScriptName: 'Nombre PostScript',
  uniqueID: 'ID único', version: 'Versión', description: 'Descripción', trademark: 'Marca registrada',
};

const FEATURES: Record<string, [string, string]> = {
  liga: ['fi', 'Ligaduras estándar'], dlig: ['ct', 'Ligaduras discrecionales'], clig: ['fl', 'Ligaduras contextuales'],
  kern: ['AV', 'Kerning'], calt: ['ab', 'Alternativas contextuales'], salt: ['a', 'Alternativas estilísticas'],
  swsh: ['Q', 'Floreos'], smcp: ['Aa', 'Versalitas'], c2sc: ['AA', 'Mayúsculas a versalitas'], onum: ['123', 'Números de estilo antiguo'],
  lnum: ['123', 'Números de caja alta'], tnum: ['123', 'Números tabulares'], pnum: ['123', 'Números proporcionales'],
  frac: ['½', 'Fracciones'], sups: ['x²', 'Superíndices'], subs: ['x₂', 'Subíndices'], ordn: ['1º', 'Ordinales'],
  zero: ['0', 'Cero barrado'], case: ['(H)', 'Formas sensibles a mayúsculas'], mark: ['é', 'Posicionamiento de acentos'],
  mkmk: ['ệ', 'Acentos sobre acentos'], locl: ['ş', 'Formas localizadas'], ccmp: ['é', 'Composición de glifos'],
};

function Details({ file }: { file: string }) {
  const face = useFace(file);
  const [info, setInfo] = useState<any>(undefined);
  const [onFeatures, setOnFeatures] = useState<Set<string>>(new Set());
  useEffect(() => { setInfo(undefined); setOnFeatures(new Set()); window.api.fontInfo(file).then(setInfo); }, [file]);
  if (info === undefined) return <p className="empty">Leyendo información…</p>;
  if (!info) return <p className="empty">No se pudo leer la información de este archivo (formato no compatible).</p>;
  const toggleFeat = (tag: string) => setOnFeatures((s) => { const n = new Set(s); n.has(tag) ? n.delete(tag) : n.add(tag); return n; });
  const ffs = [...onFeatures].map((t) => `"${t}" 1`).join(', ') || 'normal';
  return (
    <div className="details">
      <h3>Funciones OpenType</h3>
      {info.features.length === 0 ? <p className="muted">Ninguna</p> : (
        <>
          <div className="ot-preview" style={{ fontFamily: face ? `"${face}"` : 'inherit', fontFeatureSettings: ffs, opacity: face ? 1 : 0.25 }}>
            fi fl ct AV 0123456789 ½ 1º AaBbCc
          </div>
          <div className="features">
            {info.features.map((tag: string) => {
              const [sample, label] = FEATURES[tag] ?? (/^ss[0-9]{2}$/.test(tag) ? ['Aa', 'Conjunto estilístico ' + +tag.slice(2)] : ['', tag]);
              const active = onFeatures.has(tag);
              return (
                <button type="button" key={tag} className={'feature' + (active ? ' on' : '')} aria-pressed={active}
                  onClick={() => toggleFeat(tag)} data-tip={tag}><b>{sample || tag}</b>{label}</button>
              );
            })}
          </div>
        </>
      )}
      <h3>Información del archivo</h3>
      <table>
        <tbody>
          {Object.entries(info.names).map(([k, v]) => (
            <tr key={k}><th>{NAME_LABELS[k] ?? k}</th><td>{v as string}</td></tr>
          ))}
          <tr><th>Glifos</th><td>{info.glyphCount}</td></tr>
          <tr><th>Archivo</th><td>{PROVIDERS.find((p) => file.startsWith(p.prefix + ':'))?.name ?? file}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function FamilyDetail({ family, active, text, size, uppercase, onBack, onToggleFiles, isFavorite, onFavorite, familyActive, busy, onToggleFamily }: {
  family: Family; active: Set<string>; text: string; size: number; uppercase: boolean;
  onBack: () => void; onToggleFiles: (files: string[], on: boolean) => void; isFavorite: boolean; onFavorite: () => void;
  familyActive: boolean; busy: boolean; onToggleFamily: () => void;
}) {
  const [tab, setTab] = useState('styles');
  const [tracking, setTracking] = useState('0em');
  const [cssCopied, setCssCopied] = useState(false);
  const styles = useMemo(() => [...family.files].sort((a, b) => weightOrder(a.style) - weightOrder(b.style)), [family]);
  const [styleFile, setStyleFile] = useState((styles.find((f) => REGULAR.test(f.style)) ?? styles[0]).file);
  const remote = !!family.provider;
  const allOn = remote ? familyActive : family.files.every((f) => active.has(f.file));
  const copyCss = () => {
    navigator.clipboard?.writeText(cssSnippet(family)).catch(() => {});
    setCssCopied(true);
    showToast('CSS copiado');
    window.setTimeout(() => setCssCopied(false), 1200);
  };

  return (
    <div className={'detail' + (uppercase ? ' upper' : '')} style={{ '--sample-tracking': tracking, '--sample-size': `${size}px` } as React.CSSProperties}>
      <div className="detail-top">
        <div className="detail-head">
          <Button variant="secondary" size="sm" className="icon-only" onClick={onBack} aria-label="Volver" data-tip="Volver"><IconBack /></Button>
          <div className="detail-title">
            <div className="detail-name">
              <h1>{family.name}</h1>
              <button className={"fav" + (isFavorite ? " on" : "")} onClick={onFavorite} aria-pressed={isFavorite}
                aria-label={isFavorite ? "Quitar de favoritas" : "Añadir a favoritas"} data-tip={isFavorite ? "Quitar de favoritas" : "Añadir a favoritas"}><IconHeart /></button>
            </div>
            <span>{family.files.length} {family.files.length === 1 ? 'variable' : 'variables'} · {family.formats}</span>
          </div>
          <span className="seg"><SegmentedControl label="Vista" value={tab} onValueChange={setTab}
            options={[{ value: 'styles', label: 'Estilos' }, { value: 'waterfall', label: 'Cascada' },
              { value: 'glyphs', label: 'Glifos' }, { value: 'details', label: 'Detalles' }]} /></span>
          <Button variant="secondary" size="sm" onClick={copyCss} data-tip="Copiar regla CSS (font-family)">
            {cssCopied ? 'Copiado' : 'CSS'}
          </Button>
          <Button variant={allOn ? 'secondary' : 'primary'} size="sm" disabled={busy}
            onClick={() => (remote ? onToggleFamily() : onToggleFiles(family.files.map((f) => f.file), !allOn))}>
            {busy ? 'Descargando…' : allOn ? 'Desactivar todo' : 'Activar todo'}
          </Button>
        </div>
        {(tab === 'styles' || tab === 'waterfall') && (
          <div className="tracking-bar">
            <span>Interletraje</span>
            <span className="seg"><SegmentedControl label="Interletraje" value={tracking} onValueChange={setTracking}
              options={[{ value: '-0.03em', label: 'Apretado' }, { value: '0em', label: 'Normal' }, { value: '0.08em', label: 'Abierto' }]} /></span>
          </div>
        )}
      </div>

      <div className="list detail-scroll">
        {tab === 'styles' ? (
          styles.map((f) => (
            <StyleRow key={f.file} font={f} isActive={active.has(f.file)} text={text} size={size}
              onToggle={remote ? undefined : () => onToggleFiles([f.file], !active.has(f.file))} />
          ))
        ) : (
          <div className="tab-body">
            {styles.length > 1 && tab !== 'details' && (
              <div className="style-select">
                <Select label="Estilo" value={styleFile} onValueChange={setStyleFile}
                  options={styles.map((f) => ({
                    value: f.file,
                    label: styles.filter((s) => s.style === f.style).length > 1 ? `${f.style} · ${f.format}` : f.style,
                  }))} />
              </div>
            )}
            {tab === 'waterfall' && <Waterfall file={styleFile} />}
            {tab === 'glyphs' && <GlyphGrid file={styleFile} />}
            {tab === 'details' && <Details file={(styles.find((f) => REGULAR.test(f.style)) ?? styles[0]).file} />}
          </div>
        )}
      </div>
    </div>
  );
}



type ScrollSpeed = 'slow' | 'normal' | 'fast';
type Settings = { samples: string[]; size: number; restoreActive: boolean; autoStart: boolean;
  hideToTray: boolean; scrollSpeed: ScrollSpeed; groupFamilies: boolean; theme: 'light' | 'dark'; scrollSound: boolean; autoUpdate: boolean; version?: string };
type UpdateState = { status: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'error'; version?: string; percent?: number; message?: string };

type SyncStatus = { available: boolean; connected: boolean; email: string; lastSync: string | null };

function SyncSection() {
  const [st, setSt] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { window.api.sync.status().then(setSt).catch(() => {}); }, []);
  if (!st || !st.available) return null;

  const run = async (fn: () => Promise<any>, okMsg?: string) => {
    setBusy(true); setErr(null);
    try {
      const res = await fn();
      setSt(res.status ?? res);
      if (okMsg) showToast(okMsg);
    } catch (e: any) {
      setErr(String(e?.message || e).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, ''));
    } finally { setBusy(false); }
  };

  const hint = err ? err
    : st.connected
      ? `${st.email || 'Cuenta conectada'}${st.lastSync ? ' · Última sincronización: ' + new Date(st.lastSync).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : ''}`
      : 'Guarda tus favoritos, ajustes y textos de ejemplo en una carpeta privada de tu Google Drive.';

  return (
    <section>
      <h2><Globe16Filled />Sincronización</h2>
      <div className="settings-group">
        <SettingRow title="Google Drive" hint={hint}>
          {st.connected ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(() => window.api.sync.now(), 'Sincronizado con Google Drive')}>
                {busy ? 'Sincronizando…' : 'Sincronizar ahora'}
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => window.api.sync.disconnect(), 'Cuenta desconectada')}>
                Desconectar
              </Button>
            </div>
          ) : (
            <Button variant="primary" size="sm" disabled={busy} onClick={() => run(() => window.api.sync.connect(), 'Conectado con Google Drive')}>
              {busy ? 'Conectando…' : 'Conectar con Google'}
            </Button>
          )}
        </SettingRow>
      </div>
    </section>
  );
}

function UpdatesSection({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const [u, setU] = useState<UpdateState>({ status: 'idle' });
  useEffect(() => { window.api.updates.state().then(setU); return window.api.updates.onState(setU); }, []);
  const text = {
    idle: '', checking: 'Buscando actualizaciones…', latest: 'Tienes la última versión.',
    available: `Versión ${u.version} disponible.`, downloading: `Descargando ${u.version ?? ''}… ${u.percent ?? 0}%`,
    ready: `Versión ${u.version} lista. Se instalará al salir.`, error: `No se pudo comprobar: ${u.message}`,
  }[u.status];
  return (
    <section>
      <h2><ArrowSync16Filled />Actualizaciones</h2>
      <div className="settings-group">
        <SettingRow title="Actualizaciones automáticas" hint="Descarga las nuevas versiones en segundo plano y las instala al salir de FontVault.">
          <Switch checked={settings.autoUpdate} onCheckedChange={(v) => onChange({ autoUpdate: v })} aria-label="Actualizaciones automáticas" />
        </SettingRow>
        <SettingRow title="Versión instalada" hint={text || `FontVault ${settings.version}`}>
          {u.status === 'available' && !settings.autoUpdate ? <Button variant="primary" size="sm" onClick={window.api.updates.download}>Descargar</Button>
            : u.status === 'ready' ? <Button variant="primary" size="sm" onClick={window.api.updates.install}>Reiniciar y actualizar</Button>
            : <Button variant="secondary" size="sm" disabled={u.status === 'checking' || u.status === 'downloading'} onClick={window.api.updates.check}>Comprobar actualizaciones</Button>}
        </SettingRow>
      </div>
    </section>
  );
}

const SCROLL_FACTOR: Record<ScrollSpeed, number> = { slow: 0.5, normal: 1, fast: 2 };

const SIZE_OPTIONS = [12, 14, 16, 18, 24, 32, 36, 42, 48, 56, 64, 72, 96, 120].map((v) => ({ value: String(v), label: `${v}px` }));

function SettingRow({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div><strong>{title}</strong>{hint && <span>{hint}</span>}</div>
      {children}
    </div>
  );
}

function SettingsPage({ settings, onChange, folders, onAddFolder, onRemoveFolder, onClose }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void;
  folders: string[]; onAddFolder: () => void; onRemoveFolder: (folder: string) => void; onClose: () => void;
}) {
  const setSample = (i: number, value: string) => onChange({ samples: settings.samples.map((s, j) => (j === i ? value : s)) });
  return (
    <div className="list">
      <div className="settings-page">
        <div className="settings-head">
          <Button variant="secondary" size="sm" className="icon-only" onClick={onClose} aria-label="Volver" data-tip="Volver"><IconBack /></Button>
          <h1>Ajustes</h1>
        </div>

        <section>
          <h2><Folder16Filled />Carpetas de fuentes</h2>
          <p className="hint">FontVault lee las fuentes directamente de estas carpetas y sus subcarpetas. Los archivos no se copian ni se mueven.</p>
          <div className="settings-group">
            {folders.length === 0 && <p className="hint">Todavía no has añadido ninguna carpeta.</p>}
            {folders.map((f) => (
              <div className="folder-line" key={f}>
                <span data-tip={f}>{f}</span>
                <Button variant="secondary" size="sm" className="icon-only" onClick={() => onRemoveFolder(f)} aria-label={"Quitar " + f} data-tip="Quitar carpeta"><Delete16Filled /></Button>
              </div>
            ))}
            <div><Button variant="secondary" size="sm" onClick={onAddFolder}>Añadir carpeta…</Button></div>
          </div>
        </section>

        <section>
          <h2><WeatherMoon16Filled />Apariencia</h2>
          <div className="settings-group">
            <SettingRow title="Tema" hint="El modo oscuro también oscurece el panel de vista previa.">
              <span className="seg"><SegmentedControl label="Tema" value={settings.theme} onValueChange={(v) => onChange({ theme: v as 'light' | 'dark' })}
                options={[{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]} /></span>
            </SettingRow>
          </div>
        </section>

        <section>
          <h2><Eye16Filled />Visualización</h2>
          <div className="settings-group">
            <SettingRow title="Velocidad de scroll de la lista">
              <div className="setting-select">
                <Select label="Velocidad de scroll de la lista" value={settings.scrollSpeed}
                  onValueChange={(v) => onChange({ scrollSpeed: v as ScrollSpeed })}
                  options={[{ value: 'slow', label: 'Lenta' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Rápida' }]} />
              </div>
            </SettingRow>
            <SettingRow title="Efectos de sonido">
              <Switch checked={settings.scrollSound} onCheckedChange={(v) => onChange({ scrollSound: v })} aria-label="Efectos de sonido" />
            </SettingRow>
            <SettingRow title="Agrupar fuentes en familias" hint="Si lo desactivas, cada estilo aparece como una fuente independiente en la lista.">
              <Switch checked={settings.groupFamilies} onCheckedChange={(v) => onChange({ groupFamilies: v })} aria-label="Agrupar fuentes en familias" />
            </SettingRow>
            <SettingRow title="Tamaño de fuente predeterminado">
              <div className="setting-select">
                <Select label="Tamaño de fuente predeterminado" value={String(settings.size)}
                  onValueChange={(v) => onChange({ size: +v })}
                  options={SIZE_OPTIONS.some((o) => +o.value === settings.size) ? SIZE_OPTIONS
                    : [...SIZE_OPTIONS, { value: String(settings.size), label: `${settings.size}px` }]} />
              </div>
            </SettingRow>
          </div>
        </section>

        <section>
          <h2><TextQuote16Filled />Textos de ejemplo</h2>
          <p className="hint">El primero de la lista se usa como texto de vista previa predeterminado.</p>
          <div className="settings-group">
            {settings.samples.map((s, i) => (
              <div className="sample-line" key={i}>
                <Input label={`Texto de ejemplo ${i + 1}`} value={s} onChange={(e) => setSample(i, e.target.value)} />
                <Button variant="secondary" size="sm" className="icon-only" aria-label="Eliminar texto" data-tip="Eliminar"
                  disabled={settings.samples.length === 1}
                  onClick={() => onChange({ samples: settings.samples.filter((_, j) => j !== i) })}><Delete16Filled /></Button>
              </div>
            ))}
            <div><Button variant="secondary" size="sm" onClick={() => onChange({ samples: [...settings.samples, ''] })}>Añadir texto</Button></div>
          </div>
        </section>

        <section>
          <h2><Settings16Filled />Comportamiento</h2>
          <div className="settings-group">
            <SettingRow title="Ocultar en la bandeja al cerrar" hint="Al cerrar la ventana, FontVault sigue funcionando en la bandeja del sistema y tus fuentes siguen activas. Para salir, usa el menú del icono.">
              <Switch checked={settings.hideToTray} onCheckedChange={(v) => onChange({ hideToTray: v })} aria-label="Ocultar en la bandeja al cerrar" />
            </SettingRow>
            <SettingRow title="Reactivar fuentes al abrir" hint="Vuelve a activar las fuentes que estaban activas al cerrar la app.">
              <Switch checked={settings.restoreActive} onCheckedChange={(v) => onChange({ restoreActive: v })} aria-label="Reactivar fuentes al abrir" />
            </SettingRow>
            <SettingRow title="Iniciar con Windows" hint="Abre FontVault minimizado en la bandeja del sistema al iniciar sesión.">
              <Switch checked={settings.autoStart} onCheckedChange={(v) => onChange({ autoStart: v })} aria-label="Iniciar con Windows" />
            </SettingRow>
          </div>
        </section>

        <SyncSection />

        <UpdatesSection settings={settings} onChange={onChange} />

        <div className="settings-about">
          <span>FontVault {settings.version} · Por un diseñador para diseñadores ❤️</span>
          <a href="https://paypal.me/jotica96" target="_blank" rel="noreferrer"><DrinkCoffee16Filled />Invítame un café</a>
          <a href="https://github.com/jdsgnrinfo/fontvault" target="_blank" rel="noreferrer"><Code16Filled />Repositorio</a>
        </div>
      </div>
    </div>
  );
}

// Flecha a la derecha de la caja de texto: elige uno de los textos de ejemplo guardados en Ajustes
function SamplePicker({ samples, current, onPick }: { samples: string[]; current: string; onPick: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const list = samples.filter((t) => t.trim());
  return (
    <div className="sample-picker" ref={ref}>
      <button className={'sample-toggle' + (open ? ' open' : '')} onClick={() => setOpen((o) => !o)}
        aria-label="Textos predefinidos" aria-expanded={open}><ChevronUp16Filled /></button>
      {open && (
        <div className="sample-menu" role="listbox" aria-label="Textos predefinidos" onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const opts = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
          const i = opts.indexOf(document.activeElement as HTMLElement);
          opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length]?.focus();
        }}>
          {list.map((t, i) => (
            <div key={i} role="option" aria-selected={t === current} tabIndex={0}
              className={'sample-option' + (t === current ? ' on' : '')}
              onClick={() => { onPick(t); setOpen(false); }} onKeyDown={(e) => e.key === 'Enter' && (onPick(t), setOpen(false))}>
              <span>{t}</span>{t === current && <Checkmark16Filled />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Botones de ventana propios (la ventana no tiene marco de Windows)
function WindowControls() {
  const w = window.api.window;
  const [max, setMax] = useState(false);
  useEffect(() => { w.isMaximized().then(setMax); w.onMaximized(setMax); }, []);
  const ico = { width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none', stroke: 'currentColor', strokeWidth: 1, 'aria-hidden': true };
  return (
    <div className="win-controls">
      <button onClick={w.minimize} aria-label="Minimizar" data-tip="Minimizar"><svg {...ico}><path d="M0 5.5h10" /></svg></button>
      <button onClick={w.toggleMaximize} aria-label={max ? 'Restaurar' : 'Maximizar'} data-tip={max ? 'Restaurar' : 'Maximizar'}>
        {max ? <svg {...ico}><path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" /></svg> : <svg {...ico}><rect x=".5" y=".5" width="9" height="9" /></svg>}
      </button>
      <button className="close" onClick={w.close} aria-label="Cerrar" data-tip="Cerrar"><svg {...ico}><path d="M.5.5l9 9M9.5.5l-9 9" /></svg></button>
    </div>
  );
}

function App() {
  const [fonts, setFonts] = useState<FontFile[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [active, setActive] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [text, setText] = useState(DEFAULT_TEXT);
  const [size, setSize] = useState(56);
  const [uppercase, setUppercase] = useState(false);
  const [fontLayout, setFontLayout] = useState<'list' | 'grid'>(() => {
    try { return localStorage.getItem('fv-font-layout') === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
  });
  const changeFontLayout = (v: 'list' | 'grid') => {
    try { localStorage.setItem('fv-font-layout', v); } catch {}
    startTransition(() => { setLimit(PAGE); setFontLayout(v); });
  };
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Aplicamos el tema a toda la página (los tokens de Arc y los nuestros cuelgan de data-theme)
  useEffect(() => { document.documentElement.dataset.theme = settings?.theme ?? 'light'; }, [settings?.theme]);
  useScrollTicks(settings?.scrollSound ?? true);
  async function updateSettings(patch: Partial<Settings>) {
    setSettings({ ...settings!, ...patch, ...(await window.api.setSettings(patch)) });
  }
  const [limit, setLimit] = useState(PAGE);
  const [opened, setOpened] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<Partial<Record<ProviderId, CatalogEntry[]>>>({});
  const [providerFiles, setProviderFiles] = useState<Partial<Record<ProviderId, Record<string, string[]>>>>({});
  const [downloading, setDownloading] = useState<Set<string>>(new Set());
  const [failedDownloads, setFailedDownloads] = useState<Set<string>>(new Set());
  const [gCategory, setGCategory] = useState('all');
  const [gSort, setGSort] = useState<'popular' | 'az'>('popular');
  const [mode, setMode] = useState<'fonts' | 'icons' | 'versus'>('fonts');
  const [sidebarOpen, setSidebarOpen] = useState(() => { try { return localStorage.getItem('fv-sidebar-open') !== '0'; } catch { return true; } });
  const toggleSidebar = () => setSidebarOpen((o) => {
    const next = !o;
    try { localStorage.setItem('fv-sidebar-open', next ? '1' : '0'); } catch {}
    return next;
  });
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const icons = useIcons();

  // Atajos de teclado de escritorio: Ctrl+K buscar, Ctrl+B sidebar, Ctrl+1/2 módulos, Escape volver
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchWrapRef.current?.querySelector('input')?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '1') {
        e.preventDefault();
        setMode('fonts'); setSettingsOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '2') {
        e.preventDefault();
        setMode('icons'); setSettingsOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '3') {
        e.preventDefault();
        setMode('versus'); setSettingsOpen(false);
      } else if (e.key === 'Escape' && !e.defaultPrevented) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (settingsOpen) setSettingsOpen(false);
        else if (opened) setOpened(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, opened]);

  // Velocidad de scroll: multiplicamos el desplazamiento de la rueda en las listas
  const scrollFactor = SCROLL_FACTOR[settings?.scrollSpeed ?? 'normal'];
  useEffect(() => {
    if (scrollFactor === 1) return;
    const onWheel = (e: WheelEvent) => {
      const list = (e.target as HTMLElement).closest?.('.list, .sidebar nav') as HTMLElement | null;
      if (!list || e.ctrlKey) return;
      e.preventDefault();
      list.scrollBy({ top: e.deltaY * scrollFactor, left: e.deltaX * scrollFactor });
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [scrollFactor]);

  useEffect(() => {
    window.api.getSettings().then((s: Settings) => {
      setSettings(s);
      if (s.samples[0]) setText(s.samples[0]);
      setSize(s.size);
    });
    window.api.getLibrary().then((lib: any) => {
      setFonts(lib.fonts); setFolders(lib.folders); setFavorites(lib.favorites); setActive(new Set(lib.active));
      setProviderFiles(lib.providerFiles ?? {});
      setLoading(false);
    });
    // Fuentes nuevas, borradas o renombradas en una carpeta: se reemplazan solo las de esa carpeta
    window.api.onLibraryChanged(({ folder, fonts: fresh }: { folder: string; fonts: FontFile[] }) => {
      setFonts((fs) => [...fs.filter((f) => f.folder !== folder), ...fresh]);
    });
    const offSync = window.api.sync.onApplied((d: any) => {
      if (Array.isArray(d.favorites)) setFavorites(d.favorites);
      if (Array.isArray(d.active)) setActive(new Set(d.active));
      if (d.providerFiles) setProviderFiles(d.providerFiles);
      if (d.settings) {
        setSettings((cur) => (cur ? { ...cur, ...d.settings } : d.settings));
        if (d.settings.samples?.[0]) setText(d.settings.samples[0]);
        if (d.settings.size) setSize(d.settings.size);
      }
    });
    for (const p of PROVIDERS) window.api.providers.catalog(p.id).catch(() => []).then((list: CatalogEntry[]) => setCatalogs((c) => ({ ...c, [p.id]: list })));
    return () => { offSync(); };
  }, []);

  const group = settings?.groupFamilies ?? true;
  const families = useMemo(() => {
    const map = new Map<string, Family>();
    for (const f of fonts) {
      // Sin agrupar, cada estilo aparece como una entrada propia
      const key = group ? f.family : `${f.family} ${f.style}`;
      let fam = map.get(key);
      if (!fam) map.set(key, fam = { name: key, files: [], formats: '', folders: new Set(), designer: '' });
      fam.files.push(f); fam.folders.add(f.folder);
      if (!fam.designer && f.designer) fam.designer = f.designer;
    }
    for (const fam of map.values()) fam.formats = [...new Set(fam.files.map((f) => f.format))].sort().join('/');
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [fonts, group]);

  const trees = useMemo(() => folders.map((root) => buildTree(root, fonts)), [folders, fonts]);

  // Familias de los proveedores: cada estilo apunta a una vista previa remota ("gf:Familia:400")
  const providerFamilies = useMemo<Family[]>(() => PROVIDERS.flatMap((p) => (catalogs[p.id] ?? []).map((g) => ({
    name: g.family, provider: p.id, category: g.category, popularity: g.popularity,
    designer: g.designers.join(', '), formats: p.name, folders: new Set([p.id]),
    files: g.styles.map((st) => ({ file: `${p.prefix}:${g.family}:${st}`, folder: p.id, format: p.name, family: g.family, style: g.names?.[st] ?? providerStyleName(st) })),
  }))), [catalogs]);

  const isActiveOne = (fam: Family) => fam.provider
    ? (providerFiles[fam.provider]?.[fam.name] ?? []).some((f) => active.has(f))
    : fam.files.some((f) => active.has(f.file));
  // Una familia repetida cuenta como activa si lo está en cualquiera de sus orígenes
  const isActive = (fam: Family) => isActiveOne(fam) || (fam.alts ?? []).some(isActiveOne);

  // Vista combinada: una sola fila por nombre. Manda la local (si existe) y el resto queda en "alts" para las etiquetas
  const merged = useMemo(() => {
    const byName = new Map<string, Family>();
    for (const fam of [...families, ...providerFamilies]) {
      const first = byName.get(fam.name);
      if (!first) byName.set(fam.name, { ...fam, alts: [] });
      else first.alts!.push(fam);
    }
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [families, providerFamilies]);
  const activeCount = useMemo(() => merged.filter(isActive).length, [merged, active, providerFiles]);
  // Clave única de una familia: el mismo nombre puede existir en local y en varios proveedores
  const famKey = (fam: Family) => (fam.provider ?? 'local') + ':' + fam.name;
  const deferredQuery = useDeferredValue(query);

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (filter.kind === 'provider') {
      const id = filter.id;
      const list = providerFamilies.filter((g) => g.provider === id && (gCategory === 'all' || g.category === gCategory) && (!q || g.name.toLowerCase().includes(q)));
      return gSort === 'az' ? list : [...list].sort((a, b) => (a.popularity ?? 0) - (b.popularity ?? 0));
    }
    // Todas las vistas generales incluyen también las de proveedores; las carpetas, solo las locales
    const pool = filter.kind === 'folder' ? families : merged;
    return pool.filter((fam) => {
      if (q && !fam.name.toLowerCase().includes(q)) return false;
      switch (filter.kind) {
        case 'favorites': return favorites.includes(fam.name);
        case 'active': return isActive(fam);
        case 'inactive': return !isActive(fam);
        case 'folder': return fam.files.some((f) => inside(f.file, filter.folder));
        default: return true;
      }
    });
  }, [families, merged, providerFamilies, deferredQuery, filter, favorites, active, providerFiles, gCategory, gSort]);

  useEffect(() => { setLimit(PAGE); setOpened(null); }, [deferredQuery, filter]);

  async function addFolder() {
    const r = await window.api.addFolder();
    if (!r) return;
    setFolders((fs) => (fs.includes(r.folder) ? fs : [...fs, r.folder]));
    setFonts((fs) => [...fs.filter((f) => f.folder !== r.folder), ...r.fonts]);
    setFilter({ kind: 'folder', folder: r.folder });
  }

  async function removeFolder(folder: string) {
    await window.api.removeFolder(folder);
    setFolders((fs) => fs.filter((f) => f !== folder));
    setFonts((fs) => fs.filter((f) => f.folder !== folder));
    setActive((a) => new Set([...a].filter((f) => !f.startsWith(folder))));
    if (filter.kind === 'folder' && (filter.folder === folder || inside(filter.folder, folder))) setFilter({ kind: 'all' });
  }

  async function toggle(fam: Family) {
    if (fam.provider) {
      // La primera activación descarga los archivos; mientras tanto el punto muestra que está trabajando
      const key = famKey(fam);
      setDownloading((d) => new Set(d).add(key));
      setFailedDownloads((f) => { const n = new Set(f); n.delete(key); return n; });
      try {
        const r = await window.api.providers.setActive(fam.provider, fam.name, !isActive(fam));
        setActive(new Set(r.active)); setProviderFiles(r.providerFiles);
      } catch {
        setFailedDownloads((f) => new Set(f).add(key));
      } finally {
        setDownloading((d) => { const n = new Set(d); n.delete(key); return n; });
      }
      return;
    }
    setActive(new Set(await window.api.setActive(fam.files.map((f) => f.file), !isActive(fam))));
  }

  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  const onToggleRow = useCallback((fam: Family) => { toggleRef.current(fam); }, []);
  const onOpenRow = useCallback((fam: Family) => { setOpened(famKey(fam)); }, []);

  async function toggleFavorite(name: string) {
    playFavoriteSound(!favorites.includes(name));
    setFavorites(await window.api.setFavorite(name, !favorites.includes(name)));
  }

  async function toggleFiles(files: string[], on: boolean) {
    setActive(new Set(await window.api.setActive(files, on)));
  }

  const openedFamily = opened ? (merged.find((f) => famKey(f) === opened) ?? providerFamilies.find((f) => famKey(f) === opened)) : undefined;

  const sel = (k: Filter['kind']) => filter.kind === k;

  const searchValue = mode === 'icons' ? icons.query : query;
  const onSearchChange = (v: string) => {
    if (settingsOpen) setSettingsOpen(false);
    if (mode === 'icons') { icons.setQuery(v); icons.setView({ kind: 'explore' }); }
    else setQuery(v);
  };

  const viewLabel = filter.kind === 'all' ? 'Todas'
    : filter.kind === 'favorites' ? 'Favoritas'
    : filter.kind === 'active' ? 'Activas'
    : filter.kind === 'inactive' ? 'Inactivas'
    : filter.kind === 'provider' ? providerName(filter.id)
    : folderName(filter.folder);

  return (
    <div className={'shell' + (sidebarOpen ? '' : ' collapsed')}>
      <GlobalTooltip />
      <Toast />
      <ResizeHandles />
      <header className="topbar">
        <div className="topbar-left">
          <img className="brand" src="build/icon.png" alt="FontVault" draggable={false} />
          <button type="button" className={'topbar-btn' + (sidebarOpen ? ' on' : '')} onClick={toggleSidebar}
            aria-label={sidebarOpen ? 'Ocultar barra lateral' : 'Mostrar barra lateral'}
            data-tip={(sidebarOpen ? 'Ocultar barra lateral' : 'Mostrar barra lateral') + ' (Ctrl+B)'}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2.5" />
              <path d="M6 2.5v11" />
            </svg>
          </button>
        </div>

        <div className="topbar-search" ref={searchWrapRef} onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          if (searchValue) onSearchChange('');
          else (e.target as HTMLElement).blur();
        }}>
          <SearchField label={mode === 'icons' ? 'Buscar iconos' : 'Buscar fuentes'}
            placeholder={mode === 'icons' ? 'Buscar iconos… (Ctrl+K)' : 'Buscar fuentes… (Ctrl+K)'}
            value={searchValue} onValueChange={onSearchChange} />
        </div>

        <div className="topbar-right">
          <button type="button" className="topbar-btn" onClick={() => settings && updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
            aria-label="Cambiar tema" data-tip={settings?.theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}>
            <WeatherMoon16Filled />
          </button>
          <WindowControls />
        </div>
      </header>

      <aside className="rail" aria-label="Módulos">
        <button type="button" className={'rail-btn' + (mode === 'fonts' && !settingsOpen ? ' active' : '')}
          onClick={() => { setMode('fonts'); setSettingsOpen(false); }}
          aria-label="Fuentes" data-tip="Fuentes"><TextFont16Filled /></button>
        <button type="button" className={'rail-btn' + (mode === 'icons' && !settingsOpen ? ' active' : '')}
          onClick={() => { setMode('icons'); setSettingsOpen(false); }}
          aria-label="Iconos" data-tip="Iconos (Ctrl+2)"><Shapes16Filled /></button>
        <button type="button" className={'rail-btn' + (mode === 'versus' && !settingsOpen ? ' active' : '')}
          onClick={() => { setMode('versus'); setSettingsOpen(false); }}
          aria-label="Comparar fuentes" data-tip="Comparar fuentes (Ctrl+3)"><ArrowSwap16Filled /></button>
        <div className="rail-spacer" />
        <button type="button" className={'rail-btn' + (settingsOpen ? ' active' : '')}
          onClick={() => setSettingsOpen((o) => !o)} aria-label="Ajustes" data-tip="Ajustes"><Settings16Filled /></button>
      </aside>

      <aside className="sidebar" aria-hidden={!sidebarOpen}>
        {mode === 'icons' ? <IconsSidebar state={icons} /> : (
        <nav>
          <h2>Biblioteca</h2>
          <NavItem label="Todas" icon={<TextFont16Filled />} count={merged.length} selected={sel('all')} onClick={() => { setSettingsOpen(false); setFilter({ kind: 'all' }); }} />
          <NavItem label="Favoritas" icon={<Heart16Filled />} count={favorites.length} selected={sel('favorites')} onClick={() => { setSettingsOpen(false); setFilter({ kind: 'favorites' }); }} />
          <NavItem label="Activas" icon={<CheckmarkCircle16Filled />} tone="green" count={activeCount} selected={sel('active')} onClick={() => { setSettingsOpen(false); setFilter({ kind: 'active' }); }} />
          <NavItem label="Inactivas" icon={<Circle16Filled />} count={merged.length - activeCount} selected={sel('inactive')} onClick={() => { setSettingsOpen(false); setFilter({ kind: 'inactive' }); }} />

          <h2>Proveedores</h2>
          {PROVIDERS.map((p) => (
            <NavItem key={p.id} label={p.name} icon={<Globe16Filled />} count={catalogs[p.id]?.length}
              selected={filter.kind === 'provider' && filter.id === p.id} onClick={() => { setSettingsOpen(false); setFilter({ kind: 'provider', id: p.id }); if (!p.popularity) setGSort('az'); }} />
          ))}

          <h2>Carpetas</h2>
          {folders.length === 0 && <p className="nav-empty">Añade carpetas desde Ajustes</p>}
          {trees.map((tree) => (
            <FolderTree key={tree.path} node={tree} depth={0}
              selected={filter.kind === 'folder' ? filter.folder : null}
              onSelect={(folder) => { setSettingsOpen(false); setFilter({ kind: 'folder', folder }); }} />
          ))}
        </nav>
        )}
      </aside>

      <main className="content">
        {mode === 'versus' && !settingsOpen ? (
          <VersusView families={merged} isActive={isActive} onToggle={toggle} text={text} onText={setText} useFace={useFace} />
        ) : mode === 'icons' && !settingsOpen ? <IconsMain state={icons} /> : (<>
        {settingsOpen && settings && (
          <SettingsPage settings={settings} onChange={updateSettings} folders={folders}
            onAddFolder={addFolder} onRemoveFolder={removeFolder} onClose={() => setSettingsOpen(false)} />
        )}
        <div className="toolbar" hidden={settingsOpen}>
          {!sidebarOpen && !openedFamily && <span className="toolbar-context">{viewLabel}</span>}
          {query.trim() && !openedFamily && <span className="toolbar-count">{visible.length} {visible.length === 1 ? 'resultado' : 'resultados'}</span>}
          <span className="toolbar-label" aria-hidden="true">Tamaño</span>
          <div className="toolbar-slider">
            <Slider label="Tamaño" value={size} onValueChange={(v) => { if (v !== size) playTick(); setSize(v); }} min={12} max={160} format={(v) => `${v}px`} showValue={false} />
          </div>
          <span className="toolbar-value">{size}px</span>
          {!openedFamily && (
            <span className="seg"><SegmentedControl label="Vista de fuentes" value={fontLayout} onValueChange={(v) => changeFontLayout(v as 'list' | 'grid')}
              options={[{ value: 'grid', label: 'Cuadrícula' }, { value: 'list', label: 'Lista' }]} /></span>
          )}
          <Button variant={uppercase ? 'primary' : 'secondary'} size="sm" className="icon-only" onClick={() => setUppercase((u) => !u)}
            aria-pressed={uppercase} aria-label="Todo mayúsculas" data-tip="Todo mayúsculas">AA</Button>
          <Button variant="secondary" size="sm" className="icon-only" onClick={() => { setSize(settings?.size ?? 56); setText(settings?.samples[0] || DEFAULT_TEXT); setUppercase(false); }} aria-label="Restablecer" data-tip="Restablecer"><IconReset /></Button>
        </div>

        {openedFamily && !settingsOpen && (
          <FamilyDetail family={openedFamily} active={active} text={text} size={size} uppercase={uppercase}
            onBack={() => setOpened(null)} onToggleFiles={toggleFiles}
            isFavorite={favorites.includes(openedFamily.name)} onFavorite={() => toggleFavorite(openedFamily.name)}
            familyActive={isActive(openedFamily)} busy={downloading.has(famKey(openedFamily))} onToggleFamily={() => toggle(openedFamily)} />
        )}

        {/* La lista se oculta en lugar de desmontarse para conservar el scroll */}
        <div className={'list' + (uppercase ? ' upper' : '') + (fontLayout === 'grid' ? ' font-grid-mode' : '')} hidden={!!openedFamily || settingsOpen} style={{ '--sample-size': `${size}px` } as React.CSSProperties}>
          {filter.kind === 'provider' && (
            <div className="collections-head provider-head">
              <div className="setting-select wide">
                <Select label="Categoría" value={gCategory} onValueChange={setGCategory}
                  options={[{ value: 'all', label: 'Todas las categorías' }, ...Object.entries(CATEGORIES).map(([value, label]) => ({ value, label }))]} />
              </div>
              <div className="setting-select">
                <Select label="Orden" value={gSort} onValueChange={(v) => setGSort(v as 'popular' | 'az')}
                  options={[...(PROVIDERS.find((p) => p.id === filter.id)?.popularity ? [{ value: 'popular', label: 'Más populares' }] : []), { value: 'az', label: 'A–Z' }]} />
              </div>
              <span className="muted-count">{visible.length.toLocaleString('es')} familias</span>
            </div>
          )}
          {filter.kind === 'provider' ? (
            !catalogs[filter.id] ? <p className="empty">Cargando {providerName(filter.id)}…</p>
            : catalogs[filter.id]!.length === 0 ? <p className="empty">No se pudo cargar {providerName(filter.id)}. Revisa tu conexión a internet.</p>
            : <div className={fontLayout === 'grid' ? 'font-grid' : undefined}>{visible.slice(0, limit).map((fam) => (
              <FamilyRow key={famKey(fam)} family={fam} isActive={isActive(fam)} busy={downloading.has(famKey(fam))} error={failedDownloads.has(famKey(fam))} grid={fontLayout === 'grid'} text={text}
                onToggle={onToggleRow} onOpen={onOpenRow} />
            ))}</div>
          ) : loading ? <p className="empty">Cargando biblioteca…</p>
            : folders.length === 0 && filter.kind === 'folder' ? (
              <div className="empty">
                <p>Añade una carpeta con fuentes para empezar.</p>
                <Button size="sm" onClick={addFolder}>Añadir carpeta</Button>
              </div>
            ) : visible.length === 0 ? <p className="empty">Ninguna fuente coincide.</p>
            : <div className={fontLayout === 'grid' ? 'font-grid' : undefined}>{visible.slice(0, limit).map((fam) => (
              <FamilyRow key={famKey(fam)} family={fam} isActive={isActive(fam)} busy={downloading.has(famKey(fam))} error={failedDownloads.has(famKey(fam))} showSource={filter.kind !== 'folder'} grid={fontLayout === 'grid'} text={text} onToggle={onToggleRow} onOpen={onOpenRow} />
            ))}</div>}
          {visible.length > limit && (
            <LoadMore onVisible={() => setLimit((l) => l + PAGE)} />
          )}
        </div>

        <div className={'sample-bar-wrap' + (fontLayout === 'grid' && !openedFamily ? ' collapsed' : '')} hidden={settingsOpen} aria-hidden={fontLayout === 'grid' && !openedFamily}>
          <div className="sample-bar">
            <Input label="Texto de ejemplo" value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe un texto de ejemplo" />
            <SamplePicker samples={settings?.samples ?? [DEFAULT_TEXT]} current={text} onPick={setText} />
          </div>
        </div>
        </>)}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
