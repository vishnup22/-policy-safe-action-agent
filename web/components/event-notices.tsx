import type { ReactNode } from "react";
import { BadgeCheck, BellRing, CalendarClock, LockKeyhole, ShieldAlert, ShieldQuestion, type LucideIcon } from "lucide-react";
import { followUpTiming, type FollowUpView, type NoticeEvent, type VerificationStatus } from "@/lib/events";
import { cn, formatDateTime } from "@/lib/utils";

const TONES = {
  ok: "border-emerald-600/25 bg-emerald-50/80 text-emerald-800 dark:border-emerald-300/25 dark:bg-emerald-400/10 dark:text-emerald-200",
  info: "border-sky-600/25 bg-sky-50/80 text-sky-900 dark:border-sky-300/25 dark:bg-sky-400/10 dark:text-sky-200",
  warn: "border-amber-600/25 bg-amber-50/80 text-amber-900 dark:border-amber-300/25 dark:bg-amber-400/10 dark:text-amber-200",
  bad: "border-rose-600/25 bg-rose-50/80 text-rose-800 dark:border-rose-300/25 dark:bg-rose-400/10 dark:text-rose-200",
} as const;

const BADGE: Record<VerificationStatus["state"], { icon: LucideIcon; tone: keyof typeof TONES }> = {
  verified: { icon: BadgeCheck, tone: "ok" },
  requested: { icon: ShieldQuestion, tone: "info" },
  failed: { icon: ShieldAlert, tone: "warn" },
  locked: { icon: LockKeyhole, tone: "bad" },
};

function badgeLabel(status: VerificationStatus): string {
  switch (status.state) {
    case "verified":
      return "Verified";
    case "requested":
      return "Verification needed";
    case "failed":
      return `Not verified · ${status.attemptsRemaining} ${status.attemptsRemaining === 1 ? "try" : "tries"} left`;
    case "locked":
      return "Verification locked";
  }
}

/** Conversation-level identity state, derived from verification events. */
export function VerificationBadge({ status, className }: { status: VerificationStatus; className?: string }) {
  const { icon: Icon, tone } = BADGE[status.state];
  const detail =
    status.state === "verified"
      ? `Identity verified by email and postal code${status.customerId ? ` as ${status.customerId}` : ""} on ${formatDateTime(status.at)} UTC`
      : undefined;
  return (
    <span
      data-verification={status.state}
      title={detail}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {badgeLabel(status)}
      {detail && <span className="sr-only">: {detail}</span>}
    </span>
  );
}

function Notice({
  icon: Icon,
  tone,
  title,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div role="note" className={cn("flex gap-2 rounded-xl border px-3 py-2 text-xs", TONES[tone])}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium">{title}</p>
        {children}
      </div>
    </div>
  );
}

/** Inline card for verification and follow-up events, used by chat turns and the replay detail. */
export function EventNotice({ event, followUps }: { event: NoticeEvent; followUps?: Map<string, FollowUpView> }) {
  switch (event.type) {
    case "verification_requested":
      return (
        <Notice icon={ShieldQuestion} tone="info" title="Identity verification requested">
          <p>
            The action waits until the customer proves they own the order (email + shipping postal code).
            {event.payload.reason_codes.length > 0 && (
              <>
                {" "}
                Reason: <code className="font-mono">{event.payload.reason_codes.join(", ")}</code>
              </>
            )}
          </p>
        </Notice>
      );
    case "verification_completed": {
      const p = event.payload;
      if (p.verified) {
        return (
          <Notice icon={BadgeCheck} tone="ok" title="Identity verified">
            <p>
              Email and postal code match order <code className="font-mono">{p.order_id}</code>
              {p.customer_id && (
                <>
                  {" "}
                  · customer <code className="font-mono">{p.customer_id}</code>
                </>
              )}
            </p>
          </Notice>
        );
      }
      return p.attempts_remaining > 0 ? (
        <Notice icon={ShieldAlert} tone="warn" title="Verification failed">
          <p>
            Details didn&apos;t match order <code className="font-mono">{p.order_id}</code> ·{" "}
            {p.attempts_remaining} {p.attempts_remaining === 1 ? "attempt" : "attempts"} left
          </p>
        </Notice>
      ) : (
        <Notice icon={LockKeyhole} tone="bad" title="Verification locked">
          <p>No attempts left for this conversation; money and order changes stay blocked.</p>
        </Notice>
      );
    }
    case "follow_up_scheduled":
      return (
        <Notice icon={CalendarClock} tone="info" title="Follow-up scheduled">
          <p>
            Due <time dateTime={event.payload.due_at}>{formatDateTime(event.payload.due_at)} UTC</time> ·{" "}
            <code className="font-mono">{event.payload.follow_up_id}</code>
          </p>
          <p className="text-muted-foreground">{event.payload.note}</p>
        </Notice>
      );
    case "follow_up_fired": {
      const due = followUps?.get(event.payload.follow_up_id)?.scheduled?.payload.due_at;
      return (
        <Notice icon={BellRing} tone="info" title="Follow-up fired">
          <p>
            Fired <time dateTime={event.at}>{formatDateTime(event.at)} UTC</time>
            {due && (
              <>
                {" "}
                · was due <time dateTime={due}>{formatDateTime(due)} UTC</time> ({followUpTiming(due, event.at)})
              </>
            )}{" "}
            · <code className="font-mono">{event.payload.follow_up_id}</code>
          </p>
        </Notice>
      );
    }
  }
}
