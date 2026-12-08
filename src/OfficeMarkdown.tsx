import { createContext, useContext, useState, type MouseEvent } from "react";
import Markdown, { defaultUrlTransform, type Components, type UrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { api } from "./api";

const LinkBase = createContext<string | undefined>(undefined);
const urlTransform: UrlTransform = (url, key, node) => {
  if (key !== "href" || node.tagName !== "a") return defaultUrlTransform(url);
  if (/^(?:https?|file):\/\//i.test(url) || (api.platform === "win32" && /^[a-z]:[\\/]/i.test(url))) return url;
  return /^[a-z][a-z\d+.-]*:/i.test(url) ? "" : defaultUrlTransform(url);
};

const components: Components = {
  a: function OfficeLink({ node: _node, href, ...props }) {
    const baseDirectory = useContext(LinkBase);
    const [error, setError] = useState("");
    if (!href) return <span>{props.children}</span>;
    if (href.startsWith("#")) return <a {...props} href={href} />;

    const open = (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      setError("");
      void api.openLink(href, baseDirectory).catch(error => setError((error as Error).message));
    };
    return <>
      <a {...props} href={href} onClick={open} onAuxClick={event => { if (event.button === 1) open(event); }} />
      {error && <span className="notes-error" role="alert"> {error}</span>}
    </>;
  },
};

export default function OfficeMarkdown({ children, baseDirectory }: { children: string; baseDirectory?: string }) {
  return <LinkBase.Provider value={baseDirectory}>
    <Markdown remarkPlugins={[remarkGfm]} urlTransform={urlTransform} components={components}>{children}</Markdown>
  </LinkBase.Provider>;
}
