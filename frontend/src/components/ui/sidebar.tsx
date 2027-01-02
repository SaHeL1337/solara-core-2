import { useChangelog } from "@/components/game/Changelog";
import {NewsDot} from "@/pages/game/ChronicleBrief";
import { useState, useEffect, useRef } from "react";
import {
  Bug,
  Rocket,
  Map,
  LayoutGrid,
  Building2,
  Orbit,
  Shield,
  Mail,
  Copy,
  Check,
  Globe,
  Wrench,
  Tag,
  ArrowLeftRight,
  BookOpen,
  Library,
  Radio,
  Trophy,
  Newspaper,
  Menu,
  X,
  LogOut,
} from "lucide-react";
import { NavLink, Link, useLocation } from "react-router-dom";
import { SignOutButton, useUser } from "@clerk/clerk-react";
import { hasPlanning, useGame } from "@/context/GameContext";
import { formatNumber } from "@/lib/utils";
import api from "@/lib/api";
import { discordInvite } from "@/lib/community";

const groups = [
  {
    title: "Colony",
    links: [
      { icon: LayoutGrid, label: "Overview", path: "/dashboard" },
      { icon: Building2, label: "Buildings", path: "/buildings" },
      { icon: BookOpen, label: "Research", path: "/techtree" },
      { icon: Rocket, label: "Shipyard", path: "/shipyard" },
      { icon: ArrowLeftRight, label: "Trading", path: "/trading" },
    ],
  },
  {
    title: "Galaxy",
    links: [
      { icon: Orbit, label: "Fleet", path: "/fleet" },
      { icon: Map, label: "Map", path: "/map" },
      { icon: Globe, label: "Empire", path: "/planets" },
      { icon: Radio, label: "Wormholes", path: "/wormholes" },
      { icon: Trophy, label: "Highscores", path: "/highscores" },
      { icon: Newspaper, label: "Chronicle", path: "/chronicle" },
    ],
  },
  {
    title: "Management",
    links: [
      { icon: Library, label: "Wiki", path: "/wiki" },
      { icon: Mail, label: "Messages", path: "/messages" },
      { icon: Wrench, label: "Templates", path: "/templates" },
      { icon: Tag, label: "Tags", path: "/tags" },
    ],
  },
];

export function Sidebar() {
  const { pathname } = useLocation();
  const { user } = useUser();
  const { user: player } = useGame();
  const { trigger, changelog } = useChangelog();
  const population = player?.population;
  const [isAdmin, setAdmin] = useState(false);
  const [copied, setCopied] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    api
      .get("/users/is-admin")
      .then(({ data }) => setAdmin(data.isAdmin))
      .catch(() => setAdmin(false));
  }, []);
  useEffect(() => {
    menu.current?.close();
  }, [pathname]);

  const links = (
    <>
      <nav aria-label="Game">
        {groups.map((group) => (
          <section key={group.title}>
            <h2>{group.title}</h2>
            {group.title === "Management" && (
              <a href={discordInvite} target="_blank" rel="noopener noreferrer">
                <Bug aria-hidden size={18} />
                <span>
                  Report a bug
                  <small className="block text-xs text-muted-foreground">
                    Discord · #bug-reports
                  </small>
                  <span className="sr-only">Opens in a new tab</span>
                </span>
              </a>
            )}
            {group.links.filter(({ path }) =>
              hasPlanning(player) || !["/planets", "/tags", "/templates"].includes(path)
            ).map(({ path, label, icon: Icon }) => (
              <NavLink key={path} to={path} onClick={() => menu.current?.close()}>
                <Icon size={18} /> {label} {path === "/chronicle" && <NewsDot />}
              </NavLink>
            ))}
          </section>
        ))}
        {isAdmin && (
          <NavLink to="/admin" onClick={() => menu.current?.close()}>
            <Shield size={18} /> Admin
          </NavLink>
        )}
      </nav>
      {trigger}
      {population && (
        <Link
          to="/highscores"
          className="nav-population"
          title="View Highscores and commander activity"
          onClick={() => menu.current?.close()}
        >
          <strong className="online-count">{formatNumber(population.online)} online</strong>
          <span>
            {formatNumber(population.registered)} {population.registered === 1 ? "commander" : "commanders"}
          </span>
        </Link>
      )}
      <div className="account-tools">
        <NavLink to="/profile" title="My profile" aria-label="My profile" onClick={()=>menu.current?.close()}>
          <span>
            {player?.displayName || player?.username || "Commander"}
            <small>{copied ? "ID copied" : "My profile"}</small>
          </span>
        </NavLink>
        <button
          title={copied ? "Copied" : "Copy user ID"}
          aria-label="Copy user ID"
          onClick={async () => {
            if (!user?.id) return;
            await navigator.clipboard.writeText(user.id);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </button>
        <SignOutButton signOutCallback={() => window.location.replace("/")}>
          <button aria-label="Log out" title="Log out">
            <LogOut size={18} />
          </button>
        </SignOutButton>
      </div>
    </>
  );

  return (
    <>
      <aside className="game-nav">
        <Link className="game-brand" to="/dashboard">
          <img src="/orbit.svg" width="42" alt="" /> Solara Core
        </Link>
        {links}
      </aside>
      <nav className="dock" aria-label="Quick navigation">
        {groups
          .flatMap((group) => group.links)
          .filter((item) => ["/dashboard", "/buildings", "/shipyard", "/map"].includes(item.path))
          .map(({ path, label, icon: Icon }) => (
            <NavLink key={path} to={path}>
              <Icon size={20} />
              {label}
            </NavLink>
          ))}
        <button aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>
          <Menu size={20} />
          More
        </button>
      </nav>
      <dialog
        className="game-nav drawer"
        aria-label="Game menu"
        ref={menu}
        onClick={(e) => {
          if (e.target === e.currentTarget) menu.current?.close();
        }}
      >
        <div className="game-brand">
          <img src="/orbit.svg" width="36" alt="" />
          Solara Core
          <button className="ml-auto p-2" aria-label="Close menu" onClick={() => menu.current?.close()}>
            <X />
          </button>
        </div>
        {links}
      </dialog>
      {changelog}
    </>
  );
}
