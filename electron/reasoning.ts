import type { ModelInfo } from "./types";

// The installed Codex catalog owns this open-ended list; don't invent support.
export function reasoningOptions(model?: ModelInfo) {
  return (model?.supportedReasoningEfforts || []).filter(
    (option, index, all) =>
      typeof option.reasoningEffort === "string" &&
      !!option.reasoningEffort &&
      all.findIndex((o) => o.reasoningEffort === option.reasoningEffort) === index,
  );
}

export function resolveReasoning(model?: ModelInfo, preferred?: string) {
  const options = reasoningOptions(model);
  return [preferred, model?.defaultReasoningEffort, options[0]?.reasoningEffort]
    .find((value) => options.some((o) => o.reasoningEffort === value));
}

export function reasoningLabel(value: string) {
  const labels: Record<string, string> = {
    none: "None", minimal: "Minimal", low: "Low", medium: "Medium",
    high: "High", xhigh: "Extra High", max: "Max", ultra: "Ultra",
  };
  return labels[value] || value;
}
