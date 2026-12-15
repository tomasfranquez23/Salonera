import { useState } from 'react';
const groups = ['Única', 'Matutino', 'Vespertino', 'Nocturno'];
export default function GroupNameField({ value, onChange }: {
    value: string;
    onChange: (value: string) => void;
}) {
    const [custom, setCustom] = useState(!groups.includes(value));
    return <div className="group-name-field"><label className="field"><span>Cómo se organiza el cursado</span><select value={custom ? 'custom' : value} onChange={e => { const next = e.target.value; setCustom(next === 'custom'); onChange(next === 'custom' ? '' : next); }}><option value="Única">Un solo grupo</option><option value="Matutino">Turno matutino</option><option value="Vespertino">Turno vespertino</option><option value="Nocturno">Turno nocturno</option><option value="custom">Otro grupo o turno…</option></select></label>{custom && <label className="field"><span>Nombre del grupo</span><input required maxLength={200} placeholder="Por ejemplo: Grupo A" value={value} onChange={e => onChange(e.target.value)}/></label>}<p className="form-hint">Un solo grupo: todas las clases pertenecen al mismo cursado. Si hay opciones con horarios diferentes, elegí un turno o identificá cada grupo.</p></div>;
}
