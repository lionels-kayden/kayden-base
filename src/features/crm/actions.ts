"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  CreateContactInput,
  createContactSchema,
  UpdateContactInput,
  updateContactSchema,
  CreateInteractionInput,
  createInteractionSchema,
} from "./schemas";
import {
  CRMContact,
  CRMInteraction,
  CRMContactWithInteractions,
} from "@/types/database.types";
import { differenceInCalendarDays, isValid, parseISO } from "date-fns";
import { formatActionError } from "@/lib/security/validators";

export async function getContactsAction(): Promise<{
  success: boolean;
  contacts?: CRMContactWithInteractions[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, contacts: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, contacts: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Fetch contacts with project info
    const { data: contactsData, error: contactsError } = await supabase
      .from("crm_contacts")
      .select(`
        *,
        project:projects (
          id,
          name,
          color
        )
      `)
      .eq("user_id", user.id)
      .order("is_favorite", { ascending: false })
      .order("full_name", { ascending: true });

    if (contactsError) {
      return { success: false, error: contactsError.message };
    }

    if (!contactsData || contactsData.length === 0) {
      return { success: true, contacts: [] };
    }

    const contactIds = contactsData.map((c) => c.id);

    // Fetch interactions for these contacts
    const { data: interactionsData, error: interactionsError } = await supabase
      .from("crm_interactions")
      .select("*")
      .in("contact_id", contactIds)
      .order("interaction_date", { ascending: false });

    if (interactionsError) {
      return { success: false, error: interactionsError.message };
    }

    const interactionsByContact: Record<string, CRMInteraction[]> = {};
    (interactionsData || []).forEach((inter) => {
      if (!interactionsByContact[inter.contact_id]) {
        interactionsByContact[inter.contact_id] = [];
      }
      interactionsByContact[inter.contact_id].push(inter);
    });

    const now = new Date();

    const result: CRMContactWithInteractions[] = contactsData.map((contact: any) => {
      const interactions = interactionsByContact[contact.id] || [];

      // Calculate days since last contacted (or since created for brand-new contacts)
      let daysSinceLastContact = 0;
      const refDateStr = contact.last_contacted_at || contact.created_at;
      if (refDateStr) {
        const parsedRef = parseISO(refDateStr);
        if (isValid(parsedRef)) {
          daysSinceLastContact = Math.max(0, differenceInCalendarDays(now, parsedRef));
        }
      }

      const isOverdue = daysSinceLastContact > contact.contact_frequency_days;

      return {
        ...contact,
        interactions,
        daysSinceLastContact,
        isOverdue,
      };
    });

    return { success: true, contacts: result };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi lấy danh sách liên hệ.") };
  }
}

export async function createContactAction(
  rawInput: CreateContactInput
): Promise<{ success: boolean; contact?: CRMContactWithInteractions; error?: string }> {
  try {
    const validated = createContactSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: newContact, error } = await supabase
      .from("crm_contacts")
      .insert({
        user_id: user.id,
        project_id: validated.project_id || null,
        full_name: validated.full_name,
        relationship: validated.relationship,
        company: validated.company || null,
        role_title: validated.role_title || null,
        email: validated.email || null,
        phone: validated.phone || null,
        telegram_handle: validated.telegram_handle || null,
        birthday: validated.birthday || null,
        contact_frequency_days: validated.contact_frequency_days,
        tags: validated.tags,
        notes_and_preferences: validated.notes_and_preferences || null,
        is_favorite: validated.is_favorite,
      })
      .select(`
        *,
        project:projects (
          id,
          name,
          color
        )
      `)
      .single();

    if (error || !newContact) {
      return { success: false, error: error?.message || "Không thể tạo liên hệ." };
    }

    revalidatePath("/network");
    return {
      success: true,
      contact: {
        ...(newContact as any),
        interactions: [],
        daysSinceLastContact: 0,
        isOverdue: false,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi tạo liên hệ mới.") };
  }
}

export async function updateContactAction(
  rawInput: UpdateContactInput
): Promise<{ success: boolean; error?: string }> {
  try {
    const validated = updateContactSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("crm_contacts")
      .update({
        ...(validated.full_name && { full_name: validated.full_name }),
        ...(validated.relationship && { relationship: validated.relationship }),
        ...(validated.company !== undefined && { company: validated.company || null }),
        ...(validated.role_title !== undefined && { role_title: validated.role_title || null }),
        ...(validated.email !== undefined && { email: validated.email || null }),
        ...(validated.phone !== undefined && { phone: validated.phone || null }),
        ...(validated.telegram_handle !== undefined && {
          telegram_handle: validated.telegram_handle || null,
        }),
        ...(validated.birthday !== undefined && { birthday: validated.birthday || null }),
        ...(validated.contact_frequency_days && {
          contact_frequency_days: validated.contact_frequency_days,
        }),
        ...(validated.tags !== undefined && { tags: validated.tags }),
        ...(validated.notes_and_preferences !== undefined && {
          notes_and_preferences: validated.notes_and_preferences || null,
        }),
        ...(validated.is_favorite !== undefined && { is_favorite: validated.is_favorite }),
        ...(validated.project_id !== undefined && {
          project_id: validated.project_id || null,
        }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", validated.id)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/network");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi cập nhật liên hệ.") };
  }
}

export async function deleteContactAction(
  contactId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { error } = await supabase
      .from("crm_contacts")
      .delete()
      .eq("id", contactId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/network");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa liên hệ.") };
  }
}

export async function logInteractionAction(
  rawInput: CreateInteractionInput
): Promise<{ success: boolean; interaction?: CRMInteraction; error?: string }> {
  try {
    const validated = createInteractionSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Insert interaction
    const { data: newInteraction, error } = await supabase
      .from("crm_interactions")
      .insert({
        contact_id: validated.contact_id,
        user_id: user.id,
        interaction_type: validated.interaction_type,
        summary: validated.summary,
        interaction_date: validated.interaction_date,
        follow_up_date: validated.follow_up_date || null,
      })
      .select()
      .single();

    if (error || !newInteraction) {
      return { success: false, error: error?.message || "Không thể lưu tương tác." };
    }

    // Advance contact's last_contacted_at only if newer than existing (avoid regressing on backdated logs)
    const { data: existingContact } = await supabase
      .from("crm_contacts")
      .select("last_contacted_at")
      .eq("id", validated.contact_id)
      .eq("user_id", user.id)
      .maybeSingle();

    const existingTs = existingContact?.last_contacted_at
      ? new Date(existingContact.last_contacted_at).getTime()
      : 0;
    const incomingTs = new Date(validated.interaction_date).getTime();

    if (!existingContact?.last_contacted_at || incomingTs >= existingTs) {
      await supabase
        .from("crm_contacts")
        .update({
          last_contacted_at: validated.interaction_date,
          updated_at: new Date().toISOString(),
        })
        .eq("id", validated.contact_id)
        .eq("user_id", user.id);
    }

    revalidatePath("/network");
    return { success: true, interaction: newInteraction };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi ghi nhận tương tác.") };
  }
}

export async function updateInteractionAction(
  interactionId: string,
  rawInput: {
    interaction_type?: CreateInteractionInput["interaction_type"];
    summary?: string;
    interaction_date?: string;
    follow_up_date?: string | null;
  }
): Promise<{ success: boolean; interaction?: CRMInteraction; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const updatePayload: {
      interaction_type?: CreateInteractionInput["interaction_type"];
      summary?: string;
      interaction_date?: string;
      follow_up_date?: string | null;
    } = {};
    if (rawInput.interaction_type !== undefined) {
      updatePayload.interaction_type = rawInput.interaction_type;
    }
    if (rawInput.summary !== undefined) {
      const trimmed = rawInput.summary.trim();
      if (!trimmed) return { success: false, error: "Nội dung tương tác không được trống." };
      updatePayload.summary = trimmed;
    }
    if (rawInput.interaction_date !== undefined) {
      updatePayload.interaction_date = rawInput.interaction_date;
    }
    if (rawInput.follow_up_date !== undefined) {
      updatePayload.follow_up_date = rawInput.follow_up_date || null;
    }

    const { data: updated, error } = await supabase
      .from("crm_interactions")
      .update(updatePayload)
      .eq("id", interactionId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || "Không thể cập nhật tương tác." };
    }

    revalidatePath("/network");
    return { success: true, interaction: updated as CRMInteraction };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi cập nhật tương tác.") };
  }
}

export async function deleteInteractionAction(
  interactionId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: deleted, error } = await supabase
      .from("crm_interactions")
      .delete()
      .eq("id", interactionId)
      .eq("user_id", user.id)
      .select("contact_id")
      .maybeSingle();

    if (error) {
      return { success: false, error: error.message };
    }

    if (deleted?.contact_id) {
      const { data: latest } = await supabase
        .from("crm_interactions")
        .select("interaction_date")
        .eq("contact_id", deleted.contact_id)
        .eq("user_id", user.id)
        .order("interaction_date", { ascending: false })
        .limit(1)
        .maybeSingle();

      await supabase
        .from("crm_contacts")
        .update({
          last_contacted_at: latest?.interaction_date || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", deleted.contact_id)
        .eq("user_id", user.id);
    }

    revalidatePath("/network");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa tương tác.") };
  }
}

