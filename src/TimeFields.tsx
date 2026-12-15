import { time } from './types.ts';
import { TIME_OPTIONS, shiftStart } from './scheduling.ts';
export default function TimeFields({ start, end, onChange }: {
    start: number;
    end: number;
    onChange: (next: {
        start: number;
        end: number;
    }) => void;
}) {
    return <div className="field-row">{(['start', 'end'] as const).map(key => {
            const value = key === 'start' ? start : end;
            const duration = end - start;
            const options = TIME_OPTIONS.filter(n => key === 'start' ? n < 1380 && n + duration <= 1380 : n > start);
            return <label className="field" key={key}><span>{key === 'start' ? 'Hora de inicio' : 'Hora de finalización'}</span><select required value={value} onChange={e => { const next = Number(e.target.value); onChange(key === 'start' ? shiftStart(start, end, next) : { start, end: next }); }}>
      {(!options.includes(value)) && <option value={value} disabled>{time(value)} · ajustar</option>}
      {options.map(n => <option key={n} value={n}>{time(n)}</option>)}
    </select></label>;
        })}</div>;
}
