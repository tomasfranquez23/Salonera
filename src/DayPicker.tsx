import { useId } from 'react';
import { DAYS } from './types.ts';
export default function DayPicker({ day, onChange }: {
    day: number | null;
    onChange: (day: number) => void;
}) {
    const name = useId();
    return <fieldset className="day-picker"><legend>Día de la semana</legend><div>{DAYS.map((label, index) => <label key={label} className={day === index ? 'selected' : ''}><input type="radio" name={name} checked={day === index} onChange={() => onChange(index)}/><span>{label}</span></label>)}</div></fieldset>;
}
