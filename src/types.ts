export interface Career {
    id: string;
    name: string;
}
export interface Teacher {
    id: string;
    name: string;
    notes: string;
    revision: number;
}
export interface RoomRestriction {
    day: number;
    start: number;
    end: number;
    notes: string;
}
export interface Room {
    id: string;
    name: string;
    floor: string;
    capacity: number;
    notes: string;
    revision: number;
    active: number;
    retired: number;
    special_use?: number;
    restrictions: RoomRestriction[];
}
export interface Semester {
    id: string;
    year: number;
    kind: 'Par' | 'Impar';
    demo: number;
    created_at: string;
}
export interface SubjectStatus {
    year: number;
    kind: 'Par' | 'Impar';
    academic_id: string;
    code: string;
    name: string;
    not_taught: number;
    pending?: number;
    reason: string;
    previous_reason?: string;
    revision: number;
}
export interface Subject {
    id: string;
    semester_id: string;
    academic_id: string;
    code: string;
    name: string;
    cycle: string;
    kind: 'Obligatoria' | 'Optativa';
    notes: string;
    career_ids: string[];
    career_kinds: Record<string, 'Obligatoria' | 'Optativa'>;
    career_cycles?: Record<string, string>;
    career_orientation_seminars?: Record<string, boolean>;
    teacher_ids: string[];
    revision: number;
    career_semesters?: Record<string, number | null>;
    period_exception?: number;
    curriculum_ack?: string;
}
export interface Commission {
    id: string;
    subject_id: string;
    name: string;
    notes: string;
    teacher_ids: string[];
    revision: number;
}
export interface Meeting {
    id: string;
    commission_id: string;
    day: number;
    room_id: string | null;
    room_ids: string[];
    modality: 'Presencial' | 'Virtual' | 'Externo';
    virtual_url?: string;
    external_location?: string;
    special_room_use?: number | boolean;
    start: number;
    end: number;
    notes: string;
    teacher_ids: string[];
    revision: number;
    actual_start?: number | null;
    actual_end?: number | null;
}
export interface ConflictApproval {
    key: string;
    fingerprint: string;
    reason: string;
}
export interface ScheduleRule {
    academic_id: string;
    kind: 'Par' | 'Impar';
    parity: number;
    group_name: string;
    day: number | null;
    start: number | null;
    end: number | null;
    revision: number;
}
export interface ExpectedCourse {
    academic_id: string;
    code: string;
    name: string;
    career_ids: string[];
    career_kinds: Record<string, string>;
    career_cycles: Record<string, string>;
    career_semesters: Record<string, number | null>;
    notes: string;
}
export interface Audit {
    id: number;
    entity: string;
    entity_id: string;
    action: string;
    created_at: string;
    can_undo: number;
    description: string;
}
export interface CatalogEntry {
    academic_id: string;
    code: string;
    name: string;
    notes?: string;
    revision: number;
    aliases?: string[];
    sources: {
        line: number;
        code: string;
        name: string;
        section: string;
        notes: string;
    }[];
    career_ids?: string[];
    career_kinds?: Record<string, string>;
    career_semesters?: Record<string, number | null>;
    career_cycles?: Record<string, string>;
    curriculum_reviews?: Record<string, string>;
    curriculum_sources?: Record<string, string>;
    career_periods?: Record<string, ('Par' | 'Impar')[]>;
    career_semester_lists?: Record<string, number[]>;
    career_years?: Record<string, 'Par' | 'Impar'>;
}
export interface AcademicAlternative {
    id: string;
    career_id: string;
    academic_ids: string[];
    label: string;
    source: string;
}
export interface CatalogReview {
    id: string;
    type: string;
    description: string;
    rows: {
        line: number;
        code: string;
        name: string;
        section: string;
    }[];
}
export interface State {
    semesters: Semester[];
    active_semester: string;
    careers: Career[];
    rooms: Room[];
    teachers: Teacher[];
    subjects: Subject[];
    commissions: Commission[];
    meetings: Meeting[];
    history: Audit[];
    catalog: CatalogEntry[];
    catalog_issues: CatalogReview[];
    catalog_sync_issues?: {
        academic_id: string;
        message: string;
    }[];
    subject_statuses?: SubjectStatus[];
    conflict_approvals?: ConflictApproval[];
    schedule_rules?: ScheduleRule[];
    expected_courses?: ExpectedCourse[];
    academic_alternatives?: AcademicAlternative[];
}
export type Entity = 'subjects' | 'commissions' | 'meetings' | 'teachers' | 'rooms';
export const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export function time(minutes: number) { return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`; }
export function minutes(value: string) { const [h, m] = value.split(':').map(Number); return h * 60 + m; }
export function teacherIds(state: State, meeting: Meeting) {
    const commission = state.commissions.find(c => c.id === meeting.commission_id);
    const subject = state.subjects.find(s => s.id === commission?.subject_id);
    return meeting.teacher_ids.length ? meeting.teacher_ids : commission?.teacher_ids.length ? commission.teacher_ids : subject?.teacher_ids ?? [];
}
