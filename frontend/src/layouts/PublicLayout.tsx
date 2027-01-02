import { useState } from "react";
import { Outlet, Link } from "react-router-dom";
import { SignedIn, SignedOut, SignInButton, SignUpButton } from "@clerk/clerk-react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { discordInvite } from "@/lib/community";
import "./public.css";

const access = { mode: "modal", afterSignInUrl: "/dashboard", afterSignUpUrl: "/dashboard" } as const;

export function PlayButton() {
  return (
    <>
      <SignedOut>
        <SignUpButton {...access}>
          <button className="action primary">Play now <ArrowUpRight /></button>
        </SignUpButton>
      </SignedOut>
      <SignedIn>
        <Link className="action primary" to="/dashboard">Enter game <ArrowUpRight /></Link>
      </SignedIn>
    </>
  );
}

export default function PublicLayout() {
  const [open, setOpen] = useState(false);
  return (
    <div id="home" className="solara public-site">
      <header onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}>
        <div className="wrap masthead">
          <a className="brand" href="#home" onClick={() => setOpen(false)}>
            <img src="/orbit.svg" alt="" width="50" /> Solara Core
          </a>
          <nav id="navigation" className={open ? "open" : ""} onClick={() => setOpen(false)}>
            <a href="#home">Home</a>
            <a href="#gameplay">Gameplay</a>
            <a href="#about">About</a>
            <a href="https://github.com/SaHeL1337/solara-core-2" target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={15} /></a>
            <a href={discordInvite} target="_blank" rel="noopener noreferrer">
              Join Discord <ArrowUpRight aria-hidden size={15} />
            </a>
          </nav>
          <div className="account">
            <SignedOut>
              <SignInButton {...access}><button>Log in</button></SignInButton>
              <SignUpButton {...access}><button className="register">Register</button></SignUpButton>
            </SignedOut>
            <SignedIn><Link className="register" to="/dashboard">Enter game</Link></SignedIn>
            <button className="menu" aria-label="Toggle navigation" aria-controls="navigation" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main><Outlet /></main>
      <footer className="wrap">© 2026 Solara Core <a href="#home">Back to top ↑</a></footer>
    </div>
  );
}
