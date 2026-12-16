"use client";

import React from "react";
import {
  Search,
  Filter,
  X,
  User,
  Tag,
  CheckCircle2,
  DollarSign,
  TrendingUp,
  Kanban,
  Table2,
  Sparkles,
  Bug,
  Rocket,
  ClipboardList,
  Plus,
  Trash2,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Project,
  BoardLabel,
  ProjectMemberWithProfile,
  TaskPriority,
} from "@/types/database.types";
import { formatCurrency, BASELINE_RATES_TO_VND } from "@/lib/currency/exchange-rate";

export interface BoardFilterState {
  search: string;
  priority: TaskPriority | "all";
  labelId: string | "all";
  assigneeId: string | "all";
  onlyMyCards: boolean;
  dueDate: "all" | "overdue" | "today" | "week";
}

interface BoardHeaderFilterProps {
  project?: Project;
  labels: BoardLabel[];
  members: ProjectMemberWithProfile[];
  currentUserId?: string;
  filterState: BoardFilterState;
  onFilterChange: (filters: BoardFilterState) => void;
  totalBurnedLaborVnd: number;
  viewMode?: "kanban" | "table";
  onViewModeChange?: (mode: "kanban" | "table") => void;
  onCreateFromTemplate?: (template: "feature" | "bug" | "meeting") => void;
  onCreateLabel?: (name: string, color: string) => Promise<void>;
  onDeleteLabel?: (labelId: string) => Promise<void>;
  readOnly?: boolean;
}

const LABEL_COLORS = ["#ef4444", "#f97316", "#f59e0b", "#10b981", "#06b6d4", "#3b82f6", "#a855f7", "#ec4899"];

const DUE_DATE_LABELS: Record<BoardFilterState["dueDate"], string> = {
  all: "Mọi hạn chót",
  overdue: "Đã quá hạn",
  today: "Hôm nay",
  week: "7 ngày tới",
};

const PRIORITY_LABELS: Record<string, string> = {
  all: "Mọi ưu tiên",
  urgent: "Khẩn cấp",
  high: "Ưu tiên cao",
  medium: "Bình thường",
  low: "Thấp",
};

export function BoardHeaderFilter({
  project,
  labels,
  members,
  currentUserId,
  filterState,
  onFilterChange,
  totalBurnedLaborVnd,
  viewMode = "kanban",
  onViewModeChange,
  onCreateFromTemplate,
  onCreateLabel,
  onDeleteLabel,
  readOnly = false,
}: BoardHeaderFilterProps) {
  const [newLabelName, setNewLabelName] = React.useState("");
  const [newLabelColor, setNewLabelColor] = React.useState("#3b82f6");
  const [creatingLabel, setCreatingLabel] = React.useState(false);
  const isFiltered =
    filterState.search !== "" ||
    filterState.priority !== "all" ||
    filterState.labelId !== "all" ||
    filterState.assigneeId !== "all" ||
    filterState.onlyMyCards ||
    filterState.dueDate !== "all";

  const handleReset = () => {
    onFilterChange({
      search: "",
      priority: "all",
      labelId: "all",
      assigneeId: "all",
      onlyMyCards: false,
      dueDate: "all",
    });
  };

  const selectedLabelObj = labels.find((l) => l.id === filterState.labelId);
  const labelDisplay =
    filterState.labelId === "all" ? "Tất cả nhãn" : selectedLabelObj?.name || "Tất cả nhãn";

  const selectedMemberObj = members.find((m) => m.user_id === filterState.assigneeId);
  const memberDisplay =
    filterState.assigneeId === "all"
      ? "Mọi thành viên"
      : selectedMemberObj?.profile?.full_name || selectedMemberObj?.profile?.email || "Mọi thành viên";

  // Budget calculations (convert VND burned labor into project currency when non-VND)
  const totalBudget = project?.total_budget || 0;
  const currency = project?.currency || "VND";
  const currencyRateToVnd = BASELINE_RATES_TO_VND[currency] ?? 1;
  const burnedInProjectCurrency =
    currency === "VND"
      ? totalBurnedLaborVnd
      : Number((totalBurnedLaborVnd / currencyRateToVnd).toFixed(2));
  const remainingBudget = Math.max(0, totalBudget - burnedInProjectCurrency);
  const burnPercent =
    totalBudget > 0
      ? Math.min(Math.round((burnedInProjectCurrency / totalBudget) * 100), 100)
      : 0;

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card/60 p-3 shadow-xs">
      {/* Top row: Search, Quick Filters & Budget Burn Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Search input */}
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Tìm kiếm công việc..."
            value={filterState.search}
            onChange={(e) =>
              onFilterChange({ ...filterState, search: e.target.value })
            }
            className="pl-8 pr-7 text-xs h-9 bg-background"
          />
          {filterState.search && (
            <button
              type="button"
              aria-label="Xóa tìm kiếm"
              onClick={() => onFilterChange({ ...filterState, search: "" })}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Priority Filter */}
        <div className="w-36">
          <Select
            value={filterState.priority}
            onValueChange={(val) =>
              onFilterChange({
                ...filterState,
                priority: val as TaskPriority | "all",
              })
            }
          >
            <SelectTrigger className="h-9 text-xs bg-background">
              <SelectValue placeholder="Độ ưu tiên">
                {PRIORITY_LABELS[filterState.priority] || "Mọi ưu tiên"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi ưu tiên</SelectItem>
              <SelectItem value="urgent">Khẩn cấp</SelectItem>
              <SelectItem value="high">Ưu tiên cao</SelectItem>
              <SelectItem value="medium">Bình thường</SelectItem>
              <SelectItem value="low">Thấp</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Labels Filter */}
        {labels.length > 0 && (
          <div className="w-36">
            <Select
              value={filterState.labelId}
              onValueChange={(val) =>
                onFilterChange({ ...filterState, labelId: val })
              }
            >
              <SelectTrigger className="h-9 text-xs bg-background">
                <SelectValue placeholder="Nhãn màu">{labelDisplay}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả nhãn</SelectItem>
                {labels.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: l.color }}
                      />
                      {l.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Due Date Filter */}
        <div className="w-36">
          <Select
            value={filterState.dueDate}
            onValueChange={(val) =>
              onFilterChange({
                ...filterState,
                dueDate: val as BoardFilterState["dueDate"],
              })
            }
          >
            <SelectTrigger className="h-9 text-xs bg-background">
              <SelectValue placeholder="Hạn chót">
                {DUE_DATE_LABELS[filterState.dueDate]}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi hạn chót</SelectItem>
              <SelectItem value="overdue">Đã quá hạn</SelectItem>
              <SelectItem value="today">Hôm nay</SelectItem>
              <SelectItem value="week">7 ngày tới</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Label Manager Popover */}
        {!readOnly && onCreateLabel && (
          <Popover>
            <PopoverTrigger className="h-9 px-2.5 rounded-md border bg-background hover:bg-muted text-xs font-medium inline-flex items-center gap-1.5 shrink-0">
              <Tag className="h-3.5 w-3.5 text-primary" />
              <span>Nhãn</span>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-3 space-y-3 text-xs">
              <div className="font-semibold text-foreground">Quản lý nhãn bảng</div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = newLabelName.trim();
                  if (!clean || creatingLabel) return;
                  try {
                    setCreatingLabel(true);
                    await onCreateLabel(clean, newLabelColor);
                    setNewLabelName("");
                  } finally {
                    setCreatingLabel(false);
                  }
                }}
                className="space-y-2"
              >
                <Input
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder="Tên nhãn mới..."
                  className="h-7 text-xs"
                />
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    {LABEL_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewLabelColor(c)}
                        style={{ backgroundColor: c }}
                        className={`h-4 w-4 rounded-full ${newLabelColor === c ? "ring-2 ring-primary ring-offset-1" : ""}`}
                        aria-label={`Chọn màu nhãn ${c}`}
                      />
                    ))}
                  </div>
                  <Button type="submit" size="sm" disabled={!newLabelName.trim() || creatingLabel} className="h-7 px-2 text-xs">
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
              </form>
              {labels.length > 0 && (
                <div className="space-y-1 max-h-40 overflow-y-auto pt-1 border-t">
                  {labels.map((lbl) => (
                    <div key={lbl.id} className="flex items-center justify-between gap-2 py-1">
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: lbl.color }} />
                        <span className="truncate">{lbl.name}</span>
                      </span>
                      {onDeleteLabel && (
                        <button
                          type="button"
                          onClick={() => onDeleteLabel(lbl.id)}
                          className="p-1 text-muted-foreground hover:text-destructive shrink-0"
                          aria-label={`Xoá nhãn ${lbl.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>
        )}

        {/* Assignees Filter */}
        {members.length > 0 && (
          <div className="w-40">
            <Select
              value={filterState.assigneeId}
              onValueChange={(val) =>
                onFilterChange({ ...filterState, assigneeId: val })
              }
            >
              <SelectTrigger className="h-9 text-xs bg-background">
                <SelectValue placeholder="Người thực hiện">{memberDisplay}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Mọi thành viên</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {m.profile?.full_name || m.profile?.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* My Cards Toggle */}
        {currentUserId && (
          <div className="flex items-center space-x-2 bg-background px-3 py-1.5 rounded-md border h-9">
            <Switch
              id="my-cards-toggle"
              aria-label="Chỉ hiện thẻ của tôi"
              checked={filterState.onlyMyCards}
              onCheckedChange={(checked) =>
                onFilterChange({ ...filterState, onlyMyCards: checked })
              }
            />
            <Label
              htmlFor="my-cards-toggle"
              className="text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Thẻ của tôi
            </Label>
          </div>
        )}

        {/* Clear Filters Button */}
        {isFiltered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5 mr-1" />
            Xoá bộ lọc
          </Button>
        )}

        {/* View Switcher (Kanban / Table) & Quick Card Templates */}
        <div className="flex items-center gap-2">
          {onViewModeChange && (
            <div className="flex items-center rounded-lg border bg-muted/40 p-0.5 h-9 text-xs">
              <button
                type="button"
                onClick={() => onViewModeChange("kanban")}
                className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-colors ${
                  viewMode === "kanban"
                    ? "bg-background text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Kanban className="h-3.5 w-3.5" />
                <span>Kanban</span>
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange("table")}
                className={`px-2.5 py-1 rounded-md flex items-center gap-1 transition-colors ${
                  viewMode === "table"
                    ? "bg-background text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>Bảng</span>
              </button>
            </div>
          )}

          {onCreateFromTemplate && !readOnly && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 text-xs gap-1.5 bg-background">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span>Mẫu thẻ</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={() => onCreateFromTemplate("feature")}>
                  <Rocket className="mr-2 h-3.5 w-3.5 text-blue-500" />
                  <span>Tính năng mới (Feature)</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onCreateFromTemplate("bug")}>
                  <Bug className="mr-2 h-3.5 w-3.5 text-rose-500" />
                  <span>Sửa lỗi khẩn cấp (Bug)</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onCreateFromTemplate("meeting")}>
                  <ClipboardList className="mr-2 h-3.5 w-3.5 text-emerald-500" />
                  <span>Hành động sau họp (Action)</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {/* Project Budget Burn Card (Integrated) */}
        {project && ((project.total_budget || 0) > 0 || (project.default_hourly_rate || 0) > 0) && (
          <div className="ml-auto flex flex-wrap w-full sm:w-auto items-center gap-4 bg-background/80 px-3 py-1.5 rounded-lg border text-xs">
            <div className="space-y-0.5">
              {totalBudget > 0 && (
                <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <DollarSign className="h-3 w-3 text-emerald-500" />
                  <span>Ngân sách dự án:</span>
                  <span className="font-semibold text-foreground">
                    {formatCurrency(totalBudget, currency)}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-1.5 text-[11px] flex-wrap">
                <span className="text-muted-foreground">Đã chi (giờ công):</span>
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  {formatCurrency(burnedInProjectCurrency, currency)}
                </span>
                {currency !== "VND" && (
                  <span className="text-muted-foreground">
                    (≈ {formatCurrency(totalBurnedLaborVnd, "VND")})
                  </span>
                )}
                {totalBudget > 0 && (
                  <>
                    <span className="text-muted-foreground">• Còn:</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(remainingBudget, currency)}
                    </span>
                  </>
                )}
              </div>
            </div>

            {totalBudget > 0 && (
              <div className="w-20 space-y-1">
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>Giải ngân</span>
                  <span className="font-mono font-bold">{burnPercent}%</span>
                </div>
                <Progress
                  value={burnPercent}
                  className="h-1.5"
                  indicatorClassName={
                    burnPercent > 90
                      ? "bg-destructive"
                      : burnPercent > 70
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                  }
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

