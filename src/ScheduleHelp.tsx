import { useEffect, useRef } from 'react';
import { CircleHelp } from 'lucide-react';
export default function ScheduleHelp() {
    const root = useRef<HTMLDetailsElement>(null);
    useEffect(() => { const outside = (event: PointerEvent) => { if (root.current && !root.current.contains(event.target as Node))
        root.current.open = false; }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside); }, []);
    return <details className="schedule-help" ref={root} onKeyDown={event => { if (event.key === 'Escape' && root.current?.open) {
        event.preventDefault();
        event.stopPropagation();
        root.current.open = false;
        root.current.querySelector('summary')?.focus();
    } }} onBlur={event => { if (root.current && !root.current.contains(event.relatedTarget as Node))
        root.current.open = false; }}>
  <summary aria-label="Cómo usar la salonera"><CircleHelp size={15}/><span>Cómo usar</span></summary>
  <div className="schedule-help-content"><strong>Cómo manejar la grilla</strong><dl>
   <dt>Recorrer horarios</dt><dd>Rueda del mouse</dd>
   <dt>Recorrer salones</dt><dd><kbd>Shift</kbd> + rueda o gesto horizontal del panel táctil</dd>
   <dt>Acercar / alejar</dt><dd><kbd>Alt</kbd> + rueda, donde esté el puntero</dd>
   <dt>Desplazarse libremente</dt><dd>Activá la mano con el botón o <kbd>H</kbd> y arrastrá. <kbd>Esc</kbd> para salir. También podés arrastrar con la rueda pulsada.</dd>
   <dt>Reservar una clase</dt><dd>Clic o arrastre en un espacio libre</dd>
   <dt>Mover / cambiar duración</dt><dd>Arrastrá la clase / sus bordes</dd>
   <dt>Cancelar / deshacer</dt><dd><kbd>Esc</kbd> / <kbd>Ctrl</kbd> + <kbd>Z</kbd></dd>
  </dl><p>Al alejar, se muestran nombres donde caben y se conservan los códigos. Señalá una clase para ver sus datos completos.</p></div>
 </details>;
}
