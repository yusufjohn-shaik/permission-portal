// register-account
// Public self-registration by roll number / employee ID. Validates the portal
// ID against the roster, then creates a confirmed Supabase Auth user through
// the Admin API with the deterministic internal identifier
// `<portal-id>@portal.internal`. The database onboarding trigger remains the
// authority for roster eligibility, profile creation, roles and roster claims.

import {
  errorResponse,
  handlePreflight,
  HttpError,
  jsonResponse,
  readJsonBody,
  toErrorResponse,
} from '../_shared/http.ts';
import { createServiceClient } from '../_shared/supabase.ts';
import {
  DEFAULT_PORTAL_PASSWORD,
  normalizePortalId,
  portalAuthEmail,
  validatePortalId,
} from '../_shared/portal-identity.ts';

interface Eligibility {
  eligible?: boolean;
  account_type?: 'student' | 'staff' | null;
  full_name?: string | null;
  reason?: string | null;
}

Deno.serve(async (request) => {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  try {
    if (request.method !== 'POST') return errorResponse('Method not allowed.', 405, 'METHOD_NOT_ALLOWED');

    const body = await readJsonBody(request);
    const portalId = normalizePortalId(body.portal_id);
    const validation = validatePortalId(portalId);
    if (!validation.valid) {
      return errorResponse(validation.message ?? 'Enter a valid roll number or employee ID.', 400, 'INVALID_PORTAL_ID');
    }

    const password =
      typeof body.password === 'string' && body.password.length > 0 ? body.password : DEFAULT_PORTAL_PASSWORD;
    if (password.length < 8) {
      return errorResponse('Choose a password with at least 8 characters.', 400, 'WEAK_PASSWORD');
    }
    if (password.length > 72) {
      return errorResponse('Choose a password with at most 72 characters.', 400, 'PASSWORD_TOO_LONG');
    }

    const service = createServiceClient();

    const { data: eligibilityData, error: eligibilityError } = await service.rpc('check_portal_id_eligibility', {
      p_identifier: portalId,
    });
    if (eligibilityError) {
      console.error('register-account eligibility check failed', eligibilityError);
      throw new HttpError('Could not verify this ID right now. Please try again.', 500, 'DB_ERROR');
    }
    const eligibility = (eligibilityData ?? {}) as Eligibility;
    if (!eligibility.eligible) {
      return errorResponse(
        eligibility.reason ?? 'This roll number or employee ID is not eligible for registration.',
        409,
        'NOT_ELIGIBLE',
      );
    }

    const email = portalAuthEmail(portalId);
    const { data: created, error: createError } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { portal_id: portalId },
    });
    if (createError || !created?.user) {
      const message = createError?.message ?? '';
      console.error('register-account createUser failed', createError);
      if (/already|registered|exists|claimed/i.test(message)) {
        return errorResponse('An account has already been created for this ID. Try signing in instead.', 409, 'ALREADY_REGISTERED');
      }
      if (/roster|restricted/i.test(message)) {
        return errorResponse(message || 'This ID is not eligible for registration.', 409, 'NOT_ELIGIBLE');
      }
      return errorResponse('Could not create the account right now. Please try again.', 500, 'CREATE_FAILED');
    }

    return jsonResponse(
      {
        ok: true,
        portal_id: portalId,
        account_type: eligibility.account_type ?? null,
        full_name: eligibility.full_name ?? null,
      },
      201,
    );
  } catch (error) {
    return toErrorResponse(error);
  }
});
