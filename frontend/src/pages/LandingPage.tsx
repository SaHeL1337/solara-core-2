import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Images, Maximize2, Mouse, X } from "lucide-react";
import { PlayButton } from "@/layouts/PublicLayout";
import colony from "@/assets/tour/colony.png";
import shipyard from "@/assets/tour/shipyard.png";
import fleet from "@/assets/tour/fleet.png";
import galaxy from "@/assets/tour/galaxy.png";
import sector from "@/assets/tour/sector.png";
import report from "@/assets/tour/report.png";

const scenes = [
  ["korsaon", "An explorer overlooking a city beneath a ringed planet"],
  ["fleet", "A fleet in orbit"],
  ["colony", "A mining colony in the mountains"],
];

const views = [
  [
    colony, "Planet management",
    "Watch ore roll from your mines to storage. Research construction queues to line up your next upgrades.",
    "Freight lines connect the mines on Helios as its titanium mine upgrades.",
  ],
  [
    shipyard, "Shipyard",
    "Your miners and fighters draw from the same population. Decide how much of your crew to put to work in the asteroid fields.",
    "The shipyard shows the cost of a batch of miners alongside probes, colony ships and warships.",
  ],
  [
    fleet, "Fleet command",
    "Choose a target and compare the expected loot with the ships you might lose. Adjust your fleet before launch.",
    "A raid forecast from Helios to Selene shows travel time, cargo space and estimated losses.",
  ],
  [
    galaxy, "Galaxy map",
    "Zoom out to find your home system among the stars. Pick a neighboring system to explore next.",
    "A gold ring marks the home system in a cluster of red, white and blue stars.",
  ],
  [
    sector, "Sector view",
    "Follow a flight home, send miners to an asteroid or take a closer look at a rival’s planet.",
    "A dotted flight path connects a ringed planet to Helios in the Galroos system.",
  ],
  [
    report, "Scan reports",
    "Send probes ahead to scout a planet. A good report reveals stockpiles and defenses and suggests a raiding fleet.",
    "A scan of Selene lists its resources and suggests how many fighters to send.",
  ],
];

function GameTour() {
  const [view, setView] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const [src, title, copy, alt] = views[view];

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
            <img loading="lazy" src={src} alt={alt} />
            <Maximize2 size={36} />
          </button>
          <figcaption>{copy}</figcaption>
        </figure>
      </div>
      <dialog ref={dialog} aria-label={title} onClick={event => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
        <button aria-label="Close screenshot" onClick={() => dialog.current?.close()}><X /></button>
        <img src={src} alt={alt} loading="lazy" />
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
          <p>Start with one planet. Race your neighbors to rich asteroids, raid pirate outposts and settle new worlds.</p>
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
          <p>Solara Core is a real-time strategy game for your browser. Your fleets keep flying while you’re away, and your mines work until storage fills up.</p>
          <p>You share the galaxy with other players and computer-controlled commanders. Trade with a neighbor, fight over a planet or join forces to seal a rift. The game is in alpha, so expect the rules to change.</p>
        </div>
        <PlayButton />
      </section>
    </>
  );
}
