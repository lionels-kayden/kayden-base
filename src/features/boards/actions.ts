"use server";

import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { trashGoogleDriveFile } from "@/features/integrations/google-drive-service";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { uuidSchema } from "@/lib/security/validators";
import {
  ProjectFormData,
  BoardFormData,
  boardSchema,
  ListFormData,
  listSchema,
  CardFormData,
  cardSchema,
  ProjectMemberFormData,
  CardAttachmentFormData,
  cardAttachmentSchema,
} from "./schemas";
import {
  Project,
  ProjectUpdate,
  Board,
  KanbanList,
  KanbanCard,
  CardChecklist,
  CardAttachment,
  CardComment,
  ProjectMemberWithProfile,
  KanbanCardWithDetails,
  BoardLabel,
  ProjectRole,
} from "@/types/database.types";

// =============================================================================
// PROJECTS
// =============================================================================

export async function getProjectsAction(): Promise<{
  success: boolean;
  projects?: Project[];
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, projects: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
        return { success: true, projects: [] };
      }
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: memberProjects, error } = await supabase
      .from("project_members")
      .select("project_id, projects (*)")
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    const projects: Project[] = (memberProjects || [])
      .map((item: any) => item.projects)
      .filter((p: any): p is Project => !!p && !p.is_archived);

    return { success: true, projects };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi tải danh sách dự án." };
  }
}

export async function getProjectByIdAction(projectId: string): Promise<{
  success: boolean;
  project?: Project;
  members?: ProjectMemberWithProfile[];
  boards?: Board[];
  error?: string;
}> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: project, error: pError } = await supabase
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .single();

    if (pError || !project) {
      return { success: false, error: "Không tìm thấy dự án hoặc không có quyền truy cập." };
    }

    const { data: members, error: mError } = await supabase
      .from("project_members")
      .select("*, profile:profiles(id, email, full_name, avatar_url)")
      .eq("project_id", projectId);

    if (mError) {
      return { success: false, error: mError.message };
    }

    const { data: boards, error: bError } = await supabase
      .from("boards")
      .select("*")
      .eq("project_id", projectId)
      .order("position", { ascending: true });

    if (bError) {
      return { success: false, error: bError.message };
    }

    return {
      success: true,
      project: project as Project,
      members: (members || []) as unknown as ProjectMemberWithProfile[],
      boards: (boards || []) as Board[],
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi lấy thông tin dự án." };
  }
}

export async function createProjectAction(data: ProjectFormData): Promise<{
  success: boolean;
  project?: Project;
  error?: string;
}> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // 1. Create project
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .insert({
        owner_id: user.id,
        name: data.name,
        description: data.description || null,
        color: data.color || "#3b82f6",
        currency: data.currency || "VND",
        total_budget: data.total_budget || 0,
        default_hourly_rate: data.default_hourly_rate || 0,
        google_drive_folder_id: data.google_drive_folder_id || null,
        google_calendar_id: data.google_calendar_id || null,
      })
      .select()
      .single();

    if (projectError || !project) {
      return { success: false, error: projectError?.message || "Không thể tạo dự án." };
    }

    // 2. Create default board
    const { data: board } = await supabase
      .from("boards")
      .insert({
        project_id: project.id,
        name: "Bảng chính",
        position: 1000,
        background_style: "default",
      })
      .select()
      .single();

    if (board) {
      // 3. Create default lists
      const defaultLists = [
        { name: "Cần làm", position: 1000, color: "#3b82f6" },
        { name: "Đang thực hiện", position: 2000, color: "#f59e0b" },
        { name: "Kiểm thử", position: 3000, color: "#8b5cf6" },
        { name: "Hoàn thành", position: 4000, color: "#10b981" },
      ];

      await supabase.from("lists").insert(
        defaultLists.map((l) => ({
          board_id: board.id,
          project_id: project.id,
          name: l.name,
          position: l.position,
          color: l.color,
        }))
      );

      // 4. Create default labels
      const defaultLabels = [
        { name: "Khẩn cấp", color: "#ef4444" },
        { name: "Tính năng", color: "#3b82f6" },
        { name: "Sửa lỗi", color: "#f97316" },
        { name: "Thiết kế", color: "#a855f7" },
        { name: "Tài liệu", color: "#10b981" },
      ];

      await supabase.from("board_labels").insert(
        defaultLabels.map((l) => ({
          board_id: board.id,
          name: l.name,
          color: l.color,
        }))
      );
    }

    revalidatePath("/boards");
    return { success: true, project: project as Project };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tạo dự án mới." };
  }
}

export async function updateProjectAction(
  projectId: string,
  data: Partial<ProjectFormData>
): Promise<{ success: boolean; project?: Project; error?: string }> {
  try {
    uuidSchema.parse(projectId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const updatePayload: ProjectUpdate = {
      updated_at: new Date().toISOString(),
    };
    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.color !== undefined) updatePayload.color = data.color;
    if (data.currency !== undefined) updatePayload.currency = data.currency;
    if (data.total_budget !== undefined) updatePayload.total_budget = data.total_budget;
    if (data.default_hourly_rate !== undefined) updatePayload.default_hourly_rate = data.default_hourly_rate;
    if (data.google_drive_folder_id !== undefined) updatePayload.google_drive_folder_id = data.google_drive_folder_id;
    if (data.google_calendar_id !== undefined) updatePayload.google_calendar_id = data.google_calendar_id;

    const { data: project, error } = await supabase
      .from("projects")
      .update(updatePayload)
      .eq("id", projectId)
      .select()
      .single();

    if (error || !project) {
      return { success: false, error: error?.message || "Không thể cập nhật dự án." };
    }

    revalidatePath("/boards");
    return { success: true, project: project as Project };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi cập nhật dự án." };
  }
}

export async function deleteProjectAction(projectId: string): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(projectId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: deletedRows, error } = await supabase
      .from("projects")
      .delete()
      .eq("id", projectId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá dự án này hoặc dự án không tồn tại." };
    }

    revalidatePath("/boards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá dự án." };
  }
}

// =============================================================================
// MEMBERS & HOURLY RATES
// =============================================================================

export async function getProjectMembersAction(projectId: string): Promise<{
  success: boolean;
  members?: ProjectMemberWithProfile[];
  error?: string;
}> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("project_members")
      .select("*, profile:profiles(id, email, full_name, avatar_url)")
      .eq("project_id", projectId);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, members: (data || []) as unknown as ProjectMemberWithProfile[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi lấy danh sách thành viên." };
  }
}

export async function addProjectMemberAction(
  projectId: string,
  data: ProjectMemberFormData
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    if (data.role === "owner") {
      return { success: false, error: "Không thể gán vai trò Chủ sở hữu khi mời thành viên." };
    }

    // Verify caller is owner or admin of this project before looking up profiles via admin client
    const { data: callerMembership } = await supabase
      .from("project_members")
      .select("role")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .single();

    if (!callerMembership || !["owner", "admin"].includes(callerMembership.role)) {
      return { success: false, error: "Chỉ quản trị viên hoặc chủ dự án mới có thể mời thành viên." };
    }

    const adminClient = createAdminClient();
    const { data: targetUser, error: findError } = await adminClient
      .from("profiles")
      .select("id")
      .eq("email", data.email.toLowerCase().trim())
      .single();

    if (findError || !targetUser) {
      return {
        success: false,
        error: `Không tìm thấy tài khoản với email "${data.email}". Người dùng cần đăng ký tài khoản trước.`,
      };
    }

    const { error: insertError } = await supabase.from("project_members").insert({
      project_id: projectId,
      user_id: targetUser.id,
      role: data.role as ProjectRole,
      hourly_rate: data.hourly_rate ?? null,
    });

    if (insertError) {
      if (insertError.code === "23505") {
        return { success: false, error: "Người dùng này đã là thành viên của dự án." };
      }
      return { success: false, error: insertError.message };
    }

    revalidatePath("/boards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi thêm thành viên." };
  }
}

export async function updateProjectMemberAction(
  memberId: string,
  role: ProjectRole,
  hourlyRate: number | null
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(memberId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: existing } = await supabase
      .from("project_members")
      .select("role")
      .eq("id", memberId)
      .single();

    if (existing?.role === "owner" && role !== "owner") {
      return { success: false, error: "Không thể thay đổi vai trò của Chủ sở hữu dự án." };
    }
    if (existing?.role !== "owner" && role === "owner") {
      return { success: false, error: "Không thể nâng cấp thành viên thành Chủ sở hữu." };
    }

    const { data: updatedRows, error } = await supabase
      .from("project_members")
      .update({
        role,
        hourly_rate: hourlyRate,
      })
      .eq("id", memberId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền cập nhật thành viên này hoặc mục không tồn tại." };
    }

    revalidatePath("/boards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật thành viên." };
  }
}

export async function removeProjectMemberAction(memberId: string): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(memberId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: existing } = await supabase
      .from("project_members")
      .select("role")
      .eq("id", memberId)
      .single();

    if (existing?.role === "owner") {
      return { success: false, error: "Không thể xoá Chủ sở hữu khỏi dự án." };
    }

    const { data: deletedRows, error } = await supabase
      .from("project_members")
      .delete()
      .eq("id", memberId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá thành viên này hoặc mục không tồn tại." };
    }

    revalidatePath("/boards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá thành viên khỏi dự án." };
  }
}

// =============================================================================
// BOARDS & LABELS
// =============================================================================

export async function createBoardAction(
  projectId: string,
  data: BoardFormData
): Promise<{ success: boolean; board?: Board; error?: string }> {
  try {
    const supabase = await createClient();

    // Get max position
    const { data: existingBoards } = await supabase
      .from("boards")
      .select("position")
      .eq("project_id", projectId)
      .order("position", { ascending: false })
      .limit(1);

    const nextPosition = existingBoards && existingBoards.length > 0 ? existingBoards[0].position + 1000 : 1000;

    const { data: board, error } = await supabase
      .from("boards")
      .insert({
        project_id: projectId,
        name: data.name,
        position: nextPosition,
        background_style: data.background_style || "default",
        is_starred: data.is_starred || false,
      })
      .select()
      .single();

    if (error || !board) {
      return { success: false, error: error?.message || "Không thể tạo bảng mới." };
    }

    // Default lists
    const defaultLists = [
      { name: "Cần làm", position: 1000, color: "#3b82f6" },
      { name: "Đang thực hiện", position: 2000, color: "#f59e0b" },
      { name: "Hoàn thành", position: 3000, color: "#10b981" },
    ];

    await supabase.from("lists").insert(
      defaultLists.map((l) => ({
        board_id: board.id,
        project_id: projectId,
        name: l.name,
        position: l.position,
        color: l.color,
      }))
    );

    const starterLabels = [
      { name: "Khẩn cấp", color: "#ef4444" },
      { name: "Tính năng", color: "#3b82f6" },
      { name: "Giao diện", color: "#a855f7" },
      { name: "Bảo mật", color: "#10b981" },
    ];
    await supabase.from("board_labels").insert(
      starterLabels.map((lbl) => ({
        board_id: board.id,
        name: lbl.name,
        color: lbl.color,
      }))
    );

    revalidatePath("/boards");
    return { success: true, board: board as Board };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi tạo bảng mới." };
  }
}

export async function updateBoardAction(
  boardId: string,
  rawData: Partial<BoardFormData>
): Promise<{ success: boolean; board?: Board; error?: string }> {
  try {
    uuidSchema.parse(boardId);
    const data = boardSchema.partial().parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const updatePayload: Partial<BoardFormData> = {};
    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.background_style !== undefined) updatePayload.background_style = data.background_style;
    if (data.is_starred !== undefined) updatePayload.is_starred = data.is_starred;

    const { data: board, error } = await supabase
      .from("boards")
      .update(updatePayload)
      .eq("id", boardId)
      .select()
      .single();

    if (error || !board) {
      return { success: false, error: error?.message || "Không thể cập nhật bảng." };
    }

    revalidatePath("/boards");
    return { success: true, board: board as Board };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi cập nhật bảng." };
  }
}

export async function deleteBoardAction(boardId: string): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(boardId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: deletedRows, error } = await supabase
      .from("boards")
      .delete()
      .eq("id", boardId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá bảng này hoặc bảng không tồn tại." };
    }

    revalidatePath("/boards");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá bảng." };
  }
}

export async function getBoardLabelsAction(boardId: string): Promise<{
  success: boolean;
  labels?: BoardLabel[];
  error?: string;
}> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("board_labels").select("*").eq("board_id", boardId);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, labels: (data || []) as BoardLabel[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi lấy nhãn." };
  }
}

export async function createBoardLabelAction(
  boardId: string,
  name: string,
  color: string
): Promise<{ success: boolean; label?: BoardLabel; error?: string }> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("board_labels")
      .insert({ board_id: boardId, name, color })
      .select()
      .single();

    if (error || !data) {
      return { success: false, error: error?.message || "Không thể tạo nhãn." };
    }

    return { success: true, label: data as BoardLabel };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tạo nhãn." };
  }
}

export async function deleteBoardLabelAction(labelId: string): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(labelId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: deletedRows, error } = await supabase
      .from("board_labels")
      .delete()
      .eq("id", labelId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá nhãn này hoặc nhãn không tồn tại." };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá nhãn." };
  }
}

// =============================================================================
// LISTS (KANBAN COLUMNS)
// =============================================================================

export async function getBoardListsAction(boardId: string): Promise<{
  success: boolean;
  lists?: KanbanList[];
  error?: string;
}> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("lists")
      .select("*")
      .eq("board_id", boardId)
      .order("position", { ascending: true });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, lists: (data || []) as KanbanList[] };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi lấy danh sách cột." };
  }
}

export async function createListAction(
  boardId: string,
  projectId: string,
  name: string,
  position?: number
): Promise<{ success: boolean; list?: KanbanList; error?: string }> {
  try {
    const supabase = await createClient();

    let targetPosition = position;
    if (targetPosition === undefined) {
      const { data: lastList } = await supabase
        .from("lists")
        .select("position")
        .eq("board_id", boardId)
        .order("position", { ascending: false })
        .limit(1);

      targetPosition = lastList && lastList.length > 0 ? lastList[0].position + 1000 : 1000;
    }

    const { data: list, error } = await supabase
      .from("lists")
      .insert({
        board_id: boardId,
        project_id: projectId,
        name,
        position: targetPosition,
      })
      .select()
      .single();

    if (error || !list) {
      return { success: false, error: error?.message || "Không thể tạo cột mới." };
    }

    return { success: true, list: list as KanbanList };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi tạo cột." };
  }
}

export async function updateListAction(
  listId: string,
  rawData: Partial<ListFormData>
): Promise<{ success: boolean; list?: KanbanList; error?: string }> {
  try {
    uuidSchema.parse(listId);
    const data = listSchema.partial().parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const updatePayload: Partial<ListFormData> = {};
    if (data.name !== undefined) updatePayload.name = data.name;
    if (data.color !== undefined) updatePayload.color = data.color;
    if (data.wip_limit !== undefined) updatePayload.wip_limit = data.wip_limit;

    const { data: list, error } = await supabase
      .from("lists")
      .update(updatePayload)
      .eq("id", listId)
      .select()
      .single();

    if (error || !list) {
      return { success: false, error: error?.message || "Không thể cập nhật danh sách." };
    }

    return { success: true, list: list as KanbanList };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi cập nhật danh sách." };
  }
}

export async function updateListPositionAction(
  listId: string,
  newPosition: number
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(listId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: updatedRows, error } = await supabase
      .from("lists")
      .update({ position: newPosition })
      .eq("id", listId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền di chuyển danh sách này hoặc mục không tồn tại." };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi cập nhật vị trí danh sách." };
  }
}

export async function deleteListAction(listId: string): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(listId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: deletedRows, error } = await supabase
      .from("lists")
      .delete()
      .eq("id", listId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá danh sách này hoặc mục không tồn tại." };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá danh sách." };
  }
}

// =============================================================================
// CARDS & DETAILS
// =============================================================================

export async function getCardLocationAction(cardId: string): Promise<{
  success: boolean;
  card?: { id: string; board_id: string; project_id: string };
  error?: string;
}> {
  try {
    uuidSchema.parse(cardId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data, error } = await supabase
      .from("cards")
      .select("id, board_id, project_id")
      .eq("id", cardId)
      .maybeSingle();

    if (error || !data) {
      return { success: false, error: error?.message || "Không tìm thấy thẻ." };
    }

    return {
      success: true,
      card: data as { id: string; board_id: string; project_id: string },
    };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tìm vị trí thẻ." };
  }
}

export async function getBoardCardsAction(boardId: string): Promise<{
  success: boolean;
  cards?: KanbanCardWithDetails[];
  error?: string;
}> {
  try {
    const supabase = await createClient();

    // 1. Fetch cards
    const { data: cards, error: cardsError } = await supabase
      .from("cards")
      .select("*")
      .eq("board_id", boardId)
      .order("position", { ascending: true });

    if (cardsError) {
      return { success: false, error: cardsError.message };
    }

    if (!cards || cards.length === 0) {
      return { success: true, cards: [] };
    }

    const cardIds = cards.map((c) => c.id);

    // 2. Fetch assignees with profiles
    const { data: assignees } = await supabase
      .from("card_assignees")
      .select("card_id, user_id, profile:profiles(id, email, full_name, avatar_url)")
      .in("card_id", cardIds);

    // 3. Fetch labels
    const { data: labelLinks } = await supabase
      .from("card_label_links")
      .select("card_id, label:board_labels(*)")
      .in("card_id", cardIds);

    // 4. Fetch checklists
    const { data: checklists } = await supabase
      .from("card_checklists")
      .select("*")
      .in("card_id", cardIds)
      .order("position", { ascending: true });

    // 5. Fetch attachments
    const { data: attachments } = await supabase
      .from("card_attachments")
      .select("*")
      .in("card_id", cardIds)
      .order("created_at", { ascending: false });

    // Group relations by card_id
    const assigneesByCard = new Map<string, any[]>();
    (assignees || []).forEach((a) => {
      const list = assigneesByCard.get(a.card_id) || [];
      list.push(a);
      assigneesByCard.set(a.card_id, list);
    });

    const labelsByCard = new Map<string, BoardLabel[]>();
    (labelLinks || []).forEach((l: any) => {
      if (l.label) {
        const list = labelsByCard.get(l.card_id) || [];
        list.push(l.label);
        labelsByCard.set(l.card_id, list);
      }
    });

    const checklistsByCard = new Map<string, CardChecklist[]>();
    (checklists || []).forEach((c) => {
      const list = checklistsByCard.get(c.card_id) || [];
      list.push(c as CardChecklist);
      checklistsByCard.set(c.card_id, list);
    });

    const attachmentsByCard = new Map<string, CardAttachment[]>();
    (attachments || []).forEach((att) => {
      const list = attachmentsByCard.get(att.card_id) || [];
      list.push(att as CardAttachment);
      attachmentsByCard.set(att.card_id, list);
    });

    const enrichedCards: KanbanCardWithDetails[] = cards.map((c) => ({
      ...(c as KanbanCard),
      assignees: assigneesByCard.get(c.id) || [],
      labels: labelsByCard.get(c.id) || [],
      checklists: checklistsByCard.get(c.id) || [],
      attachments: attachmentsByCard.get(c.id) || [],
    }));

    return { success: true, cards: enrichedCards };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi tải danh sách thẻ." };
  }
}

export async function createCardAction(
  boardId: string,
  listId: string,
  projectId: string,
  title: string,
  priority: "urgent" | "high" | "medium" | "low" = "medium",
  position?: number
): Promise<{ success: boolean; card?: KanbanCardWithDetails; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    let targetPosition = position;
    if (targetPosition === undefined) {
      const { data: lastCard } = await supabase
        .from("cards")
        .select("position")
        .eq("list_id", listId)
        .order("position", { ascending: false })
        .limit(1);

      targetPosition = lastCard && lastCard.length > 0 ? lastCard[0].position + 1000 : 1000;
    }

    const { data: card, error } = await supabase
      .from("cards")
      .insert({
        board_id: boardId,
        list_id: listId,
        project_id: projectId,
        creator_id: user.id,
        title,
        priority,
        position: targetPosition,
      })
      .select()
      .single();

    if (error || !card) {
      return { success: false, error: error?.message || "Không thể tạo thẻ." };
    }

    const newCard: KanbanCardWithDetails = {
      ...(card as KanbanCard),
      assignees: [],
      labels: [],
      checklists: [],
      attachments: [],
    };

    return { success: true, card: newCard };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi tạo thẻ." };
  }
}

export async function updateCardPositionAction(
  cardId: string,
  targetListId: string,
  targetPosition: number
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(cardId);
    uuidSchema.parse(targetListId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: updatedRows, error } = await supabase
      .from("cards")
      .update({
        list_id: targetListId,
        position: targetPosition,
        updated_at: new Date().toISOString(),
      })
      .eq("id", cardId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền di chuyển thẻ này hoặc thẻ không tồn tại." };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi di chuyển thẻ." };
  }
}

export async function updateCardDetailsAction(
  cardId: string,
  rawData: Partial<CardFormData>
): Promise<{ success: boolean; card?: KanbanCard; error?: string }> {
  try {
    uuidSchema.parse(cardId);
    const data = cardSchema.partial().parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const updatePayload: Partial<CardFormData> & { updated_at: string } = {
      updated_at: new Date().toISOString(),
    };
    if (data.title !== undefined) updatePayload.title = data.title;
    if (data.description !== undefined) updatePayload.description = data.description;
    if (data.priority !== undefined) updatePayload.priority = data.priority;
    if (data.due_date !== undefined) updatePayload.due_date = data.due_date;
    if (data.estimated_seconds !== undefined) updatePayload.estimated_seconds = data.estimated_seconds;
    if (data.is_completed !== undefined) updatePayload.is_completed = data.is_completed;

    const { data: card, error } = await supabase
      .from("cards")
      .update(updatePayload)
      .eq("id", cardId)
      .select()
      .single();

    if (error || !card) {
      return { success: false, error: error?.message || "Không thể cập nhật thẻ." };
    }

    return { success: true, card: card as KanbanCard };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật thẻ." };
  }
}

export async function deleteCardAction(
  cardId: string,
  deleteFromDrive = false
): Promise<{
  success: boolean;
  driveFileCount?: number;
  error?: string;
}> {
  try {
    uuidSchema.parse(cardId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    // Check if card has any Google Drive attachments before deletion (card_attachments cascade on DB delete)
    const { data: driveAttachments } = await supabase
      .from("card_attachments")
      .select("id, drive_file_id")
      .eq("card_id", cardId)
      .eq("storage_source", "google_drive");

    const driveCount = driveAttachments ? driveAttachments.length : 0;
    const driveFileIds = (driveAttachments || [])
      .map((a) => a.drive_file_id)
      .filter((id): id is string => Boolean(id));

    // Delete from DB FIRST and verify affected rows so RLS denial/error never orphans trashed Drive files
    const { data: deletedRows, error } = await supabase
      .from("cards")
      .delete()
      .eq("id", cardId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá thẻ này hoặc thẻ không tồn tại." };
    }

    if (deleteFromDrive && driveFileIds.length > 0) {
      await Promise.allSettled(
        driveFileIds.map((fileId) => trashGoogleDriveFile(user.id, fileId))
      );
    }

    return { success: true, driveFileCount: driveCount };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá thẻ." };
  }
}

// =============================================================================
// LIVE STOPWATCH ACTIONS
// =============================================================================

export async function toggleCardStopwatchAction(cardId: string): Promise<{
  success: boolean;
  isRunning?: boolean;
  totalSeconds?: number;
  startedAt?: string | null;
  error?: string;
}> {
  try {
    uuidSchema.parse(cardId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: card, error: fetchError } = await supabase
      .from("cards")
      .select("stopwatch_total_seconds, stopwatch_started_at")
      .eq("id", cardId)
      .single();

    if (fetchError || !card) {
      return { success: false, error: "Không tìm thấy thẻ." };
    }

    const now = new Date();

    if (card.stopwatch_started_at) {
      // Stopwatch is currently running -> STOP IT
      const startedAt = new Date(card.stopwatch_started_at).getTime();
      const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - startedAt) / 1000));
      const newTotal = (card.stopwatch_total_seconds || 0) + elapsedSeconds;

      const { data: updatedRows, error: updateError } = await supabase
        .from("cards")
        .update({
          stopwatch_total_seconds: newTotal,
          stopwatch_started_at: null,
          updated_at: now.toISOString(),
        })
        .eq("id", cardId)
        .select("id");

      if (updateError) {
        return { success: false, error: updateError.message };
      }
      if (!updatedRows || updatedRows.length === 0) {
        return { success: false, error: "Bạn không có quyền bấm giờ thẻ này." };
      }

      return {
        success: true,
        isRunning: false,
        totalSeconds: newTotal,
        startedAt: null,
      };
    } else {
      // Stopwatch is paused -> START IT
      const startedIso = now.toISOString();
      const { data: updatedRows, error: updateError } = await supabase
        .from("cards")
        .update({
          stopwatch_started_at: startedIso,
          updated_at: startedIso,
        })
        .eq("id", cardId)
        .select("id");

      if (updateError) {
        return { success: false, error: updateError.message };
      }
      if (!updatedRows || updatedRows.length === 0) {
        return { success: false, error: "Bạn không có quyền bấm giờ thẻ này." };
      }

      return {
        success: true,
        isRunning: true,
        totalSeconds: card.stopwatch_total_seconds || 0,
        startedAt: startedIso,
      };
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi bật/tắt bấm giờ." };
  }
}

export async function resetCardStopwatchAction(cardId: string): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(cardId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: updatedRows, error } = await supabase
      .from("cards")
      .update({
        stopwatch_total_seconds: 0,
        stopwatch_started_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", cardId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền đặt lại bấm giờ thẻ này." };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi đặt lại bấm giờ." };
  }
}

export async function adjustCardTimeAction(
  cardId: string,
  secondsDelta: number
): Promise<{ success: boolean; newTotalSeconds?: number; error?: string }> {
  try {
    uuidSchema.parse(cardId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: card, error: fetchError } = await supabase
      .from("cards")
      .select("stopwatch_total_seconds")
      .eq("id", cardId)
      .single();

    if (fetchError || !card) {
      return { success: false, error: "Không tìm thấy thẻ." };
    }

    const newTotal = Math.max(0, (card.stopwatch_total_seconds || 0) + secondsDelta);

    const { data: updatedRows, error } = await supabase
      .from("cards")
      .update({
        stopwatch_total_seconds: newTotal,
        updated_at: new Date().toISOString(),
      })
      .eq("id", cardId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền điều chỉnh thời gian thẻ này." };
    }

    return { success: true, newTotalSeconds: newTotal };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi điều chỉnh thời gian." };
  }
}

// =============================================================================
// CHECKLISTS (SUB-TASKS)
// =============================================================================

export async function addCardChecklistAction(
  cardId: string,
  title: string
): Promise<{ success: boolean; checklist?: CardChecklist; error?: string }> {
  try {
    const supabase = await createClient();

    const { data: lastItem } = await supabase
      .from("card_checklists")
      .select("position")
      .eq("card_id", cardId)
      .order("position", { ascending: false })
      .limit(1);

    const position = lastItem && lastItem.length > 0 ? lastItem[0].position + 1000 : 1000;

    const { data, error } = await supabase
      .from("card_checklists")
      .insert({
        card_id: cardId,
        title,
        position,
      })
      .select()
      .single();

    if (error || !data) {
      return { success: false, error: error?.message || "Không thể thêm mục kiểm tra." };
    }

    return { success: true, checklist: data as CardChecklist };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi thêm mục kiểm tra." };
  }
}

export async function toggleCardChecklistAction(
  checklistId: string,
  isCompleted: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(checklistId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: updatedRows, error } = await supabase
      .from("card_checklists")
      .update({ is_completed: isCompleted })
      .eq("id", checklistId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền cập nhật mục kiểm tra này hoặc mục không tồn tại." };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật mục kiểm tra." };
  }
}

export async function deleteCardChecklistAction(checklistId: string): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(checklistId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }
    const { data: deletedRows, error } = await supabase
      .from("card_checklists")
      .delete()
      .eq("id", checklistId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá mục kiểm tra này hoặc mục không tồn tại." };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi xoá mục kiểm tra." };
  }
}

// =============================================================================
// CARD ASSIGNEES & LABELS
// =============================================================================

export async function toggleCardAssigneeAction(
  cardId: string,
  userId: string
): Promise<{ success: boolean; assigned?: boolean; error?: string }> {
  try {
    const supabase = await createClient();

    // Check if already assigned
    const { data: existing } = await supabase
      .from("card_assignees")
      .select("user_id")
      .eq("card_id", cardId)
      .eq("user_id", userId)
      .maybeSingle();

    if (existing) {
      // Remove
      const { error } = await supabase
        .from("card_assignees")
        .delete()
        .eq("card_id", cardId)
        .eq("user_id", userId);

      if (error) return { success: false, error: error.message };
      return { success: true, assigned: false };
    } else {
      // Insert
      const { error } = await supabase.from("card_assignees").insert({
        card_id: cardId,
        user_id: userId,
      });

      if (error) return { success: false, error: error.message };
      return { success: true, assigned: true };
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật người thực hiện." };
  }
}

export async function toggleCardLabelAction(
  cardId: string,
  labelId: string
): Promise<{ success: boolean; linked?: boolean; error?: string }> {
  try {
    const supabase = await createClient();

    const { data: existing } = await supabase
      .from("card_label_links")
      .select("label_id")
      .eq("card_id", cardId)
      .eq("label_id", labelId)
      .maybeSingle();

    if (existing) {
      const { error } = await supabase
        .from("card_label_links")
        .delete()
        .eq("card_id", cardId)
        .eq("label_id", labelId);

      if (error) return { success: false, error: error.message };
      return { success: true, linked: false };
    } else {
      const { error } = await supabase.from("card_label_links").insert({
        card_id: cardId,
        label_id: labelId,
      });

      if (error) return { success: false, error: error.message };
      return { success: true, linked: true };
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi cập nhật nhãn thẻ." };
  }
}

// =============================================================================
// ATTACHMENTS & COMMENTS
// =============================================================================

export async function addCardAttachmentAction(
  cardId: string,
  rawData: CardAttachmentFormData
): Promise<{ success: boolean; attachment?: CardAttachment; error?: string }> {
  try {
    uuidSchema.parse(cardId);
    const data = cardAttachmentSchema.parse(rawData);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const { data: attachment, error } = await supabase
      .from("card_attachments")
      .insert({
        card_id: cardId,
        uploader_id: user.id,
        file_name: data.file_name,
        file_type: data.file_type,
        file_size: data.file_size,
        storage_source: data.storage_source,
        drive_file_id: data.drive_file_id ?? null,
        file_url: data.file_url,
        thumbnail_url: data.thumbnail_url ?? null,
      })
      .select()
      .single();

    if (error || !attachment) {
      return { success: false, error: error?.message || "Không thể đính kèm tệp." };
    }

    return { success: true, attachment: attachment as CardAttachment };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi đính kèm tệp." };
  }
}

export async function deleteCardAttachmentAction(
  attachmentId: string,
  deleteFromDrive = false
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(attachmentId);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    let driveFileIdToTrash: string | null = null;
    if (deleteFromDrive) {
      const { data: att } = await supabase
        .from("card_attachments")
        .select("drive_file_id, storage_source")
        .eq("id", attachmentId)
        .single();
      if (att?.storage_source === "google_drive" && att.drive_file_id) {
        driveFileIdToTrash = att.drive_file_id;
      }
    }

    const { data: deletedRows, error } = await supabase
      .from("card_attachments")
      .delete()
      .eq("id", attachmentId)
      .select("id");

    if (error) {
      return { success: false, error: error.message };
    }
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Bạn không có quyền xoá tệp đính kèm này hoặc tệp không tồn tại." };
    }

    if (driveFileIdToTrash) {
      await trashGoogleDriveFile(user.id, driveFileIdToTrash).catch(() => {});
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi xoá tệp đính kèm." };
  }
}

export async function getCardCommentsAction(cardId: string): Promise<{
  success: boolean;
  comments?: (CardComment & {
    user: { id: string; email: string; full_name: string | null; avatar_url: string | null };
  })[];
  error?: string;
}> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("card_comments")
      .select("*, user:profiles(id, email, full_name, avatar_url)")
      .eq("card_id", cardId)
      .order("created_at", { ascending: true });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, comments: (data || []) as any };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi tải bình luận." };
  }
}

export async function addCardCommentAction(
  cardId: string,
  content: string,
  isActivityLog: boolean = false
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

    const { error } = await supabase.from("card_comments").insert({
      card_id: cardId,
      user_id: user.id,
      content,
      is_activity_log: isActivityLog,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Lỗi khi gửi bình luận." };
  }
}
