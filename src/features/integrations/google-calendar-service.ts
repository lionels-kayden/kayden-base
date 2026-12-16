import "server-only";
import { google } from "googleapis";
import { createAdminClient } from "@/lib/supabase/server";
import { getAuthenticatedGoogleOAuth2Client } from "./google-drive-service";
import { GoogleCalendarSyncOptions } from "./schemas";
import { addDays, subDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

export interface CalendarSyncResult {
  success: boolean;
  isMock: boolean;
  pushedCount: number;
  pulledCount: number;
  message: string;
  errors?: string[];
}

async function getUserTimezone(
  supabase: ReturnType<typeof createAdminClient>,
  userId: string
): Promise<string> {
  const { data } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .single();
  return data?.timezone || DEFAULT_TIMEZONE;
}

function addDaysToIsoDateString(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Pushes local events to user's Google Calendar.
 */
export async function pushEventsToGoogleCalendar(
  userId: string,
  options?: GoogleCalendarSyncOptions
): Promise<{ pushedCount: number; errors: string[] }> {
  const supabase = createAdminClient();
  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);

  if (authRes.isMock || !authRes.client) {
    return { pushedCount: 4, errors: [] };
  }

  const calendar = google.calendar({ version: "v3", auth: authRes.client });
  const tz = await getUserTimezone(supabase, userId);
  const errors: string[] = [];
  let pushedCount = 0;

  // Window: -7 days to +60 days
  const now = new Date();
  const startDate = options?.startDate || subDays(now, 7).toISOString();
  const endDate = options?.endDate || addDays(now, 60).toISOString();

  // 1. Fetch pending / unsynced calendar_events to push
  const { data: events, error: fetchErr } = await supabase
    .from("calendar_events")
    .select("*")
    .eq("user_id", userId)
    .gte("start_time", startDate)
    .lte("start_time", endDate)
    .or("sync_status.neq.synced,google_calendar_event_id.is.null");

  if (fetchErr) {
    return { pushedCount: 0, errors: [`Lỗi đọc danh sách sự kiện: ${fetchErr.message}`] };
  }

  for (const ev of events || []) {
    try {
      let startField: Record<string, string | null>;
      let endField: Record<string, string | null>;

      if (ev.is_all_day) {
        const startYmd = formatInTimeZone(new Date(ev.start_time), tz, "yyyy-MM-dd");
        const endInclusiveYmd = formatInTimeZone(new Date(ev.end_time), tz, "yyyy-MM-dd");
        // Google Calendar all-day end.date is EXCLUSIVE -> +1 day
        const endExclusiveYmd =
          endInclusiveYmd < startYmd
            ? addDaysToIsoDateString(startYmd, 1)
            : addDaysToIsoDateString(endInclusiveYmd, 1);
        startField = { date: startYmd, dateTime: null };
        endField = { date: endExclusiveYmd, dateTime: null };
      } else {
        startField = { dateTime: new Date(ev.start_time).toISOString(), date: null };
        endField = { dateTime: new Date(ev.end_time).toISOString(), date: null };
      }

      const eventPayload: any = {
        summary: ev.title,
        description: ev.description || "",
        location: ev.location || undefined,
        start: startField,
        end: endField,
      };

      if (ev.google_calendar_event_id) {
        try {
          await calendar.events.patch({
            calendarId: "primary",
            eventId: ev.google_calendar_event_id,
            requestBody: eventPayload,
          });
          pushedCount++;
          const { error: updErr } = await supabase
            .from("calendar_events")
            .update({ sync_status: "synced", updated_at: new Date().toISOString() })
            .eq("id", ev.id);
          if (updErr) {
            errors.push(`Lỗi lưu trạng thái sự kiện "${ev.title}": ${updErr.message}`);
          }
          continue;
        } catch (patchErr: any) {
          const status = patchErr?.code || patchErr?.response?.status;
          // If deleted/gone on Google Calendar (404 or 410), re-create it
          if (status !== 404 && status !== 410) {
            errors.push(`Lỗi cập nhật sự kiện "${ev.title}": ${patchErr.message}`);
            continue;
          }
        }
      }

      // Insert new event to Google Calendar (omit null fields for clean insert)
      const insertPayload: any = {
        summary: ev.title,
        description: ev.description || "",
        location: ev.location || undefined,
        start: ev.is_all_day ? { date: startField.date } : { dateTime: startField.dateTime },
        end: ev.is_all_day ? { date: endField.date } : { dateTime: endField.dateTime },
      };

      const insertRes = await calendar.events.insert({
        calendarId: "primary",
        requestBody: insertPayload,
      });

      if (insertRes.data.id) {
        pushedCount++;
        const { error: updErr } = await supabase
          .from("calendar_events")
          .update({
            google_calendar_event_id: insertRes.data.id,
            sync_status: "synced",
            updated_at: new Date().toISOString(),
          })
          .eq("id", ev.id);
        if (updErr) {
          errors.push(`Lỗi lưu mã Google Event cho "${ev.title}": ${updErr.message}`);
        }
      }
    } catch (err: any) {
      errors.push(`Lỗi đồng bộ sự kiện "${ev.title}": ${err.message}`);
    }
  }

  return { pushedCount, errors };
}

/**
 * Pulls events from Google Calendar (with pagination) and merges them into local calendar_events.
 */
export async function pullEventsFromGoogleCalendar(
  userId: string,
  options?: GoogleCalendarSyncOptions
): Promise<{ pulledCount: number; errors: string[] }> {
  const supabase = createAdminClient();
  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);

  if (authRes.isMock || !authRes.client) {
    return { pulledCount: 6, errors: [] };
  }

  const calendar = google.calendar({ version: "v3", auth: authRes.client });
  const tz = await getUserTimezone(supabase, userId);
  const errors: string[] = [];
  let pulledCount = 0;

  const now = new Date();
  const timeMin = options?.startDate || subDays(now, 7).toISOString();
  const timeMax = options?.endDate || addDays(now, 60).toISOString();

  try {
    let pageToken: string | undefined = undefined;
    let pageCount = 0;
    const MAX_PAGES = 20;

    do {
      const listRes: any = await calendar.events.list({
        calendarId: "primary",
        timeMin,
        timeMax,
        singleEvents: true,
        showDeleted: true,
        orderBy: "startTime",
        maxResults: 250,
        pageToken,
      });

      const googleEvents = listRes.data.items || [];
      pageToken = listRes.data.nextPageToken || undefined;
      pageCount++;

      for (const gEvent of googleEvents) {
        if (!gEvent.id) continue;

        // Propagate Google-side cancellation/deletion back to local DB (true 2-way sync)
        if (gEvent.status === "cancelled") {
          const { data: cancelledLocal, error: delErr } = await supabase
            .from("calendar_events")
            .delete()
            .eq("user_id", userId)
            .eq("google_calendar_event_id", gEvent.id)
            .select("id");
          if (delErr) {
            errors.push(`Lỗi xoá sự kiện đã huỷ từ Google (${gEvent.id}): ${delErr.message}`);
          } else if (cancelledLocal && cancelledLocal.length > 0) {
            pulledCount += cancelledLocal.length;
          }
          continue;
        }

        const title = gEvent.summary || "(Không có tiêu đề)";
        const description = gEvent.description || "";
        const location = gEvent.location || null;
        const isAllDay = Boolean(gEvent.start?.date);

        let startTime: string;
        let endTime: string;
        if (isAllDay && gEvent.start?.date) {
          startTime = fromZonedTime(`${gEvent.start.date}T00:00:00.000`, tz).toISOString();
          // Google Calendar end.date is EXCLUSIVE -> subtract 1 day for inclusive local end
          const inclusiveEndYmd = gEvent.end?.date
            ? addDaysToIsoDateString(gEvent.end.date, -1)
            : gEvent.start.date;
          const safeEndYmd =
            inclusiveEndYmd < gEvent.start.date ? gEvent.start.date : inclusiveEndYmd;
          endTime = fromZonedTime(`${safeEndYmd}T23:59:59.999`, tz).toISOString();
        } else {
          startTime = gEvent.start?.dateTime || new Date().toISOString();
          endTime = gEvent.end?.dateTime || startTime;
        }

        // Check if already in DB
        const { data: existing, error: selErr } = await supabase
          .from("calendar_events")
          .select("id")
          .eq("user_id", userId)
          .eq("google_calendar_event_id", gEvent.id)
          .maybeSingle();

        if (selErr) {
          errors.push(`Lỗi kiểm tra sự kiện "${title}": ${selErr.message}`);
          continue;
        }

        if (existing) {
          const { error: updErr } = await supabase
            .from("calendar_events")
            .update({
              title,
              description,
              location,
              start_time: startTime,
              end_time: endTime,
              is_all_day: isAllDay,
              sync_status: "synced",
              updated_at: new Date().toISOString(),
            })
            .eq("id", existing.id);
          if (updErr) {
            errors.push(`Lỗi cập nhật lịch về "${title}": ${updErr.message}`);
            continue;
          }
        } else {
          const { error: insErr } = await supabase.from("calendar_events").insert({
            user_id: userId,
            title,
            description,
            location,
            start_time: startTime,
            end_time: endTime,
            is_all_day: isAllDay,
            color: "#3b82f6",
            google_calendar_event_id: gEvent.id,
            sync_status: "synced",
          });
          if (insErr) {
            errors.push(`Lỗi lưu sự kiện mới "${title}": ${insErr.message}`);
            continue;
          }
        }

        pulledCount++;
      }
    } while (pageToken && pageCount < MAX_PAGES);
  } catch (err: any) {
    errors.push(`Lỗi tải lịch từ Google Calendar: ${err.message}`);
  }

  return { pulledCount, errors };
}

/**
 * Full 2-Way Google Calendar Synchronization controller.
 * Pushes local pending changes BEFORE pulling remote updates so local edits are never clobbered.
 */
export async function syncGoogleCalendar(
  userId: string,
  options?: GoogleCalendarSyncOptions
): Promise<CalendarSyncResult> {
  const direction = options?.direction || "both";
  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);

  if (authRes.isMock || !authRes.client) {
    return {
      success: true,
      isMock: true,
      pushedCount: direction === "pull" ? 0 : 3,
      pulledCount: direction === "push" ? 0 : 5,
      message: "Đã hoàn thành đồng bộ lịch mô phỏng (Google OAuth chưa kích hoạt)",
    };
  }

  const allErrors: string[] = [];
  let totalPushed = 0;
  let totalPulled = 0;

  if (direction === "push" || direction === "both") {
    const pushRes = await pushEventsToGoogleCalendar(userId, options);
    totalPushed = pushRes.pushedCount;
    allErrors.push(...pushRes.errors);
  }

  if (direction === "pull" || direction === "both") {
    const pullRes = await pullEventsFromGoogleCalendar(userId, options);
    totalPulled = pullRes.pulledCount;
    allErrors.push(...pullRes.errors);
  }

  const success = allErrors.length === 0;
  const message = success
    ? `Đồng bộ Google Calendar 2 chiều thành công: Đã đẩy ${totalPushed} sự kiện, đồng bộ ${totalPulled} sự kiện về hệ thống`
    : `Đồng bộ hoàn tất với một số cảnh báo: Đã đẩy ${totalPushed}, tải ${totalPulled}`;

  return {
    success,
    isMock: false,
    pushedCount: totalPushed,
    pulledCount: totalPulled,
    message,
    errors: allErrors.length > 0 ? allErrors : undefined,
  };
}

/**
 * Deletes an event from user's primary Google Calendar when removed locally.
 * Ignores 404/410 (already deleted on Google side).
 */
export async function deleteEventFromGoogleCalendar(
  userId: string,
  googleEventId: string
): Promise<{ success: boolean; isMock?: boolean; error?: string }> {
  if (!googleEventId) return { success: true };

  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);
  if (authRes.isMock || !authRes.client) {
    return { success: true, isMock: true };
  }

  try {
    const calendar = google.calendar({ version: "v3", auth: authRes.client });
    await calendar.events.delete({
      calendarId: "primary",
      eventId: googleEventId,
    });
    return { success: true };
  } catch (err: any) {
    const status = err?.code || err?.response?.status;
    if (status === 404 || status === 410) {
      return { success: true };
    }
    return { success: false, error: err.message || "Không thể xoá sự kiện trên Google Calendar." };
  }
}

