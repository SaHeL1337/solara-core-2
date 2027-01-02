import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Copy, X } from "lucide-react";
import api from "@/lib/api";

type Release = { build: number; deployedAt: number; summary: string };
type Version = { build: number | null; releases: Release[] };

const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

// Both navigation layouts share a single request and a single dialog.
export function useChangelog() {
  const [version, setVersion] = useState<Version>();
  const [copy, setCopy] = useState<"idle" | "done" | "manual">("idle");
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController>();
  const build = version?.build;
  const title = "Solara Core · Alpha" + (build ? " #" + build : "");

  const refresh = useCallback(async () => {
    if (document.hidden) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const { data } = await api.get<Version>("/version", {
        signal: controller.signal, timeout: 8000,
      });
      if (!controller.signal.aborted) setVersion(data);
    } catch {
      if (!controller.signal.aborted) setVersion(undefined);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, 300_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      request.current?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const trigger = (
    <button type="button" aria-haspopup="dialog" title="View changelog"
      className="flex items-center justify-between gap-1 text-[13px] px-4 py-3 border-t border-border text-muted-foreground hover:text-foreground hover:bg-secondary"
      onClick={() => {
        setCopy("idle");
        dialog.current?.showModal();
        void refresh();
      }}>
      {title} <ChevronRight size={14} aria-hidden />
    </button>
  );

  const changelog = (
    <dialog ref={dialog} aria-labelledby="changelog-heading"
      className="max-h-[80dvh] overflow-y-auto overscroll-contain"
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div>
        <header className="sticky top-0 bg-card border-b border-border p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-semibold" id="changelog-heading">Changelog</h2>
            <button type="button" aria-label="Close changelog" className="-m-2 p-2 hover:text-primary"
              onClick={() => dialog.current?.close()}><X size={20} /></button>
          </div>
          <div className="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
            <span className="select-all">{title}</span>
            {build && <button type="button" aria-label="Copy version" title="Copy version"
              className="p-2 -my-2 hover:text-primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(title);
                  setCopy("done");
                } catch {
                  setCopy("manual");
                }
              }}>
              {copy === "done" ? <Check size={16} /> : <Copy size={16} />}
            </button>}
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {!build ? "Live build unavailable" : copy === "done" ? "Version copied" :
              copy === "manual" ? "Select the version above to copy it." : ""}
          </p>
        </header>
        <ol className="divide-y divide-border">
          {version?.releases?.map((release) => (
            <li className="p-5" key={release.build}>
              <div className="flex flex-wrap gap-2 items-center">
                <strong>Alpha #{release.build}</strong>
                {release.build === build &&
                  <span className="text-xs font-semibold text-emerald-300 border border-emerald-300/40 rounded px-2 py-0.5">Live</span>}
                <span className="ml-auto text-sm text-muted-foreground">{date.format(release.deployedAt * 1000)}</span>
              </div>
              <p className="mt-2 text-[15px] leading-relaxed break-words">{release.summary}</p>
            </li>
          ))}
        </ol>
        {!version?.releases?.length &&
          <p className="p-5 text-muted-foreground">No patch notes available.</p>}
      </div>
    </dialog>
  );
  return { trigger, changelog };
}
