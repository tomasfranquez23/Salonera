import type { SubjectStatus } from './types.ts';
import type { Conflict } from './conflicts.ts';
export interface ImportSource {
    file: string;
    sheet: string;
    row: number;
}
export interface ImportLesson {
    id: string;
    code: string;
    name: string;
    cycle: string;
    career_cycles: Record<string, string>;
    career_kinds: Record<string, 'Obligatoria' | 'Optativa' | ''>;
    group: string;
    day: number | null;
    start: number | null;
    end: number | null;
    room_ids: string[];
    modality: 'Presencial' | 'Virtual' | 'Externo';
    actual_start?: number | null;
    actual_end?: number | null;
    career_semesters?: Record<string, number | null>;
    source_code?: string;
    source_not_taught?: string;
    virtual_url?: string;
    external_location?: string;
    special_room_use?: number | boolean;
    orientation_seminars?: Record<string, boolean>;
    excluded_reason?: string;
    raw_day: string;
    raw_time: string;
    raw_room: string;
    notes: string;
    sources: ImportSource[];
    warnings: string[];
    selected: boolean;
    reviewed?: boolean;
    meeting_id?: string;
}
export interface ImportPlan {
    year: number;
    kind: 'Par' | 'Impar';
    authority: 'pending' | 'careers' | 'master';
    lessons: ImportLesson[];
    files: {
        name: string;
        hash: string;
        sheets: string[];
    }[];
    ignored: string[];
    comparison: string[];
}
export interface ImportDraft {
    id: string;
    revision: number;
    semester_id: string | null;
    plan: ImportPlan;
    subject_statuses?: SubjectStatus[];
}
export interface PreviewClass {
    row_id?: string;
    meeting_id?: string;
    semester_id: string;
    code: string;
    name: string;
    group: string;
    day: number;
    start: number;
    end: number;
    location: string;
}
export interface ImportPreview {
    revision: number;
    eligible: number;
    skipped_not_taught: number;
    problems: {
        row_id: string;
        message: string;
    }[];
    conflicts: (Conflict & {
        classes: PreviewClass[];
    })[];
}
