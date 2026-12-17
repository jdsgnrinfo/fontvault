import { useEffect, useMemo, useRef, useState } from 'react';
import { Slider } from '@/components/arc/slider/slider';
import SegmentedControl from '@/components/arc/segmented-control/segmented-control';
import { Button } from '@/components/arc/button/button';
import { Select } from '@/components/arc/select/select';
import { Input } from '@/components/arc/input/input';
import { ArrowSwap16Filled, ArrowSync16Filled } from '@fluentui/react-icons';
import { playTick, showToast } from './shared';

export type VersusFamily = {
  name: string;
  provider?: string;
  files: { file: string; style: string; format: string }[];
};

type PairTemplate = 'editorial' | 'web' | 'poster';
type CanvasTone = 'paper' | 'ink' | 'cream' | 'brand';

const DEFAULT_TEXT = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789!@#$%^&()';
const REGULAR = /^(regular|book|normal|roman)$/i;
const weightOrder = (s: string) => {
  const w = ['thin', 'hairline', 'extralight', 'ultralight', 'light', 'regular', 'book', 'medium', 'semibold', 'demibold', 'bold', 'extrabold', 'heavy', 'black'];
  const k = s.toLowerCase().replace(/[\s-]/g, '');
  const i = w.findIndex((x) => k.startsWith(x));
  return (i < 0 ? 5 : i) * 2 + (/italic|oblique/i.test(s) ? 1 : 0);
};

function VersusPicker<T extends VersusFamily>({ label, families, value, onPick }: {
  label: string; families: T[]; value: T | undefined; onPick: (fam: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (s ? families.filter((f) => f.name.toLowerCase().includes(s)) : families).slice(0, 50);
  }, [families, q]);
  return (
    <div className="vpick" ref={ref}>
      <button type="button" className="vpick-btn" onClick={() => { setOpen((o) => !o); setQ(''); }}>
        <span className="vpick-tag">{label}</span>
        <strong>{value?.name ?? 'Elegir fuente…'}</strong>
      </button>
      {open && (
        <div className="vpick-pop">
          <input autoFocus className="vpick-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar fuente…" />
          <div className="vpick-list">
            {matches.map((f) => (
              <button type="button" key={(f.provider ?? 'local') + ':' + f.name}
                className={'vpick-item' + (value && f.name === value.name ? ' on' : '')}
                onClick={() => { onPick(f); setOpen(false); }}>{f.name}</button>
            ))}
            {matches.length === 0 && <span className="vpick-empty">Sin coincidencias</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function VersusCard<T extends VersusFamily>({ tag, family, styleFile, onStyle, families, onPick, isActive, onToggle, text, size, uppercase, useFace }: {
  tag: string; family: T | undefined; styleFile: string; onStyle: (f: string) => void;
  families: T[]; onPick: (f: T) => void; isActive: boolean; onToggle: () => void;
  text: string; size: number; uppercase: boolean; useFace: (file: string) => string | null;
}) {
  const face = useFace(styleFile);
  const styles = useMemo(() => family ? [...family.files].sort((a, b) => weightOrder(a.style) - weightOrder(b.style)) : [], [family]);
  return (
    <div className="versus-card">
      <div className="versus-card-head">
        <VersusPicker label={tag} families={families} value={family} onPick={onPick} />
        {styles.length > 1 && (
          <div className="versus-style">
            <Select label="Estilo" value={styleFile} onValueChange={onStyle}
              options={styles.map((f) => ({ value: f.file, label: styles.filter((s) => s.style === f.style).length > 1 ? `${f.style} · ${f.format}` : f.style }))} />
          </div>
        )}
        {family && (
          <button type="button" className={'dot' + (isActive ? ' on' : '')} onClick={onToggle}
            aria-label={(isActive ? 'Desactivar ' : 'Activar ') + family.name} data-tip={isActive ? 'Desactivar' : 'Activar'} />
        )}
      </div>
      <div className="versus-sample" style={{ fontFamily: face ? `"${face}"` : 'inherit', fontSize: size, opacity: face ? 1 : 0.25, textTransform: uppercase ? 'uppercase' : 'none' }}>
        {text || DEFAULT_TEXT}
      </div>
    </div>
  );
}

function VersusOverlay({ famA, fileA, famB, fileB, text, size, uppercase, useFace }: {
  famA?: VersusFamily; fileA: string; famB?: VersusFamily; fileB: string; text: string; size: number; uppercase: boolean; useFace: (file: string) => string | null;
}) {
  const faceA = useFace(fileA);
  const faceB = useFace(fileB);
  const [guides, setGuides] = useState(true);
  const sample = text || 'Agilidades 0123';
  return (
    <div className="overlay-stage">
      <div className="overlay-legend">
        <span className="leg-a"><i />{famA?.name ?? 'A'}</span>
        <span className="leg-b"><i />{famB?.name ?? 'B'}</span>
        <span className="leg-hint">Superposición para comparar altura de x, ancho y kerning</span>
        <Button variant={guides ? 'primary' : 'secondary'} size="sm" onClick={() => setGuides((g) => !g)} aria-pressed={guides}>Guías</Button>
      </div>
      <div className={'overlay-canvas' + (guides ? ' with-guides' : '')} style={{ fontSize: Math.max(48, size * 1.4), textTransform: uppercase ? 'uppercase' : 'none' }}>
        {guides && <div className="ov-guides" aria-hidden="true"><span className="g-cap" /><span className="g-x" /><span className="g-base" /></div>}
        <span className="ov-a" style={{ fontFamily: faceA ? `"${faceA}"` : 'inherit', opacity: faceA ? 0.72 : 0.2 }}>{sample}</span>
        <span className="ov-b" style={{ fontFamily: faceB ? `"${faceB}"` : 'inherit', opacity: faceB ? 0.72 : 0.2 }}>{sample}</span>
      </div>
    </div>
  );
}

function VersusPairing({ famA, fileA, famB, fileB, uppercase, template, tone, useFace }: {
  famA?: VersusFamily; fileA: string; famB?: VersusFamily; fileB: string; uppercase: boolean; template: PairTemplate; tone: CanvasTone; useFace: (file: string) => string | null;
}) {
  const faceA = useFace(fileA);
  const faceB = useFace(fileB);
  const hStyle: React.CSSProperties = { fontFamily: faceA ? `"${faceA}"` : 'inherit', opacity: faceA ? 1 : 0.25, textTransform: uppercase ? 'uppercase' : 'none' };
  const bStyle: React.CSSProperties = { fontFamily: faceB ? `"${faceB}"` : 'inherit', opacity: faceB ? 1 : 0.25 };

  if (template === 'web') {
    return (
      <div className={`studio-canvas tone-${tone} tpl-web`}>
        <span className="st-badge" style={bStyle}>NUEVA COLECCIÓN · 2026</span>
        <h2 className="st-hero" contentEditable suppressContentEditableWarning style={hStyle}>
          Tipografía que convierte interfaces en marcas memorables.
        </h2>
        <p className="st-sub" contentEditable suppressContentEditableWarning style={bStyle}>
          Combina carácter editorial en titulares con una lectura impecable en producto digital. Haz clic en cualquier texto para editarlo en vivo.
        </p>
        <div className="st-actions" style={bStyle}>
          <span className="st-cta">Empezar proyecto</span>
          <span className="st-cta ghost">Ver especimen</span>
        </div>
        <div className="st-foot" style={bStyle}>{famA?.name ?? '—'} + {famB?.name ?? '—'}</div>
      </div>
    );
  }

  if (template === 'poster') {
    return (
      <div className={`studio-canvas tone-${tone} tpl-poster`}>
        <div className="st-poster-top" style={bStyle}>
          <span>SPECIMEN N.º 04</span>
          <span>{famA?.name ?? '—'} / {famB?.name ?? '—'}</span>
        </div>
        <h2 className="st-poster-title" contentEditable suppressContentEditableWarning style={hStyle}>
          FORMA,<br />RITMO Y<br />ESPACIO.
        </h2>
        <div className="st-poster-foot" style={bStyle}>
          <p contentEditable suppressContentEditableWarning>
            Exposición de diseño gráfico y sistemas tipográficos contemporáneos.
          </p>
          <span>18 — 24 OCT · ESTUDIO</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`studio-canvas tone-${tone} tpl-editorial`}>
      <span className="st-kicker" style={bStyle}>ENSAYO TIPOGRÁFICO · {famA?.name ?? '—'} & {famB?.name ?? '—'}</span>
      <h2 className="st-ed-title" contentEditable suppressContentEditableWarning style={hStyle}>
        El silencio entre las letras construye la jerarquía
      </h2>
      <p className="st-ed-lead" contentEditable suppressContentEditableWarning style={bStyle}>
        Un buen emparejamiento equilibra tensión y calma: un titular con personalidad clara sostenido por un cuerpo que desaparece al leer.
      </p>
      <div className="st-ed-cols" style={bStyle}>
        <p contentEditable suppressContentEditableWarning>
          Cuando el contraste entre display y texto funciona, el ojo recorre la página sin esfuerzo. Prueba a editar estos párrafos o cambiar el fondo para evaluar la textura tipográfica real.
        </p>
        <p contentEditable suppressContentEditableWarning>
          Observa la altura de la x, el peso de los ascendentes y cómo dialogan las proporciones en positivo, en negativo y sobre papel crema.
        </p>
      </div>
    </div>
  );
}

export function VersusView<T extends VersusFamily>({ families, isActive, onToggle, text, onText, useFace }: {
  families: T[]; isActive: (f: T) => boolean; onToggle: (f: T) => void; text: string; onText: (t: string) => void; useFace: (file: string) => string | null;
}) {
  const [view, setView] = useState<'side' | 'overlay' | 'pair'>('pair');
  const [template, setTemplate] = useState<PairTemplate>('editorial');
  const [tone, setTone] = useState<CanvasTone>('paper');
  const studioRef = useRef<HTMLDivElement>(null);
  const captureStudio = async () => {
    const r = studioRef.current?.getBoundingClientRect();
    if (!r) return;
    await (window as any).api.window.captureRect({ x: r.left, y: r.top, width: r.width, height: r.height });
    showToast('Especimen copiado como PNG');
  };
  const [size, setSize] = useState(48);
  const [uppercase, setUppercase] = useState(false);
  const [famA, setFamA] = useState<T | undefined>(() => families[0]);
  const [famB, setFamB] = useState<T | undefined>(() => families[1] ?? families[0]);
  const defaultFile = (f?: T) => (f ? (f.files.find((x) => REGULAR.test(x.style)) ?? f.files[0]).file : '');
  const [fileA, setFileA] = useState(() => defaultFile(families[0]));
  const [fileB, setFileB] = useState(() => defaultFile(families[1] ?? families[0]));

  useEffect(() => {
    if (!famA && families[0]) { setFamA(families[0]); setFileA(defaultFile(families[0])); }
    if (!famB && (families[1] ?? families[0])) { const b = families[1] ?? families[0]; setFamB(b); setFileB(defaultFile(b)); }
  }, [families]);

  const pickA = (f: T) => { setFamA(f); setFileA(defaultFile(f)); };
  const pickB = (f: T) => { setFamB(f); setFileB(defaultFile(f)); };
  const swap = () => { const a = famA, fa = fileA; setFamA(famB); setFileA(fileB); setFamB(a); setFileB(fa); };
  const shuffle = () => {
    if (families.length < 2) return;
    const a = families[Math.floor(Math.random() * families.length)];
    let b = families[Math.floor(Math.random() * families.length)];
    if (b.name === a.name) b = families[(families.indexOf(a) + 1) % families.length];
    pickA(a); pickB(b);
  };

  return (
    <div className="versus-wrap">
      <div className="toolbar">
        <span className="seg"><SegmentedControl label="Modo de comparación" value={view} onValueChange={(v) => setView(v as 'side' | 'overlay' | 'pair')}
          options={[{ value: 'pair', label: 'Estudio' }, { value: 'side', label: 'Lado a lado' }, { value: 'overlay', label: 'Calco' }]} /></span>
        <div className="versus-tools">
          <Button variant={uppercase ? 'primary' : 'secondary'} size="sm" className="icon-only" onClick={() => setUppercase((u) => !u)}
            aria-pressed={uppercase} aria-label="Todo mayúsculas" data-tip="Todo mayúsculas">AA</Button>
          <Button variant="secondary" size="sm" className="icon-only" onClick={swap} aria-label="Intercambiar A y B" data-tip="Intercambiar A y B">
            <ArrowSwap16Filled />
          </Button>
          <Button variant="secondary" size="sm" className="icon-only" onClick={shuffle} aria-label="Combinación aleatoria" data-tip="Combinación aleatoria">
            <ArrowSync16Filled />
          </Button>
        </div>
      </div>

      <div className="list">
        <div className="versus-subbar">
          {view === 'pair' ? (
            <>
              <span className="seg"><SegmentedControl label="Plantilla" value={template} onValueChange={(v) => setTemplate(v as PairTemplate)}
                options={[{ value: 'editorial', label: 'Editorial' }, { value: 'web', label: 'Web' }, { value: 'poster', label: 'Póster' }]} /></span>
              <div className="tone-swatches" role="group" aria-label="Fondo del lienzo">
                {(['paper', 'cream', 'ink', 'brand'] as CanvasTone[]).map((t) => (
                  <button type="button" key={t} className={`tone-dot tone-${t}` + (tone === t ? ' on' : '')}
                    onClick={() => setTone(t)} aria-label={`Fondo ${t}`} data-tip={t === 'paper' ? 'Papel' : t === 'cream' ? 'Crema' : t === 'ink' ? 'Tinta' : 'Acento'} />
                ))}
              </div>
              <Button variant="secondary" size="sm" onClick={captureStudio} data-tip="Copiar el lienzo como imagen PNG">Copiar PNG</Button>
            </>
          ) : (
            <>
              <span className="toolbar-label" aria-hidden="true">Tamaño</span>
              <div className="toolbar-slider">
                <Slider label="Tamaño" value={size} onValueChange={(v) => { if (v !== size) playTick(); setSize(v); }} min={16} max={120} format={(v) => `${v}px`} showValue={false} />
              </div>
              <span className="toolbar-value">{size}px</span>
            </>
          )}
        </div>

        {view === 'side' ? (
          <div className="versus-grid">
            <VersusCard tag="A" family={famA} styleFile={fileA} onStyle={setFileA} families={families} onPick={pickA}
              isActive={!!famA && isActive(famA)} onToggle={() => famA && onToggle(famA)} text={text} size={size} uppercase={uppercase} useFace={useFace} />
            <VersusCard tag="B" family={famB} styleFile={fileB} onStyle={setFileB} families={families} onPick={pickB}
              isActive={!!famB && isActive(famB)} onToggle={() => famB && onToggle(famB)} text={text} size={size} uppercase={uppercase} useFace={useFace} />
          </div>
        ) : view === 'overlay' ? (
          <div className="pairing-wrap">
            <div className="pairing-pickers">
              <VersusPicker label="A" families={families} value={famA} onPick={pickA} />
              <VersusPicker label="B" families={families} value={famB} onPick={pickB} />
            </div>
            <VersusOverlay famA={famA} fileA={fileA} famB={famB} fileB={fileB} text={text} size={size} uppercase={uppercase} useFace={useFace} />
          </div>
        ) : (
          <div className="pairing-wrap">
            <div className="pairing-pickers">
              <VersusPicker label="Display" families={families} value={famA} onPick={pickA} />
              <VersusPicker label="Texto" families={families} value={famB} onPick={pickB} />
            </div>
            <div ref={studioRef} key={template} className="studio-anim">
              <VersusPairing famA={famA} fileA={fileA} famB={famB} fileB={fileB} uppercase={uppercase} template={template} tone={tone} useFace={useFace} />
            </div>
          </div>
        )}
      </div>

      {view !== 'pair' && (
        <div className="sample-bar">
          <Input label="Texto de comparación" value={text} onChange={(e) => onText(e.target.value)} placeholder="Escribe el texto para comparar…" />
        </div>
      )}
    </div>
  );
}
