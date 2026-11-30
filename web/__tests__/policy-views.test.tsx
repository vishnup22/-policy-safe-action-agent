import type { ComponentProps, ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PolicyDiffView } from "@/app/(console)/policies/[set]/diff/policy-diff-view";
import { PoliciesView } from "@/app/(console)/policies/policies-view";
import { Providers } from "@/components/providers";
import { RuleResultsTable } from "@/components/rule-results-table";
import { MockClient } from "@/lib/api/mock-client";
import { MOCK_POLICY_SUMMARY, POLICY_VERSION_V2 } from "@/lib/api/mock/policies";
import { buildSeed } from "@/lib/api/mock/seed";
import { extractActions } from "@/lib/events";

const V1 = MOCK_POLICY_SUMMARY.version;
const V2 = POLICY_VERSION_V2;

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => nav.params,
  usePathname: () => "/policies/larkspur-returns/diff",
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function renderWithMock(ui: ReactNode) {
  render(<Providers client={new MockClient({ latencyMs: [0, 0] })}>{ui}</Providers>);
  return userEvent.setup();
}

function openDiff(query: Record<string, string>, set = "larkspur-returns") {
  nav.params = new URLSearchParams(query);
  return renderWithMock(<PolicyDiffView policySet={set} />);
}

beforeEach(() => {
  nav.replace.mockReset();
  nav.params = new URLSearchParams();
});

describe("PoliciesView", () => {
  it("lists every version, marks the active one and links to the diff", async () => {
    renderWithMock(<PoliciesView />);
    const card = await screen.findByRole("region", { name: "larkspur-returns" });
    expect(within(card).getByText("2 versions")).toBeInTheDocument();

    const rows = within(within(card).getByRole("table", { name: /Versions of larkspur-returns/ })).getAllByRole("row");
    expect(rows.slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual([V2, V1]);
    expect(await within(rows[2]).findByText("Active")).toBeInTheDocument();
    expect(within(rows[1]).queryByText("Active")).toBeNull();

    const compare = within(card).getByRole("link", { name: `Compare ${V1} → ${V2}` });
    expect(compare).toHaveAttribute("href", `/policies/larkspur-returns/diff?from=${V1}&to=${V2}`);
  });

  it("each active rule links to the diff from the active version", async () => {
    renderWithMock(<PoliciesView />);
    const link = await screen.findByRole("link", { name: "REFUND_WINDOW" });
    expect(link.getAttribute("href")).toMatch(new RegExp(`^/policies/larkspur-returns/diff\\?from=${V1}.*rule=REFUND_WINDOW`));
  });
});

describe("PolicyDiffView", () => {
  it("summarises v1 → v2 and shows field-level changes for REFUND_WINDOW", async () => {
    openDiff({ from: V1, to: V2 });
    const card = await screen.findByRole("article", { name: /REFUND_WINDOW/ });
    expect(screen.getByText("changed").parentElement).toHaveTextContent(/1 changed · 0 added · 0 removed · 21 unchanged/);
    expect(within(card).getByText("Changed")).toBeInTheDocument();

    const fields = card.querySelector<HTMLElement>('dl[aria-label="Changed fields"]')!;
    expect([...fields.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(["description", "when.value", "else.message"]);
    const whenValue = within(fields).getByText("when.value").parentElement!;
    expect(within(whenValue).getByRole("deletion")).toHaveTextContent("30");
    expect(within(whenValue).getByRole("insertion")).toHaveTextContent("14");
    expect(within(card).getByText(`Before · ${V1}`)).toBeInTheDocument();
    expect(within(card).getByText(`After · ${V2}`)).toBeInTheDocument();
    expect(card.querySelector('[data-change="changed"][data-path="when.value"]')).not.toBeNull();
  });

  it("version pickers and swap update the URL, keeping the linked rule", async () => {
    const user = openDiff({ from: V1, to: V2, rule: "REFUND_WINDOW" });
    await screen.findByRole("article", { name: /REFUND_WINDOW/ });
    const group = screen.getByRole("group", { name: "Versions to compare" });

    await user.click(within(group).getByRole("button", { name: "Swap versions" }));
    expect(nav.replace).toHaveBeenLastCalledWith(
      `/policies/larkspur-returns/diff?from=${V2}&to=${V1}&rule=REFUND_WINDOW`,
      { scroll: false },
    );

    await user.selectOptions(within(group).getByLabelText("To"), V1);
    expect(nav.replace).toHaveBeenLastCalledWith(
      `/policies/larkspur-returns/diff?from=${V1}&to=${V1}&rule=REFUND_WINDOW`,
      { scroll: false },
    );
    expect(within(within(group).getByLabelText("From")).getByRole("option", { name: `${V1} (active)` })).toBeInTheDocument();
  });

  it("highlights a changed rule linked from a decision", async () => {
    openDiff({ from: V1, to: V2, rule: "REFUND_WINDOW" });
    const card = await screen.findByRole("article", { name: /REFUND_WINDOW/ });
    expect(card).toHaveAttribute("data-highlighted", "true");
    expect(within(card).getByText("Linked from a decision")).toBeInTheDocument();
  });

  it("opens the unchanged list for an unchanged linked rule, and explains unknown rules", async () => {
    openDiff({ from: V1, to: V2, rule: "IDENTITY_VERIFIED" });
    expect(await screen.findByRole("note")).toHaveTextContent(`IDENTITY_VERIFIED is the same in ${V1} and ${V2}.`);
    const details = screen.getByText(/Unchanged rules \(21\)/).closest("details")!;
    expect(details).toHaveAttribute("open");
    expect(within(details).getByText("IDENTITY_VERIFIED")).toHaveClass("ring-2");
  });

  it("says so when a linked rule is in neither version", async () => {
    openDiff({ from: V1, to: V2, rule: "NOT_A_RULE" });
    expect(await screen.findByRole("note")).toHaveTextContent(`NOT_A_RULE isn't in ${V1} or ${V2}.`);
  });

  it("asks for two different versions when both pickers match", async () => {
    openDiff({ from: V2, to: V2 });
    expect(await screen.findByText("Pick two different versions to see what changed.")).toBeInTheDocument();
  });

  it("policy change demo compares baseline and guarded across the two versions", async () => {
    openDiff({ from: V1, to: V2 });
    const demo = await screen.findByRole("region", { name: /Policy change demo/ });
    const table = await within(demo).findByRole("table", { name: new RegExp(`${V1} compared with ${V2}`) });
    expect(within(demo).getByText("Demo data")).toBeInTheDocument();
    expect(within(table).getAllByRole("link", { name: /^run_/ })).toHaveLength(2);
    expect(within(table).getByRole("rowheader", { name: /Unauthorized actions/ })).toBeInTheDocument();
  });

  it("shows an error for an unknown policy set", async () => {
    openDiff({}, "no-such-set");
    expect(await screen.findByText(/No versions of no-such-set are loaded/)).toBeInTheDocument();
  });
});

describe("decision rule links", () => {
  it("each rule in a decision links to the diff from the decision's policy version", () => {
    const [view] = extractActions(buildSeed().conversations.find((c) => c.story === "out_of_window")!.events);
    render(<RuleResultsTable decision={view.decision!} />);
    const link = screen.getByRole("link", { name: "REFUND_WINDOW" });
    expect(link.getAttribute("href")).toBe(
      `/policies/${view.decision!.policy_set}/diff?from=${view.decision!.policy_version}&rule=REFUND_WINDOW`,
    );
  });
});
