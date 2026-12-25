import type { Database } from '@/types/database';

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row'];
export type TableInsert<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Insert'];
export type TableUpdate<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Update'];
export type Enums<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T];
export type Views<T extends keyof Database['public']['Views']> = Database['public']['Views'][T]['Row'];

export type AppRole = Enums<'app_role'>;
export type RequestStatus = Enums<'request_status'>;
export type AttendanceOutcome = Enums<'attendance_outcome'>;
export type AttendanceTreatment = Enums<'attendance_treatment'>;
export type FieldType = Enums<'field_type'>;
export type DeletionJobStatus = Enums<'deletion_job_status'>;
export type EvidenceUploadStatus = Enums<'evidence_upload_status'>;
export type AiReviewStatus = Enums<'ai_review_status'>;

export interface RoleAssignment {
  id: string;
  role: AppRole;
  department_id: string | null;
  department_name: string | null;
  department_code: string | null;
  permission_type_id: string | null;
  permission_type_name: string | null;
}

export interface MyContext {
  authenticated: boolean;
  verified: boolean;
  profile: {
    id: string;
    email: string;
    full_name: string;
    account_type: 'student' | 'staff';
    roll_number: string | null;
    staff_id: string | null;
    department_id: string;
    department_name: string | null;
    section_id: string | null;
    section_name: string | null;
    is_active: boolean;
  } | null;
  roles: RoleAssignment[];
  is_super_admin: boolean;
  is_active_user: boolean;
}

export interface PermissionRequestRow extends Tables<'permission_requests'> {
  permission_types?: { name: string; code: string } | null;
  student?: { full_name: string; roll_number: string | null; email: string } | null;
}

export const ROLE_LABELS: Record<AppRole, string> = {
  student: 'Student',
  faculty: 'Faculty',
  coordinator: 'Coordinator',
  dy_hod: 'Deputy HoD',
  super_admin: 'Super Admin',
};

export const REQUEST_PAYLOAD_DEFAULTS = {
  title: '',
  reason: '',
  organizer: '',
  event_name: '',
  event_url: '',
  venue: '',
  event_start_date: '',
  event_end_date: '',
  permission_start: '',
  permission_end: '',
  custom_fields: {} as Record<string, string | number | boolean>,
};

export type RequestPayload = typeof REQUEST_PAYLOAD_DEFAULTS & { permission_type_id: string };
