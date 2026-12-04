import type { ConversationSummary, Event, Usage } from "@/lib/api/types";

export const EMPTY_USAGE: Usage = {
  model_calls: 0,
  input_tokens: 0,
  output_tokens: 0,
  model_latency_ms: 0,
  cost_usd: 0,
};

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function add(a: Usage, b: Usage): Usage {
  return {
    model_calls: a.model_calls + b.model_calls,
    input_tokens: a.input_tokens + b.input_tokens,
    output_tokens: a.output_tokens + b.output_tokens,
    model_latency_ms: round(a.model_latency_ms + b.model_latency_ms, 2),
    cost_usd: round(a.cost_usd + b.cost_usd, 6),
  };
}

export function usageFromEvents(events: Event[]): Usage {
  return events.reduce<Usage>(
    (total, e) =>
      e.type === "model_call"
        ? add(total, {
            model_calls: 1,
            input_tokens: e.payload.input_tokens,
            output_tokens: e.payload.output_tokens,
            model_latency_ms: e.payload.latency_ms,
            cost_usd: e.payload.cost_usd,
          })
        : total,
    EMPTY_USAGE,
  );
}

export function totalUsage(conversations: ConversationSummary[]): Usage {
  return conversations.reduce<Usage>((total, c) => add(total, c.usage), EMPTY_USAGE);
}
