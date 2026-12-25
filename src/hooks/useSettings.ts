import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export interface PublicSettings {
  collegeName: string;
  collegeTimezone: string;
  aiAnalysisEnabled: boolean;
  allowedEmailDomains: string[];
  allowedEvidenceMimeTypes: string[];
  maxUploadSizeBytes: number;
  maxEvidenceFilesPerRequest: number;
  maxPermissionDurationHours: number;
}

const DEFAULTS: PublicSettings = {
  collegeName: 'Permission Portal',
  collegeTimezone: 'Asia/Kolkata',
  aiAnalysisEnabled: false,
  allowedEmailDomains: [],
  allowedEvidenceMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
  maxUploadSizeBytes: 5 * 1024 * 1024,
  maxEvidenceFilesPerRequest: 5,
  maxPermissionDurationHours: 2160,
};

export function parsePublicSettings(raw: Record<string, unknown> | null | undefined): PublicSettings {
  const r = raw ?? {};
  return {
    collegeName: typeof r.college_name === 'string' && r.college_name ? r.college_name : DEFAULTS.collegeName,
    collegeTimezone: typeof r.college_timezone === 'string' && r.college_timezone ? r.college_timezone : DEFAULTS.collegeTimezone,
    aiAnalysisEnabled: r.ai_analysis_enabled === true,
    allowedEmailDomains: Array.isArray(r.allowed_email_domains) ? r.allowed_email_domains.filter((d): d is string => typeof d === 'string') : [],
    allowedEvidenceMimeTypes: Array.isArray(r.allowed_evidence_mime_types)
      ? r.allowed_evidence_mime_types.filter((d): d is string => typeof d === 'string')
      : DEFAULTS.allowedEvidenceMimeTypes,
    maxUploadSizeBytes: typeof r.max_upload_size_bytes === 'number' ? r.max_upload_size_bytes : DEFAULTS.maxUploadSizeBytes,
    maxEvidenceFilesPerRequest:
      typeof r.max_evidence_files_per_request === 'number' ? r.max_evidence_files_per_request : DEFAULTS.maxEvidenceFilesPerRequest,
    maxPermissionDurationHours:
      typeof r.max_permission_duration_hours === 'number' ? r.max_permission_duration_hours : DEFAULTS.maxPermissionDurationHours,
  };
}

export function usePublicSettingsQuery() {
  return useQuery({
    queryKey: ['public-settings'],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_settings');
      if (error) throw error;
      return parsePublicSettings(data as Record<string, unknown>);
    },
  });
}

export function usePublicSettings() {
  const query = usePublicSettingsQuery();
  return query.data ?? DEFAULTS;
}
