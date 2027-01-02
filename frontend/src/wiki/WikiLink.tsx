import { CircleHelp } from "lucide-react";
import { Link } from "react-router-dom";
import type { Topic } from "./library";
export default function WikiLink({
  topic,
  section,
  label,
}: {
  topic: Topic;
  section?: string;
  label?: string;
}) {
  const title = "Wiki · " + (label ?? (topic === "wormholes" ? "Rifts" : topic));
  return (
    <Link
      className="wiki-help"
      to={"/wiki/" + topic + (section ? "#" + section : "")}
      onClick={(e) => e.currentTarget.closest("dialog")?.close()}
      title={title}
      aria-label={title}
    >
      <CircleHelp aria-hidden="true" size={18} />
    </Link>
  );
}
