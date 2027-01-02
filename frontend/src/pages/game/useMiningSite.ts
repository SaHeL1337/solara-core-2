import { useEffect, useState } from "react";
import api from "@/lib/api";
import type { Site } from "@/lib/miningForecast";

export function useMiningSite(id?: string, refreshTrigger?: number) {
  const [snapshot, setSnapshot] = useState<{ id: string; site: Site }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer: number;
    const refresh = async () => {
      try {
        const { data } = await api.get("/map/objects/" + id + "/resources", {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setSnapshot({ id, site: data.data });
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 5000);
      }
    };
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, refreshTrigger]);
  return { site: snapshot?.id === id ? snapshot?.site : undefined, error };
}
