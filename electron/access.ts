import type { AccessLevel } from "./types";

export function isAccessLevel(value: unknown): value is AccessLevel {
  return value === "read-only" || value === "project" || value === "full";
}

export function accessPolicy(
  access: AccessLevel,
  projectPath: string,
  internal = false,
) {
  if (internal || access === "read-only")
    return {
      approvalPolicy: "never",
      sandbox: "read-only",
      sandboxPolicy: { type: "readOnly", networkAccess: false },
    };
  if (access === "full")
    return {
      approvalPolicy: "never",
      sandbox: "danger-full-access",
      sandboxPolicy: { type: "dangerFullAccess" },
    };
  return {
    approvalPolicy: "on-request",
    sandbox: "workspace-write",
    sandboxPolicy: {
      type: "workspaceWrite",
      writableRoots: [projectPath],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
  };
}
