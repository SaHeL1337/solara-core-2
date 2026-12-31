import { useEffect, useState } from "react";
import api from "@/lib/api";
import { duration } from "@/lib/utils";

type SurveyStatus = {
  limit: number;
  now: number;
  analysisMs: number;
  slots: { targetId: string | null; readyAt: number }[];
};

export function useSurveySlots(target?: string) {
  const [revision, refresh] = useState(0);
  const [snapshot, setSnapshot] = useState<SurveyStatus & { received: number }>();
  const [time, setTime] = useState(Date.now);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!target) return;
    const controller = new AbortController();
    let poll: number;
    async function check() {
      try {
        const { data } = await api.get<SurveyStatus>("/fleet/surveys", {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setSnapshot({ ...data, received: Date.now() });
        setError(false);
      } catch {
        if (controller.signal.aborted) return;
        setError(true);
      }
      poll = window.setTimeout(check, 5000);
    }
    void check();
    const tick = window.setInterval(() => setTime(Date.now()), 1000);
    return () => {
      controller.abort();
      window.clearTimeout(poll);
      window.clearInterval(tick);
    };
  }, [target, revision]);

  const reload = () => refresh((v) => v + 1);
  if (!snapshot)
    return {
      reload,
      blocked: true,
      label: error ? "Checking availability again…" : "Checking availability…",
    };
  const now = snapshot.now + Math.max(0, time - snapshot.received);
  // A rival can release a slot early by winning a race. Until then the
  // outbound timer includes the full analysis time for a successful find.
  const busy = snapshot.slots.filter((s) => s.targetId || s.readyAt > now);
  const free = Math.max(0, snapshot.limit - busy.length);
  const next = busy[0];
  const duplicate = busy.some((s) => s.targetId === target);
  const detail = next
    ? "Next in " + duration((next.readyAt - now) / 1000)
    : snapshot.analysisMs / 60000 + " min analysis per find";
  return {
    reload,
    blocked: !free || duplicate,
    duplicate,
    label: duplicate ? "Already surveying this signal" : "Analysis in progress · " + detail,
  };
}
