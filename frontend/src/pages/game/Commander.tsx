import { Link } from "react-router-dom";

export function Commander({ profile }: { profile: { name: string; key: string } }) {
  return (
    <Link
      className="hover:text-primary underline decoration-dotted underline-offset-4"
      to={"/profile/" + profile.key}
      aria-label={"View " + profile.name + "’s profile"}
    >
      {profile.name}
    </Link>
  );
}

export function confirmHostility(until?: string | null, mission?: string | null, owner?: string) {
  if (
    !until ||
    Date.parse(until) <= Date.now() ||
    !owner ||
    owner === "SYSTEM" ||
    !["ATTACK", "HOLD", "CONQUER"].includes(mission ?? "")
  )
    return true;
  return window.confirm(
    "Launching this mission immediately ends attack protection on all your planets. Players, bots and wormholes can then attack you. Launch anyway?",
  );
}
