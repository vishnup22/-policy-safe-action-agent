import { formatCents, formatDateTime } from "@/lib/utils";

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function formatResultValue(key: string, value: unknown): string {
  if (typeof value === "number" && key.endsWith("_cents")) return formatCents(value);
  if (typeof value === "string" && ISO_DATETIME.test(value)) return `${formatDateTime(value)} UTC`;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

/** The system-of-record result of an executed action (refund id, status, amount…). */
export function ExecutionResult({ result, label = "Execution result" }: { result: Record<string, unknown>; label?: string }) {
  const entries = Object.entries(result);
  if (entries.length === 0) return null;
  return (
    <dl
      aria-label={label}
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-xl border border-emerald-600/20 bg-emerald-50/60 px-3 py-2 font-mono text-xs dark:border-emerald-300/15 dark:bg-emerald-400/5"
    >
      {entries.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="break-words">{formatResultValue(k, v)}</dd>
        </div>
      ))}
    </dl>
  );
}
