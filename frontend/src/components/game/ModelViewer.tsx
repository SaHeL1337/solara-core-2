import { useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { modelAsset } from "@/lib/modelAsset";
import { useMotionAllowed } from "./ModelImage";
import "./modelViewer.css";

type Model = { name: string; src: string };
type Props = {
  models: Model[];
  children: (inspect: (index: number) => void) => ReactNode;
};

// Keep real buttons in the catalog and let the native dialog handle focus,
// Escape and returning to the exact thumbnail that opened the viewer.
export function ModelViewer({ models, children }: Props) {
  const panel = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState<number>();
  const motionAllowed = useMotionAllowed();
  const [moving, play] = useState<boolean>();
  const animate = moving ?? motionAllowed;
  const model = index == null ? null : models[index];
  function inspect(i: number) {
    setIndex(i);
    play(undefined);
    panel.current?.showModal();
  }
  function change(delta: number) {
    setIndex((i) => ((i ?? 0) + delta + models.length) % models.length);
  }
  return (
    <>
      {children(inspect)}
      <dialog
        ref={panel}
        aria-label="Model viewer"
        className="model-viewer"
        onClick={(event) => {
          if (event.target === event.currentTarget) panel.current?.close();
        }}
        onClose={() => setIndex(undefined)}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") change(1);
          if (event.key === "ArrowLeft") change(-1);
        }}
      >
        <div>
          <div className="model-toolbar">
            <strong aria-live="polite">{model?.name}</strong>
            <button type="button" aria-label="Close viewer" onClick={() => panel.current?.close()}>
              <X size={20} />
            </button>
          </div>
          {model && <img src={modelAsset(model.src, animate)} alt={model.name} />}
          <div className="model-toolbar">
            {models.length > 1 && (
              <button type="button" onClick={() => change(-1)}>
                <ChevronLeft size={16} /> Previous
              </button>
            )}
            <button type="button" onClick={() => play(!animate)}>
              {animate ? <Pause size={16} /> : <Play size={16} />}
              {animate ? "Pause" : "Play"}
            </button>
            {models.length > 1 && (
              <button type="button" onClick={() => change(1)}>
                Next <ChevronRight size={16} />
              </button>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
