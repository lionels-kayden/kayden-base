import { CRMContactWithInteractions } from "@/types/database.types";
import { differenceInCalendarDays, isValid, parseISO } from "date-fns";

export const LEGACY_CRM_DEMO_SEED_ISO = "2026-11-25T12:00:00.000Z";

export function sanitizeTelegramHandle(raw?: string | null): string {
  return (raw || "").trim().replace(/^@+/, "");
}

export function recomputeCrmCadence(
  contact: CRMContactWithInteractions,
  referenceDate: Date = new Date()
): CRMContactWithInteractions {
  const refIso = contact.last_contacted_at || contact.created_at;
  const parsed = refIso ? parseISO(refIso) : null;
  const daysSinceLastContact =
    parsed && isValid(parsed)
      ? Math.max(0, differenceInCalendarDays(referenceDate, parsed))
      : 0;
  const freq = contact.contact_frequency_days || 30;
  return {
    ...contact,
    daysSinceLastContact,
    isOverdue: daysSinceLastContact > freq,
  };
}

export function generateDemoContacts(
  _baseDate: Date = new Date()
): CRMContactWithInteractions[] {
  return [];
}
