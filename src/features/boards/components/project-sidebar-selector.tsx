"use client";

import React, { useState } from "react";
import {
  FolderKanban,
  Plus,
  Settings,
  Users,
  User,
  Star,
  ChevronDown,
  LayoutGrid,
  Trash2,
  Check,
  Edit2,
  DollarSign,
  MoreHorizontal,
} from "lucide-react";
import { SUPPORTED_CURRENCIES } from "@/lib/currency/exchange-rate";
import { CurrencyCode } from "@/types/database.types";
import { Switch } from "@/components/ui/switch";
import {
  Project,
  Board,
  ProjectMemberWithProfile,
} from "@/types/database.types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ProjectFormData, BoardFormData } from "../schemas";
import { toast } from "sonner";
import { dedupeById } from "@/lib/offline/local-persistence";

interface ProjectSidebarSelectorProps {
  projects: Project[];
  selectedProjectId?: string;
  selectedBoardId?: string;
  boards: Board[];
  members: ProjectMemberWithProfile[];
  onSelectProject: (projectId: string) => void;
  onSelectBoard: (boardId: string) => void;
  onCreateProject: (data: ProjectFormData) => Promise<void>;
  onUpdateProject: (projectId: string, data: Partial<ProjectFormData>) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onClearAllProjects?: () => void;
  onCreateBoard: (projectId: string, data: BoardFormData) => Promise<void>;
  onUpdateBoard?: (boardId: string, data: Partial<BoardFormData>) => Promise<void>;
  onDeleteBoard?: (boardId: string) => Promise<void>;
  onOpenMembersModal: () => void;
  readOnly?: boolean;
  isNewProjectOpen?: boolean;
  onNewProjectOpenChange?: (open: boolean) => void;
  isNewBoardOpen?: boolean;
  onNewBoardOpenChange?: (open: boolean) => void;
}

export function ProjectSidebarSelector({
  projects,
  selectedProjectId,
  selectedBoardId,
  boards,
  members,
  onSelectProject,
  onSelectBoard,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onClearAllProjects,
  onCreateBoard,
  onUpdateBoard,
  onDeleteBoard,
  onOpenMembersModal,
  readOnly = false,
  isNewProjectOpen: externalNewProjectOpen,
  onNewProjectOpenChange: externalOnNewProjectOpenChange,
  isNewBoardOpen: externalNewBoardOpen,
  onNewBoardOpenChange: externalOnNewBoardOpenChange,
}: ProjectSidebarSelectorProps) {
  const [internalNewProjectOpen, setInternalNewProjectOpen] = useState(false);
  const isNewProjectOpen = externalNewProjectOpen !== undefined ? externalNewProjectOpen : internalNewProjectOpen;
  const setIsNewProjectOpen = externalOnNewProjectOpenChange || setInternalNewProjectOpen;

  const [internalNewBoardOpen, setInternalNewBoardOpen] = useState(false);
  const isNewBoardOpen = externalNewBoardOpen !== undefined ? externalNewBoardOpen : internalNewBoardOpen;
  const setIsNewBoardOpen = externalOnNewBoardOpenChange || setInternalNewBoardOpen;

  const [isEditProjectOpen, setIsEditProjectOpen] = useState(false);
  const [isProjectMenuOpen, setIsProjectMenuOpen] = useState(false);
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState(false);

  // New Project Form
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDesc, setNewProjectDesc] = useState("");
  const [newProjectColor, setNewProjectColor] = useState("#3b82f6");
  const [newProjectMode, setNewProjectMode] = useState<"personal" | "team">("personal");
  const [newProjectCurrency, setNewProjectCurrency] = useState<CurrencyCode>("VND");
  const [newProjectEnableBudget, setNewProjectEnableBudget] = useState(false);
  const [newProjectBudget, setNewProjectBudget] = useState("0");
  const [newProjectHourlyRate, setNewProjectHourlyRate] = useState("0");
  const [isSubmittingProject, setIsSubmittingProject] = useState(false);
  const isSubmittingProjectRef = React.useRef(false);

  // Edit Project Form
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editProjectName, setEditProjectName] = useState("");
  const [editProjectDesc, setEditProjectDesc] = useState("");
  const [editProjectColor, setEditProjectColor] = useState("#3b82f6");
  const [editProjectMode, setEditProjectMode] = useState<"personal" | "team">("personal");
  const [editProjectCurrency, setEditProjectCurrency] = useState<CurrencyCode>("VND");
  const [editProjectEnableBudget, setEditProjectEnableBudget] = useState(false);
  const [editProjectBudget, setEditProjectBudget] = useState("0");
  const [editProjectHourlyRate, setEditProjectHourlyRate] = useState("0");
  const [isSubmittingEditProject, setIsSubmittingEditProject] = useState(false);
  const isSubmittingEditProjectRef = React.useRef(false);

  // New / Edit Board Form
  const [newBoardName, setNewBoardName] = useState("");
  const [isSubmittingBoard, setIsSubmittingBoard] = useState(false);
  const isSubmittingBoardRef = React.useRef(false);
  const [editingBoard, setEditingBoard] = useState<Board | null>(null);
  const [editBoardName, setEditBoardName] = useState("");
  const [isSubmittingEditBoard, setIsSubmittingEditBoard] = useState(false);

  const activeProject =
    projects.find((p) => p.id === selectedProjectId) ||
    projects[0] ||
    null;

  const handleOpenEditProject = (proj: Project) => {
    const hasBudget = (proj.total_budget || 0) > 0 || (proj.default_hourly_rate || 0) > 0;
    setEditingProjectId(proj.id);
    setEditProjectName(proj.name);
    setEditProjectDesc(proj.description || "");
    setEditProjectColor(proj.color || "#3b82f6");
    setEditProjectMode(members.length > 1 ? "team" : "personal");
    setEditProjectCurrency(proj.currency || "VND");
    setEditProjectEnableBudget(hasBudget);
    setEditProjectBudget((proj.total_budget || 0).toString());
    setEditProjectHourlyRate((proj.default_hourly_rate || 0).toString());
    setIsEditProjectOpen(true);
  };

  const handleEditProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const name = editProjectName.trim();
    if (!name || !editingProjectId || isSubmittingEditProjectRef.current) return;

    try {
      isSubmittingEditProjectRef.current = true;
      setIsSubmittingEditProject(true);
      await onUpdateProject(editingProjectId, {
        name,
        description: editProjectDesc.trim(),
        color: editProjectColor,
        mode: editProjectMode,
        currency: editProjectCurrency || "VND",
        total_budget: editProjectEnableBudget ? (parseFloat(editProjectBudget) || 0) : 0,
        default_hourly_rate: editProjectEnableBudget ? (parseFloat(editProjectHourlyRate) || 0) : 0,
      });
      setIsEditProjectOpen(false);
      setEditingProjectId(null);
    } catch {
      toast.error("Không thể cập nhật dự án.");
    } finally {
      isSubmittingEditProjectRef.current = false;
      setIsSubmittingEditProject(false);
    }
  };

  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const name = newProjectName.trim();
    if (!name || isSubmittingProjectRef.current) return;

    try {
      isSubmittingProjectRef.current = true;
      setIsSubmittingProject(true);
      await onCreateProject({
        name,
        description: newProjectDesc.trim(),
        color: newProjectColor,
        mode: newProjectMode,
        currency: newProjectCurrency,
        total_budget: newProjectEnableBudget ? (parseFloat(newProjectBudget) || 0) : 0,
        default_hourly_rate: newProjectEnableBudget ? (parseFloat(newProjectHourlyRate) || 0) : 0,
      });
      setIsNewProjectOpen(false);
      setNewProjectName("");
      setNewProjectDesc("");
      setNewProjectMode("personal");
      setNewProjectCurrency("VND");
      setNewProjectEnableBudget(false);
      setNewProjectBudget("0");
      setNewProjectHourlyRate("0");
    } catch {
      toast.error("Không thể tạo dự án.");
    } finally {
      isSubmittingProjectRef.current = false;
      setIsSubmittingProject(false);
    }
  };

  const handleCreateBoardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const name = newBoardName.trim();
    if (!name || !selectedProjectId || isSubmittingBoardRef.current) return;

    try {
      isSubmittingBoardRef.current = true;
      setIsSubmittingBoard(true);
      await onCreateBoard(selectedProjectId, {
        name,
        background_style: "default",
        is_starred: false,
      });
      setIsNewBoardOpen(false);
      setNewBoardName("");
    } catch {
      toast.error("Không thể tạo bảng.");
    } finally {
      isSubmittingBoardRef.current = false;
      setIsSubmittingBoard(false);
    }
  };

  return (
    <>
      {projects.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 pb-2 border-b">
      {/* Left: Project Selector Dropdown + Create Button */}
      <div className="flex flex-wrap items-center gap-3 min-w-0 w-full sm:w-auto">
        <Popover open={isProjectMenuOpen} onOpenChange={setIsProjectMenuOpen}>
          <PopoverTrigger className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-card hover:bg-muted transition-colors text-sm font-semibold max-w-[240px]">
            <span
              className="h-3.5 w-3.5 rounded-full shrink-0"
              style={{ backgroundColor: activeProject?.color || "#3b82f6" }}
            />
            <span className="truncate">{activeProject?.name || "Chưa có dự án"}</span>
            <ChevronDown className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-2 space-y-1">
            <div className="text-[11px] font-semibold text-muted-foreground px-2 py-1">
              Projects ({projects.length})
            </div>
            {projects.length === 0 ? (
              <div className="py-3 px-2 text-center text-xs text-muted-foreground italic">
                Chưa có dự án nào
              </div>
            ) : (
              dedupeById(projects).map((proj) => (
                <div
                  key={proj.id}
                  className={cn(
                    "group group/item w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs hover:bg-muted transition-colors",
                    proj.id === selectedProjectId && "bg-muted font-semibold text-primary"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(proj.id);
                      setIsProjectMenuOpen(false);
                    }}
                    className="flex items-center gap-2 truncate flex-1 text-left"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: proj.color }}
                    />
                    <span className="truncate">{proj.name}</span>
                  </button>

                  {!readOnly && (
                  <div className="flex items-center gap-1 shrink-0">
                    {proj.id === selectedProjectId && (
                      <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                    )}
                    <button
                      type="button"
                      title="Đổi tên / Chỉnh sửa"
                      aria-label={`Chỉnh sửa dự án ${proj.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsProjectMenuOpen(false);
                        handleOpenEditProject(proj);
                      }}
                      className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 p-1 hover:bg-background rounded text-muted-foreground hover:text-foreground transition-opacity"
                    >
                      <Edit2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Xoá dự án"
                      aria-label={`Xoá dự án ${proj.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (
                          confirm(
                            `Bạn có chắc chắn muốn xoá dự án "${proj.name}"? Mọi bảng, danh sách và thẻ sẽ bị xoá vĩnh viễn.`
                          )
                        ) {
                          setIsProjectMenuOpen(false);
                          onDeleteProject(proj.id);
                        }
                      }}
                      className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 p-1 hover:bg-destructive/10 rounded text-muted-foreground hover:text-destructive transition-opacity"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  )}
                </div>
              ))
            )}

            <div className="pt-1.5 border-t space-y-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsProjectMenuOpen(false);
                  setIsNewProjectOpen(true);
                }}
                className="w-full justify-start text-xs h-8 text-primary"
              >
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                New Project
              </Button>

              {projects.length > 0 && onClearAllProjects && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      confirm(
                        "Bạn có chắc chắn muốn xóa trắng tất cả dự án và bảng công việc?"
                      )
                    ) {
                      setIsProjectMenuOpen(false);
                      onClearAllProjects();
                    }
                  }}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 text-xs text-destructive hover:bg-destructive/10 rounded-md transition-colors text-left"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Xóa trắng tất cả dự án</span>
                </button>
              )}
            </div>
          </PopoverContent>
        </Popover>

        {/* Project Boards Selector Tabs */}
        {selectedProjectId && (
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-xl">
            {dedupeById(boards).map((b) => {
              const isSelected = b.id === selectedBoardId;
              return (
                <div key={b.id} className="inline-flex items-center shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectBoard(b.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors border",
                      !readOnly && isSelected && (onUpdateBoard || onDeleteBoard)
                        ? "rounded-l-md border-r-0"
                        : "rounded-md",
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background hover:bg-muted text-muted-foreground hover:text-foreground border-border"
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>{b.name}</span>
                    {b.is_starred && <Star className="h-3 w-3 fill-amber-400 text-amber-400 ml-0.5" />}
                  </button>
                  {!readOnly && isSelected && (onUpdateBoard || onDeleteBoard) && (
                    <Popover>
                      <PopoverTrigger
                        aria-label={`Tùy chọn bảng ${b.name}`}
                        className="h-[30px] px-1.5 rounded-r-md border border-primary bg-primary text-primary-foreground hover:bg-primary/90 flex items-center justify-center"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-44 p-1.5 space-y-1 text-xs">
                        {onUpdateBoard && (
                          <button
                            type="button"
                            onClick={() => onUpdateBoard(b.id, { is_starred: !b.is_starred })}
                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted text-left"
                          >
                            <Star className={cn("h-3.5 w-3.5", b.is_starred ? "fill-amber-400 text-amber-400" : "text-muted-foreground")} />
                            <span>{b.is_starred ? "Bỏ gắn sao" : "Đánh dấu sao"}</span>
                          </button>
                        )}
                        {onUpdateBoard && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBoard(b);
                              setEditBoardName(b.name);
                            }}
                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted text-left"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
                            <span>Đổi tên bảng</span>
                          </button>
                        )}
                        {onDeleteBoard && (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Xoá bảng "${b.name}"? Tất cả danh sách và thẻ trong bảng sẽ bị xoá.`)) {
                                onDeleteBoard(b.id);
                              }
                            }}
                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-destructive hover:bg-destructive/10 text-left"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Xoá bảng</span>
                          </button>
                        )}
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              );
            })}

            {/* New Board button */}
            {!readOnly && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsNewBoardOpen(true)}
                className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground shrink-0 border-dashed"
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Kanban Board
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Right: Project Members & Settings */}
      <div className="flex items-center gap-2">
        {/* Members Management Button */}
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenMembersModal}
          className="h-8 text-xs gap-1.5"
        >
          <Users className="h-3.5 w-3.5" />
          <span>Thành viên</span>
          <Badge variant="secondary" className="h-4 px-1 text-[10px] ml-0.5">
            {members.length}
          </Badge>
        </Button>

        {/* Project Settings / Delete */}
        {activeProject && !readOnly && (
          <Popover open={isSettingsMenuOpen} onOpenChange={setIsSettingsMenuOpen}>
            <PopoverTrigger
              aria-label="Cài đặt dự án"
              className="h-8 w-8 rounded-md border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <Settings className="h-3.5 w-3.5" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-2 space-y-1 text-xs">
              <div className="font-semibold px-2 py-1 text-muted-foreground">
                Cài đặt dự án
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsSettingsMenuOpen(false);
                  handleOpenEditProject(activeProject);
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted transition-colors text-left"
              >
                <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Chỉnh sửa / Đổi tên</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm(`Bạn có chắc chắn muốn xoá dự án "${activeProject.name}"? Mọi bảng, danh sách và thẻ sẽ bị xoá vĩnh viễn.`)) {
                    setIsSettingsMenuOpen(false);
                    onDeleteProject(activeProject.id);
                  }
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-destructive hover:bg-destructive/10 transition-colors text-left"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xoá dự án</span>
              </button>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </div>
  )}

      {/* Dialog: Create New Project */}
      <Dialog open={isNewProjectOpen} onOpenChange={setIsNewProjectOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Khởi tạo Dự án mới</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateProjectSubmit} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Tên dự án <span className="text-destructive">*</span>
              </label>
              <Input
                placeholder="VD: Nâng cấp Hệ thống E-Commerce 2026"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                required
                className="text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Mô tả dự án</label>
              <Textarea
                placeholder="Mô tả mục tiêu, phạm vi dự án..."
                value={newProjectDesc}
                onChange={(e) => setNewProjectDesc(e.target.value)}
                className="text-xs min-h-[55px]"
              />
            </div>

            {/* Project Mode: Personal vs Team */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Loại hình dự án
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewProjectMode("personal")}
                  className={cn(
                    "flex flex-col items-start p-2.5 rounded-xl border text-left transition-all",
                    newProjectMode === "personal"
                      ? "border-primary bg-primary/5 ring-1 ring-primary shadow-xs"
                      : "border-border hover:bg-muted/50 text-muted-foreground"
                  )}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                    <User className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Cá nhân (Personal)</span>
                  </span>
                  <span className="block mt-1 text-[11px] text-muted-foreground leading-snug">
                    Quản lý công việc và mục tiêu riêng tư
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setNewProjectMode("team")}
                  className={cn(
                    "flex flex-col items-start p-2.5 rounded-xl border text-left transition-all",
                    newProjectMode === "team"
                      ? "border-primary bg-primary/5 ring-1 ring-primary shadow-xs"
                      : "border-border hover:bg-muted/50 text-muted-foreground"
                  )}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                    <Users className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Làm nhóm (Team)</span>
                  </span>
                  <span className="block mt-1 text-[11px] text-muted-foreground leading-snug">
                    Phối hợp nhiều thành viên và phân quyền
                  </span>
                </button>
              </div>
            </div>

            {/* Financial / Budget Tracking Optional Switch */}
            <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <DollarSign className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    <span>Bật tính toán ngân sách &amp; chi phí giờ công</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    Dành cho dự án Freelance, Outsourcing hoặc cần kiểm soát chi phí
                  </p>
                </div>
                <Switch
                  checked={newProjectEnableBudget}
                  onCheckedChange={setNewProjectEnableBudget}
                  aria-label="Bật tính toán ngân sách & chi phí giờ công"
                />
              </div>

              {newProjectEnableBudget && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2.5 border-t border-border/60 animate-in fade-in-50 duration-200">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Ngân sách ({newProjectCurrency})
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="100000"
                      placeholder="VD: 10000000"
                      value={newProjectBudget}
                      onChange={(e) => setNewProjectBudget(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Đơn giá giờ ({newProjectCurrency}/h)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="50000"
                      placeholder="VD: 200000"
                      value={newProjectHourlyRate}
                      onChange={(e) => setNewProjectHourlyRate(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Tiền tệ
                    </label>
                    <Select
                      value={newProjectCurrency}
                      onValueChange={(v) => setNewProjectCurrency(v as CurrencyCode)}
                    >
                      <SelectTrigger className="h-9 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUPPORTED_CURRENCIES.map((code) => (
                          <SelectItem key={code} value={code}>
                            {code}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Màu đại diện</label>
              <div className="flex items-center gap-2">
                {[
                  { hex: "#3b82f6", label: "Xanh dương" },
                  { hex: "#10b981", label: "Xanh ngọc" },
                  { hex: "#f59e0b", label: "Vàng hổ phách" },
                  { hex: "#ef4444", label: "Đỏ" },
                  { hex: "#8b5cf6", label: "Tím" },
                  { hex: "#ec4899", label: "Hồng" },
                  { hex: "#06b6d4", label: "Xanh cyan" },
                ].map(({ hex, label }) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Chọn màu dự án ${label}`}
                    onClick={() => setNewProjectColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={cn(
                      "h-6 w-6 rounded-full border border-background shadow-xs transition-transform hover:scale-110",
                      newProjectColor === hex && "ring-2 ring-primary ring-offset-2"
                    )}
                  />
                ))}
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsNewProjectOpen(false)}
                className="text-xs"
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingProject || !newProjectName.trim()}
                className="text-xs"
              >
                {isSubmittingProject ? "Đang tạo..." : "Khởi tạo Dự án"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Edit Project */}
      <Dialog open={isEditProjectOpen} onOpenChange={setIsEditProjectOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Chỉnh sửa Dự án</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditProjectSubmit} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Tên dự án <span className="text-destructive">*</span>
              </label>
              <Input
                placeholder="VD: Nâng cấp Hệ thống E-Commerce 2026"
                value={editProjectName}
                onChange={(e) => setEditProjectName(e.target.value)}
                required
                className="text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Mô tả dự án</label>
              <Textarea
                placeholder="Mô tả mục tiêu, phạm vi dự án..."
                value={editProjectDesc}
                onChange={(e) => setEditProjectDesc(e.target.value)}
                className="text-xs min-h-[55px]"
              />
            </div>

            {/* Project Mode: Personal vs Team */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Loại hình dự án
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditProjectMode("personal")}
                  className={cn(
                    "flex flex-col items-start p-2.5 rounded-xl border text-left transition-all",
                    editProjectMode === "personal"
                      ? "border-primary bg-primary/5 ring-1 ring-primary shadow-xs"
                      : "border-border hover:bg-muted/50 text-muted-foreground"
                  )}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                    <User className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Cá nhân (Personal)</span>
                  </span>
                  <span className="block mt-1 text-[11px] text-muted-foreground leading-snug">
                    Quản lý công việc và mục tiêu riêng tư
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setEditProjectMode("team")}
                  className={cn(
                    "flex flex-col items-start p-2.5 rounded-xl border text-left transition-all",
                    editProjectMode === "team"
                      ? "border-primary bg-primary/5 ring-1 ring-primary shadow-xs"
                      : "border-border hover:bg-muted/50 text-muted-foreground"
                  )}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                    <Users className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>Làm nhóm (Team)</span>
                  </span>
                  <span className="block mt-1 text-[11px] text-muted-foreground leading-snug">
                    Phối hợp nhiều thành viên và phân quyền
                  </span>
                </button>
              </div>
            </div>

            {/* Financial / Budget Tracking Optional Switch */}
            <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <DollarSign className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    <span>Bật tính toán ngân sách &amp; chi phí giờ công</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    Dành cho dự án Freelance, Outsourcing hoặc cần kiểm soát chi phí
                  </p>
                </div>
                <Switch
                  checked={editProjectEnableBudget}
                  onCheckedChange={setEditProjectEnableBudget}
                  aria-label="Bật tính toán ngân sách & chi phí giờ công"
                />
              </div>

              {editProjectEnableBudget && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2.5 border-t border-border/60 animate-in fade-in-50 duration-200">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Ngân sách ({editProjectCurrency})
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="100000"
                      placeholder="VD: 10000000"
                      value={editProjectBudget}
                      onChange={(e) => setEditProjectBudget(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Đơn giá giờ ({editProjectCurrency}/h)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      step="50000"
                      placeholder="VD: 200000"
                      value={editProjectHourlyRate}
                      onChange={(e) => setEditProjectHourlyRate(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Tiền tệ
                    </label>
                    <Select
                      value={editProjectCurrency}
                      onValueChange={(v) => setEditProjectCurrency(v as CurrencyCode)}
                    >
                      <SelectTrigger className="h-9 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUPPORTED_CURRENCIES.map((code) => (
                          <SelectItem key={code} value={code}>
                            {code}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Màu đại diện</label>
              <div className="flex items-center gap-2">
                {[
                  { hex: "#3b82f6", label: "Xanh dương" },
                  { hex: "#10b981", label: "Xanh ngọc" },
                  { hex: "#f59e0b", label: "Vàng hổ phách" },
                  { hex: "#ef4444", label: "Đỏ" },
                  { hex: "#8b5cf6", label: "Tím" },
                  { hex: "#ec4899", label: "Hồng" },
                  { hex: "#06b6d4", label: "Xanh cyan" },
                ].map(({ hex, label }) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Chọn màu dự án ${label}`}
                    onClick={() => setEditProjectColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={cn(
                      "h-6 w-6 rounded-full border border-background shadow-xs transition-transform hover:scale-110",
                      editProjectColor === hex && "ring-2 ring-primary ring-offset-2"
                    )}
                  />
                ))}
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsEditProjectOpen(false)}
                className="text-xs"
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingEditProject || !editProjectName.trim()}
                className="text-xs"
              >
                {isSubmittingEditProject ? "Đang lưu..." : "Lưu thay đổi"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Create New Board */}
      <Dialog open={isNewBoardOpen} onOpenChange={setIsNewBoardOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Create Kanban Board</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateBoardSubmit} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Tên bảng <span className="text-destructive">*</span>
              </label>
              <Input
                placeholder="VD: Sprint 2 - Tính năng Thanh toán"
                value={newBoardName}
                onChange={(e) => setNewBoardName(e.target.value)}
                required
                className="text-sm"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsNewBoardOpen(false)}
                className="text-xs"
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingBoard || !newBoardName.trim()}
                className="text-xs"
              >
                {isSubmittingBoard ? "Đang tạo..." : "Tạo bảng"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Rename Board */}
      <Dialog open={Boolean(editingBoard)} onOpenChange={(o) => !o && setEditingBoard(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Đổi tên bảng Kanban</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!editingBoard || !editBoardName.trim() || !onUpdateBoard || isSubmittingEditBoard) return;
              try {
                setIsSubmittingEditBoard(true);
                await onUpdateBoard(editingBoard.id, { name: editBoardName.trim() });
                setEditingBoard(null);
              } finally {
                setIsSubmittingEditBoard(false);
              }
            }}
            className="space-y-4 pt-2"
          >
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Tên bảng mới <span className="text-destructive">*</span>
              </label>
              <Input
                value={editBoardName}
                onChange={(e) => setEditBoardName(e.target.value)}
                required
                autoFocus
                className="text-sm"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingBoard(null)} className="text-xs">
                Huỷ
              </Button>
              <Button type="submit" disabled={isSubmittingEditBoard || !editBoardName.trim()} className="text-xs">
                {isSubmittingEditBoard ? "Đang lưu..." : "Lưu tên"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

