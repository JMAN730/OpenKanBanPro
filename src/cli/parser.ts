export type CliCommand =
  | Readonly<{
      domain: "agents";
      action: "detect" | "doctor" | "list";
    }>
  | Readonly<{
      domain: "agents";
      action: "init-folder";
      force: boolean;
    }>
  | Readonly<{ domain: "leases"; action: "list" }>
  | Readonly<{
      domain: "leases";
      action: "release";
      resource: string;
      yes: boolean;
    }>
  | Readonly<{ domain: "machines"; action: "list" }>
  | Readonly<{
      domain: "sync";
      action: "apply" | "detect" | "status";
    }>
  | Readonly<{
      domain: "ticket";
      action: "assign";
      ticketSelector: string;
      memberSelector?: string;
      clear: boolean;
    }>;

export type ParsedCli =
  | Readonly<{ kind: "help"; topic: readonly string[] }>
  | Readonly<{ kind: "version" }>
  | Readonly<{
      kind: "command";
      project: string;
      json: boolean;
      noColor: boolean;
      command: CliCommand;
    }>;

export class CliUsageError extends Error {
  public readonly code = "USAGE";

  public constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

function usage(message: string): never {
  throw new CliUsageError(message);
}

function nextValue(arguments_: readonly string[], index: number): string {
  const value = arguments_[index];
  if (value === undefined || value.startsWith("-")) {
    usage("Expected a value after the option");
  }
  return value;
}

function parseCommand(tokens: readonly string[]): CliCommand {
  const [domain, action, ...rest] = tokens;
  if (domain === "agents") {
    if (
      (action === "detect" || action === "doctor" || action === "list") &&
      rest.length === 0
    ) {
      return { domain, action };
    }
    if (action === "init-folder") {
      if (rest.length === 0) {
        return { domain, action, force: false };
      }
      if (rest.length === 1 && rest[0] === "--force") {
        return { domain, action, force: true };
      }
    }
    usage("Unknown agents command");
  }
  if (domain === "leases") {
    if (action === "list" && rest.length === 0) {
      return { domain, action };
    }
    if (action === "release") {
      const resource = rest[0];
      if (resource === undefined || resource.startsWith("-")) {
        usage("leases release requires a resource");
      }
      if (rest.length === 1) {
        return { domain, action, resource, yes: false };
      }
      if (rest.length === 2 && rest[1] === "--yes") {
        return { domain, action, resource, yes: true };
      }
    }
    usage("Unknown leases command");
  }
  if (domain === "machines" && action === "list" && rest.length === 0) {
    return { domain, action };
  }
  if (
    domain === "sync" &&
    (action === "detect" || action === "status" || action === "apply") &&
    rest.length === 0
  ) {
    return { domain, action };
  }
  if (domain === "ticket" && action === "assign") {
    const ticketSelector = rest[0];
    if (ticketSelector === undefined || ticketSelector.startsWith("-")) {
      usage("ticket assign requires a Ticket selector");
    }
    const options = rest.slice(1);
    if (options.length === 1 && options[0] === "--clear") {
      return { domain, action, ticketSelector, clear: true };
    }
    if (options.length === 2 && options[0] === "--member") {
      const memberSelector = options[1];
      if (memberSelector === undefined || memberSelector.startsWith("-")) {
        usage("--member requires a Member selector");
      }
      return {
        domain,
        action,
        ticketSelector,
        memberSelector,
        clear: false,
      };
    }
    usage("ticket assign requires exactly one of --member or --clear");
  }
  usage("Unknown command");
}

export function parseCliArguments(arguments_: readonly string[]): ParsedCli {
  if (
    arguments_.length > 128 ||
    arguments_.some(
      (argument) => argument.length > 4_096 || argument.includes("\0"),
    )
  ) {
    usage("Arguments exceed the CLI safety limits");
  }
  if (arguments_.includes("--version")) {
    if (arguments_.length !== 1) {
      usage("--version is a root option");
    }
    return { kind: "version" };
  }
  if (arguments_.includes("--help") || arguments_.length === 0) {
    return {
      kind: "help",
      topic: arguments_.filter((argument) => !argument.startsWith("-")).slice(0, 2),
    };
  }

  let project = ".";
  let json = false;
  let noColor = false;
  let index = 0;
  while (index < arguments_.length) {
    const token = arguments_[index];
    if (token === "--project") {
      project = nextValue(arguments_, index + 1);
      index += 2;
      continue;
    }
    if (token === "--json") {
      json = true;
      noColor = true;
      index += 1;
      continue;
    }
    if (token === "--no-color") {
      noColor = true;
      index += 1;
      continue;
    }
    break;
  }
  const commandTokens = arguments_.slice(index);
  if (commandTokens.length === 0) {
    usage("A command is required");
  }
  return {
    kind: "command",
    project,
    json,
    noColor,
    command: parseCommand(commandTokens),
  };
}
