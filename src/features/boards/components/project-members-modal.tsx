"use client";

import React, { useState, useEffect } from "react";
import {
  Users,
  UserPlus,
  Trash2,
} from "lucide-react";
import {
  Project,
  ProjectMemberWithProfile,
  ProjectRole,
} from "@/types/database.types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  addProjectMemberAction,
  updateProjectMemberAction,
  removeProjectMemberAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { toast } from "sonner";

interface ProjectMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  members: ProjectMemberWithProfile[];
  onMembersUpdated: () => void;
  onDemoMembersChange?: (
    updater: (prev: ProjectMemberWithProfile[]) => ProjectMemberWithProfile[]
  ) => void;
}

export function ProjectMembersModal({
  isOpen,
  onClose,
  project,
  members,
  onMembersUpdated,
  onDemoMembersChange,
}: ProjectMembersModalProps) {
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<ProjectRole>("editor");
  const [inviteHourlyRate, setInviteHourlyRate] = useState<string>(
    project.default_hourly_rate ? project.default_hourly_rate.toString() : "0"
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setInviteHourlyRate(
      project.default_hourly_rate ? project.default_hourly_rate.toString() : "0"
    );
    setInviteEmail("");
    setInviteRole("editor");
  }, [project.id, project.default_hourly_rate, isOpen]);

  useEffect(() => {
    setRateDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const m of members) {
        next[m.id] = prev[m.id] !== undefined ? prev[m.id] : String(m.hourly_rate ?? 0);
      }
      return next;
    });
  }, [members]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    if (!email || isSubmitting) return;

    const parsedRate = Math.max(0, parseFloat(inviteHourlyRate) || 0);

    if (isLocalDemoMode() && onDemoMembersChange) {
      const exists = members.some(
        (m) => m.profile?.email?.toLowerCase() === email
      );
      if (exists) {
        toast.error("Thành viên với email này đã có trong dự án.");
        return;
      }
      const userId = `demo-user-${Date.now()}`;
      const newMember: ProjectMemberWithProfile = {
        id: `mem-${Date.now()}`,
        project_id: project.id,
        user_id: userId,
        role: inviteRole === "owner" ? "admin" : inviteRole,
        hourly_rate: parsedRate,
        joined_at: new Date().toISOString(),
        profile: {
          id: userId,
          email,
          full_name: email.split("@")[0],
          avatar_url: null,
        },
      };
      onDemoMembersChange((prev) => [...prev, newMember]);
      toast.success(`Đã thêm thành viên ${email} thành công!`);
      setInviteEmail("");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await addProjectMemberAction(project.id, {
        email,
        role: inviteRole === "owner" ? "admin" : inviteRole,
        hourly_rate: parsedRate,
      });

      if (!res.success) {
        toast.error(res.error || "Không thể thêm thành viên.");
        return;
      }

      toast.success(`Đã thêm thành viên ${email} thành công!`);
      setInviteEmail("");
      onMembersUpdated();
    } catch {
      toast.error("Lỗi khi thêm thành viên.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateMember = async (
    memberId: string,
    role: ProjectRole,
    hourlyRate: number | null
  ) => {
    if (isLocalDemoMode() && onDemoMembersChange) {
      onDemoMembersChange((prev) =>
        prev.map((m) =>
          m.id === memberId ? { ...m, role, hourly_rate: hourlyRate } : m
        )
      );
      toast.success("Đã cập nhật thông tin thành viên.");
      return;
    }

    try {
      const res = await updateProjectMemberAction(memberId, role, hourlyRate);
      if (!res.success) {
        toast.error(res.error || "Không thể cập nhật thành viên.");
        return;
      }
      toast.success("Đã cập nhật thông tin thành viên.");
      onMembersUpdated();
    } catch {
      toast.error("Lỗi cập nhật thành viên.");
    }
  };

  const handleRemoveMember = async (memberId: string, memberName: string) => {
    if (!confirm(`Bạn có chắc chắn muốn xoá ${memberName} khỏi dự án?`)) {
      return;
    }

    if (isLocalDemoMode() && onDemoMembersChange) {
      onDemoMembersChange((prev) => prev.filter((m) => m.id !== memberId));
      toast.success("Đã xoá thành viên khỏi dự án.");
      return;
    }

    try {
      const res = await removeProjectMemberAction(memberId);
      if (!res.success) {
        toast.error(res.error || "Không thể xoá thành viên.");
        return;
      }
      toast.success("Đã xoá thành viên khỏi dự án.");
      onMembersUpdated();
    } catch {
      toast.error("Lỗi xoá thành viên.");
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Users className="h-5 w-5 text-primary" />
            <span>Quản lý Thành viên & Đơn giá Giờ công</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6 pt-2">
          {/* Member List */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Thành viên hiện tại ({members.length})
            </h4>

            <div className="divide-y rounded-lg border bg-card">
              {members.map((member) => {
                const name =
                  member.profile?.full_name || member.profile?.email || "Người dùng";
                const isOwner = member.role === "owner";

                return (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between p-3 gap-3"
                  >
                    <div className="flex items-center gap-2.5 flex-1 min-w-[160px]">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/20 text-xs font-bold text-primary">
                        {name.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold truncate text-foreground">
                          {name}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {member.profile?.email}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Role Selector */}
                      <div className="w-28">
                        {isOwner ? (
                          <div className="h-8 px-2.5 rounded-md border bg-muted/40 text-xs font-medium flex items-center text-muted-foreground">
                            Chủ sở hữu
                          </div>
                        ) : (
                          <Select
                            value={member.role}
                            onValueChange={(val) =>
                              handleUpdateMember(
                                member.id,
                                val as ProjectRole,
                                member.hourly_rate
                              )
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="admin">Quản trị viên</SelectItem>
                              <SelectItem value="editor">Biên tập viên</SelectItem>
                              <SelectItem value="member">Thành viên</SelectItem>
                              <SelectItem value="viewer">Người xem</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>

                      {/* Hourly Rate Input in VND */}
                      <div className="flex items-center gap-1 w-32">
                        <Input
                          type="number"
                          step="10000"
                          min="0"
                          placeholder="0 ₫/h"
                          value={rateDrafts[member.id] ?? String(member.hourly_rate ?? 0)}
                          onChange={(e) =>
                            setRateDrafts((prev) => ({ ...prev, [member.id]: e.target.value }))
                          }
                          onBlur={(e) => {
                            const newRate = Math.max(0, parseFloat(e.target.value) || 0);
                            const currentRate = member.hourly_rate ?? 0;
                            if (newRate !== currentRate) {
                              handleUpdateMember(member.id, member.role, newRate);
                            }
                          }}
                          className="h-8 text-xs text-right"
                          title="Đơn giá giờ công (VND/h)"
                        />
                        <span className="text-[10px] text-muted-foreground shrink-0">
                          ₫/h
                        </span>
                      </div>

                      {/* Remove Button */}
                      {!isOwner && (
                        <button
                          type="button"
                          aria-label={`Xoá thành viên ${name}`}
                          onClick={() => handleRemoveMember(member.id, name)}
                          className="h-8 w-8 rounded flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                          title="Xoá thành viên"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Invite New Member Form */}
          <div className="space-y-3 pt-3 border-t">
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
              <UserPlus className="h-4 w-4" />
              <span>Mời thành viên tham gia</span>
            </h4>

            <form onSubmit={handleInviteSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-1">
                  <Input
                    type="email"
                    placeholder="Email người dùng..."
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                    className="h-9 text-xs"
                  />
                </div>

                <div>
                  <Select
                    value={inviteRole}
                    onValueChange={(val) => setInviteRole(val as ProjectRole)}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Vai trò" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">Quản trị viên</SelectItem>
                      <SelectItem value="editor">Biên tập viên</SelectItem>
                      <SelectItem value="viewer">Người xem</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Input
                    type="number"
                    step="10000"
                    min="0"
                    placeholder="Đơn giá giờ (VND)"
                    value={inviteHourlyRate}
                    onChange={(e) => setInviteHourlyRate(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmitting || !inviteEmail.trim()}
                  className="text-xs h-8"
                >
                  {isSubmitting ? "Đang xử lý..." : "Thêm vào Dự án"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

