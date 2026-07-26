import { useId, useState } from "react";
import {
  Bold,
  Code2,
  Heading2,
  Italic,
  Link,
  List,
  ListChecks,
  Quote,
  Strikethrough,
  Table2,
} from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

interface MarkdownComposerProps {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  label?: string;
}

interface MermaidDiagramProps {
  source: string;
}

function safeSvgDocument(svg: string): string {
  const parser = new DOMParser();
  const document = parser.parseFromString(svg, "image/svg+xml");
  for (const element of document.querySelectorAll(
    "script, foreignObject, iframe, object, embed",
  )) {
    element.remove();
  }
  for (const element of document.querySelectorAll("*")) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (
        name.startsWith("on") ||
        name === "src" ||
        ((name === "href" || name.endsWith(":href")) &&
          !value.startsWith("#"))
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  const cleaned = new XMLSerializer().serializeToString(
    document.documentElement,
  );
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>html,body{margin:0;background:transparent;color:#e8e7e3}svg{max-width:100%;height:auto;font-family:system-ui}</style></head><body>${cleaned}</body></html>`;
}

function MermaidDiagram({ source }: MermaidDiagramProps) {
  const diagramId = useId().replaceAll(":", "");
  const [document, setDocument] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const render = async () => {
    setBusy(true);
    setError(null);
    try {
      const mermaid = (await import("mermaid")).default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: "dark",
      });
      const result = await mermaid.render(
        `diagram-${diagramId}`,
        source.slice(0, 10_000),
      );
      setDocument(safeSvgDocument(result.svg));
    } catch {
      setError("The diagram could not be rendered. Its source remains editable.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <figure className="mermaid-card">
      <figcaption>
        Mermaid diagram
        <span>Rendered in an isolated, script-free frame</span>
      </figcaption>
      {document ? (
        <iframe
          sandbox=""
          srcDoc={document}
          title="Rendered Mermaid diagram"
        />
      ) : (
        <pre>
          <code>{source}</code>
        </pre>
      )}
      {error ? <p role="alert">{error}</p> : null}
      <button disabled={busy} onClick={() => void render()} type="button">
        {busy ? "Rendering…" : document ? "Render again" : "Render safely"}
      </button>
    </figure>
  );
}

const markdownComponents: Components = {
  a({ children, href }) {
    const safeHref =
      href && /^(https?:|mailto:)/u.test(href) ? href : undefined;
    return (
      <a href={safeHref} rel="noreferrer" target="_blank">
        {children}
      </a>
    );
  },
  code({ children, className }) {
    const raw =
      typeof children === "string"
        ? children
        : Array.isArray(children)
          ? children
              .map((child) => (typeof child === "string" ? child : ""))
              .join("")
          : "";
    const source = raw.replace(/\n$/u, "");
    if (className === "language-mermaid") {
      return <MermaidDiagram source={source} />;
    }
    return <code className={className}>{children}</code>;
  },
};

const toolbarActions = [
  { label: "Bold", icon: Bold, before: "**", after: "**" },
  { label: "Italic", icon: Italic, before: "_", after: "_" },
  { label: "Strikethrough", icon: Strikethrough, before: "~~", after: "~~" },
  { label: "Heading", icon: Heading2, before: "## ", after: "" },
  { label: "Bulleted list", icon: List, before: "- ", after: "" },
  { label: "Task list", icon: ListChecks, before: "- [ ] ", after: "" },
  { label: "Quote", icon: Quote, before: "> ", after: "" },
  { label: "Inline code", icon: Code2, before: "`", after: "`" },
  { label: "Link", icon: Link, before: "[", after: "](https://)" },
  {
    label: "Table",
    icon: Table2,
    before: "\n| Column | Value |\n| --- | --- |\n| ",
    after: " | |\n",
  },
] as const;

export function MarkdownPreview({ value }: { value: string }) {
  return (
    <div className="markdown-preview">
      <ReactMarkdown
        components={markdownComponents}
        rehypePlugins={[rehypeSanitize]}
        remarkPlugins={[remarkGfm]}
      >
        {value}
      </ReactMarkdown>
    </div>
  );
}

export function MarkdownComposer({
  value,
  onChange,
  readOnly = false,
  label = "Description",
}: MarkdownComposerProps) {
  const [tab, setTab] = useState<"write" | "preview">("write");
  const textareaId = useId();

  const insert = (before: string, after: string): void => {
    onChange(`${value}${before}${after}`);
    setTab("write");
  };

  return (
    <div className="markdown-composer">
      <div className="editor-tabs" role="tablist" aria-label={`${label} mode`}>
        <button
          aria-selected={tab === "write"}
          onClick={() => setTab("write")}
          role="tab"
          type="button"
        >
          Write
        </button>
        <button
          aria-selected={tab === "preview"}
          onClick={() => setTab("preview")}
          role="tab"
          type="button"
        >
          Preview
        </button>
      </div>
      <div aria-label="Markdown formatting" className="editor-toolbar" role="toolbar">
        {toolbarActions.map(({ label: actionLabel, icon: Icon, before, after }) => (
          <button
            aria-label={actionLabel}
            disabled={readOnly}
            key={actionLabel}
            onClick={() => insert(before, after)}
            title={actionLabel}
            type="button"
          >
            <Icon aria-hidden="true" size={15} />
          </button>
        ))}
      </div>
      {tab === "write" ? (
        <>
          <label className="sr-only" htmlFor={textareaId}>
            {label}
          </label>
          <textarea
            id={textareaId}
            onChange={(event) => onChange(event.target.value)}
            readOnly={readOnly}
            spellCheck="true"
            value={value}
          />
        </>
      ) : (
        <MarkdownPreview value={value} />
      )}
    </div>
  );
}
