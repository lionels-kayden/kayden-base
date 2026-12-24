"use client";

import { useState, useEffect, useMemo, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  peekStoredItem,
  isWorkspaceBlankMode,
} from "@/lib/offline/local-persistence";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { useI18n } from "@/lib/i18n/locale-store";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import { useAuthUser } from "@/features/auth/hooks/use-auth-user";
import { enqueueOfflineMutation } from "@/lib/offline/sync-engine";
import { getProjectsAction } from "@/features/boards/actions";
import { Button } from "@/components/ui/button";
import {
  CRMContactsBoard,
  CRMContactModal,
  getContactsAction,
  createContactAction,
  updateContactAction,
  deleteContactAction,
  logInteractionAction,
  updateInteractionAction,
  deleteInteractionAction,
  CreateContactInput,
  CreateInteractionInput,
} from "@/features/crm";
import {
  generateDemoContacts,
  LEGACY_CRM_DEMO_SEED_ISO,
  recomputeCrmCadence,
} from "@/features/crm/demo-seed";
import { CRMContactWithInteractions, Project } from "@/types/database.types";
import { Users, Plus } from "lucide-react";
import { toast } from "sonner";
import { differenceInCalendarDays, isValid, parseISO } from "date-fns";

function NetworkCrmPageContent() {
  const isDemo = isLocalDemoMode();
  const { user } = useAuthUser();
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlContactId = searchParams.get("contactId");

  const cachedNetwork = useMemo(
    () =>
      !isDemo
        ? getWorkspaceCache<{
            contacts: CRMContactWithInteractions[];
            projects: Pick<Project, "id" | "name" | "color">[];
          }>(user?.id, "network")
        : undefined,
    [isDemo, user?.id]
  );

  const [pendingDeepLinkId, setPendingDeepLinkId] = useState<string | null>(urlContactId);
  const [projects, setProjects] = useState<Pick<Project, "id" | "name" | "color">[]>(
    () => cachedNetwork?.projects ?? []
  );
  const [contactModalOpen, setContactModalOpen] = useState(false);

  // CRM State: persistent localStorage in demo mode, pure React state in production
  const [demoContacts, setDemoContacts] = useLocalPersistentState<CRMContactWithInteractions[]>(
    DEMO_STORAGE_KEYS.CRM_CONTACTS,
    () =>
      isLocalDemoMode() && !isWorkspaceBlankMode()
        ? generateDemoContacts(new Date(LEGACY_CRM_DEMO_SEED_ISO))
        : []
  );
  const [prodContacts, setProdContacts] = useState<CRMContactWithInteractions[]>(
    () => cachedNetwork?.contacts ?? []
  );
  const contacts = isDemo ? demoContacts : prodContacts;
  const setContacts = isDemo ? setDemoContacts : setProdContacts;
  const [referenceDate, setReferenceDate] = useState<Date>(
    () => new Date(LEGACY_CRM_DEMO_SEED_ISO)
  );

  // Sync live referenceDate & re-anchor unmodified stock 2026-11-25 demo contacts to today
  useEffect(() => {
    const now = new Date();
    setReferenceDate(now);

    if (!isDemo || demoContacts.length === 0) return;

    const isUntouchedLegacyStock =
      demoContacts.length === 4 &&
      demoContacts.every(
        (c) =>
          c.updated_at === LEGACY_CRM_DEMO_SEED_ISO &&
          c.created_at !== LEGACY_CRM_DEMO_SEED_ISO
      );

    if (isUntouchedLegacyStock) {
      setDemoContacts(generateDemoContacts(now));
    }
  }, [isDemo, demoContacts, setDemoContacts]);

  const liveContacts = useMemo(
    () => contacts.map((c) => recomputeCrmCadence(c, referenceDate)),
    [contacts, referenceDate]
  );

  useEffect(() => {
    if (urlContactId) {
      setPendingDeepLinkId(urlContactId);
    }
  }, [urlContactId]);

  // Clean ?contactId=... from URL once matched so reloading or closing modal does not re-open it
  useEffect(() => {
    if (!urlContactId) return;
    if (contacts.some((c) => c.id === urlContactId)) {
      router.replace("/network", { scroll: false });
    }
  }, [urlContactId, contacts, router]);

  // Load linked projects + contacts (in Supabase mode)
  useEffect(() => {
    if (isDemo) {
      const demoProjects = peekStoredItem<Project[]>(DEMO_STORAGE_KEYS.BOARDS_PROJECTS, []);
      setProjects(demoProjects.map((p) => ({ id: p.id, name: p.name, color: p.color })));
      return;
    }

    const cachedNet =
      getWorkspaceCache<{
        contacts: CRMContactWithInteractions[];
        projects: Pick<Project, "id" | "name" | "color">[];
      }>(user?.id, "network") ??
      readWorkspaceDiskCache<{
        contacts: CRMContactWithInteractions[];
        projects: Pick<Project, "id" | "name" | "color">[];
      }>(user?.id, "network");
    if (cachedNet) {
      setProdContacts(cachedNet.contacts);
      setProjects(cachedNet.projects);
    }

    async function loadNetworkData() {
      const [contactsRes, projectsRes] = await Promise.allSettled([
        getContactsAction(),
        getProjectsAction(),
      ]);

      const existingNet = getWorkspaceCache<{
        contacts: CRMContactWithInteractions[];
        projects: Pick<Project, "id" | "name" | "color">[];
      }>(user?.id, "network");
      let loadedContacts = existingNet?.contacts ?? [];
      let loadedProjects = existingNet?.projects ?? [];

      if (contactsRes.status === "fulfilled") {
        if (contactsRes.value.success) {
          loadedContacts = contactsRes.value.contacts || [];
          setProdContacts(loadedContacts);
        } else if (contactsRes.value.error) {
          toast.error(contactsRes.value.error);
        }
      } else {
        toast.error("Không thể tải danh sách liên hệ CRM.");
      }

      if (projectsRes.status === "fulfilled" && projectsRes.value.success && projectsRes.value.projects) {
        loadedProjects = projectsRes.value.projects.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
        }));
        setProjects(loadedProjects);
      }

      setWorkspaceCache(user?.id, "network", {
        contacts: loadedContacts,
        projects: loadedProjects,
      });
    }

    loadNetworkData();
  }, [isDemo, user?.id]);

  // Ensure body scroll is unlocked and viewport starts at top on mount
  useEffect(() => {
    document.body.style.overflow = "";
    window.scrollTo({ top: 0 });
  }, []);

  const handleSaveContact = async (
    data: CreateContactInput,
    contactId?: string
  ): Promise<boolean> => {
    const resolvedProject = data.project_id
      ? projects.find((p) => p.id === data.project_id) ?? null
      : null;

    if (isDemo) {
      if (contactId) {
        setContacts((prev) =>
          prev.map((c) => {
            if (c.id !== contactId) return c;
            const nextFreq = data.contact_frequency_days || c.contact_frequency_days;
            return {
              ...c,
              ...data,
              project: resolvedProject,
              contact_frequency_days: nextFreq,
              isOverdue: c.daysSinceLastContact > nextFreq,
              updated_at: new Date().toISOString(),
            };
          })
        );
        toast.success("Đã cập nhật liên hệ!");
      } else {
        const newContact: CRMContactWithInteractions = {
          id: `contact-${Date.now()}`,
          user_id: "demo-user",
          project_id: data.project_id || null,
          project: resolvedProject,
          full_name: data.full_name,
          relationship: data.relationship,
          company: data.company || null,
          role_title: data.role_title || null,
          email: data.email || null,
          phone: data.phone || null,
          telegram_handle: data.telegram_handle || null,
          birthday: data.birthday || null,
          contact_frequency_days: data.contact_frequency_days,
          last_contacted_at: null,
          tags: data.tags,
          notes_and_preferences: data.notes_and_preferences || null,
          is_favorite: data.is_favorite,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          daysSinceLastContact: 0,
          isOverdue: false,
          interactions: [],
        };
        setContacts((prev) => [newContact, ...prev]);
        toast.success("Đã thêm liên hệ mới!");
      }
      return true;
    }

    if (!isDemo && typeof navigator !== "undefined" && !navigator.onLine) {
      const offlineNow = new Date().toISOString();
      if (contactId) {
        setContacts((prev) =>
          prev.map((c) => {
            if (c.id !== contactId) return c;
            const nextFreq = data.contact_frequency_days || c.contact_frequency_days;
            return {
              ...c,
              ...data,
              project: resolvedProject,
              contact_frequency_days: nextFreq,
              isOverdue: c.daysSinceLastContact > nextFreq,
              updated_at: offlineNow,
            };
          })
        );
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "crm_contacts",
          action: "UPDATE",
          entityId: contactId,
          payload: { ...data, updated_at: offlineNow },
        });
      } else {
        const offlineContactId = crypto.randomUUID();
        const offlineContact: CRMContactWithInteractions = {
          id: offlineContactId,
          user_id: user?.id || "",
          project_id: data.project_id || null,
          project: resolvedProject,
          full_name: data.full_name,
          relationship: data.relationship,
          company: data.company || null,
          role_title: data.role_title || null,
          email: data.email || null,
          phone: data.phone || null,
          telegram_handle: data.telegram_handle || null,
          birthday: data.birthday || null,
          contact_frequency_days: data.contact_frequency_days,
          last_contacted_at: null,
          tags: data.tags,
          notes_and_preferences: data.notes_and_preferences || null,
          is_favorite: data.is_favorite,
          created_at: offlineNow,
          updated_at: offlineNow,
          daysSinceLastContact: 0,
          isOverdue: false,
          interactions: [],
        };
        setContacts((prev) => [offlineContact, ...prev]);
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "crm_contacts",
          action: "INSERT",
          entityId: offlineContactId,
          payload: offlineContact as unknown as Record<string, unknown>,
        });
      }
      toast.info("Đang ngoại tuyến — đã lưu liên hệ vào hàng đợi đồng bộ!");
      return true;
    }

    try {
      if (contactId) {
        const res = await updateContactAction({ id: contactId, ...data });
        if (res.success) {
          toast.success("Đã cập nhật liên hệ!");
          setContacts((prev) =>
            prev.map((c) => {
              if (c.id !== contactId) return c;
              const nextFreq = data.contact_frequency_days || c.contact_frequency_days;
              return {
                ...c,
                ...data,
                project: resolvedProject,
                contact_frequency_days: nextFreq,
                isOverdue: c.daysSinceLastContact > nextFreq,
                updated_at: new Date().toISOString(),
              };
            })
          );
          return true;
        }
        toast.error(res.error || "Không thể cập nhật liên hệ.");
        return false;
      } else {
        const res = await createContactAction(data);
        if (res.success && res.contact) {
          toast.success("Đã thêm liên hệ mới!");
          setContacts((prev) => [
            { ...res.contact!, project: res.contact!.project ?? resolvedProject },
            ...prev,
          ]);
          return true;
        }
        toast.error(res.error || "Không thể thêm liên hệ mới.");
        return false;
      }
    } catch {
      toast.error("Lỗi kết nối khi lưu liên hệ.");
      return false;
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!confirm("Bạn có chắc chắn muốn xóa liên hệ này?")) return;

    if (isDemo) {
      setContacts((prev) => prev.filter((c) => c.id !== contactId));
      toast.success("Đã xóa liên hệ!");
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setContacts((prev) => prev.filter((c) => c.id !== contactId));
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "crm_contacts",
        action: "DELETE",
        entityId: contactId,
        payload: {},
      });
      toast.info("Đang ngoại tuyến — đã xếp thao tác xóa vào hàng đợi đồng bộ!");
      return;
    }

    try {
      const res = await deleteContactAction(contactId);
      if (res.success) {
        setContacts((prev) => prev.filter((c) => c.id !== contactId));
        toast.success("Đã xóa liên hệ!");
      } else {
        toast.error(res.error || "Không thể xóa liên hệ.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa liên hệ.");
    }
  };

  const handleLogInteraction = async (input: CreateInteractionInput): Promise<boolean> => {
    let newInteraction = {
      id: `inter-${Date.now()}`,
      contact_id: input.contact_id,
      user_id: "demo-user",
      interaction_type: input.interaction_type,
      summary: input.summary,
      interaction_date: input.interaction_date,
      follow_up_date: input.follow_up_date || null,
      created_at: new Date().toISOString(),
    };

    if (!isDemo) {
      try {
        const res = await logInteractionAction(input);
        if (!res.success || !res.interaction) {
          toast.error(res.error || "Không thể ghi nhận tương tác.");
          return false;
        }
        newInteraction = res.interaction;
      } catch {
        toast.error("Lỗi kết nối khi ghi nhận tương tác.");
        return false;
      }
    }

    const now = new Date();

    setContacts((prev) =>
      prev.map((c) => {
        if (c.id !== input.contact_id) return c;

        const mergedInteractions = [newInteraction, ...c.interactions].sort(
          (a, b) =>
            new Date(b.interaction_date).getTime() - new Date(a.interaction_date).getTime()
        );

        const existingTs = c.last_contacted_at ? new Date(c.last_contacted_at).getTime() : 0;
        const incomingTs = new Date(newInteraction.interaction_date).getTime();
        const latestContactedAt =
          !c.last_contacted_at || incomingTs >= existingTs
            ? newInteraction.interaction_date
            : c.last_contacted_at;

        const parsedLatest = parseISO(latestContactedAt);
        const daysSinceLastContact = isValid(parsedLatest)
          ? Math.max(0, differenceInCalendarDays(now, parsedLatest))
          : 0;

        return {
          ...c,
          last_contacted_at: latestContactedAt,
          daysSinceLastContact,
          isOverdue: daysSinceLastContact > c.contact_frequency_days,
          interactions: mergedInteractions,
        };
      })
    );

    toast.success("Đã ghi nhận tương tác thành công!");
    return true;
  };

  const handleUpdateInteraction = async (
    interactionId: string,
    contactId: string,
    data: {
      interaction_type?: CreateInteractionInput["interaction_type"];
      summary?: string;
      follow_up_date?: string | null;
    }
  ): Promise<boolean> => {
    if (!isDemo) {
      try {
        const res = await updateInteractionAction(interactionId, data);
        if (!res.success) {
          toast.error(res.error || "Không thể cập nhật tương tác.");
          return false;
        }
      } catch {
        toast.error("Lỗi kết nối khi cập nhật tương tác.");
        return false;
      }
    }

    setContacts((prev) =>
      prev.map((c) => {
        if (c.id !== contactId) return c;
        return {
          ...c,
          interactions: c.interactions.map((inter) =>
            inter.id === interactionId
              ? {
                  ...inter,
                  ...(data.interaction_type !== undefined
                    ? { interaction_type: data.interaction_type }
                    : {}),
                  ...(data.summary !== undefined ? { summary: data.summary } : {}),
                  ...(data.follow_up_date !== undefined
                    ? { follow_up_date: data.follow_up_date }
                    : {}),
                }
              : inter
          ),
        };
      })
    );
    toast.success("Đã cập nhật nhật ký tương tác!");
    return true;
  };

  const handleDeleteInteraction = async (interactionId: string, contactId: string) => {
    if (!isDemo) {
      try {
        const res = await deleteInteractionAction(interactionId);
        if (!res.success) {
          toast.error(res.error || "Không thể xóa tương tác.");
          return;
        }
      } catch {
        toast.error("Lỗi kết nối khi xóa tương tác.");
        return;
      }
    }

    const now = new Date();
    setContacts((prev) =>
      prev.map((c) => {
        if (c.id !== contactId) return c;
        const remaining = c.interactions.filter((i) => i.id !== interactionId);
        const latest = remaining[0]?.interaction_date || null;
        const parsedLatest = latest ? parseISO(latest) : null;
        const daysSinceLastContact =
          parsedLatest && isValid(parsedLatest)
            ? Math.max(0, differenceInCalendarDays(now, parsedLatest))
            : Math.max(0, differenceInCalendarDays(now, parseISO(c.created_at)));
        return {
          ...c,
          last_contacted_at: latest,
          daysSinceLastContact,
          isOverdue: daysSinceLastContact > c.contact_frequency_days,
          interactions: remaining,
        };
      })
    );
    toast.success("Đã xóa bản ghi tương tác!");
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto animate-in fade-in-50 duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-violet-500/10 text-violet-500 flex items-center justify-center shrink-0 border border-violet-500/20">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {t.pages.network.title}
            </h1>
            <p className="text-muted-foreground mt-0.5 text-sm">
              {t.pages.network.subtitle}
            </p>
          </div>
        </div>

        <Button
          onClick={() => setContactModalOpen(true)}
          className="gap-1.5 justify-center shadow-sm bg-blue-600 hover:bg-blue-700 text-white self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          <span>{t.pages.network.createBtn}</span>
        </Button>
      </div>

      {/* CRM Contacts Board */}
      <CRMContactsBoard
        contacts={liveContacts}
        projects={projects}
        initialSelectedContactId={pendingDeepLinkId}
        onSaveContact={handleSaveContact}
        onDeleteContact={handleDeleteContact}
        onLogInteraction={handleLogInteraction}
        onUpdateInteraction={handleUpdateInteraction}
        onDeleteInteraction={handleDeleteInteraction}
      />

      {/* Create Contact Modal Triggered from Header */}
      <CRMContactModal
        open={contactModalOpen}
        onOpenChange={setContactModalOpen}
        projects={projects}
        onSave={handleSaveContact}
      />
    </div>
  );
}

export default function NetworkCrmPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
          Đang tải Network & CRM...
        </div>
      }
    >
      <NetworkCrmPageContent />
    </Suspense>
  );
}
