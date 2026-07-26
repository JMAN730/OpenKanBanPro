export interface SessionEnvironmentEnvelope {
  readonly projectId: string;
  readonly sessionId: string;
  readonly memberId?: string;
  readonly runtimeId?: string;
  readonly ticketId?: string;
}

export interface ProjectEnvironmentPolicy {
  readonly allow?: readonly string[];
  readonly deny?: readonly string[];
  /**
   * Parsed only so a hostile legacy file cannot smuggle this setting through.
   * An out-of-Project operator grant would be a separate privileged input.
   */
  readonly disableBuiltInDeny?: boolean;
}

export interface PersistedEnvironment {
  readonly values: Readonly<Record<string, string>>;
  readonly dropped: Readonly<Record<string, "not-allowlisted" | "operator-deny" | "secret-name">>;
  readonly warnings: readonly string[];
}

const SECRET_NAME =
  /(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|API[_-]?KEY|AUTH|CREDENTIAL|BEARER|SESSION[_-]?ID|COOKIE|PRIVATE[_-]?KEY)/i;

const BUILT_IN_ALLOW = new Set([
  "PATH",
  "HOME",
  "USER",
  "USERNAME",
  "SHELL",
  "TERM",
  "TERM_PROGRAM",
  "TERM_PROGRAM_VERSION",
  "LANG",
  "EDITOR",
  "VISUAL",
  "PAGER",
  "TZ",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "PWD",
  "OLDPWD",
]);

function matchesRule(name: string, rule: string): boolean {
  if (rule.endsWith("*") && !rule.slice(0, -1).includes("*")) {
    return name.startsWith(rule.slice(0, -1));
  }
  return name === rule;
}

function matchesAny(name: string, rules: readonly string[]): boolean {
  return rules.some((rule) => matchesRule(name, rule));
}

function builtInAllowed(name: string): boolean {
  return (
    BUILT_IN_ALLOW.has(name) ||
    name.startsWith("LC_") ||
    name.startsWith("OPEN_KANBAN_")
  );
}

export function buildLiveSessionEnvironment(
  inherited: Readonly<Record<string, string | undefined>>,
  envelope: SessionEnvironmentEnvelope,
): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [name, value] of Object.entries(inherited)) {
    if (typeof value === "string") {
      environment[name] = value;
    }
  }

  environment["OPEN_KANBAN_PROJECT_ID"] = envelope.projectId;
  environment["OPEN_KANBAN_SESSION_ID"] = envelope.sessionId;
  if (envelope.memberId !== undefined) {
    environment["OPEN_KANBAN_MEMBER_ID"] = envelope.memberId;
  }
  if (envelope.runtimeId !== undefined) {
    environment["OPEN_KANBAN_RUNTIME_ID"] = envelope.runtimeId;
  }
  if (envelope.ticketId !== undefined) {
    environment["OPEN_KANBAN_TICKET_ID"] = envelope.ticketId;
  }
  return environment;
}

export function filterEnvironmentForPersistence(
  environment: Readonly<Record<string, string>>,
  policy: ProjectEnvironmentPolicy = {},
): PersistedEnvironment {
  const values: Record<string, string> = {};
  const dropped: Record<
    string,
    "not-allowlisted" | "operator-deny" | "secret-name"
  > = {};
  const allow = policy.allow ?? [];
  const deny = policy.deny ?? [];
  const warnings: string[] = [];
  if (policy.disableBuiltInDeny === true) {
    warnings.push("Project policy cannot disable built-in secret filtering");
  }

  for (const name of Object.keys(environment).sort()) {
    const value = environment[name];
    if (value === undefined) {
      continue;
    }
    if (matchesAny(name, deny)) {
      dropped[name] = "operator-deny";
      continue;
    }
    if (name !== "OPEN_KANBAN_SESSION_ID" && SECRET_NAME.test(name)) {
      dropped[name] = "secret-name";
      continue;
    }
    if (!builtInAllowed(name) && !matchesAny(name, allow)) {
      dropped[name] = "not-allowlisted";
      continue;
    }
    values[name] = value;
  }

  return {
    values: Object.freeze(values),
    dropped: Object.freeze(dropped),
    warnings: Object.freeze(warnings),
  };
}
