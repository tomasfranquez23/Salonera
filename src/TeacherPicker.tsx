import { useId, useRef, useState } from 'react';
import { Search, X, Plus, LoaderCircle } from 'lucide-react';
import { api } from './api.ts';
import type { Teacher } from './types.ts';
const normalize = (value: string) => value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
export default function TeacherPicker({ teachers, value, onChange, hint, onRefresh, onBusy, onValidationChange }: {
    teachers: Teacher[];
    value: string[];
    onChange: (ids: string[]) => void;
    hint?: string;
    onRefresh: () => Promise<void>;
    onBusy?: (busy: boolean) => void;
    onValidationChange?: () => void;
}) {
    const id = useId();
    const [query, setQuery] = useState('');
    const [extra, setExtra] = useState<Teacher[]>([]);
    const [focused, setFocused] = useState(false);
    const [active, setActive] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const selected = useRef(value);
    selected.current = value;
    const catalog = [...teachers, ...extra.filter(t => !teachers.some(o => o.id === t.id))];
    const results = catalog.filter(t => !value.includes(t.id) && normalize(t.name).includes(normalize(query))).slice(0, 8);
    const exact = catalog.find(t => normalize(t.name) === normalize(query));
    const canCreate = Boolean(query.trim()) && !exact;
    const count = results.length + (canCreate ? 1 : 0);
    function clear() { setQuery(''); input.current?.setCustomValidity(''); setError(''); setActive(0); }
    function pick(teacher: Teacher) { onChange([...new Set([...selected.current, teacher.id])]); clear(); input.current?.focus(); }
    async function create() {
        if (busy || !query.trim())
            return;
        if (exact) {
            pick(exact);
            return;
        }
        setBusy(true);
        onBusy?.(true);
        setError('');
        input.current?.setCustomValidity('Esperá a que se agregue el docente.');
        try {
            const teacher = await api<Teacher>('/teachers', 'POST', { name: query.trim(), notes: '' });
            setExtra(list => [...list, teacher]);
            pick(teacher);
            try {
                await onRefresh();
            }
            catch { }
        }
        catch (e) {
            setError((e as Error).message);
            input.current?.setCustomValidity('No se pudo agregar el docente. Reintentá o borrá el nombre.');
        }
        finally {
            setBusy(false);
            onBusy?.(false);
        }
    }
    return <div className="teacher-picker">
    <div className="teacher-chips">{value.map(tid => { const teacher = catalog.find(t => t.id === tid); return <span className="teacher-chip" key={tid}>{teacher?.name ?? 'Docente seleccionado'}<button type="button" aria-label={`Quitar docente ${teacher?.name ?? ''}`} onClick={() => onChange(value.filter(id => id !== tid))}><X size={12}/></button></span>; })}</div>
    <div className="teacher-search"><Search size={15}/><input ref={input} role="combobox" aria-label="Escribir nombre del docente (opcional)" aria-expanded={focused && count > 0} aria-controls={id} aria-autocomplete="list" aria-activedescendant={focused && count > 0 ? `${id}-${active}` : undefined} placeholder="Escribí un nombre…" maxLength={200} value={query} disabled={busy} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={e => { setQuery(e.target.value); setActive(0); setError(''); e.target.setCustomValidity(e.target.value.trim() ? 'Presioná Enter para agregar el docente, o borrá el nombre para dejarlo sin asignar.' : ''); onValidationChange?.(); }} onKeyDown={e => {
            if (e.key === 'Escape' && focused) {
                e.stopPropagation();
                setFocused(false);
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setFocused(true);
                setActive(i => count ? (i + 1) % count : 0);
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive(i => count ? (i - 1 + count) % count : 0);
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (!query.trim())
                    return;
                if (results[active])
                    pick(results[active]);
                else
                    void create();
            }
        }}/>{busy && <LoaderCircle className="spin" size={15}/>}</div>
    {focused && count > 0 && <div className="teacher-results" id={id} role="listbox" aria-label="Sugerencias de docentes">
      {results.map((teacher, index) => <button key={teacher.id} id={`${id}-${index}`} type="button" role="option" aria-selected={active === index} onMouseDown={e => e.preventDefault()} onClick={() => pick(teacher)}>{teacher.name}</button>)}
      {canCreate && <button id={`${id}-${results.length}`} type="button" role="option" aria-selected={active === results.length} onMouseDown={e => e.preventDefault()} onClick={create}><Plus size={14}/> Agregar “{query.trim()}”</button>}
    </div>}
    <small>Opcional. Escribí y presioná Enter para agregar uno o varios docentes.</small>
    {hint && <small>{hint}</small>}{error && <p role="alert" className="picker-error">{error}</p>}
  </div>;
}
