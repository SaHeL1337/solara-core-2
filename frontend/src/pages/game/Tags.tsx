import WikiLink from "@/wiki/WikiLink";
import { useState } from "react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { toast } from "sonner";
import { Tag as TagIcon, Trash2, AlertCircle, Globe } from "lucide-react";

const PRESET_COLORS = [
  { value: "#ff914a", name: "Solar" },
  { value: "#00E5FF", name: "Cyan" },
  { value: "#ef4444", name: "Red" },
  { value: "#10b981", name: "Green" },
  { value: "#f59e0b", name: "Amber" },
  { value: "#8b5cf6", name: "Purple" },
  { value: "#f97316", name: "Orange" },
];

export default function Tags() {
  const { user, refreshUser } = useGame();
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState(PRESET_COLORS[0].value);
  const [tagError, setTagError] = useState<string | null>(null);

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    setTagError(null);

    try {
      await api.post("/tags", {
        name: newTagName.trim(),
        color: newTagColor,
      });
      setNewTagName("");
      toast.success(`Tag "${newTagName.trim()}" created successfully`);
      await refreshUser();
    } catch (err: any) {
      setTagError(err.response?.data?.error || "Failed to create tag");
    }
  };

  const handleDeleteTag = async (tagId: string) => {
    if (!confirm("Are you sure you want to delete this tag? It will be removed from all planets and templates.")) return;
    try {
      await api.delete(`/tags/${tagId}`);
      toast.success("Tag deleted successfully");
      await refreshUser();
    } catch (err: any) {
      console.error(err);
      toast.error("Failed to delete tag");
    }
  };

  if (!user) {
    return <div className="p-4 text-muted-foreground">Loading...</div>;
  }

  const userTags = user.tags || [];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-border pb-3">
        <h1 className="text-xl font-bold text-foreground tracking-wide uppercase flex items-center gap-2">
          <TagIcon className="w-5 h-5 text-primary" />
          Tags
        <WikiLink topic="management" section="tags"/></h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[320px_1fr] gap-6 items-start">
        {/* Left: Create Tag Form */}
        <form onSubmit={handleCreateTag} className="bg-card border border-border p-5 space-y-4 shadow-lg">
          <h2 className="text-sm font-bold text-foreground tracking-normal border-b border-border pb-2">
            New tag
          </h2>

          <div>
            <label className="block text-[13px] font-bold tracking-normal text-subtle mb-1.5">
              Tag Name
            </label>
            <input
              type="text"
              placeholder="E.g. Mining Sector..."
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              maxLength={20}
              className="w-full bg-inset border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          <div>
            <label className="block text-[13px] font-bold tracking-normal text-subtle mb-1.5">
              Tag Color
            </label>
            <div className="grid grid-cols-7 gap-2">
              {PRESET_COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  onClick={() => setNewTagColor(color.value)}
                  className={`w-8 h-8 rounded-full border transition-all flex items-center justify-center ${
                    newTagColor === color.value
                      ? "border-white scale-110 shadow-[0_0_10px_rgba(255,255,255,0.3)]"
                      : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: color.value }}
                  title={color.name}
                >
                  {newTagColor === color.value && <CheckIcon />}
                </button>
              ))}
            </div>
          </div>

          {tagError && (
            <div className="text-[13px] text-red-400 font-bold tracking-normal bg-red-900/10 border border-red-500/20 p-2.5 text-center flex items-center justify-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {tagError}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2.5 bg-primary/10 text-primary border border-primary hover:bg-primary hover:text-primary-foreground text-sm font-bold tracking-normal transition-all"
          >
            Create tag
          </button>
        </form>

        {/* Right: Existing Tags */}
        <div className="bg-card border border-border p-5 space-y-4">
          <h2 className="text-sm font-bold text-foreground tracking-normal border-b border-border pb-2">
            Planet tags ({userTags.length})
          </h2>

          {userTags.length === 0 ? (
            <div className="text-center py-12 text-sm text-subtle italic">
              Create a tag to group planets.
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {userTags.map((tag) => {
                // Count planets with this tag
                const planetsWithTag = user.planets?.filter((p) => p.tags?.some((t) => t.id === tag.id)) || [];

                return (
                  <div
                    key={tag.id}
                    className="bg-panel border border-border p-4 flex flex-col justify-between gap-3 shadow-md"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: tag.color }} />
                        <span className="text-sm font-bold uppercase text-foreground truncate tracking-wider">
                          {tag.name}
                        </span>
                      </div>
                      <button
                        onClick={() => handleDeleteTag(tag.id)}
                        className="text-subtle hover:text-red-400 p-1 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-[13px] text-subtle flex items-center gap-1.5 border-t border-secondary pt-2 mt-1 uppercase font-semibold">
                      <Globe className="w-3 h-3" />
                      <span>Linked Planets: <span className="text-foreground font-mono">{planetsWithTag.length}</span></span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={3}
      stroke="white"
      className="w-4 h-4"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}
