import { useId, useLayoutEffect, useRef, useState } from 'react';
import { kinds, type Drawing, type Kind } from '../document/drawing';
import { languageOf } from '../document/direction';
import { Floating } from './controls';
import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';
import { openLine, paint, paths } from './shapePaths';

const labels = {
  en: ['Illustrations','Pictures','Shapes','Text Box','Shape Format','Edit shape','Recently Used Shapes','Lines','Rectangles','Basic Shapes','Block Arrows','Flowchart','Stars and Banners','Callouts','Lock Drawing Mode','Click or drag on the page','Fill','Outline','Thickness','Opacity','Rotation','Text colour','Draw at cursor','Change shape'],
  fr: ['Illustrations','Images','Formes','Zone de texte','Format de la forme','Modifier la forme','Formes récemment utilisées','Lignes','Rectangles','Formes de base','Flèches pleines','Organigramme','Étoiles et bannières','Bulles et légendes','Mode Verrouillage du dessin','Cliquez ou faites glisser sur la page','Remplissage','Contour','Épaisseur','Opacité','Rotation','Couleur du texte','Insérer au curseur','Changer de forme'],
  ar: ['رسومات توضيحية','صور','أشكال','مربع نص','تنسيق الشكل','تحرير الشكل','الأشكال المستخدمة مؤخراً','خطوط','مستطيلات','أشكال أساسية','أسهم ممتلئة','مخطط انسيابي','نجوم وشعارات','وسائل شرح','تأمين وضع الرسم','انقر أو اسحب على الصفحة','تعبئة','مخطط تفصيلي','سُمك','عتامة','تدوير','لون النص','إدراج عند المؤشر','تغيير الشكل'],
  es: ['Ilustraciones','Imágenes','Formas','Cuadro de texto','Formato de forma','Editar forma','Formas usadas recientemente','Líneas','Rectángulos','Formas básicas','Flechas de bloque','Diagrama de flujo','Cintas y estrellas','Llamadas','Bloquear modo de dibujo','Haz clic o arrastra en la página','Relleno','Contorno','Grosor','Opacidad','Rotación','Color del texto','Insertar en el cursor','Cambiar forma'],
};
const names = {
  en: 'Line|Arrow|Double arrow|Elbow connector|Curve|Descending line|Rectangle|Rounded rectangle|Snip corner rectangle|Capsule|Text Box|Oval|Triangle|Right triangle|Diamond|Pentagon|Hexagon|Octagon|Plus|Heart|Moon|Right arrow|Left arrow|Up arrow|Down arrow|Left-right arrow|Chevron|Predefined process|Decision|Data|Document|Terminator|4-point star|5-point star|6-point star|8-point star|Explosion|Rectangular callout|Oval callout',
  fr: 'Trait|Flèche|Double flèche|Connecteur en angle|Courbe|Trait descendant|Rectangle|Rectangle à coins arrondis|Rectangle à coin rogné|Capsule|Zone de texte|Ellipse|Triangle|Triangle rectangle|Losange|Pentagone|Hexagone|Octogone|Plus|Cœur|Lune|Flèche droite|Flèche gauche|Flèche vers le haut|Flèche vers le bas|Double flèche horizontale|Chevron|Processus prédéfini|Décision|Données|Document|Terminaison|Étoile à 4 branches|Étoile à 5 branches|Étoile à 6 branches|Étoile à 8 branches|Explosion|Légende rectangulaire|Bulle ovale',
  ar: 'خط|سهم|سهم مزدوج|موصل بزاوية|منحنى|خط تنازلي|مستطيل|مستطيل مستدير|مستطيل مقصوص|كبسولة|مربع نص|شكل بيضاوي|مثلث|مثلث قائم|معين|خماسي|سداسي|ثماني|زائد|قلب|هلال|سهم لليمين|سهم لليسار|سهم لأعلى|سهم لأسفل|سهم أفقي مزدوج|شارة رتبة|عملية محددة|قرار|بيانات|مستند|نهاية|نجمة رباعية|نجمة خماسية|نجمة سداسية|نجمة ثمانية|انفجار|وسيلة شرح مستطيلة|فقاعة بيضاوية',
  es: 'Línea|Flecha|Flecha doble|Conector angular|Curva|Línea descendente|Rectángulo|Rectángulo redondeado|Esquina recortada|Cápsula|Cuadro de texto|Óvalo|Triángulo|Triángulo rectángulo|Rombo|Pentágono|Hexágono|Octágono|Más|Corazón|Luna|Flecha derecha|Flecha izquierda|Flecha arriba|Flecha abajo|Flecha horizontal doble|Cheurón|Proceso predefinido|Decisión|Datos|Documento|Terminador|Estrella de 4 puntas|Estrella de 5 puntas|Estrella de 6 puntas|Estrella de 8 puntas|Explosión|Llamada rectangular|Llamada ovalada',
};
export const shapeWords = (locale: string) => {
  const language = languageOf(locale) as keyof typeof labels;
  const [group, images, shapes, box, format, edit, recent, lines, rectangles, basic, arrows, chart, stars, bubbles, lock, help, fill, outline, weight, opacity, angle, ink, place, change] = labels[language] ?? labels.en;
  const all = (names[language] ?? names.en).split('|');
  return { group, images, shapes, box, format, edit, sections: [recent, lines, rectangles, basic, arrows, chart, stars, bubbles], lock, help, fill, outline, weight, opacity, angle, ink, place, change, name: (kind: Kind) => all[kinds.indexOf(kind)] };
};
type Words = ReturnType<typeof shapeWords>;
export type DrawAction = (kind: Kind, locked: boolean, immediate: boolean) => void;

export function ShapeIcon({ name }: { name: 'shapes' | 'box' | 'images' }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 32 32" fill="none" stroke="#335778" strokeWidth="1.25" className="ne-illustration">
    {name === 'images' ? <><path fill="#fff" d="M2 5H30V27H2Z"/><circle cx="23" cy="11" r="3" fill="#ed8b38" stroke="none"/><path fill="#79bdf5" d="M2 23L11 13L19 21L23 17L30 24V27H2Z"/></>
      : name === 'shapes' ? <><path fill="#90c5f3" d="M2 2H22V22H2Z"/><circle fill="white" cx="21" cy="21" r="10"/></>
        : <><path fill="white" d="M3 5H29V27H3Z"/><path stroke="#1769b4" strokeWidth="2" d="M10 23L16 9L22 23M12 18H20"/><path d="M1 3H5V7H1ZM27 25H31V29H27Z" fill="#a1d3ff"/></>}
  </svg>;
}
export function Gallery({ words: w, draw, recent, enabled }: { words: Words; draw: DrawAction; recent: Kind[]; enabled: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [locked, lock] = useState(false);
  const id = useId();
  const close = (back: boolean) => { setOpen(false); lock(false); if (back) button.current?.focus(); };
  const groups = [recent, kinds.slice(0, 6), kinds.slice(6, 10), kinds.slice(10, 21), kinds.slice(21, 27), kinds.slice(27, 32), kinds.slice(32, 37), kinds.slice(37)];
  return <span className="ne-shape-picker">
    <button type="button" ref={button} disabled={!enabled} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} title={w.shapes}
      onMouseDown={(e) => e.preventDefault()} onClick={() => open ? close(false) : setOpen(true)}>
      <ShapeIcon name="shapes"/><span>{w.shapes}</span><span aria-hidden="true" className="ne-draw-caret"/>
    </button>
    {open && button.current && <Floating anchor={button.current} id={id} className="ne-gallery" role="dialog" aria-label={w.shapes} focus="[data-kind]" onClose={close}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (!event.key.startsWith('Arrow')) return;
        const all = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-kind]'));
        const at = all.indexOf(event.target as HTMLButtonElement);
        if (at < 0) return;
        event.preventDefault();
        const side = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
        const row = event.key === 'ArrowUp' || event.key === 'ArrowDown';
        const by = event.key === 'ArrowRight' ? side : -side;
        const next = row ? all[at].parentElement?.[event.key === 'ArrowUp' ? 'previousElementSibling' : 'nextElementSibling']?.querySelectorAll<HTMLButtonElement>('button') : null;
        const col = Array.from(all[at].parentElement!.querySelectorAll('button')).indexOf(all[at]);
        (next ? next[Math.min(col, next.length - 1)] : all[(at + by + all.length) % all.length])?.focus();
      }}>
      {groups.map((group, i) => group.length > 0 && <section key={i} aria-label={w.sections[i]}>
        <strong>{w.sections[i]}</strong>
        {group.map((kind) => <button type="button" data-kind={kind} key={kind} title={w.name(kind)} aria-label={w.name(kind)}
          onMouseDown={(e) => e.preventDefault()} onClick={(e) => { close(false); draw(kind, locked, e.detail === 0 && !locked); }}>
          <svg viewBox="-3 -3 106 106" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round">
            <path d={paths[kind]}/>{kind === 'box' && <path d="M26 78L50 21L74 78M32 62H68" stroke="#1973c6" strokeWidth="8"/>}
          </svg>
        </button>)}
      </section>)}
      <button className="ne-lock" type="button" aria-pressed={locked} onClick={() => lock(!locked)}><span aria-hidden="true">{locked ? '☑' : '☐'}</span>{w.lock}</button>
    </Floating>}
  </span>;
}

export function ShapeDialog({ initial, words: w, m, cancel, save }: { initial: Drawing; words: Words; m: EditorMessages; cancel: () => void; save: (drawing: Drawing) => void }) {
  const [s, set] = useState(initial);
  const text = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => { text.current?.focus(); text.current?.select(); });
    return () => cancelAnimationFrame(frame);
  }, []);
  const update = (patch: Partial<Drawing>) => set((last) => ({ ...last, ...patch }));
  const preview = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { if (preview.current) paint(preview.current, s, 2); }, [s]);
  const colour = (key: 'stroke' | 'ink' | 'fill', name: string) => <label>{name}<input type="color" value={s[key]} onChange={(e) => update({ [key]: e.target.value })}/></label>;
  const number = (key: 'size' | 'weight' | 'angle' | 'opacity', name: string, min: number, max: number) =>
    <label>{name}<input type="number" min={min} max={max} required defaultValue={s[key]} onChange={(e) => { if (e.target.validity.valid) update({ [key]: e.target.valueAsNumber }); }}/></label>;
  return <Dialog title={w.format} onCancel={cancel}>
    <form className="ne-shape-form" onSubmit={(e) => { e.preventDefault(); save(s); }}>
      <div className="ne-shape-preview"><canvas ref={preview}/></div>
      <label>{w.change}<select value={s.kind} onChange={(e) => update({ kind: e.target.value as Kind })}>{kinds.map((k) => <option value={k} key={k}>{w.name(k)}</option>)}</select></label>
      <textarea ref={text} aria-label={m.text} dir="auto" placeholder={m.text} maxLength={800} rows={2} value={s.text} onChange={(e) => update({ text: e.target.value })}/>
      <div>
        {!openLine(s.kind) && colour('fill', w.fill)}
        {!openLine(s.kind) && number('opacity', w.opacity + ' (%)', 0, 100)}
        {colour('stroke', w.outline)}
        {number('weight', w.weight, 0, 12)}
        {colour('ink', w.ink)}
        {number('size', m.size, 6, 96)}
        {number('angle', w.angle + ' (°)', 0, 359)}
      </div>
      <footer><button type="button" onClick={cancel}>{m.cancel}</button><button type="submit">{m.apply}</button></footer>
    </form>
  </Dialog>;
}
