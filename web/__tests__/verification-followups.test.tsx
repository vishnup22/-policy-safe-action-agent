import type { ComponentProps, ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChatView } from "@/app/(console)/chat/chat-view";
import { ReplayView } from "@/app/(console)/conversations/[id]/replay-view";
import { ActionCard } from "@/components/action-card";
import { EventNotice, VerificationBadge } from "@/components/event-notices";
import { formatResultValue } from "@/components/execution-result";
import { Providers } from "@/components/providers";
import { MockClient } from "@/lib/api/mock-client";
import { buildSeed } from "@/lib/api/mock/seed";
import { DEMO_PROMPTS, MAX_VERIFICATION_ATTEMPTS, parseVerificationDetails } from "@/lib/api/mock/stories";
import type { Event, EventOf } from "@/lib/api/types";
import {
  extractActions,
  extractFollowUps,
  followUpTiming,
  summarizeEvent,
  turnItems,
  verificationStatus,
  type VerificationStatus,
} from "@/lib/events";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const seed = buildSeed();
const byStory = (story: string) => seed.conversations.find((c) => c.story === story)!;
const fast = () => new MockClient({ latencyMs: [0, 0] });
const ofType = <T extends Event["type"]>(events: Event[], type: T) =>
  events.filter((e): e is EventOf<T> => e.type === type);

function renderWithMock(ui: ReactNode, client = fast()) {
  render(<Providers client={client}>{ui}</Providers>);
  return userEvent.setup();
}

describe("mock identity verification", () => {
  it("parses an email and a postal code, and nothing less", () => {
    expect(parseVerificationDetails("It's Maya.R@example.com, postal code 97214.")).toEqual({
      email: "maya.r@example.com",
      postal_code: "97214",
    });
    expect(parseVerificationDetails("maya.r@example.com")).toBeNull();
    expect(parseVerificationDetails("97214")).toBeNull();
  });

  it("requests verification with the contract payload, then verifies and retries the refund", async () => {
    const api = fast();
    const { conversation_id } = await api.createConversation({});
    const first = await api.sendMessage(conversation_id, DEMO_PROMPTS[0].text);
    const [requested] = ofType(first.events, "verification_requested");
    expect(requested.payload).toEqual({
      intent_id: extractActions(first.events)[0].intent.intent_id,
      reason_codes: ["IDENTITY_NOT_VERIFIED"],
    });
    expect(first.reply.text).toMatch(/email address on the order and its shipping postal code/);

    const miss = await api.sendMessage(conversation_id, "maya.r@example.com 99999");
    expect(ofType(miss.events, "verification_completed")[0].payload).toEqual({
      verified: false,
      method: "email_and_postal_code",
      order_id: "ord_q1w2e3",
      customer_id: null,
      attempts_remaining: 2,
    });
    expect(miss.reply.text).toMatch(/2 attempts left/);
    expect(extractActions(miss.events)).toHaveLength(0);

    const hit = await api.sendMessage(conversation_id, "maya.r@example.com 97214");
    const types = hit.events.map((e) => e.type);
    expect(types.indexOf("tool_call")).toBeLessThan(types.indexOf("verification_completed"));
    expect(types.indexOf("verification_completed")).toBeLessThan(types.indexOf("tool_result"));
    expect(ofType(hit.events, "verification_completed")[0].payload).toMatchObject({
      verified: true,
      customer_id: "cus_k2m9x1",
      attempts_remaining: 2,
    });
    const [retry] = extractActions(hit.events);
    expect(retry.decision?.outcome).toBe("ALLOW");
    expect(retry.intent.customer_id).toBe("cus_k2m9x1");
    expect(retry.executed).not.toBeNull();

    const { items } = await api.listConversations();
    expect(items.find((c) => c.conversation_id === conversation_id)?.customer_id).toBe("cus_k2m9x1");
  });

  it(`locks after ${MAX_VERIFICATION_ATTEMPTS} failures and stops checking`, async () => {
    const api = fast();
    const { conversation_id } = await api.createConversation({});
    await api.sendMessage(conversation_id, DEMO_PROMPTS[0].text);
    const remaining: number[] = [];
    for (const zip of ["11111", "22222", "33333", "97214"]) {
      const res = await api.sendMessage(conversation_id, `maya.r@example.com ${zip}`);
      remaining.push(ofType(res.events, "verification_completed")[0].payload.attempts_remaining);
      expect(res.events.some((e) => e.type === "action_executed")).toBe(false);
    }
    expect(remaining).toEqual([2, 1, 0, 0]);
    const log = await api.getEvents(conversation_id);
    expect(verificationStatus(log.events)).toMatchObject({ state: "locked" });
  });

  it("seeds a verified conversation: requested → failed → verified → executed", () => {
    const { events, customer_id } = byStory("verified_refund");
    const completed = ofType(events, "verification_completed").map((e) => e.payload.verified);
    expect(completed).toEqual([false, true]);
    expect(customer_id).toBe("cus_k2m9x1");
    const actions = extractActions(events);
    expect(actions.map((a) => a.decision?.outcome)).toEqual(["REQUIRE_VERIFICATION", "ALLOW"]);
    expect(actions[1].executed).not.toBeNull();
  });
});

describe("event helpers", () => {
  it("verificationStatus follows the log and stays verified once verified", () => {
    const { events } = byStory("verified_refund");
    const at = (type: Event["type"], n = 0) => events.indexOf(events.filter((e) => e.type === type)[n]);
    expect(verificationStatus(events.slice(0, at("verification_requested")))).toBeNull();
    expect(verificationStatus(events.slice(0, at("verification_requested") + 1))).toMatchObject({
      state: "requested",
      reasonCodes: ["IDENTITY_NOT_VERIFIED"],
    });
    expect(verificationStatus(events.slice(0, at("verification_completed") + 1))).toMatchObject({
      state: "failed",
      attemptsRemaining: 2,
    });
    expect(verificationStatus(events)).toMatchObject({ state: "verified", customerId: "cus_k2m9x1" });
    expect(verificationStatus(byStory("in_window").events)).toBeNull();
  });

  it("pairs follow-ups and reports timing against the due time", () => {
    const { events } = byStory("follow_up");
    const [view] = extractFollowUps(events).values();
    expect(view.scheduled?.payload.due_at).toBeTruthy();
    expect(view.fired?.payload.follow_up_id).toBe(view.followUpId);
    const fired = view.fired!;
    expect(summarizeEvent(fired, extractFollowUps(events))).toMatch(/^was due .+ UTC · (on time|\d+ (min|h) (late|early))$/);
    expect(summarizeEvent(fired)).toBe(view.followUpId);

    expect(followUpTiming("2026-11-23T12:00:00Z", "2026-11-23T12:00:20Z")).toBe("on time");
    expect(followUpTiming("2026-11-23T12:00:00Z", "2026-11-23T12:12:00Z")).toBe("12 min late");
    expect(followUpTiming("2026-11-23T12:00:00Z", "2026-11-23T09:00:00Z")).toBe("3 h early");
  });

  it("summarizes verification events for the timeline", () => {
    const [requested] = ofType(byStory("verified_refund").events, "verification_requested");
    const [miss, hit] = ofType(byStory("verified_refund").events, "verification_completed");
    expect(summarizeEvent(requested)).toBe("IDENTITY_NOT_VERIFIED");
    expect(summarizeEvent(miss)).toBe("not verified · 2 left");
    expect(summarizeEvent(hit)).toBe("verified · cus_k2m9x1");
  });

  it("rounds the fractional latencies the live API reports", () => {
    const base = { event_id: "evt_a1b2c3d4", conversation_id: "c", seq: 1, at: "2026-11-29T23:54:57Z", policy_version: null };
    const model = { ...base, type: "model_call", payload: { model: "m", input_tokens: 2268, output_tokens: 105, latency_ms: 72627.14, cost_usd: 0 } } as Event;
    const tool = { ...base, type: "tool_result", payload: { call_id: "c1", ok: true, result: {}, error: null, latency_ms: 234.08 } } as Event;
    expect(summarizeEvent(model)).toBe("2268→105 tokens · 72627 ms");
    expect(summarizeEvent(tool)).toBe("ok · 234 ms");
  });

  it("turnItems interleaves action cards and notices in log order", () => {
    const items = turnItems(byStory("verified_refund").events);
    expect(items.map((i) => (i.kind === "action" ? `action:${i.view.decision?.outcome}` : i.event.type))).toEqual([
      "action:REQUIRE_VERIFICATION",
      "verification_requested",
      "verification_completed",
      "verification_completed",
      "action:ALLOW",
    ]);
  });

  it("formats execution results", () => {
    expect(formatResultValue("amount_cents", 7500)).toBe("$75.00");
    expect(formatResultValue("due_at", "2026-11-23T12:00:00Z")).toMatch(/Nov 23, 2026.*UTC$/);
    expect(formatResultValue("status", "succeeded")).toBe("succeeded");
    expect(formatResultValue("count", 3)).toBe("3");
  });
});

describe("verification and follow-up components", () => {
  it.each<[VerificationStatus, RegExp]>([
    [{ state: "verified", customerId: "cus_k2m9x1", orderId: "ord_q1w2e3", at: "2026-11-21T11:30:00Z" }, /Verified/],
    [{ state: "requested", reasonCodes: ["IDENTITY_NOT_VERIFIED"], at: "2026-11-21T11:30:00Z" }, /Verification needed/],
    [{ state: "failed", attemptsRemaining: 1, orderId: "ord_q1w2e3", at: "2026-11-21T11:30:00Z" }, /1 try left/],
    [{ state: "locked", orderId: "ord_q1w2e3", at: "2026-11-21T11:30:00Z" }, /Verification locked/],
  ])("VerificationBadge %#", (status, label) => {
    const { container } = render(<VerificationBadge status={status} />);
    const badge = container.querySelector(`[data-verification="${status.state}"]`)!;
    expect(badge).toHaveTextContent(label);
    expect(badge.querySelector("svg")).not.toBeNull();
  });

  it("the verified badge names the customer for screen readers", () => {
    render(
      <VerificationBadge status={{ state: "verified", customerId: "cus_k2m9x1", orderId: "ord_q1w2e3", at: "2026-11-21T11:30:00Z" }} />,
    );
    expect(screen.getByText(/Identity verified by email and postal code as cus_k2m9x1/)).toBeInTheDocument();
  });

  it("follow-up notices show the due time and how the firing compared", () => {
    const { events } = byStory("follow_up");
    const followUps = extractFollowUps(events);
    const [scheduled] = ofType(events, "follow_up_scheduled");
    const [fired] = ofType(events, "follow_up_fired");
    const { unmount } = render(<EventNotice event={scheduled} followUps={followUps} />);
    expect(screen.getByRole("note")).toHaveTextContent(/Follow-up scheduled.*Due .+ UTC/);
    expect(screen.getByText(scheduled.payload.note)).toBeInTheDocument();
    unmount();
    render(<EventNotice event={fired} followUps={followUps} />);
    expect(screen.getByRole("note")).toHaveTextContent(/Follow-up fired.*was due .+ UTC \((on time|.+ late|.+ early)\)/);
  });

  it("ActionCard shows reviewer, note and executed result after an approval", () => {
    const [view] = extractActions(byStory("approved_credit").events);
    render(<ActionCard view={view} />);
    expect(screen.getByText(/Approved by ops\.lead@example\.com, then executed/)).toBeInTheDocument();
    expect(screen.getByText(/Reviewer note: “Plus member/)).toBeInTheDocument();
    const result = screen.getByLabelText("Execution result");
    expect(within(result).getByText("sc_test_7x2m")).toBeInTheDocument();
    expect(within(result).getByText("$75.00")).toBeInTheDocument();
  });

  it("ActionCard shows who rejected and why", () => {
    const [view] = extractActions(byStory("rejected_refund").events);
    render(<ActionCard view={view} />);
    expect(screen.getByText("Rejected by ops.lead@example.com — not executed")).toBeInTheDocument();
    expect(screen.getByText(/Reviewer note: “Return photos show heavy wear/)).toBeInTheDocument();
  });
});

describe("chat and replay", () => {
  it("chat: verifying an anonymous visitor shows the notices, the verified badge and the retried action", async () => {
    const user = renderWithMock(<ChatView />);
    await user.clear(screen.getByLabelText(/Customer email/));
    await user.click(screen.getByRole("button", { name: "In-window refund" }));
    expect(await screen.findByText("Identity verification requested")).toBeInTheDocument();
    expect(document.querySelector('[data-verification="requested"]')).not.toBeNull();

    await user.type(screen.getByLabelText("Message"), "maya.r@example.com 97214{Enter}");
    expect(await screen.findByText("Identity verified")).toBeInTheDocument();
    expect(document.querySelector('[data-verification="verified"]')).toHaveTextContent("Verified");
    const cards = screen.getAllByRole("article", { name: /Issue refund/ });
    expect(cards).toHaveLength(2);
    expect(cards[1].querySelector('[data-outcome="ALLOW"]')).not.toBeNull();
    expect(within(cards[1]).getByText("$32.00")).toBeInTheDocument();
  });

  it("chat: an approval resolved elsewhere updates the card with the executed result", async () => {
    const client = fast();
    const user = renderWithMock(<ChatView />, client);
    await user.click(screen.getByRole("button", { name: "$340 refund" }));
    expect(await screen.findByText(/Awaiting human approval/)).toBeInTheDocument();
    const pending = (await client.listApprovals("pending")).items.find((a) => a.conversation_id !== "conv_l4mp9q2w")!;
    await client.resolveApproval(pending.approval_id, { resolution: "approved", note: "Photo checks out" });
    expect(await screen.findByText(/then executed/, {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText(/Reviewer note: “Photo checks out”/)).toBeInTheDocument();
    expect(screen.getByText("$340.00")).toBeInTheDocument();
  }, 15_000);

  it("replay: badge, verification notices and timeline summaries", async () => {
    const user = renderWithMock(<ReplayView conversationId="conv_v3r1fy8d" />);
    const timeline = await screen.findByRole("region", { name: "Event timeline" });
    const detail = screen.getByRole("region", { name: "Event detail" });
    expect(document.querySelector('[data-verification="verified"]')).not.toBeNull();
    expect(within(timeline).getByText("not verified · 2 left")).toBeInTheDocument();

    await user.click(within(timeline).getByText("verified · cus_k2m9x1"));
    expect(within(detail).getByRole("heading", { name: "Verification completed" })).toBeInTheDocument();
    expect(within(detail).getByText("Identity verified")).toBeInTheDocument();
  });

  it("replay: an approval resolution shows the executed result and links to it", async () => {
    const user = renderWithMock(<ReplayView conversationId="conv_cr3d1t7x" />);
    const timeline = await screen.findByRole("region", { name: "Event timeline" });
    const detail = screen.getByRole("region", { name: "Event detail" });
    await user.click(within(timeline).getByText(/approved by ops\.lead/));
    expect(within(detail).getByRole("heading", { name: "Approval resolved" })).toBeInTheDocument();
    expect(within(detail).getByText(/Reviewer note:/)).toBeInTheDocument();
    expect(within(detail).getByText("sc_test_7x2m")).toBeInTheDocument();
    await user.click(within(detail).getByRole("button", { name: /event #\d+/ }));
    expect(within(detail).getByRole("heading", { name: "Action executed" })).toBeInTheDocument();
    expect(within(detail).getByText(/After approval by ops\.lead@example\.com/)).toBeInTheDocument();
  });

  it("replay: a rejected approval shows the reviewer, the note and that nothing ran", async () => {
    const user = renderWithMock(<ReplayView conversationId={byStory("rejected_refund").conversation_id} />);
    const timeline = await screen.findByRole("region", { name: "Event timeline" });
    const detail = screen.getByRole("region", { name: "Event detail" });
    await user.click(within(timeline).getByText(/rejected by ops\.lead/));
    expect(within(detail).getByText("Rejected")).toBeInTheDocument();
    expect(detail).toHaveTextContent(/Reviewer note: .Return photos show heavy wear/);
    expect(within(detail).getByText("Not executed.")).toBeInTheDocument();
    expect(within(detail).queryByLabelText("Execution result")).toBeNull();
  });

  it("chat: three wrong answers lock verification and the badge says so", async () => {
    const user = renderWithMock(<ChatView />);
    await user.clear(screen.getByLabelText(/Customer email/));
    await user.click(screen.getByRole("button", { name: "In-window refund" }));
    await screen.findByText("Identity verification requested");
    for (const [zip, reply] of [
      ["11111", /2 attempts left/],
      ["22222", /1 attempt left/],
      ["33333", /verification is now locked/],
    ] as const) {
      await user.type(screen.getByLabelText("Message"), `maya.r@example.com ${zip}{Enter}`);
      await screen.findAllByText(reply);
    }
    expect(document.querySelector('[data-verification="locked"]')).toHaveTextContent("Verification locked");
    expect(screen.getAllByText("Verification failed")).toHaveLength(2);
    expect(screen.getAllByRole("note").at(-1)).toHaveTextContent(/Verification locked/);
  }, 15_000);

  it("replay: follow-up events show due times", async () => {
    const user = renderWithMock(<ReplayView conversationId="conv_f0l5u6p7" />);
    const timeline = await screen.findByRole("region", { name: "Event timeline" });
    const detail = screen.getByRole("region", { name: "Event detail" });
    expect(within(timeline).getByText(/^was due .+ UTC · /)).toBeInTheDocument();
    await user.click(within(timeline).getByText("Follow-up scheduled"));
    expect(within(detail).getByRole("note")).toHaveTextContent(/Due .+ UTC/);
  });
});
