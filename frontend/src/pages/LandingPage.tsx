import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Images, Maximize2, Mouse, X } from "lucide-react";
import { PlayButton } from "@/layouts/PublicLayout";

const scenes = [
  ["korsaon", "An explorer overlooking a city beneath a ringed planet"],
  ["fleet", "A fleet in orbit"],
  ["colony", "A mining colony in the mountains"],
];

const views = [
  ["buildings", "Planet management", "Expand your titanium mines, or use what you have to build a shipyard. You can queue three construction projects at a time."],
  ["shipyard", "Shipyard", "Build scanners to scout new worlds, miners to work asteroid fields and fighters to protect your territory."],
  ["fleet_zoomed_in", "Fleet command", "Group ships by mission and send them out to mine, colonize or attack. Check their travel time before committing your fleet."],
  ["map", "Galaxy map", "Find your neighbors and trace a route from your home planet to the next asteroid belt."],
  ["map_close", "Sector view", "Zoom in to see nearby worlds and pick a destination for your next expedition."],
  ["map_scan_zoomed_in", "Scan reports", "Send a scanner ahead to see what’s waiting on a planet before you send in the rest of your fleet."],
];

function GameTour() {
  const [view, setView] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const [image, title, copy] = views[view];
  const src = "/screenshots/" + image + ".png";

  return (
    <section className="wrap section" id="gameplay">
      <h2>Gameplay</h2>
      <div className="tour">
        <div>
          {views.map(([key, name], index) => (
            <button key={key} aria-pressed={index === view} onClick={() => setView(index)}>
              <span>0{index + 1}</span> {name} {index === view && <ArrowRight size={18} />}
            </button>
          ))}
        </div>
        <figure aria-live="polite">
          <button className="preview" onClick={() => dialog.current?.showModal()} aria-label={"Enlarge " + title}>
            <img loading="lazy" src={src} alt={title} />
            <Maximize2 size={36} />
          </button>
          <figcaption>{copy}</figcaption>
        </figure>
      </div>
      <dialog ref={dialog} aria-label={title} onClick={event => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
        <button aria-label="Close screenshot" onClick={() => dialog.current?.close()}><X /></button>
        <img src={src} alt={title} loading="lazy" />
      </dialog>
    </section>
  );
}

export default function LandingPage() {
  const [scene, setScene] = useState(0);
  function changeScene(step: number) {
    setScene(current => (current + step + scenes.length) % scenes.length);
  }

  return (
    <>
      <section className="hero">
        <div className="landscape">
          {scenes.map(([name, description], index) => (
            <img key={name} src={'/scenes/' + name + '.webp'} alt={description}
              aria-hidden={scene !== index} />
          ))}
        </div>
        <div className="wrap intro">
          <div className="eyebrow">Multiplayer space strategy</div>
          <h1><img src="/solara-core.svg" alt="Solara Core" /></h1>
          <p>Start with one planet. Build a fleet, settle new worlds and fight for control of the Korsaon Galaxy.</p>
          <div className="actions">
            <PlayButton />
            <a className="action" href="#gameplay"><Images size={19} /> Gameplay</a>
          </div>
        </div>
        <div className="wrap controls">
          <a href="#gameplay"><Mouse size={20} strokeWidth={1.5} /> Scroll to explore</a>
          <div role="group" aria-label="Landscape">
            <span aria-live="polite">0{scene + 1}</span>
            <div className="track"><div style={{width: ((scene + 1) / scenes.length * 100) + "%"}} /></div>
            <span>0{scenes.length}</span>
            <button aria-label="Previous landscape" onClick={() => changeScene(-1)}><ArrowLeft size={20} /></button>
            <button aria-label="Next landscape" onClick={() => changeScene(1)}><ArrowRight size={20} /></button>
          </div>
        </div>
      </section>
      <GameTour />
      <section className="wrap section about" id="about">
        <div>
          <h2>About Solara Core</h2>
          <p>Solara Core is a real-time strategy game you play in your browser. Your mines keep producing and your fleets keep moving while you’re away.</p>
          <p>One developer is building the game. It’s in technical alpha, so expect changes to ships, resources and the galaxy itself.</p>
        </div>
        <PlayButton />
      </section>
    </>
  );
}
