import { Link } from "react-router-dom";
import { Commander } from "../Commander";

export type Person = string | { key: string; name: string };
export type Point = { name?: string; id?: string; x: number; y: number };

export function PersonLink({ person }: { person: Person }) {
  if (typeof person === "string") return <span>{person}</span>;
  return <Commander profile={person} />;
}

export function Place({ point, compact = false }: { point: Point; compact?: boolean }) {
  const { name, x, y, id } = point;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return <>{name}</>;
  const to = "/map?x=" + x + "&y=" + y + (id ? "&intel=" + encodeURIComponent(id) : "");
  return (
    <Link className="mail-place" to={to} title={"View " + (name || "location") + " on the map"}>
      {!compact && name && name + " "}
      <span>
        [{x}, {y}]
      </span>
    </Link>
  );
}

// Pre-existing text reports include bracketed coordinates, including negative
// positions. Render only those tokens as links, never HTML from a message.
export function ReportText({ text }: { text: string }) {
  const pieces = text.split(/(\[\s*-?\d+\s*,\s*-?\d+\s*\])/);
  return (
    <>
      {pieces.map((part, i) => {
        if (i % 2 === 0) return part;
        const [x, y] = part.slice(1, -1).split(",").map(Number);
        return <Place key={i} point={{ x, y }} />;
      })}
    </>
  );
}
