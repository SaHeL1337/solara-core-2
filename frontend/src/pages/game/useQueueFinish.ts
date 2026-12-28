import { useEffect } from "react";
import { useGame } from "@/context/GameContext";

// Wake up at the server's scheduled finish. If the worker hasn't advanced
// the queue yet, retry with backoff until the active finish time changes.
export function useQueueFinish(
  reload: () => Promise<void>,
  ...times: (string | null | undefined)[]
) {
  const end = Math.min(...times.flatMap((time) => (time ? [Date.parse(time)] : [])));
  const { refreshUser } = useGame();
  useEffect(() => {
    if (!Number.isFinite(end)) return;
    let cancelled = false;
    let retry = 1000;
    async function check() {
      await Promise.all([reload(), refreshUser()]);
      if (cancelled) return;
      timer = window.setTimeout(check, retry);
      retry = Math.min(10000, retry * 2);
    }
    let timer = window.setTimeout(check, Math.max(0, end - Date.now() + 500));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [end, reload, refreshUser]);
}
