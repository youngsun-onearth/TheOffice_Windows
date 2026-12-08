import type { ModelInfo } from "../electron/types";
import { reasoningLabel, reasoningOptions } from "../electron/reasoning";

export default function ReasoningSelect({
  model, value, disabled, label, onChange,
}: {
  model?: ModelInfo;
  value?: string;
  disabled?: boolean;
  label: string;
  onChange: (value: string) => void;
}) {
  const options = reasoningOptions(model);
  const unavailable = !options.length;
  return (
    <select
      aria-label={label}
      value={value || ""}
      disabled={disabled || unavailable}
      title={unavailable ? "Codex가 이 모델의 추론 수준 정보를 제공하지 않습니다" : "변경한 추론 수준은 다음 업무부터 적용됩니다"}
      onChange={(e) => onChange(e.target.value)}
    >
      {!options.some((o) => o.reasoningEffort === value) && (
        <option value={value || ""}>{value ? reasoningLabel(value) : "모델 기본값"}</option>
      )}
      {options.map((o) => (
        <option key={o.reasoningEffort} value={o.reasoningEffort} title={o.description}>
          {reasoningLabel(o.reasoningEffort)}{o.reasoningEffort === model?.defaultReasoningEffort ? " · 기본" : ""}
        </option>
      ))}
    </select>
  );
}
