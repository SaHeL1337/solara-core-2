import { useState } from "react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";

// A direct assignment takes priority over tags. It never issues an order.
export function useColonyPlan() {
  const { selectedPlanet: planet, refreshUser } = useGame();
  const [saving, setSaving] = useState(false);

  async function assign(plan: string | null) {
    if (!planet || saving || (planet.planId ?? null) === plan) return false;
    if (
      (planet.autoBuild || planet.autoShips) &&
      !window.confirm(
        `Changing the template on ${planet.name} turns off construction and fleet automation. Queued orders will finish. Continue?`,
      )
    )
      return false;
    setSaving(true);
    try {
      await api.post("/empire/manage", { kind: "assign", ids: [planet.id], plan });
      await refreshUser();
      return true;
    } catch {
      // The API client shows the failure. Keep the existing plan selected.
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { planet, saving, assign };
}
