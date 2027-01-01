import { useColonyPlan } from "./useColonyPlan";
import { ModelImage } from "@/components/game/ModelImage";
import { buildingArt } from "@/lib/buildingArt";
import { shipArt } from "@/lib/shipArt";
import WikiLink from "@/wiki/WikiLink";
import { useState, useMemo, useEffect, useRef } from "react";
import { useGame } from "@/context/GameContext";
import { formatNumber } from "@/lib/utils";
import api from "@/lib/api";
import { simulateTemplate, type BuildingLimits } from "@/lib/templateSim";
import { toast } from "sonner";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import {
  Wrench,
  Sparkles,
  Plus,
  Trash2,
  X,
  ChevronUp,
  ChevronDown,
  AlertTriangle,
  ArrowLeft,
  Tag as TagIcon,
} from "lucide-react";

const BUILDING_NAMES: Record<string, string> = {
  TITANIUM_MINE: "Titanium Mine",
  SILICATE_MINE: "Silicate Mine",
  ISOTOPE_COLLECTOR: "Isotope Collector",
  SHIPYARD: "Shipyard",
  STORAGE: "Storage",
  TRADING_HUB: "Trading Hub",
  HOUSING_BLOCK: "Housing Block",
  GOVERNMENT_BUILDING: "Government Building",
  PLANETARY_DEFENSE: "Planetary Defense",
  SHIELD_GENERATOR: "Shield Generator",
};

function BuildOrder({ steps }: { steps: string[] }) {
  const levels: Record<string, number> = {};
  const sequence = steps.map((type) => {
    levels[type] = (levels[type] || 0) + 1;
    return { type, level: levels[type] };
  });
  const expanded = steps.length <= 15;
  return (
    <div className="mt-4 space-y-3">
      {!expanded && (
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          {Object.keys(BUILDING_NAMES).filter(type => levels[type]).map(type => (
            <div key={type} className="flex items-center gap-2 text-sm">
              <ModelImage src={buildingArt(type, levels[type])} alt="" className="w-9 h-8 object-contain" />
              <span className="text-muted-foreground">{BUILDING_NAMES[type] || type}</span>
              <strong className="ml-auto text-primary">{levels[type]}</strong>
            </div>
          ))}
        </div>
      )}
      <details open={expanded}>
        <summary className="cursor-pointer text-sm font-bold text-primary">
          Build order · {steps.length} steps
        </summary>
        <ol className="mt-2 max-h-56 overflow-y-auto">
          {sequence.map(({ type, level }, i) => (
            <li className="flex items-center gap-3 p-1 text-sm text-muted-foreground" key={i}>
              <span className="w-7 text-right text-subtle">{i + 1}.</span>
              {BUILDING_NAMES[type] || type} <strong className="text-foreground">{level}</strong>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

export default function Templates() {
  const { user, refreshUser } = useGame();
  const navigate = useNavigate();
  const { planet, saving, assign } = useColonyPlan();
  const { id } = useParams();
  const location = useLocation();

  const isNew = location.pathname.endsWith("/new");
  const isEditing = !!id || isNew;
  const copyId = isNew ? new URLSearchParams(location.search).get("copy") : null;

  // Templates creator states
  const [templateName, setTemplateName] = useState("");
  const [templateTagId, setTemplateTagId] = useState<string | null>(null);
  const [templateBuildings, setTemplateBuildings] = useState<string[]>([]);
  const [templateShips, setTemplateShips] = useState<Record<string, number>>({});
  const loaded = useRef("");
  const [extra, setExtra] = useState(1);

  // Drag and Drop internal states
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  // Dynamic API Configuration States
  const [startingCrew, setStartingCrew] = useState(0);
  const [baseStorage, setBaseStorage] = useState(0);
  const [buildingsConfig, setBuildingsConfig] = useState<BuildingLimits>({});
  const [shipsConfig, setShipsConfig] = useState<Record<string, any>>({});

  useEffect(() => {
    api
      .get("/templates/config")
      .then((res) => {
        setStartingCrew(res.data.data.startingCrew);
        setBaseStorage(res.data.data.baseStorage);
        setBuildingsConfig(res.data.data.buildings || {});
        setShipsConfig(res.data.data.ships || {});
      })
      .catch((err) => {
        console.error("Failed to fetch templates configuration", err);
      });
  }, []);

  const SHIP_NAMES = Object.fromEntries(
    Object.entries(shipsConfig).map(([k, v]) => [k, String(v.name)]),
  );
  // Ignore polling updates while editing an unsaved draft.
  useEffect(() => {
    if (!isEditing) {
      loaded.current = "";
      return;
    }
    const key = id || copyId || "new";
    if (loaded.current === key) return;
    const match = user?.templates.find((t) => t.id === (id || copyId));
    if ((!isNew || copyId) && !match) return;
    loaded.current = key;
    setTemplateName(copyId && match ? ("My " + match.name).slice(0, 50) : match?.name ?? "");
    setTemplateTagId(match?.tagId ?? null);
    setTemplateBuildings(match?.buildings ?? []);
    setTemplateShips(match?.ships ?? {});
  }, [id, copyId, isNew, isEditing, user?.templates]);

  // Live client-side simulation trace
  const simulation = useMemo(() => {
    if (Object.keys(buildingsConfig).length === 0 || Object.keys(shipsConfig).length === 0) {
      return {
        valid: true,
        errors: [],
        trace: [],
        theoreticalRemainingHousing: 0,
      };
    }
    return simulateTemplate(templateBuildings, templateShips, buildingsConfig, shipsConfig, baseStorage, startingCrew);
  }, [templateBuildings, templateShips, buildingsConfig, shipsConfig, baseStorage, startingCrew]);

  // check if a building can be appended
  const canAppendBuilding = (type: string) => {
    if (Object.keys(buildingsConfig).length === 0 || Object.keys(shipsConfig).length === 0) {
      return false;
    }
    // Check if level exceeds maximum allowed limit
    const currentLevel = templateBuildings.filter((b) => b === type).length;
    const config = buildingsConfig[type];
    const max = config?.maxLevel || 40;
    if (currentLevel >= max) return false;

    // Simulate appending this building to the current end
    const tempSeq = [...templateBuildings, ...Array(Math.min(extra, max - currentLevel)).fill(type)];
    const testSim = simulateTemplate(tempSeq, templateShips, buildingsConfig, shipsConfig, baseStorage, startingCrew);
    return !testSim.errors.some((err) => {
      const match = /^Step (\d+):/.exec(err);
      return match && Number(match[1]) > templateBuildings.length;
    });
  };

  const maxShipsPossible = useMemo(() => {
    const housing = Math.max(
      0,
      simulateTemplate(templateBuildings, {}, buildingsConfig, shipsConfig, baseStorage, startingCrew).theoreticalRemainingHousing,
    );
    return Object.fromEntries(
      Object.entries(shipsConfig).map(([type, c]) => [
        type,
        Math.floor(housing / Math.max(c.cost.population, 1)),
      ]),
    );
  }, [templateBuildings, buildingsConfig, shipsConfig, baseStorage, startingCrew]);

  const handleSaveTemplate = async () => {
    if (!templateName.trim()) {
      toast.error("Template name is required");
      return;
    }
    if (!simulation.valid) {
      toast.error("Template violates building/ship rules. Check simulation diagnostics.");
      return;
    }

    try {
      if (id) {
        await api.put(`/templates/${id}`, {
          name: templateName.trim(),
          buildings: templateBuildings,
          ships: templateShips,
          tagId: templateTagId === "none" ? null : templateTagId,
        });
        toast.success("Template updated");
      } else {
        await api.post("/templates", {
          name: templateName.trim(),
          buildings: templateBuildings,
          ships: templateShips,
          tagId: templateTagId === "none" ? null : templateTagId,
        });
        toast.success("Template created");
      }
      navigate("/templates");
      await refreshUser();
    } catch (err) {
      console.error("Failed to save template", err);
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    if (!confirm("Are you sure you want to delete this build template?")) return;
    try {
      await api.delete(`/templates/${templateId}`);
      toast.success("Template deleted");
      await refreshUser();
    } catch (err) {
      console.error("Failed to delete template", err);
    }
  };

  // HTML5 Drag and Drop handlers
  const handleDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.effectAllowed = "move";
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedIndex !== null) moveStep(draggedIndex, targetIndex);
    setDraggedIndex(null);
  };

  const moveStep = (from: number, targetIndex: number) => {
    if (targetIndex < 0 || targetIndex >= templateBuildings.length || from === targetIndex) return;

    const updated = [...templateBuildings];
    const [draggedItem] = updated.splice(from, 1);
    updated.splice(targetIndex, 0, draggedItem);

    setTemplateBuildings(updated);
  };

  if (!user) {
    return <div className="p-4 text-muted-foreground">Loading...</div>;
  }

  const occurrencesByType: Record<string, number> = {};
  const userTags = user.tags || [];
  const userTemplates = user.templates || [];

  return (
    <div className="space-y-4">
      {/* List Mode */}
      {!isEditing && (
        <>
          <div className="flex flex-wrap gap-2 justify-between items-center border-b border-border pb-3">
            <h1 className="text-xl font-bold text-foreground tracking-wide uppercase flex items-center gap-2">
              <Wrench className="w-5 h-5 text-primary" />
              Templates
              <WikiLink topic="management" section="templates" />
            </h1>
            <button
              onClick={() => navigate("/templates/new")}
              className="flex items-center gap-1 px-3 py-1.5 bg-primary/10 text-primary border border-primary text-[13px] font-bold tracking-normal hover:bg-primary hover:text-primary-foreground transition-all"
            >
              <Plus className="w-3.5 h-3.5" /> New Template
            </button>
          </div>

          <p className="text-sm text-muted-foreground">
            Pick a plan to highlight the next upgrade in Buildings. Assigning a plan spends nothing.
            Use <button className="text-primary" onClick={() => navigate("/planets")}>Empire</button> for bulk orders and automation.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {userTemplates.length === 0 ? (
              <div className="col-span-2 bg-card border border-border p-12 text-center">
                <Wrench className="w-8 h-8 text-border mx-auto mb-3" />
                <p className="text-sm text-subtle">Save a build order to reuse it on other planets.</p>
              </div>
            ) : (
              userTemplates.map((template) => {
                const tagColor = template.tag?.color || "#64748b";
                return (
                  <div
                    key={template.id}
                    className="min-w-0 bg-card border border-border rounded-md p-4 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex flex-wrap justify-between items-start gap-2">
                        <div>
                          <h4 className="text-lg font-bold break-all">
                            {template.name}
                          </h4>
                          {!template.isPredefined && <div className="flex items-center gap-1.5 mt-1">
                            <TagIcon className="w-3 h-3 text-subtle" />
                            {template.tag ? (
                              <span
                                className="text-[13px] font-bold tracking-normal px-1.5 py-0.5 border"
                                style={{
                                  color: tagColor,
                                  borderColor: `${tagColor}30`,
                                  backgroundColor: `${tagColor}05`,
                                }}
                              >
                                Tag: {template.tag.name}
                              </span>
                            ) : (
                              <span className="text-[13px] font-medium text-subtle italic">
                                Not tagged
                              </span>
                            )}
                          </div>}
                        </div>

                        {!template.isPredefined ? (
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => navigate(`/templates/edit/${template.id}`)}
                              className="px-2.5 py-1 bg-panel border border-border text-[13px] font-bold tracking-normal text-muted-foreground hover:text-foreground hover:border-input"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => handleDeleteTemplate(template.id)}
                              className="p-1 border border-border hover:border-red-500 bg-panel text-subtle hover:text-red-400 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => navigate("/templates/new?copy=" + template.id)}
                            className="px-3 py-1 bg-primary/10 text-primary text-sm font-bold border border-primary/20"
                          >
                            Customize
                          </button>
                        )}
                      </div>

                      {template.description && (
                        <p className="text-sm text-muted-foreground mt-2">{template.description}</p>
                      )}
                      <BuildOrder steps={template.buildings} />

                      {/* Template fleet target with tiny thumbnails */}
                      <div className="mt-4 space-y-2">
                        <span className="block text-[13px] font-bold tracking-normal text-subtle">
                          Fleet Target
                        </span>
                        <div className="flex flex-wrap gap-2.5">
                          {Object.entries(template.ships)
                            .filter(([_, count]) => count > 0)
                            .map(([shipType, count]) => (
                              <div
                                key={shipType}
                                className="flex items-center gap-1.5 text-[13px] text-muted-foreground uppercase font-bold"
                              >
                                <ModelImage
                                  src={shipArt(shipType)}
                                  alt={shipType}
                                  className="w-4 h-4 object-cover border border-border"
                                />
                                <span className="font-mono text-primary">{count}x</span>
                                <span>{SHIP_NAMES[shipType] || shipType}</span>
                              </div>
                            ))}
                          {Object.values(template.ships).every((count) => count === 0) && (
                            <span className="text-[13px] text-subtle font-medium italic">
                              No fleet target
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {planet && (
                      <button
                        className="rounded border border-primary/40 bg-primary/10 px-3 py-2 font-bold text-primary hover:bg-primary/20"
                        disabled={saving}
                        onClick={async () => {
                          if (planet.planId === template.id || await assign(template.id)) navigate("/buildings");
                        }}
                      >
                        {planet.planId === template.id ? "View in Buildings" : "Use on " + planet.name}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Editor / Creator Mode */}
      {isEditing && (
        <div className="space-y-4 max-w-7xl mx-auto animate-in fade-in duration-200">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h2 className="text-sm font-bold text-foreground tracking-normal flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-primary" />
              {id ? "Edit template" : "New template"}
            </h2>
            <button
              onClick={() => navigate("/templates")}
              className="flex items-center gap-1.5 px-3 py-1 bg-card border border-border text-[13px] font-bold tracking-normal text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="w-3 h-3" /> Back
            </button>
          </div>

          {/* Grid Layout: Config panel left, Simulation trace right */}
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
            {/* Left: Template Form configuration */}
            <div className="space-y-6 bg-card border border-border p-5">
              {/* Basic Fields */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[13px] font-bold tracking-normal text-subtle mb-1.5">
                    Template Name
                  </label>
                  <input
                    type="text"
                    maxLength={50}
                    placeholder="E.g. Mineral Hub Base..."
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    className="w-full bg-inset border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-bold tracking-normal text-subtle mb-1.5">
                    Link to Planet Tag
                  </label>
                  <select
                    value={templateTagId || "none"}
                    onChange={(e) => setTemplateTagId(e.target.value === "none" ? null : e.target.value)}
                    className="w-full bg-inset border border-border px-3 py-2 text-sm text-muted-foreground focus:outline-none focus:border-primary uppercase font-bold"
                  >
                    <option value="none">No tag connection</option>
                    {userTags.map((tag) => (
                      <option key={tag.id} value={tag.id}>
                        {tag.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Building sequence builder */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground tracking-normal">
                    Construction order
                  </h3>
                  <p className="text-[13px] text-subtle mt-0.5">
                    Start with the three mines. The preview includes {formatNumber(startingCrew)} starting workers.
                    Each step adds one level. Built and queued levels are skipped.
                  </p>
                </div>

                <label className="text-sm">
                  Levels per click{" "}
                  <select
                    className="bg-panel border p-1"
                    value={extra}
                    onChange={(e) => setExtra(+e.target.value)}
                  >
                    {[1, 5, 10].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                {/* Available buildings buttons with images, overall levels and conditional greyed-out state */}
                <div className="grid grid-cols-1 sm:grid-cols-2 min-[1550px]:grid-cols-3 gap-2">
                  {Object.entries(BUILDING_NAMES).map(([type, name]) => {
                    const canAdd = canAppendBuilding(type);
                    const currentLevel = templateBuildings.filter((b) => b === type).length;
                    return (
                      <button
                        key={type}
                        type="button"
                        disabled={!canAdd}
                        onClick={() =>
                          setTemplateBuildings((prev) => [
                            ...prev,
                            ...Array(
                              Math.min(extra, buildingsConfig[type].maxLevel - currentLevel),
                            ).fill(type),
                          ])
                        }
                        className={`flex items-center gap-2.5 p-2 bg-panel border text-left transition-colors relative ${
                          canAdd
                            ? "border-border text-muted-foreground hover:border-primary/45 hover:text-foreground"
                            : "border-red-950/20 text-subtle cursor-not-allowed opacity-35"
                        }`}
                      >
                        <div className="w-8 h-8 bg-inset border border-border overflow-hidden shrink-0">
                          <ModelImage
                            src={buildingArt(type, currentLevel)}
                            alt={name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1 flex flex-col justify-center">
                          <div className="flex justify-between items-baseline gap-1.5 w-full">
                            <span className="text-[13px] font-extrabold tracking-normal truncate">
                              {name}
                            </span>
                            <span className="text-[13px] font-mono font-bold text-primary shrink-0 bg-primary/10 px-1 border border-primary/20">
                              {currentLevel}
                            </span>
                          </div>
                          {!canAdd && (
                            <div className="text-[11px] font-mono text-red-500 uppercase tracking-tight mt-0.5">
                              Blocked
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Buildings Order list (VERTICAL LIST ONLY WITH DRAG AND DROP & IMAGES) */}
                <div className="bg-inset border border-border p-4">
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-[13px] font-bold tracking-normal text-subtle">
                      Build order
                    </span>
                    {templateBuildings.length > 0 && (
                      <button
                        onClick={() => setTemplateBuildings([])}
                        className="text-[13px] font-bold text-red-400 hover:text-red-300 tracking-normal"
                      >
                        Clear All
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
                    {templateBuildings.map((type, idx) => {
                      const occurrences = (occurrencesByType[type] || 0) + 1;
                      occurrencesByType[type] = occurrences;
                      return (
                        <div
                          key={idx}
                          draggable
                          onDragStart={(e) => handleDragStart(e, idx)}
                          onDragOver={handleDragOver}
                          onDrop={(e) => handleDrop(e, idx)}
                          className="flex flex-wrap items-center justify-between p-2.5 bg-card border border-border hover:border-input transition-colors cursor-grab active:cursor-grabbing group select-none"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-[13px] text-subtle font-mono font-bold shrink-0">
                              [{idx + 1}]
                            </span>
                            <div className="w-8 h-8 bg-inset border border-border overflow-hidden shrink-0">
                              <ModelImage
                                src={buildingArt(type, occurrences)}
                                alt={BUILDING_NAMES[type] || type}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="truncate">
                              <span className="mr-2 px-1.5 py-0.5 bg-primary/10 text-primary text-[14px] font-extrabold uppercase border border-primary/20">
                                {occurrences}
                              </span>
                              <span className="text-[13px] uppercase font-bold text-foreground tracking-wider">
                                {BUILDING_NAMES[type] || type}
                              </span>
                            </div>
                          </div>
                          <div className="flex ml-auto">
                            <button
                              aria-label="Move step up"
                              disabled={!idx}
                              className="p-2 disabled:opacity-30"
                              onClick={() => moveStep(idx, idx - 1)}
                            >
                              <ChevronUp size={18} />
                            </button>
                            <button
                              aria-label="Move step down"
                              disabled={idx === templateBuildings.length - 1}
                              className="p-2 disabled:opacity-30"
                              onClick={() => moveStep(idx, idx + 1)}
                            >
                              <ChevronDown size={18} />
                            </button>
                            <button
                              aria-label="Remove step"
                              type="button"
                              onClick={() =>
                                setTemplateBuildings((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-subtle hover:text-red-400 p-1 transition-colors shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {templateBuildings.length === 0 && (
                      <div className="text-center py-8 text-sm text-subtle italic uppercase">
                        Choose a building to start.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Target Fleet */}
              <div className="space-y-3 pt-3 border-t border-border">
                <div>
                  <h3 className="text-sm font-bold text-foreground tracking-normal">Fleet targets</h3>
                  <p className="text-[13px] text-subtle mt-0.5">
                    Includes ships at home, on missions and in the queue.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 min-[1550px]:grid-cols-3 gap-4">
                  {Object.entries(SHIP_NAMES).map(([type, name]) => {
                    const count = templateShips[type] || 0;
                    const maxVal = maxShipsPossible[type] || 0;
                    const meta = shipsConfig[type] || {};
                    if (!count && meta.allowedClasses && !meta.allowedClasses.includes(user.playerClass)) return null;
                    const popCost = meta.cost?.population || 0;
                    return (
                      <div
                        key={type}
                        className="bg-panel border border-border p-4 flex flex-col justify-between gap-3 shadow-md"
                      >
                        <div className="flex justify-between items-center gap-3">
                          <div className="flex gap-3 items-center min-w-0">
                            <div className="w-12 h-12 bg-inset border border-border overflow-hidden shrink-0">
                              <ModelImage
                                src={shipArt(type)}
                                alt={name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm uppercase font-extrabold tracking-wider text-foreground truncate">
                                {name}
                              </div>
                              <div className="text-[13px] text-subtle mt-0.5">Crew: {popCost}</div>
                            </div>
                          </div>

                          {/* Precise Number Input */}
                          <input
                            type="number"
                            min="0"
                            value={count || ""}
                            placeholder="0"
                            onChange={(e) =>
                              setTemplateShips((prev) => ({
                                ...prev,
                                [type]: Math.max(0, parseInt(e.target.value, 10) || 0),
                              }))
                            }
                            className="w-16 bg-inset border border-border px-2 py-1 text-center text-primary font-mono text-sm font-bold focus:outline-none focus:border-primary select-none"
                          />
                        </div>

                        {/* Slider Controls */}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setTemplateShips((prev) => ({ ...prev, [type]: Math.max(0, count - 1) }))
                            }
                            className="w-8 h-8 flex items-center justify-center border border-border text-muted-foreground hover:text-primary hover:border-primary transition-colors bg-inset"
                          >
                            -
                          </button>
                          <input
                            type="range"
                            min="0"
                            max={Math.max(50, count + maxVal)}
                            value={count}
                            onChange={(e) =>
                              setTemplateShips((prev) => ({
                                ...prev,
                                [type]: parseInt(e.target.value, 10) || 0,
                              }))
                            }
                            className="flex-1 accent-primary h-1.5 bg-inset rounded-full appearance-none cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => setTemplateShips((prev) => ({ ...prev, [type]: count + 1 }))}
                            className="w-8 h-8 flex items-center justify-center border border-border text-muted-foreground hover:text-primary hover:border-primary transition-colors bg-inset"
                          >
                            +
                          </button>
                        </div>

                        {/* Helper text */}
                        <div className="text-[13px] flex justify-between items-center border-t border-secondary pt-2">
                          {maxVal > 0 ? (
                            <span className="text-subtle tracking-normal font-semibold">
                              Surplus Max:{" "}
                              <span className="text-emerald-400 font-mono font-bold">+{maxVal}</span>
                            </span>
                          ) : (
                            <span className="text-red-400 tracking-normal font-bold">
                              Housing Capacity Full
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex gap-3 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  disabled={!simulation.valid}
                  className={`flex-1 py-3 text-sm font-bold tracking-normal transition-all ${
                    simulation.valid
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-subtle cursor-not-allowed border border-input"
                  }`}
                >
                  Save Template
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/templates")}
                  className="px-6 py-3 border border-border text-subtle hover:text-foreground text-sm font-bold tracking-normal"
                >
                  Cancel
                </button>
              </div>
            </div>

            {/* Right: Simulation diagnostics panel */}
            <div className="space-y-4 bg-background border border-border p-5 lg:sticky lg:top-24">
              <div className="border-b border-border pb-3 mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground tracking-normal">Requirements</h3>
                {simulation.valid ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[13px] font-extrabold uppercase border border-emerald-500/30 shadow-[0_0_8px_rgba(16,185,129,0.2)] animate-pulse">
                    ✓ Valid
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 text-[13px] font-extrabold uppercase border border-red-500/30 shadow-[0_0_8px_rgba(239,68,68,0.2)]">
                    × Invalid
                  </span>
                )}
              </div>

              {/* Simulation status bar info */}
              <div className="space-y-3 bg-inset border border-border p-4 text-[13px]">
                <div className="flex justify-between items-center">
                  <span className="text-subtle uppercase font-bold tracking-wider">
                    Remaining Housing
                  </span>
                  <span
                    className={`font-mono font-bold ${
                      simulation.theoreticalRemainingHousing >= 0 ? "text-primary" : "text-red-400"
                    }`}
                  >
                    {simulation.theoreticalRemainingHousing.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-subtle uppercase font-bold tracking-wider">
                    Storage Capacity Achieved
                  </span>
                  <span className="text-foreground font-mono font-bold">
                    {(simulation.trace[simulation.trace.length - 1]?.storage ?? baseStorage).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Errors container */}
              {simulation.errors.length > 0 && (
                <div className="bg-red-950/20 border border-red-500/20 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-red-400 text-[13px] font-bold tracking-normal">
                    <AlertTriangle className="w-3.5 h-3.5" /> Simulation Errors
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 text-[13px] leading-relaxed text-red-300 font-medium">
                    {simulation.errors.map((err, idx) => (
                      <div key={idx} className="flex gap-1.5 items-start">
                        <span className="text-subtle">•</span>
                        <span>{err}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Trace log checklist */}
              <div className="space-y-2">
                <span className="block text-[13px] font-bold tracking-normal text-subtle">
                  Simulation Trace Log
                </span>
                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1 font-mono text-[13px]">
                  {simulation.trace.map((step) => {
                    const isStepError = simulation.errors.some((err) =>
                      err.startsWith(`Step ${step.step}:`),
                    );
                    return (
                      <div
                        key={step.step}
                        className={`flex items-center justify-between p-2 border ${
                          isStepError
                            ? "bg-red-900/10 border-red-500/30 text-red-400"
                            : "bg-panel border-secondary text-muted-foreground"
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="text-subtle font-bold mr-1.5">[{step.step}]</span>
                          <span className="text-foreground font-bold">{step.description}</span>
                        </div>
                        <div className="text-right shrink-0 text-subtle text-[13px]">
                          H: {step.housingLeft} | S: {formatNumber(step.storage)}
                        </div>
                      </div>
                    );
                  })}
                  {simulation.trace.length === 0 && (
                    <div className="text-center text-subtle italic py-4 uppercase">
                      Trace empty. No steps simulated.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
