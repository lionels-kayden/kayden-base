export default function WorkspaceLoading() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Đang tải trang...">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-52 rounded-lg bg-muted" />
          <div className="h-4 w-72 max-w-full rounded-md bg-muted/70" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-24 rounded-lg bg-muted" />
          <div className="h-9 w-28 rounded-lg bg-muted" />
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-xl border border-border/70 bg-card p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-20 rounded bg-muted" />
              <div className="h-8 w-8 rounded-lg bg-muted/80" />
            </div>
            <div className="h-6 w-24 rounded bg-muted" />
            <div className="h-3 w-32 max-w-full rounded bg-muted/60" />
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-border/70 bg-card p-5 space-y-4">
        <div className="h-5 w-44 rounded bg-muted" />
        <div className="space-y-2.5">
          <div className="h-12 w-full rounded-lg bg-muted/60" />
          <div className="h-12 w-full rounded-lg bg-muted/50" />
          <div className="h-12 w-3/4 rounded-lg bg-muted/40" />
        </div>
      </div>
    </div>
  );
}
