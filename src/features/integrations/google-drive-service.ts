import "server-only";
import { Readable } from "node:stream";
import { google } from "googleapis";
import { createAdminClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { DriveFolderCategory, UserDriveFolder, Database } from "@/types/database.types";

export interface GoogleAuthResolution {
  client: any | null;
  isMock: boolean;
  connectedEmail?: string | null;
  reason?: string;
}

export interface DriveFolderTreeItem {
  id: string;
  category: DriveFolderCategory;
  name: string;
  driveFolderId: string;
  parentDriveFolderId: string | null;
  webViewLink: string | null;
  projectId?: string | null;
  children?: DriveFolderTreeItem[];
}

/**
 * Resolves an authenticated Google OAuth2 client using decrypted tokens from Supabase.
 * Automatically handles token refreshing and credential updates.
 */
export async function getAuthenticatedGoogleOAuth2Client(
  userId: string
): Promise<GoogleAuthResolution> {
  const supabase = createAdminClient();

  const { data: tokenRow, error } = await supabase
    .from("user_google_tokens")
    .select("*")
    .eq("user_id", userId)
    .single();

  if (error || !tokenRow || !tokenRow.encrypted_refresh_token || !tokenRow.is_valid) {
    return {
      client: null,
      isMock: true,
      reason: "Chưa kết nối tài khoản Google hoặc quyền truy cập đã hết hạn",
    };
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return {
      client: null,
      isMock: true,
      reason: "Chưa cấu hình GOOGLE_CLIENT_ID hoặc GOOGLE_CLIENT_SECRET trên hệ thống",
      connectedEmail: tokenRow.connected_email,
    };
  }

  try {
    const tokenAad = `user_google_tokens:${userId}`;
    const refreshToken = decryptSecret(tokenRow.encrypted_refresh_token, tokenAad);
    let accessToken = tokenRow.encrypted_access_token
      ? decryptSecret(tokenRow.encrypted_access_token, tokenAad)
      : undefined;

    const oauth2Client = new google.auth.OAuth2(
      clientId,
      clientSecret,
      process.env.NEXT_PUBLIC_APP_URL
        ? `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/callback`
        : undefined
    );

    const expiryMs = tokenRow.expires_at
      ? new Date(tokenRow.expires_at).getTime()
      : undefined;

    oauth2Client.setCredentials({
      refresh_token: refreshToken,
      access_token: accessToken,
      expiry_date: expiryMs && !isNaN(expiryMs) ? expiryMs : undefined,
    });

    // Update tokens automatically if rotated
    oauth2Client.on("tokens", async (tokens) => {
      try {
        const updatePayload: Database["public"]["Tables"]["user_google_tokens"]["Update"] = {
          updated_at: new Date().toISOString(),
        };
        if (tokens.access_token) {
          updatePayload.encrypted_access_token = encryptSecret(tokens.access_token, tokenAad);
        }
        if (tokens.refresh_token) {
          updatePayload.encrypted_refresh_token = encryptSecret(tokens.refresh_token, tokenAad);
        }
        if (tokens.expiry_date) {
          updatePayload.expires_at = new Date(tokens.expiry_date).toISOString();
        }
        await supabase
          .from("user_google_tokens")
          .update(updatePayload)
          .eq("user_id", userId);
      } catch (err) {
        console.error("[GoogleDriveService] Error persisting refreshed tokens:", err);
      }
    });

    // Proactively refresh if missing or expiring within 5 minutes
    if (!accessToken || !expiryMs || expiryMs < Date.now() + 5 * 60 * 1000) {
      try {
        const refreshed = await oauth2Client.getAccessToken();
        if (refreshed?.token && refreshed.token !== accessToken) {
          await supabase
            .from("user_google_tokens")
            .update({
              encrypted_access_token: encryptSecret(refreshed.token, tokenAad),
              expires_at: oauth2Client.credentials.expiry_date
                ? new Date(oauth2Client.credentials.expiry_date).toISOString()
                : new Date(Date.now() + 50 * 60 * 1000).toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("user_id", userId);
        }
      } catch (refreshErr: any) {
        const errText = String(refreshErr?.message || refreshErr?.response?.data?.error || "");
        if (errText.toLowerCase().includes("invalid_grant")) {
          await supabase
            .from("user_google_tokens")
            .update({ is_valid: false, updated_at: new Date().toISOString() })
            .eq("user_id", userId);
          return {
            client: null,
            isMock: true,
            reason: "Phiên kết nối Google đã hết hạn hoặc bị thu hồi. Vui lòng kết nối lại.",
            connectedEmail: tokenRow.connected_email,
          };
        }
        throw refreshErr;
      }
    }

    return {
      client: oauth2Client,
      isMock: false,
      connectedEmail: tokenRow.connected_email,
    };
  } catch (err: any) {
    console.warn("[GoogleDriveService] Failed to decrypt/refresh Google token:", err.message);
    return {
      client: null,
      isMock: true,
      reason: `Lỗi xác thực Google OAuth: ${err.message}`,
      connectedEmail: tokenRow.connected_email,
    };
  }
}

/**
 * Safely persists a user_drive_folders record (handles nullable project_id cleanly
 * on both NULLS NOT DISTINCT constraints and legacy expression indexes).
 */
async function upsertDriveFolderRecord(
  supabase: ReturnType<typeof createAdminClient>,
  record: {
    user_id: string;
    project_id: string | null;
    folder_category: DriveFolderCategory;
    google_drive_folder_id: string;
    folder_name: string;
    parent_drive_folder_id: string | null;
    web_view_link: string | null;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  let query = supabase
    .from("user_drive_folders")
    .select("id")
    .eq("user_id", record.user_id)
    .eq("folder_category", record.folder_category);

  query = record.project_id
    ? query.eq("project_id", record.project_id)
    : query.is("project_id", null);

  const { data: existing, error: selErr } = await query.maybeSingle();
  if (selErr) {
    throw new Error(`Lỗi đọc bảng user_drive_folders: ${selErr.message}`);
  }

  if (existing?.id) {
    const { error: updErr } = await supabase
      .from("user_drive_folders")
      .update({
        google_drive_folder_id: record.google_drive_folder_id,
        folder_name: record.folder_name,
        parent_drive_folder_id: record.parent_drive_folder_id,
        web_view_link: record.web_view_link,
        updated_at: nowIso,
      })
      .eq("id", existing.id);
    if (updErr) {
      throw new Error(`Lỗi cập nhật thư mục Drive "${record.folder_name}": ${updErr.message}`);
    }
  } else {
    const { error: insErr } = await supabase.from("user_drive_folders").insert({
      ...record,
      updated_at: nowIso,
    });
    if (insErr) {
      throw new Error(`Lỗi lưu thư mục Drive "${record.folder_name}": ${insErr.message}`);
    }
  }
}

/**
 * Searches or creates a Google Drive folder under a specified parent folder.
 */
async function findOrCreateDriveFolder(
  driveClient: any,
  name: string,
  parentId?: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  try {
    const escapedName = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    let query = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapedName}' and trashed = false`;
    if (parentId) {
      const escapedParent = parentId.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      query += ` and '${escapedParent}' in parents`;
    }

    const searchRes = await driveClient.files.list({
      q: query,
      fields: "files(id, name, webViewLink)",
      spaces: "drive",
      pageSize: 1,
    });

    if (searchRes.data.files && searchRes.data.files.length > 0) {
      const existing = searchRes.data.files[0];
      return {
        id: existing.id!,
        name: existing.name!,
        webViewLink: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
      };
    }

    // Create new folder
    const createRes = await driveClient.files.create({
      requestBody: {
        name,
        mimeType: "application/vnd.google-apps.folder",
        parents: parentId ? [parentId] : undefined,
      },
      fields: "id, name, webViewLink",
    });

    return {
      id: createRes.data.id!,
      name: createRes.data.name!,
      webViewLink: createRes.data.webViewLink || `https://drive.google.com/drive/folders/${createRes.data.id}`,
    };
  } catch (err: any) {
    console.error(`[GoogleDriveService] Error finding/creating folder ${name}:`, err);
    throw new Error(`Không thể khởi tạo thư mục Drive "${name}": ${err.message}`);
  }
}

/**
 * Ensures the comprehensive Google Drive hierarchy for a user:
 * Root: Personal_Workspace_OS
 *   ├── 01_4gaBoards_Projects
 *   │     └── [Each active 4gaBoards Project]
 *   ├── 02_Finance_Receipts
 *   ├── 03_SecondBrain_Notes
 *   └── 04_Encrypted_Vault
 */
export async function ensureUserDriveHierarchy(userId: string): Promise<{
  success: boolean;
  isMock: boolean;
  folders: UserDriveFolder[];
  rootFolderId: string;
  message: string;
}> {
  const supabase = createAdminClient();
  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);

  // Fetch active projects
  const { data: projects } = await supabase
    .from("projects")
    .select("id, name, google_drive_folder_id")
    .eq("owner_id", userId)
    .eq("is_archived", false);

  const activeProjects = projects || [];

  if (authRes.isMock || !authRes.client) {
    // Graceful simulated hierarchy when Google OAuth is not actively connected
    const mockRootId = `mock_drive_root_${userId.slice(0, 8)}`;
    const mockProjectsRootId = `mock_drive_proj_root_${userId.slice(0, 8)}`;
    const mockFinanceId = `mock_drive_fin_${userId.slice(0, 8)}`;
    const mockNotesId = `mock_drive_notes_${userId.slice(0, 8)}`;
    const mockVaultId = `mock_drive_vault_${userId.slice(0, 8)}`;

    const simulatedFolders: UserDriveFolder[] = [
      {
        id: `sim-folder-root-${userId}`,
        user_id: userId,
        project_id: null,
        folder_category: "root",
        google_drive_folder_id: mockRootId,
        folder_name: "Personal_Workspace_OS",
        parent_drive_folder_id: null,
        web_view_link: `https://drive.google.com/drive/folders/${mockRootId}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: `sim-folder-proj-root-${userId}`,
        user_id: userId,
        project_id: null,
        folder_category: "projects_root",
        google_drive_folder_id: mockProjectsRootId,
        folder_name: "01_4gaBoards_Projects",
        parent_drive_folder_id: mockRootId,
        web_view_link: `https://drive.google.com/drive/folders/${mockProjectsRootId}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: `sim-folder-fin-${userId}`,
        user_id: userId,
        project_id: null,
        folder_category: "finance_receipts",
        google_drive_folder_id: mockFinanceId,
        folder_name: "02_Finance_Receipts",
        parent_drive_folder_id: mockRootId,
        web_view_link: `https://drive.google.com/drive/folders/${mockFinanceId}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: `sim-folder-notes-${userId}`,
        user_id: userId,
        project_id: null,
        folder_category: "second_brain_notes",
        google_drive_folder_id: mockNotesId,
        folder_name: "03_SecondBrain_Notes",
        parent_drive_folder_id: mockRootId,
        web_view_link: `https://drive.google.com/drive/folders/${mockNotesId}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: `sim-folder-vault-${userId}`,
        user_id: userId,
        project_id: null,
        folder_category: "encrypted_vault",
        google_drive_folder_id: mockVaultId,
        folder_name: "04_Encrypted_Vault",
        parent_drive_folder_id: mockRootId,
        web_view_link: `https://drive.google.com/drive/folders/${mockVaultId}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    // Add simulated project folders
    for (const p of activeProjects) {
      const mockProjFolderId = `mock_drive_proj_${p.id.slice(0, 8)}`;
      simulatedFolders.push({
        id: `sim-folder-p-${p.id}`,
        user_id: userId,
        project_id: p.id,
        folder_category: "project_folder",
        google_drive_folder_id: mockProjFolderId,
        folder_name: p.name,
        parent_drive_folder_id: mockProjectsRootId,
        web_view_link: `https://drive.google.com/drive/folders/${mockProjFolderId}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    }

    return {
      success: true,
      isMock: true,
      folders: simulatedFolders,
      rootFolderId: mockRootId,
      message: "Cấu trúc cây thư mục Drive mô phỏng sẵn sàng (Google OAuth chưa kết nối)",
    };
  }

  // Real Google Drive integration
  const drive = google.drive({ version: "v3", auth: authRes.client });

  // 1. Root folder
  const root = await findOrCreateDriveFolder(drive, "Personal_Workspace_OS");
  await upsertDriveFolderRecord(supabase, {
    user_id: userId,
    project_id: null,
    folder_category: "root",
    google_drive_folder_id: root.id,
    folder_name: root.name,
    parent_drive_folder_id: null,
    web_view_link: root.webViewLink || null,
  });

  // 2. 01_4gaBoards_Projects
  const projectsRoot = await findOrCreateDriveFolder(drive, "01_4gaBoards_Projects", root.id);
  await upsertDriveFolderRecord(supabase, {
    user_id: userId,
    project_id: null,
    folder_category: "projects_root",
    google_drive_folder_id: projectsRoot.id,
    folder_name: projectsRoot.name,
    parent_drive_folder_id: root.id,
    web_view_link: projectsRoot.webViewLink || null,
  });

  // 3. 02_Finance_Receipts
  const financeReceipts = await findOrCreateDriveFolder(drive, "02_Finance_Receipts", root.id);
  await upsertDriveFolderRecord(supabase, {
    user_id: userId,
    project_id: null,
    folder_category: "finance_receipts",
    google_drive_folder_id: financeReceipts.id,
    folder_name: financeReceipts.name,
    parent_drive_folder_id: root.id,
    web_view_link: financeReceipts.webViewLink || null,
  });

  // 4. 03_SecondBrain_Notes
  const notesFolder = await findOrCreateDriveFolder(drive, "03_SecondBrain_Notes", root.id);
  await upsertDriveFolderRecord(supabase, {
    user_id: userId,
    project_id: null,
    folder_category: "second_brain_notes",
    google_drive_folder_id: notesFolder.id,
    folder_name: notesFolder.name,
    parent_drive_folder_id: root.id,
    web_view_link: notesFolder.webViewLink || null,
  });

  // 5. 04_Encrypted_Vault
  const vaultFolder = await findOrCreateDriveFolder(drive, "04_Encrypted_Vault", root.id);
  await upsertDriveFolderRecord(supabase, {
    user_id: userId,
    project_id: null,
    folder_category: "encrypted_vault",
    google_drive_folder_id: vaultFolder.id,
    folder_name: vaultFolder.name,
    parent_drive_folder_id: root.id,
    web_view_link: vaultFolder.webViewLink || null,
  });

  // 6. Subfolders for active 4gaBoards projects
  for (const proj of activeProjects) {
    const projectFolder = await findOrCreateDriveFolder(drive, proj.name, projectsRoot.id);
    await upsertDriveFolderRecord(supabase, {
      user_id: userId,
      project_id: proj.id,
      folder_category: "project_folder",
      google_drive_folder_id: projectFolder.id,
      folder_name: projectFolder.name,
      parent_drive_folder_id: projectsRoot.id,
      web_view_link: projectFolder.webViewLink || null,
    });

    // Update project with google_drive_folder_id
    if (!proj.google_drive_folder_id || proj.google_drive_folder_id !== projectFolder.id) {
      await supabase
        .from("projects")
        .update({ google_drive_folder_id: projectFolder.id })
        .eq("id", proj.id);
    }
  }

  // Fetch final list of folders
  const { data: dbFolders } = await supabase
    .from("user_drive_folders")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  return {
    success: true,
    isMock: false,
    folders: (dbFolders as UserDriveFolder[]) || [],
    rootFolderId: root.id,
    message: "Đồng bộ cấu trúc thư mục Google Drive thành công",
  };
}

/**
 * Shares a Google Drive file with project member emails.
 */
export async function shareDriveFileWithProjectMembers(
  userId: string,
  fileId: string,
  emails: string[],
  role: "reader" | "commenter" | "writer" = "reader"
): Promise<{ success: boolean; sharedEmails: string[]; message: string }> {
  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);

  if (authRes.isMock || !authRes.client) {
    return {
      success: true,
      sharedEmails: emails,
      message: `[Mô phỏng] Đã chia sẻ quyền ${role} cho ${emails.length} thành viên`,
    };
  }

  const drive = google.drive({ version: "v3", auth: authRes.client });
  const successfulShares: string[] = [];

  for (const email of emails) {
    try {
      await drive.permissions.create({
        fileId,
        requestBody: {
          role,
          type: "user",
          emailAddress: email,
        },
        sendNotificationEmail: true,
      });
      successfulShares.push(email);
    } catch (err: any) {
      console.warn(`[GoogleDriveService] Could not share with ${email}:`, err.message);
    }
  }

  return {
    success: successfulShares.length > 0,
    sharedEmails: successfulShares,
    message: `Đã chia sẻ thành công tệp Drive cho ${successfulShares.length}/${emails.length} thành viên`,
  };
}

/**
 * Uploads a binary file buffer directly into the user's auto-managed Drive folder
 * for the specified module category (Notes, Vault, Finance Receipts, Projects).
 */
export async function uploadBufferToUserDriveFolder(params: {
  userId: string;
  folderCategory: DriveFolderCategory;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{
  isMock: boolean;
  driveFileId: string;
  fileName: string;
  webViewLink: string;
}> {
  const { userId, folderCategory, fileName, mimeType, buffer } = params;
  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);

  if (authRes.isMock || !authRes.client) {
    const mockId = `mock_drive_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    return {
      isMock: true,
      driveFileId: mockId,
      fileName,
      webViewLink: `https://drive.google.com/file/d/${mockId}/view`,
    };
  }

  const hierarchy = await ensureUserDriveHierarchy(userId);
  const targetFolder =
    hierarchy.folders.find((f) => f.folder_category === folderCategory) ||
    hierarchy.folders.find((f) => f.folder_category === "root");

  const drive = google.drive({ version: "v3", auth: authRes.client });
  const created = await drive.files.create({
    requestBody: {
      name: fileName,
      parents: targetFolder ? [targetFolder.google_drive_folder_id] : undefined,
    },
    media: {
      mimeType,
      body: Readable.from(buffer),
    },
    fields: "id, name, webViewLink",
  });

  const driveFileId = created.data.id;
  if (!driveFileId) {
    throw new Error("Google Drive không trả về mã tệp sau khi tải lên.");
  }

  return {
    isMock: false,
    driveFileId,
    fileName: created.data.name || fileName,
    webViewLink: created.data.webViewLink || `https://drive.google.com/file/d/${driveFileId}/view`,
  };
}

/**
 * Safely trashes a Google Drive file (Move to Trash instead of permanent hard delete).
 */
export async function trashGoogleDriveFile(
  userId: string,
  fileId: string
): Promise<{ success: boolean; message: string }> {
  const authRes = await getAuthenticatedGoogleOAuth2Client(userId);

  if (authRes.isMock || !authRes.client) {
    return {
      success: true,
      message: `[Mô phỏng] Đã chuyển tệp (${fileId}) vào Thùng rác Google Drive`,
    };
  }

  try {
    const drive = google.drive({ version: "v3", auth: authRes.client });
    await drive.files.update({
      fileId,
      requestBody: {
        trashed: true,
      },
    });

    return {
      success: true,
      message: "Đã chuyển tệp vào Thùng rác Google Drive an toàn",
    };
  } catch (err: any) {
    console.error("[GoogleDriveService] Error trashing Drive file:", err);
    throw new Error(`Lỗi khi chuyển tệp vào Thùng rác Drive: ${err.message}`);
  }
}

/**
 * Returns structured hierarchy tree of user's Google Drive folders (read-only).
 * Does NOT auto-create folders on Google Drive when opening Settings.
 */
export async function getUserDriveFolderTree(userId: string): Promise<DriveFolderTreeItem[]> {
  if (isLocalDemoMode()) {
    const hierarchy = await ensureUserDriveHierarchy(userId);
    return buildFolderTree(hierarchy.folders);
  }

  const supabase = createAdminClient();
  const { data: dbFolders, error } = await supabase
    .from("user_drive_folders")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Không thể tải danh sách thư mục Drive: ${error.message}`);
  }

  const folders = (dbFolders as UserDriveFolder[]) || [];
  return buildFolderTree(folders);
}

function buildFolderTree(folders: UserDriveFolder[]): DriveFolderTreeItem[] {
  const map = new Map<string, DriveFolderTreeItem>();
  const roots: DriveFolderTreeItem[] = [];

  for (const f of folders) {
    map.set(f.google_drive_folder_id, {
      id: f.id,
      category: f.folder_category,
      name: f.folder_name,
      driveFolderId: f.google_drive_folder_id,
      parentDriveFolderId: f.parent_drive_folder_id,
      webViewLink: f.web_view_link,
      projectId: f.project_id,
      children: [],
    });
  }

  for (const f of folders) {
    const item = map.get(f.google_drive_folder_id);
    if (!item) continue;

    if (f.parent_drive_folder_id && map.has(f.parent_drive_folder_id)) {
      map.get(f.parent_drive_folder_id)!.children!.push(item);
    } else {
      roots.push(item);
    }
  }

  return roots;
}
