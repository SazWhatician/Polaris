"use client";

import { useState, useEffect, useMemo } from "react";
import {
  CheckCircle2,
  Circle,
  Trash2,
  Plus,
  X,
  Calendar,
  Tag,
  Search,
  Check,
  ListTodo,
} from "lucide-react";
import { toast } from "sonner";

import {
  type TodoItem,
  type TodoPriority,
  type TodoCategory,
  getStoredTodos,
  fetchUserTodosFromCloud,
  addTodo,
  toggleTodo,
  deleteTodo,
  clearCompletedTodos,
} from "@/lib/todo-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const CATEGORIES: TodoCategory[] = [
  "General",
  "Revision",
  "Syllabus",
  "RAG Research",
  "Assignment",
  "Exam Prep",
];

const PRIORITIES: { label: string; value: TodoPriority; dot: string }[] = [
  { label: "High", value: "high", dot: "bg-rose-500" },
  { label: "Medium", value: "medium", dot: "bg-amber-500" },
  { label: "Low", value: "low", dot: "bg-emerald-500" },
];

function getPriorityMeta(priority: TodoPriority) {
  return PRIORITIES.find((p) => p.value === priority) ?? PRIORITIES[1]!;
}

export function TodoDrawer() {
  const [isOpen, setIsOpen] = useState(false);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [selectedPriority, setSelectedPriority] = useState<TodoPriority>("medium");
  const [selectedCategory, setSelectedCategory] = useState<TodoCategory>("General");
  const [newDueDate, setNewDueDate] = useState("");
  const [filterTab, setFilterTab] = useState<"all" | "active" | "completed" | "high">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);

  const refreshTodos = () => {
    setTodos(getStoredTodos());
  };

  useEffect(() => {
    refreshTodos();
    fetchUserTodosFromCloud().catch(() => {});

    const handleUpdate = () => refreshTodos();
    const handleOpen = () => setIsOpen(true);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
      if (e.altKey && (e.key === "t" || e.key === "T")) {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };

    window.addEventListener("polaris:todos-updated", handleUpdate);
    window.addEventListener("polaris:open-todo", handleOpen);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("polaris:todos-updated", handleUpdate);
      window.removeEventListener("polaris:open-todo", handleOpen);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    addTodo(newTitle, selectedPriority, selectedCategory, newDueDate);
    setNewTitle("");
    setNewDueDate("");
    setShowAddForm(false);
    toast.success("Task added");
  };

  const handleToggle = (id: string, currentStatus: boolean) => {
    toggleTodo(id);
    if (!currentStatus) {
      toast.success("Task completed");
    }
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    deleteTodo(id);
    toast.info("Task removed");
  };

  const handleClearCompleted = () => {
    const completedCount = todos.filter((t) => t.completed).length;
    if (completedCount === 0) return;
    clearCompletedTodos();
    toast.info(`Cleared ${completedCount} completed task${completedCount > 1 ? "s" : ""}`);
  };

  const filteredTodos = useMemo(() => {
    return todos.filter((item) => {
      if (filterTab === "active" && item.completed) return false;
      if (filterTab === "completed" && !item.completed) return false;
      if (filterTab === "high" && item.priority !== "high") return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return item.title.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
      }
      return true;
    });
  }, [todos, filterTab, searchQuery]);

  const totalCount = todos.length;
  const completedCount = todos.filter((t) => t.completed).length;
  const remainingCount = totalCount - completedCount;
  const progressPercent = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm duration-200 animate-in fade-in"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="relative flex h-full w-full max-w-md flex-col border-l border-border bg-background/95 text-foreground shadow-2xl backdrop-blur-2xl duration-200 animate-in slide-in-from-right"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
                  <ListTodo className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold tracking-tight text-foreground">
                    Study Tasks
                  </h2>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {remainingCount} remaining · {progressPercent}% complete
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                title="Close (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Minimal Progress Bar */}
            <div className="border-b border-border px-5 py-3">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-foreground transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Search & Action Controls */}
            <div className="space-y-3 border-b border-border px-5 py-3.5">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    data-agent-target="todo-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter tasks..."
                    className="h-9 w-full rounded-xl border border-border bg-card pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground/40 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <Button
                  size="sm"
                  data-agent-target="todo-add-toggle"
                  onClick={() => setShowAddForm(!showAddForm)}
                  className="h-9 gap-1.5 rounded-xl bg-foreground px-3.5 text-xs font-semibold text-background hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{showAddForm ? "Close" : "Add"}</span>
                </Button>
              </div>

              {showAddForm && (
                <form
                  onSubmit={handleAdd}
                  className="space-y-3 rounded-xl border border-border bg-card p-3.5 duration-150 animate-in fade-in"
                >
                  <input
                    type="text"
                    data-agent-target="todo-title-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Task description..."
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground/40 focus:outline-none"
                    autoFocus
                  />

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        Category
                      </label>
                      <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value as TodoCategory)}
                        className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground focus:outline-none"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        Priority
                      </label>
                      <div className="flex h-8 gap-1 rounded-lg border border-border bg-background p-0.5">
                        {PRIORITIES.map((p) => (
                          <button
                            type="button"
                            key={p.value}
                            onClick={() => setSelectedPriority(p.value)}
                            className={cn(
                              "flex-1 rounded-md text-[11px] font-medium transition-colors",
                              selectedPriority === p.value
                                ? "bg-muted text-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    placeholder="Due date or note (optional)"
                    className="h-8 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />

                  <div className="flex justify-end gap-1.5 pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAddForm(false)}
                      className="h-8 rounded-lg text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      data-agent-target="todo-save-btn"
                      size="sm"
                      className="h-8 gap-1 rounded-lg bg-foreground px-3 text-xs font-semibold text-background hover:opacity-90"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save
                    </Button>
                  </div>
                </form>
              )}

              {/* Segmented Filter Tabs */}
              <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted/60 p-1 text-xs">
                <FilterTabButton
                  active={filterTab === "all"}
                  onClick={() => setFilterTab("all")}
                  label="All"
                  count={totalCount}
                />
                <FilterTabButton
                  active={filterTab === "active"}
                  onClick={() => setFilterTab("active")}
                  label="Active"
                  count={remainingCount}
                />
                <FilterTabButton
                  active={filterTab === "completed"}
                  onClick={() => setFilterTab("completed")}
                  label="Done"
                  count={completedCount}
                />
                <FilterTabButton
                  active={filterTab === "high"}
                  onClick={() => setFilterTab("high")}
                  label="High"
                  count={todos.filter((t) => t.priority === "high" && !t.completed).length}
                />
              </div>
            </div>

            {/* Todo List */}
            <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4">
              {filteredTodos.length === 0 ? (
                <div className="flex h-60 flex-col items-center justify-center space-y-3 rounded-2xl border border-dashed border-border p-6 text-center">
                  <ListTodo className="h-6 w-6 text-muted-foreground/60" />
                  <div>
                    <p className="text-sm font-medium text-foreground">No tasks</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {searchQuery
                        ? "Try clearing your search query."
                        : filterTab === "completed"
                          ? "Completed tasks will appear here."
                          : "Add a study task to get started."}
                    </p>
                  </div>
                  {!searchQuery && filterTab === "all" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowAddForm(true)}
                      className="rounded-xl text-xs"
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      New Task
                    </Button>
                  )}
                </div>
              ) : (
                filteredTodos.map((item) => {
                  const priorityMeta = getPriorityMeta(item.priority);

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleToggle(item.id, item.completed)}
                      className={cn(
                        "group flex cursor-pointer select-none items-start gap-3 rounded-xl border p-3.5 transition-colors",
                        item.completed
                          ? "border-border/50 bg-muted/20 opacity-65"
                          : "border-border bg-card hover:border-foreground/25",
                      )}
                    >
                      <button
                        type="button"
                        className="mt-0.5 shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggle(item.id, item.completed);
                        }}
                      >
                        {item.completed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            "text-xs leading-relaxed",
                            item.completed
                              ? "text-muted-foreground line-through"
                              : "font-medium text-foreground",
                          )}
                        >
                          {item.title}
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2 py-0.5 font-medium text-foreground/80">
                            <span className={cn("h-1.5 w-1.5 rounded-full", priorityMeta.dot)} />
                            {priorityMeta.label}
                          </span>

                          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5">
                            <Tag className="h-2.5 w-2.5" />
                            {item.category}
                          </span>

                          {item.dueDate && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5">
                              <Calendar className="h-2.5 w-2.5" />
                              {item.dueDate}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => handleDelete(item.id, e)}
                        className="rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                        title="Delete task"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs">
              <span className="text-muted-foreground">
                Shortcut{" "}
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                  Alt+T
                </kbd>
              </span>
              {completedCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClearCompleted}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="mr-1 h-3 w-3" />
                  Clear Done ({completedCount})
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function FilterTabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors",
        active
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <span>{label}</span>
      <span className="text-[10px] tabular-nums opacity-70">{count}</span>
    </button>
  );
}
