import type { AccessLevel } from "./api";
export const accessOptions: {
  value: AccessLevel;
  label: string;
  description: string;
}[] = [
  {
    value: "read-only",
    label: "Read only",
    description: "파일 읽기만 · 파일 수정 및 네트워크 접근 제한",
  },
  {
    value: "project",
    label: "Project access",
    description: "프로젝트 파일 수정 · 추가 권한은 실행 전 승인",
  },
  {
    value: "full",
    label: "Full access",
    description: "모든 파일과 네트워크 접근 · 승인 없이 실행",
  },
];
export const accessDescription = (access: AccessLevel) =>
  accessOptions.find((option) => option.value === access)?.description ||
  accessOptions[1].description;
