
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "academic_years": {
                  Row: {
                    "created_at": string,"end_date": string,"id": string,"is_current": boolean,"name": string,"start_date": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"end_date": string,"id"?: string,"is_current"?: boolean,"name": string,"start_date": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"end_date"?: string,"id"?: string,"is_current"?: boolean,"name"?: string,"start_date"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"admin_audit_logs": {
                  Row: {
                    "action": string,"actor_email": string | null,"actor_id": string | null,"created_at": string,"entity_id": string | null,"entity_type": string,"id": number,"metadata": NonNullable<Json>,"reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_email"?: string | null,"actor_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type": string,"id"?: never,"metadata"?: NonNullable<Json>,"reason"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_email"?: string | null,"actor_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "admin_audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"app_settings": {
                  Row: {
                    "description": string | null,"is_public": boolean,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string | null,"is_public"?: boolean,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "description"?: string | null,"is_public"?: boolean,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "app_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_policies": {
                  Row: {
                    "attendance_treatment": Database["public"]['Enums']["attendance_treatment"],"coordinator_approval_required": boolean,"created_at": string,"dy_hod_threshold_hours": number,"escalation_enabled": boolean,"id": string,"permission_type_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attendance_treatment"?: Database["public"]['Enums']["attendance_treatment"],"coordinator_approval_required"?: boolean,"created_at"?: string,"dy_hod_threshold_hours"?: number,"escalation_enabled"?: boolean,"id"?: string,"permission_type_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "attendance_treatment"?: Database["public"]['Enums']["attendance_treatment"],"coordinator_approval_required"?: boolean,"created_at"?: string,"dy_hod_threshold_hours"?: number,"escalation_enabled"?: boolean,"id"?: string,"permission_type_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_policies_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: true
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_type_id"]
    },{
      foreignKeyName: "approval_policies_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: true
      referencedRelation: "permission_types"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_policies_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "approval_policies_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"approval_steps": {
                  Row: {
                    "approver_role": Database["public"]['Enums']["app_role"],"created_at": string,"decided_at": string | null,"decided_by": string | null,"decided_by_role": Database["public"]['Enums']["app_role"] | null,"decision_remarks": string | null,"id": string,"is_override": boolean,"request_id": string,"stage": Database["public"]['Enums']["approval_stage"],"status": Database["public"]['Enums']["approval_step_status"],"step_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "approver_role": Database["public"]['Enums']["app_role"],"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_by_role"?: Database["public"]['Enums']["app_role"] | null,"decision_remarks"?: string | null,"id"?: string,"is_override"?: boolean,"request_id": string,"stage": Database["public"]['Enums']["approval_stage"],"status"?: Database["public"]['Enums']["approval_step_status"],"step_number": number
                  }
                  Update: {
                    "approver_role"?: Database["public"]['Enums']["app_role"],"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_by_role"?: Database["public"]['Enums']["app_role"] | null,"decision_remarks"?: string | null,"id"?: string,"is_override"?: boolean,"request_id"?: string,"stage"?: Database["public"]['Enums']["approval_stage"],"status"?: Database["public"]['Enums']["approval_step_status"],"step_number"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "approval_steps_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "approval_steps_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "approval_steps_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_request_id"]
    },{
      foreignKeyName: "approval_steps_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "permission_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"class_sessions": {
                  Row: {
                    "cancellation_reason": string | null,"created_at": string,"end_time": string,"faculty_id": string,"id": string,"is_replacement": boolean,"notes": string | null,"offering_id": string,"period_number": number,"replaces_session_id": string | null,"room": string | null,"session_date": string,"start_time": string,"status": Database["public"]['Enums']["class_session_status"],"substitute_faculty_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancellation_reason"?: string | null,"created_at"?: string,"end_time": string,"faculty_id": string,"id"?: string,"is_replacement"?: boolean,"notes"?: string | null,"offering_id": string,"period_number": number,"replaces_session_id"?: string | null,"room"?: string | null,"session_date": string,"start_time": string,"status"?: Database["public"]['Enums']["class_session_status"],"substitute_faculty_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "cancellation_reason"?: string | null,"created_at"?: string,"end_time"?: string,"faculty_id"?: string,"id"?: string,"is_replacement"?: boolean,"notes"?: string | null,"offering_id"?: string,"period_number"?: number,"replaces_session_id"?: string | null,"room"?: string | null,"session_date"?: string,"start_time"?: string,"status"?: Database["public"]['Enums']["class_session_status"],"substitute_faculty_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_sessions_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "class_sessions_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_sessions_offering_id_fkey"
      columns: ["offering_id"]
isOneToOne: false
      referencedRelation: "course_offerings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_sessions_replaces_session_id_fkey"
      columns: ["replaces_session_id"]
isOneToOne: false
      referencedRelation: "class_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_sessions_replaces_session_id_fkey"
      columns: ["replaces_session_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["session_id"]
    },{
      foreignKeyName: "class_sessions_substitute_faculty_id_fkey"
      columns: ["substitute_faculty_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "class_sessions_substitute_faculty_id_fkey"
      columns: ["substitute_faculty_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"course_enrollments": {
                  Row: {
                    "created_at": string,"enrolled_at": string,"id": string,"is_active": boolean,"offering_id": string,"student_id": string,"unenrolled_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"enrolled_at"?: string,"id"?: string,"is_active"?: boolean,"offering_id": string,"student_id": string,"unenrolled_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"enrolled_at"?: string,"id"?: string,"is_active"?: boolean,"offering_id"?: string,"student_id"?: string,"unenrolled_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_enrollments_offering_id_fkey"
      columns: ["offering_id"]
isOneToOne: false
      referencedRelation: "course_offerings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_enrollments_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "course_enrollments_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"course_offerings": {
                  Row: {
                    "academic_year_id": string,"course_id": string,"created_at": string,"department_id": string,"elective_group": string | null,"id": string,"is_active": boolean,"is_elective": boolean,"section_id": string,"semester": number,"term": string,"updated_at": string,"year_of_study": number
                  }
                  ComputedFields: never
                  Insert: {
                    "academic_year_id": string,"course_id": string,"created_at"?: string,"department_id": string,"elective_group"?: string | null,"id"?: string,"is_active"?: boolean,"is_elective"?: boolean,"section_id": string,"semester": number,"term"?: string,"updated_at"?: string,"year_of_study": number
                  }
                  Update: {
                    "academic_year_id"?: string,"course_id"?: string,"created_at"?: string,"department_id"?: string,"elective_group"?: string | null,"id"?: string,"is_active"?: boolean,"is_elective"?: boolean,"section_id"?: string,"semester"?: number,"term"?: string,"updated_at"?: string,"year_of_study"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "course_offerings_academic_year_id_fkey"
      columns: ["academic_year_id"]
isOneToOne: false
      referencedRelation: "academic_years"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_offerings_course_id_fkey"
      columns: ["course_id"]
isOneToOne: false
      referencedRelation: "courses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_offerings_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_offerings_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "sections"
      referencedColumns: ["id"]
    }
                  ]
                },"courses": {
                  Row: {
                    "code": string,"created_at": string,"credits": number | null,"department_id": string,"id": string,"is_active": boolean,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"credits"?: number | null,"department_id": string,"id"?: string,"is_active"?: boolean,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"credits"?: number | null,"department_id"?: string,"id"?: string,"is_active"?: boolean,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "courses_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    }
                  ]
                },"departments": {
                  Row: {
                    "code": string,"created_at": string,"hod_name": string | null,"id": string,"is_active": boolean,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"hod_name"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"hod_name"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"evidence_deletion_jobs": {
                  Row: {
                    "attempts": number,"completed_at": string | null,"created_at": string,"evidence_id": string,"id": string,"last_error": string | null,"locked_at": string | null,"max_attempts": number,"reason": Database["public"]['Enums']["deletion_reason"],"request_id": string,"run_after": string,"status": Database["public"]['Enums']["deletion_job_status"],"storage_path": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"completed_at"?: string | null,"created_at"?: string,"evidence_id": string,"id"?: string,"last_error"?: string | null,"locked_at"?: string | null,"max_attempts"?: number,"reason": Database["public"]['Enums']["deletion_reason"],"request_id": string,"run_after"?: string,"status"?: Database["public"]['Enums']["deletion_job_status"],"storage_path": string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"completed_at"?: string | null,"created_at"?: string,"evidence_id"?: string,"id"?: string,"last_error"?: string | null,"locked_at"?: string | null,"max_attempts"?: number,"reason"?: Database["public"]['Enums']["deletion_reason"],"request_id"?: string,"run_after"?: string,"status"?: Database["public"]['Enums']["deletion_job_status"],"storage_path"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "evidence_deletion_jobs_evidence_id_fkey"
      columns: ["evidence_id"]
isOneToOne: false
      referencedRelation: "request_evidence"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "evidence_deletion_jobs_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_request_id"]
    },{
      foreignKeyName: "evidence_deletion_jobs_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "permission_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"evidence_reviews": {
                  Row: {
                    "created_at": string,"error_message": string | null,"evidence_id": string,"extracted_details": NonNullable<Json>,"field_matches": NonNullable<Json>,"field_mismatches": NonNullable<Json>,"id": string,"image_analysis": NonNullable<Json>,"inconclusive_fields": NonNullable<Json>,"manual_review_recommended": boolean,"model": string,"provider": string,"request_id": string,"status": Database["public"]['Enums']["ai_review_status"],"summary": string | null,"suspicious_signals": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error_message"?: string | null,"evidence_id": string,"extracted_details"?: NonNullable<Json>,"field_matches"?: NonNullable<Json>,"field_mismatches"?: NonNullable<Json>,"id"?: string,"image_analysis"?: NonNullable<Json>,"inconclusive_fields"?: NonNullable<Json>,"manual_review_recommended"?: boolean,"model": string,"provider": string,"request_id": string,"status": Database["public"]['Enums']["ai_review_status"],"summary"?: string | null,"suspicious_signals"?: NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"error_message"?: string | null,"evidence_id"?: string,"extracted_details"?: NonNullable<Json>,"field_matches"?: NonNullable<Json>,"field_mismatches"?: NonNullable<Json>,"id"?: string,"image_analysis"?: NonNullable<Json>,"inconclusive_fields"?: NonNullable<Json>,"manual_review_recommended"?: boolean,"model"?: string,"provider"?: string,"request_id"?: string,"status"?: Database["public"]['Enums']["ai_review_status"],"summary"?: string | null,"suspicious_signals"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "evidence_reviews_evidence_id_fkey"
      columns: ["evidence_id"]
isOneToOne: false
      referencedRelation: "request_evidence"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "evidence_reviews_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_request_id"]
    },{
      foreignKeyName: "evidence_reviews_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "permission_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"faculty_course_assignments": {
                  Row: {
                    "assigned_at": string,"created_at": string,"faculty_id": string,"id": string,"is_active": boolean,"is_primary": boolean,"offering_id": string,"unassigned_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"created_at"?: string,"faculty_id": string,"id"?: string,"is_active"?: boolean,"is_primary"?: boolean,"offering_id": string,"unassigned_at"?: string | null
                  }
                  Update: {
                    "assigned_at"?: string,"created_at"?: string,"faculty_id"?: string,"id"?: string,"is_active"?: boolean,"is_primary"?: boolean,"offering_id"?: string,"unassigned_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "faculty_course_assignments_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "faculty_course_assignments_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faculty_course_assignments_offering_id_fkey"
      columns: ["offering_id"]
isOneToOne: false
      referencedRelation: "course_offerings"
      referencedColumns: ["id"]
    }
                  ]
                },"holidays": {
                  Row: {
                    "created_at": string,"created_by": string | null,"department_id": string | null,"holiday_date": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"department_id"?: string | null,"holiday_date": string,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"department_id"?: string | null,"holiday_date"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "holidays_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "holidays_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "holidays_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_outbox": {
                  Row: {
                    "attempts": number,"created_at": string,"id": string,"is_read": boolean,"last_error": string | null,"max_attempts": number,"next_attempt_at": string,"payload": NonNullable<Json>,"provider_message_id": string | null,"read_at": string | null,"recipient_email": string,"recipient_id": string | null,"request_id": string | null,"sent_at": string | null,"status": Database["public"]['Enums']["notification_status"],"template": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"is_read"?: boolean,"last_error"?: string | null,"max_attempts"?: number,"next_attempt_at"?: string,"payload"?: NonNullable<Json>,"provider_message_id"?: string | null,"read_at"?: string | null,"recipient_email": string,"recipient_id"?: string | null,"request_id"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["notification_status"],"template": string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"is_read"?: boolean,"last_error"?: string | null,"max_attempts"?: number,"next_attempt_at"?: string,"payload"?: NonNullable<Json>,"provider_message_id"?: string | null,"read_at"?: string | null,"recipient_email"?: string,"recipient_id"?: string | null,"request_id"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["notification_status"],"template"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_outbox_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "notification_outbox_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_outbox_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_request_id"]
    },{
      foreignKeyName: "notification_outbox_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "permission_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"permission_attendance_records": {
                  Row: {
                    "faculty_id": string,"id": string,"outcome": Database["public"]['Enums']["attendance_outcome"],"recorded_at": string,"remarks": string | null,"request_id": string,"session_id": string,"student_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "faculty_id": string,"id"?: string,"outcome": Database["public"]['Enums']["attendance_outcome"],"recorded_at"?: string,"remarks"?: string | null,"request_id": string,"session_id": string,"student_id": string,"updated_at"?: string
                  }
                  Update: {
                    "faculty_id"?: string,"id"?: string,"outcome"?: Database["public"]['Enums']["attendance_outcome"],"recorded_at"?: string,"remarks"?: string | null,"request_id"?: string,"session_id"?: string,"student_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permission_attendance_records_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "permission_attendance_records_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permission_attendance_records_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_request_id"]
    },{
      foreignKeyName: "permission_attendance_records_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "permission_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permission_attendance_records_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "class_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permission_attendance_records_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["session_id"]
    },{
      foreignKeyName: "permission_attendance_records_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "permission_attendance_records_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"permission_requests": {
                  Row: {
                    "created_at": string,"current_step": number,"custom_fields": NonNullable<Json>,"event_end_date": string | null,"event_name": string | null,"event_start_date": string | null,"event_url": string | null,"final_decided_at": string | null,"final_decided_by": string | null,"final_decision_stage": Database["public"]['Enums']["approval_stage"] | null,"id": string,"last_decided_at": string | null,"organizer": string | null,"permission_end": string,"permission_start": string,"permission_type_id": string,"policy_snapshot": Json | null,"reason": string,"requested_duration_hours": number,"requires_dy_hod": boolean,"status": Database["public"]['Enums']["request_status"],"student_id": string,"submitted_at": string | null,"title": string,"updated_at": string,"venue": string | null,"withdrawn_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"current_step"?: number,"custom_fields"?: NonNullable<Json>,"event_end_date"?: string | null,"event_name"?: string | null,"event_start_date"?: string | null,"event_url"?: string | null,"final_decided_at"?: string | null,"final_decided_by"?: string | null,"final_decision_stage"?: Database["public"]['Enums']["approval_stage"] | null,"id"?: string,"last_decided_at"?: string | null,"organizer"?: string | null,"permission_end": string,"permission_start": string,"permission_type_id": string,"policy_snapshot"?: Json | null,"reason": string,"requested_duration_hours"?: number,"requires_dy_hod"?: boolean,"status"?: Database["public"]['Enums']["request_status"],"student_id": string,"submitted_at"?: string | null,"title": string,"updated_at"?: string,"venue"?: string | null,"withdrawn_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"current_step"?: number,"custom_fields"?: NonNullable<Json>,"event_end_date"?: string | null,"event_name"?: string | null,"event_start_date"?: string | null,"event_url"?: string | null,"final_decided_at"?: string | null,"final_decided_by"?: string | null,"final_decision_stage"?: Database["public"]['Enums']["approval_stage"] | null,"id"?: string,"last_decided_at"?: string | null,"organizer"?: string | null,"permission_end"?: string,"permission_start"?: string,"permission_type_id"?: string,"policy_snapshot"?: Json | null,"reason"?: string,"requested_duration_hours"?: number,"requires_dy_hod"?: boolean,"status"?: Database["public"]['Enums']["request_status"],"student_id"?: string,"submitted_at"?: string | null,"title"?: string,"updated_at"?: string,"venue"?: string | null,"withdrawn_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "permission_requests_final_decided_by_fkey"
      columns: ["final_decided_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "permission_requests_final_decided_by_fkey"
      columns: ["final_decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permission_requests_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_type_id"]
    },{
      foreignKeyName: "permission_requests_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: false
      referencedRelation: "permission_types"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permission_requests_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "permission_requests_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"permission_type_fields": {
                  Row: {
                    "created_at": string,"field_key": string,"field_type": Database["public"]['Enums']["field_type"],"help_text": string | null,"id": string,"is_required": boolean,"label": string,"options": Json | null,"permission_type_id": string,"placeholder": string | null,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"field_key": string,"field_type"?: Database["public"]['Enums']["field_type"],"help_text"?: string | null,"id"?: string,"is_required"?: boolean,"label": string,"options"?: Json | null,"permission_type_id": string,"placeholder"?: string | null,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"field_key"?: string,"field_type"?: Database["public"]['Enums']["field_type"],"help_text"?: string | null,"id"?: string,"is_required"?: boolean,"label"?: string,"options"?: Json | null,"permission_type_id"?: string,"placeholder"?: string | null,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permission_type_fields_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_type_id"]
    },{
      foreignKeyName: "permission_type_fields_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: false
      referencedRelation: "permission_types"
      referencedColumns: ["id"]
    }
                  ]
                },"permission_types": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"id": string,"is_active": boolean,"max_evidence_files": number,"name": string,"requires_evidence": boolean,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"max_evidence_files"?: number,"name": string,"requires_evidence"?: boolean,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"max_evidence_files"?: number,"name"?: string,"requires_evidence"?: boolean,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "account_type": Database["public"]['Enums']["account_type"],"created_at": string,"department_id": string,"email": string,"full_name": string,"id": string,"is_active": boolean,"roll_number": string | null,"section_id": string | null,"staff_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_type": Database["public"]['Enums']["account_type"],"created_at"?: string,"department_id": string,"email": string,"full_name": string,"id": string,"is_active"?: boolean,"roll_number"?: string | null,"section_id"?: string | null,"staff_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "account_type"?: Database["public"]['Enums']["account_type"],"created_at"?: string,"department_id"?: string,"email"?: string,"full_name"?: string,"id"?: string,"is_active"?: boolean,"roll_number"?: string | null,"section_id"?: string | null,"staff_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "sections"
      referencedColumns: ["id"]
    }
                  ]
                },"request_events": {
                  Row: {
                    "actor_id": string | null,"actor_role": string | null,"created_at": string,"event_type": string,"id": number,"metadata": NonNullable<Json>,"request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_role"?: string | null,"created_at"?: string,"event_type": string,"id"?: never,"metadata"?: NonNullable<Json>,"request_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_role"?: string | null,"created_at"?: string,"event_type"?: string,"id"?: never,"metadata"?: NonNullable<Json>,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "request_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "request_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "request_events_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_request_id"]
    },{
      foreignKeyName: "request_events_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "permission_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"request_evidence": {
                  Row: {
                    "ai_status": Database["public"]['Enums']["ai_review_status"],"created_at": string,"declared_mime_type": string,"deleted_at": string | null,"detected_mime_type": string | null,"id": string,"original_filename": string | null,"request_id": string,"sha256": string | null,"size_bytes": number,"storage_path": string,"student_id": string,"updated_at": string,"upload_status": Database["public"]['Enums']["evidence_upload_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_status"?: Database["public"]['Enums']["ai_review_status"],"created_at"?: string,"declared_mime_type": string,"deleted_at"?: string | null,"detected_mime_type"?: string | null,"id"?: string,"original_filename"?: string | null,"request_id": string,"sha256"?: string | null,"size_bytes": number,"storage_path": string,"student_id": string,"updated_at"?: string,"upload_status"?: Database["public"]['Enums']["evidence_upload_status"]
                  }
                  Update: {
                    "ai_status"?: Database["public"]['Enums']["ai_review_status"],"created_at"?: string,"declared_mime_type"?: string,"deleted_at"?: string | null,"detected_mime_type"?: string | null,"id"?: string,"original_filename"?: string | null,"request_id"?: string,"sha256"?: string | null,"size_bytes"?: number,"storage_path"?: string,"student_id"?: string,"updated_at"?: string,"upload_status"?: Database["public"]['Enums']["evidence_upload_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "request_evidence_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_request_id"]
    },{
      foreignKeyName: "request_evidence_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "permission_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "request_evidence_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "request_evidence_student_id_fkey"
      columns: ["student_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"role_assignments": {
                  Row: {
                    "assigned_by": string | null,"created_at": string,"department_id": string | null,"id": string,"is_active": boolean,"permission_type_id": string | null,"revoked_at": string | null,"revoked_by": string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_by"?: string | null,"created_at"?: string,"department_id"?: string | null,"id"?: string,"is_active"?: boolean,"permission_type_id"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "assigned_by"?: string | null,"created_at"?: string,"department_id"?: string | null,"id"?: string,"is_active"?: boolean,"permission_type_id"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_assignments_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "role_assignments_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_assignments_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_assignments_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["permission_type_id"]
    },{
      foreignKeyName: "role_assignments_permission_type_id_fkey"
      columns: ["permission_type_id"]
isOneToOne: false
      referencedRelation: "permission_types"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_assignments_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "role_assignments_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "role_assignments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "role_assignments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"roster_entries": {
                  Row: {
                    "account_type": Database["public"]['Enums']["account_type"],"claimed_at": string | null,"claimed_by": string | null,"created_at": string,"created_by": string | null,"department_id": string,"email": string,"full_name": string,"id": string,"is_active": boolean,"roll_number": string | null,"section_id": string | null,"staff_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_type": Database["public"]['Enums']["account_type"],"claimed_at"?: string | null,"claimed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"department_id": string,"email": string,"full_name": string,"id"?: string,"is_active"?: boolean,"roll_number"?: string | null,"section_id"?: string | null,"staff_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "account_type"?: Database["public"]['Enums']["account_type"],"claimed_at"?: string | null,"claimed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"department_id"?: string,"email"?: string,"full_name"?: string,"id"?: string,"is_active"?: boolean,"roll_number"?: string | null,"section_id"?: string | null,"staff_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "roster_entries_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "roster_entries_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "roster_entries_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "roster_entries_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "sections"
      referencedColumns: ["id"]
    }
                  ]
                },"sections": {
                  Row: {
                    "academic_year_id": string,"created_at": string,"department_id": string,"id": string,"is_active": boolean,"name": string,"updated_at": string,"year_of_study": number
                  }
                  ComputedFields: never
                  Insert: {
                    "academic_year_id": string,"created_at"?: string,"department_id": string,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string,"year_of_study": number
                  }
                  Update: {
                    "academic_year_id"?: string,"created_at"?: string,"department_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string,"year_of_study"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sections_academic_year_id_fkey"
      columns: ["academic_year_id"]
isOneToOne: false
      referencedRelation: "academic_years"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sections_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    }
                  ]
                },"timetable_slots": {
                  Row: {
                    "created_at": string,"day_of_week": number,"end_time": string,"faculty_id": string,"id": string,"is_active": boolean,"offering_id": string,"period_number": number,"room": string | null,"start_time": string,"updated_at": string,"valid_from": string | null,"valid_to": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day_of_week": number,"end_time": string,"faculty_id": string,"id"?: string,"is_active"?: boolean,"offering_id": string,"period_number": number,"room"?: string | null,"start_time": string,"updated_at"?: string,"valid_from"?: string | null,"valid_to"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"day_of_week"?: number,"end_time"?: string,"faculty_id"?: string,"id"?: string,"is_active"?: boolean,"offering_id"?: string,"period_number"?: number,"room"?: string | null,"start_time"?: string,"updated_at"?: string,"valid_from"?: string | null,"valid_to"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "timetable_slots_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "timetable_slots_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "timetable_slots_offering_id_fkey"
      columns: ["offering_id"]
isOneToOne: false
      referencedRelation: "course_offerings"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "faculty_permission_visibility": {
                  Row: {
                    "allowed_outcomes": (string)[] | null,"assigned_faculty_id": string,"attendance_outcome": Database["public"]['Enums']["attendance_outcome"] | null,"attendance_record_id": string | null,"attendance_recorded_at": string | null,"attendance_remarks": string | null,"attendance_treatment": Database["public"]['Enums']["attendance_treatment"],"attendance_updated_at": string | null,"course_code": string,"course_title": string,"department_code": string,"department_id": string,"department_name": string,"faculty_id": string,"is_replacement": boolean,"is_substitute": boolean | null,"offering_id": string,"period_number": number,"permission_end": string,"permission_request_id": string,"permission_start": string,"permission_status": Database["public"]['Enums']["request_status"],"permission_type_code": string,"permission_type_id": string,"permission_type_name": string,"roll_number": string | null,"room": string | null,"section_id": string,"section_name": string,"semester": number,"session_date": string,"session_end": string,"session_id": string,"session_start": string,"student_id": string,"student_name": string,"substitute_faculty_id": string | null,"term": string,"year_of_study": number
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "class_sessions_faculty_id_fkey"
      columns: ["assigned_faculty_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "class_sessions_faculty_id_fkey"
      columns: ["assigned_faculty_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_sessions_offering_id_fkey"
      columns: ["offering_id"]
isOneToOne: false
      referencedRelation: "course_offerings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "class_sessions_substitute_faculty_id_fkey"
      columns: ["substitute_faculty_id"]
isOneToOne: false
      referencedRelation: "faculty_permission_visibility"
      referencedColumns: ["student_id"]
    },{
      foreignKeyName: "class_sessions_substitute_faculty_id_fkey"
      columns: ["substitute_faculty_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_offerings_department_id_fkey"
      columns: ["department_id"]
isOneToOne: false
      referencedRelation: "departments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "course_offerings_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "sections"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "admin_dashboard_stats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_grant_role":
{ Args: { "p_department_id"?: string,"p_permission_type_id"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_user_id": string }; Returns: {
              "assigned_by": string | null,
"created_at": string,
"department_id": string | null,
"id": string,
"is_active": boolean,
"permission_type_id": string | null,
"revoked_at": string | null,
"revoked_by": string | null,
"role": Database["public"]['Enums']["app_role"],
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "role_assignments"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_import_roster":
{ Args: { "p_entries": Json }; Returns: Json
                           },
"admin_override_request":
{ Args: { "p_decision": string,"p_override_reason": string,"p_remarks"?: string,"p_request_id": string }; Returns: {
              "created_at": string,
"current_step": number,
"custom_fields": NonNullable<Json>,
"event_end_date": string | null,
"event_name": string | null,
"event_start_date": string | null,
"event_url": string | null,
"final_decided_at": string | null,
"final_decided_by": string | null,
"final_decision_stage": Database["public"]['Enums']["approval_stage"] | null,
"id": string,
"last_decided_at": string | null,
"organizer": string | null,
"permission_end": string,
"permission_start": string,
"permission_type_id": string,
"policy_snapshot": Json | null,
"reason": string,
"requested_duration_hours": number,
"requires_dy_hod": boolean,
"status": Database["public"]['Enums']["request_status"],
"student_id": string,
"submitted_at": string | null,
"title": string,
"updated_at": string,
"venue": string | null,
"withdrawn_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "permission_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_retry_evidence_deletion":
{ Args: { "p_job_id": string }; Returns: Json
                           },
"admin_retry_notification":
{ Args: { "p_notification_id": string }; Returns: undefined
                           },
"admin_revoke_role":
{ Args: { "p_assignment_id": string,"p_reason"?: string }; Returns: {
              "assigned_by": string | null,
"created_at": string,
"department_id": string | null,
"id": string,
"is_active": boolean,
"permission_type_id": string | null,
"revoked_at": string | null,
"revoked_by": string | null,
"role": Database["public"]['Enums']["app_role"],
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "role_assignments"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_set_user_active":
{ Args: { "p_is_active": boolean,"p_reason": string,"p_user_id": string }; Returns: {
              "account_type": Database["public"]['Enums']["account_type"],
"created_at": string,
"department_id": string,
"email": string,
"full_name": string,
"id": string,
"is_active": boolean,
"roll_number": string | null,
"section_id": string | null,
"staff_id": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_update_profile":
{ Args: { "p_department_id": string,"p_full_name": string,"p_profile_id": string,"p_section_id": string }; Returns: {
              "account_type": Database["public"]['Enums']["account_type"],
"created_at": string,
"department_id": string,
"email": string,
"full_name": string,
"id": string,
"is_active": boolean,
"roll_number": string | null,
"section_id": string | null,
"staff_id": string | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "profiles"
        isOneToOne: true
        isSetofReturn: false
      } },
"authorize_evidence_upload":
{ Args: { "p_filename": string,"p_mime_type": string,"p_request_id": string,"p_size_bytes": number }; Returns: Json
                           },
"bootstrap_college":
{ Args: { "p_admin_name": string,"p_admin_staff_id": string,"p_ay_end": string,"p_ay_name": string,"p_ay_start": string,"p_college_name": string,"p_dept_code": string,"p_dept_name": string }; Returns: Json
                           },
"bootstrap_super_admin":
{ Args: { "p_identifier": string }; Returns: Json
                           },
"check_portal_id_eligibility":
{ Args: { "p_identifier": string }; Returns: Json
                           },
"check_registration_eligibility":
{ Args: { "p_email": string }; Returns: Json
                           },
"claim_evidence_deletion_jobs":
{ Args: { "p_limit"?: number }; Returns: {
              "attempts": number,
"completed_at": string | null,
"created_at": string,
"evidence_id": string,
"id": string,
"last_error": string | null,
"locked_at": string | null,
"max_attempts": number,
"reason": Database["public"]['Enums']["deletion_reason"],
"request_id": string,
"run_after": string,
"status": Database["public"]['Enums']["deletion_job_status"],
"storage_path": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "evidence_deletion_jobs"
        isOneToOne: false
        isSetofReturn: true
      } },
"complete_evidence_deletion":
{ Args: { "p_job_id": string }; Returns: Json
                           },
"decide_permission_request":
{ Args: { "p_decision": string,"p_remarks"?: string,"p_request_id": string }; Returns: {
              "created_at": string,
"current_step": number,
"custom_fields": NonNullable<Json>,
"event_end_date": string | null,
"event_name": string | null,
"event_start_date": string | null,
"event_url": string | null,
"final_decided_at": string | null,
"final_decided_by": string | null,
"final_decision_stage": Database["public"]['Enums']["approval_stage"] | null,
"id": string,
"last_decided_at": string | null,
"organizer": string | null,
"permission_end": string,
"permission_start": string,
"permission_type_id": string,
"policy_snapshot": Json | null,
"reason": string,
"requested_duration_hours": number,
"requires_dy_hod": boolean,
"status": Database["public"]['Enums']["request_status"],
"student_id": string,
"submitted_at": string | null,
"title": string,
"updated_at": string,
"venue": string | null,
"withdrawn_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "permission_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"fail_evidence_deletion":
{ Args: { "p_error": string,"p_job_id": string }; Returns: Json
                           },
"generate_class_sessions":
{ Args: { "p_from": string,"p_offering_id": string,"p_to": string }; Returns: number
                           },
"get_evidence_access":
{ Args: { "p_evidence_id": string }; Returns: Json
                           },
"get_my_context":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_public_settings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"invoke_edge_function":
{ Args: { "p_function": string,"p_payload"?: Json }; Returns: number
                           },
"mark_notification_read":
{ Args: { "p_notification_id": string }; Returns: undefined
                           },
"reassign_offering_faculty":
{ Args: { "p_effective_from": string,"p_from_faculty_id": string,"p_offering_id": string,"p_to_faculty_id": string }; Returns: Json
                           },
"record_attendance_outcome":
{ Args: { "p_outcome": Database["public"]['Enums']["attendance_outcome"],"p_remarks"?: string,"p_request_id": string,"p_session_id": string }; Returns: {
              "faculty_id": string,
"id": string,
"outcome": Database["public"]['Enums']["attendance_outcome"],
"recorded_at": string,
"remarks": string | null,
"request_id": string,
"session_id": string,
"student_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "permission_attendance_records"
        isOneToOne: true
        isSetofReturn: false
      } },
"remove_evidence":
{ Args: { "p_evidence_id": string }; Returns: undefined
                           },
"save_permission_draft":
{ Args: { "p_payload": Json,"p_request_id"?: string }; Returns: {
              "created_at": string,
"current_step": number,
"custom_fields": NonNullable<Json>,
"event_end_date": string | null,
"event_name": string | null,
"event_start_date": string | null,
"event_url": string | null,
"final_decided_at": string | null,
"final_decided_by": string | null,
"final_decision_stage": Database["public"]['Enums']["approval_stage"] | null,
"id": string,
"last_decided_at": string | null,
"organizer": string | null,
"permission_end": string,
"permission_start": string,
"permission_type_id": string,
"policy_snapshot": Json | null,
"reason": string,
"requested_duration_hours": number,
"requires_dy_hod": boolean,
"status": Database["public"]['Enums']["request_status"],
"student_id": string,
"submitted_at": string | null,
"title": string,
"updated_at": string,
"venue": string | null,
"withdrawn_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "permission_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_permission_request":
{ Args: { "p_request_id": string }; Returns: {
              "created_at": string,
"current_step": number,
"custom_fields": NonNullable<Json>,
"event_end_date": string | null,
"event_name": string | null,
"event_start_date": string | null,
"event_url": string | null,
"final_decided_at": string | null,
"final_decided_by": string | null,
"final_decision_stage": Database["public"]['Enums']["approval_stage"] | null,
"id": string,
"last_decided_at": string | null,
"organizer": string | null,
"permission_end": string,
"permission_start": string,
"permission_type_id": string,
"policy_snapshot": Json | null,
"reason": string,
"requested_duration_hours": number,
"requires_dy_hod": boolean,
"status": Database["public"]['Enums']["request_status"],
"student_id": string,
"submitted_at": string | null,
"title": string,
"updated_at": string,
"venue": string | null,
"withdrawn_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "permission_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_permission_request":
{ Args: { "p_payload": Json,"p_request_id": string }; Returns: {
              "created_at": string,
"current_step": number,
"custom_fields": NonNullable<Json>,
"event_end_date": string | null,
"event_name": string | null,
"event_start_date": string | null,
"event_url": string | null,
"final_decided_at": string | null,
"final_decided_by": string | null,
"final_decision_stage": Database["public"]['Enums']["approval_stage"] | null,
"id": string,
"last_decided_at": string | null,
"organizer": string | null,
"permission_end": string,
"permission_start": string,
"permission_type_id": string,
"policy_snapshot": Json | null,
"reason": string,
"requested_duration_hours": number,
"requires_dy_hod": boolean,
"status": Database["public"]['Enums']["request_status"],
"student_id": string,
"submitted_at": string | null,
"title": string,
"updated_at": string,
"venue": string | null,
"withdrawn_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "permission_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"withdraw_permission_request":
{ Args: { "p_request_id": string }; Returns: {
              "created_at": string,
"current_step": number,
"custom_fields": NonNullable<Json>,
"event_end_date": string | null,
"event_name": string | null,
"event_start_date": string | null,
"event_url": string | null,
"final_decided_at": string | null,
"final_decided_by": string | null,
"final_decision_stage": Database["public"]['Enums']["approval_stage"] | null,
"id": string,
"last_decided_at": string | null,
"organizer": string | null,
"permission_end": string,
"permission_start": string,
"permission_type_id": string,
"policy_snapshot": Json | null,
"reason": string,
"requested_duration_hours": number,
"requires_dy_hod": boolean,
"status": Database["public"]['Enums']["request_status"],
"student_id": string,
"submitted_at": string | null,
"title": string,
"updated_at": string,
"venue": string | null,
"withdrawn_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "permission_requests"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            "account_type": "student"|"staff","ai_review_status": "not_started"|"pending"|"completed"|"failed"|"inconclusive","app_role": "student"|"faculty"|"coordinator"|"dy_hod"|"super_admin","approval_stage": "coordinator"|"dy_hod","approval_step_status": "pending"|"approved"|"rejected"|"cancelled","attendance_outcome": "od_marked"|"excused_absence"|"not_accepted","attendance_treatment": "notify_only"|"od_eligible"|"excused_absence","class_session_status": "scheduled"|"cancelled"|"holiday","deletion_job_status": "pending"|"processing"|"completed"|"failed"|"abandoned","deletion_reason": "final_approved"|"rejected_retention"|"withdrawn_retention"|"student_removed"|"abandoned_upload","evidence_upload_status": "pending_upload"|"stored"|"invalid"|"deletion_queued"|"deleted","field_type": "text"|"textarea"|"number"|"date"|"url"|"select"|"checkbox"|"email","notification_status": "pending"|"sending"|"sent"|"failed"|"cancelled","request_status": "draft"|"awaiting_coordinator"|"awaiting_dy_hod"|"approved"|"rejected"|"withdrawn"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "account_type": ["student", "staff"],"ai_review_status": ["not_started", "pending", "completed", "failed", "inconclusive"],"app_role": ["student", "faculty", "coordinator", "dy_hod", "super_admin"],"approval_stage": ["coordinator", "dy_hod"],"approval_step_status": ["pending", "approved", "rejected", "cancelled"],"attendance_outcome": ["od_marked", "excused_absence", "not_accepted"],"attendance_treatment": ["notify_only", "od_eligible", "excused_absence"],"class_session_status": ["scheduled", "cancelled", "holiday"],"deletion_job_status": ["pending", "processing", "completed", "failed", "abandoned"],"deletion_reason": ["final_approved", "rejected_retention", "withdrawn_retention", "student_removed", "abandoned_upload"],"evidence_upload_status": ["pending_upload", "stored", "invalid", "deletion_queued", "deleted"],"field_type": ["text", "textarea", "number", "date", "url", "select", "checkbox", "email"],"notification_status": ["pending", "sending", "sent", "failed", "cancelled"],"request_status": ["draft", "awaiting_coordinator", "awaiting_dy_hod", "approved", "rejected", "withdrawn"]
          }
        }
} as const
