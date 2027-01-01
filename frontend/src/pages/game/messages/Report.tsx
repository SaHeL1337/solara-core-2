import { ScanRaid } from "../ScanRaid";
import { ModelImage } from "@/components/game/ModelImage";
import { Discoveries } from "../Expeditions";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowRightLeft, Shield, Swords } from "lucide-react";
import { TitaniumIcon, SilicateIcon, IsotopeIcon, FluxIcon } from "@/components/ui/icons";
import { shipArt } from "@/lib/shipArt";
import { formatNumber as fmt } from "@/lib/utils";
import { hasPlanning, useGame } from "@/context/GameContext";
import { Intelligence, type Intel } from "../Scanning";
import { projectEffect } from "../research";
import { PersonLink, Place, ReportText, type Person, type Point } from "./Links";

const resources = {
  titanium: TitaniumIcon,
  silicate: SilicateIcon,
  isotope: IsotopeIcon,
  flux: FluxIcon,
};
type Goods = Partial<Record<keyof typeof resources, number>>;
type Ships = { type: string; count: number }[];
type Queue = { planet?: Point; items?: { name: string; level?: number; quantity?: number }[] };
const cargo = {
  sent: "Sent",
  expected: "Expected",
  received: "Received",
  returning: "Returning",
  refunded: "Refunded",
  released: "Released",
  lost: "Lost",
};
type Data = Queue &
  Partial<Record<keyof typeof cargo, Goods>> & {
    type: string;
    message?: string;
    reason?: string;
    id?: string;
    target?: Point;
    origin?: Point;
    targetName?: string;
    targetX?: number;
    targetY?: number;
    x?: number;
    y?: number;
    attacker?: Person;
    defender?: Person;
    helpers?: Person[];
    partner?: Person;
    owner?: Person;
    commander?: Person;
    missionType?: string;
    isAttacker?: boolean;
    attackerWon?: boolean;
    draw?: boolean;
    defenseLevel?: number;
    nightDefense?: boolean;
    defensePercent?: number;
    shieldLevel?: number;
    waveNumber?: number;
    waveCount?: number;
    totalAttackerOffense?: number;
    totalDefenderDefense?: number;
    attackerShipsBefore?: Ships;
    attackerShipsAfter?: Record<string, number>;
    defenderShipsBefore?: Ships;
    defenderShipsAfter?: Record<string, number>;
    lootedResources?: Goods;
    attack?: (Ships[number] & {left:number})[];
    defense?: (Ships[number] & {left:number})[];
    loot?: Goods;
    salvage?: Goods;
    profit?: number;
    replacement?: number;
    lead?: Point & { publicAt: string; siteEnds: string; materials: number; miners: boolean; suggestion?: number };
    wreckage?: Point & { siteEnds: string };
    minutes?: number;
    losses?: number;
    stock?: number[];
    buildings?: number;
    spaceObjectId?: string;
    ended?: boolean;
    wormholeId?: string;
    expiresAt?: string;
    discovery?:string;
    publicAt?:string;
    voyage?:{route:string;minutes:number;condition:string;record:string|null;home:string};
    arrivesAt?: string;
    returnsAt?: string;
    count?: number;
    report?: Intel;
    reportData?: Partial<Intel>;
    collected?: Goods;
    addition?: Goods;
    flux?: number;
    contested?: boolean;
    remainingResources?: number;
    isDepleted?: boolean;
    nodeId?: string;
    name?: string;
    benefits?: string;
    kind?: string;
    more?: Queue[];
    pointsRequired?: number;
    sovereigntyRemaining?: number;
    remainingSovereignty?: number;
    sovereigntyReduction?: number;
  };

export function parseReport(body: string): Data {
  try {
    const data = JSON.parse(body);
    if (
      data &&
      typeof data === "object" &&
      (typeof data.type === "string" || typeof data.message === "string")
    )
      return { ...data, type: data.type || "TEXT" };
  } catch {
    /* Older wormhole and system notices are plain text. */
  }
  return { type: "TEXT", message: body };
}

export function targetPoint(d: Data): Point | undefined {
  if (d.target) return d.target;
  if (d.targetX != null && d.targetY != null)
    return { x: d.targetX, y: d.targetY, name: d.targetName, id: d.spaceObjectId };
  if (d.x != null && d.y != null)
    return {
      x: d.x,
      y: d.y,
      name: d.type === "BELT" ? "Asteroid belt" : "Mining site",
      id: d.type === "BELT" ? d.id : undefined,
    };
  return d.planet;
}

const time = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const label = (s: string) =>
  s
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
function Amounts({ goods, title, loss = false }: { goods?: Goods; title: string; loss?: boolean }) {
  if (!goods) return null;
  const items = (Object.keys(resources) as (keyof Goods)[]).filter((k) => (goods[k] ?? 0) > 0);
  if (!items.length) return null;
  return (
    <div className="mail-amounts" data-loss={loss}>
      <span>{title}</span>
      <div>
        {items.map((k) => {
          const Icon = resources[k];
          return (
            <strong className={k} key={k}>
              <Icon />
              {fmt(goods[k]!)} {label(k)}
            </strong>
          );
        })}
      </div>
    </div>
  );
}

function Fleet({
  name,
  person,
  before,
  after,
  power,
  attack = false,
  deployed = false,
}: {
  name: string;
  person?: Person;
  before?: Ships;
  after?: Record<string, number>;
  power?: number;
  attack?: boolean;
  deployed?: boolean;
}) {
  const tally = new Map<string, number>();
  for (const s of before ?? [])
    if (s.count > 0) tally.set(s.type, (tally.get(s.type) ?? 0) + s.count);
  return (
    <section className="mail-fleet">
      <div>
        {attack ? <Swords /> : <Shield />}
        <strong>{name}</strong>
        {person && <PersonLink person={person} />}
      </div>
      <small>
        {attack ? "Offense" : "Defense"} · {fmt(power ?? 0)}
      </small>
      {tally.size ? (
        <table>
          <thead>
            <tr>
              <th>Ship</th>
              <th>Before</th>
              <th>Lost</th>
              <th>Left</th>
            </tr>
          </thead>
          <tbody>
            {Array.from(tally, ([type, n]) => {
              const remaining = after?.[type] ?? 0;
              return (
                <tr key={type}>
                  <td>
                    <span>
                      <ModelImage src={shipArt(type)} alt="" />
                      {label(type)}
                    </span>
                  </td>
                  <td>{fmt(n)}</td>
                  {deployed && type === "COLONY_SHIP" ? (
                    <td colSpan={2}>Deployed</td>
                  ) : (
                    <>
                      <td className={n > remaining ? "mail-negative" : ""}>{fmt(n - remaining)}</td>
                      <td>{fmt(remaining)}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>No ships present</p>
      )}
    </section>
  );
}

function Battle({ d }: { d: Data }) {
  const won = d.isAttacker === d.attackerWon;
  const relief = d.missionType === "SUPPORT";
  return (
    <>
      <p>
        <strong className={d.draw ? "" : won ? "mail-positive" : "mail-negative"}>
          {d.draw ? "Draw" : won ? "Victory" : "Defeat"}
        </strong>
        {d.draw && !d.message && " · Both fleets were destroyed."}
        {d.message && (
          <>
            {" "}
            · <ReportText text={d.message} />
          </>
        )}
      </p>
      {(d.nightDefense || !!d.defenseLevel || !!d.shieldLevel) && (
        <div className="mail-times">
          {d.nightDefense && <span>Night defense · +100% at impact</span>}
          {!!d.defenseLevel && (
            <span>Planetary defense Lv. {d.defenseLevel} · +{fmt(d.defensePercent ?? 0)}% warship defense</span>
          )}
          {!!d.shieldLevel && (
            <span>Shield Lv. {d.shieldLevel} · {d.shieldLevel}% of stock protected</span>
          )}
        </div>
      )}
      <div className="mail-sides">
        <Fleet
          attack
          deployed={d.missionType === "CONQUER" && d.attackerWon}
          name={relief ? "Relief" : "Attacker"}
          person={d.attacker}
          before={d.attackerShipsBefore}
          after={d.attackerShipsAfter}
          power={d.totalAttackerOffense}
        />
        <Fleet
          name={relief ? "Occupiers" : "Defender"}
          person={d.defender}
          before={d.defenderShipsBefore}
          after={d.defenderShipsAfter}
          power={d.totalDefenderDefense}
        />
      </div>
      <Amounts
        title={d.isAttacker ? "Loot taken" : "Resources stolen"}
        goods={d.lootedResources}
        loss={!d.isAttacker}
      />
    </>
  );
}

function QueueItems({ items }: Queue) {
  return (
    <span>
      {items
        ?.map(
          (item) =>
            item.name +
            (item.quantity != null ? " × " + fmt(item.quantity) : " · Lv. " + item.level),
        )
        .join(" · ")}
    </span>
  );
}
function CompletedQueue({ d }: { d: Data }) {
  const { user, selectPlanet } = useGame();
  const id = d.planet?.id;
  const own = id && user?.planets.some((p) => p.id === id);
  const ships = d.kind === "ships";
  return (
    <>
      <p>
        Queue empty. Completed · <QueueItems items={d.items} />
      </p>
      {!!d.more?.length && (
        <details>
          <summary>
            {fmt(d.more.length)} more {d.more.length === 1 ? "planet" : "planets"}
          </summary>
          {d.more.map((q) => (
            <div key={q.planet?.id} className="mail-order">
              {q.planet && <Place point={q.planet} />}
              <QueueItems items={q.items} />
            </div>
          ))}
        </details>
      )}
      {own && !d.more?.length ? (
        <Link to={ships ? "/shipyard" : "/buildings"} onClick={() => selectPlanet(id)}>
          Open {ships ? "shipyard" : "buildings"} <ArrowRight />
        </Link>
      ) : hasPlanning(user) && (
        <Link to="/planets">
          Open empire <ArrowRight />
        </Link>
      )}
    </>
  );
}

function Mining({ d }: { d: Data }) {
  const overflow: Goods = {};
  if (d.addition)
    for (const k of ["titanium", "silicate", "isotope"] as const)
      overflow[k] = (d.collected?.[k] ?? 0) - (d.addition[k] ?? 0);
  return (
    <>
      {d.contested && <p>Other fleets shared this deposit.</p>}
      <Amounts title={d.addition ? "Stored" : "Extracted"} goods={d.addition ?? d.collected} />
      <Amounts title="Storage overflow" goods={overflow} loss />
      <Amounts title="Discovery" goods={{ flux: d.flux }} />
      {d.remainingResources != null && (
        <p>
          {d.isDepleted
            ? "Deposit depleted"
            : fmt(d.remainingResources) + " ore remaining at departure"}
        </p>
      )}
    </>
  );
}

function description(d: Data) {
  if (d.message) return d.message;
  switch (d.type) {
    case "SCAN_DETECTED":
      return (
        (d.commander ? "" : "Unidentified fleet · ") +
        d.count +
        (d.count === 1 ? " probe" : " probes") +
        " detected. Your defenses destroyed " +
        d.losses +
        "."
      );
    case "SCAN_CANCELLED":
      return d.reason || "Scan cancelled.";
    case "BELT":
      return (
        "Peaceful mining with double discovery progress. " +
        (Date.parse(d.expiresAt!) > Date.now()
          ? "Disperses " + time(d.expiresAt!) + " or when depleted."
          : "This belt has dispersed.")
      );
    case "PROTECTION_ENDED":
      return (
        (d.reason === "hostile"
          ? "Your offensive launch ended attack protection across your empire."
          : "Your attack protection has expired.") +
        " Players, bots and wormholes can now attack your planets."
      );
    case "RESEARCH_COMPLETE":
      return d.benefits ? projectEffect(d.benefits) : "Research is now active across your empire.";
    case "CONQUEST_STARTED":
      return "Siege started. Capture requires " + d.pointsRequired + " points.";
    case "PLANET_UNDER_SIEGE":
      return "Your planet is under siege. Send relief or call for help.";
    case "PLANET_UNDER_ATTACK":
      return "Under siege · " + d.sovereigntyRemaining + "/100 sovereignty remaining.";
    case "CONQUEST_PROGRESS":
      return (
        "Sovereignty fell by " +
        d.sovereigntyReduction +
        " points to " +
        d.remainingSovereignty +
        "/100."
      );
    case "FLEET_HOLDING":
      return "Your fleet arrived and is holding orbit.";
    case "CONQUEST_SUCCESS":
    case "CONQUEST_COMPLETE":
      return "You took control of the planet and its buildings.";
    case "PLANET_LOST":
      return "The planet was conquered and its local fleets were destroyed.";
    case "WORMHOLE_CLOSED":
      return "The wormhole was sealed.";
    case "ATTACK_NO_TARGET":
      return "Your fleet found no target and turned back.";
    case "MINE_FAIL":
      return "The fleet could not mine this deposit.";
    case "CONQUER_FAIL":
      return "The invasion failed.";
    case "COUNTER_ATTACK_FAILED":
      return "The relief fleet failed to break the siege.";
    case "COUNTER_ATTACK_SUCCESS":
    case "SIEGE_BROKEN":
      return "The siege was broken.";
    case "CONQUEST_BROKEN":
      return "The siege ended before you could capture the planet.";
    case "CONQUEST_COMPLETE_PARTICIPANT":
      return "The commander you supported captured this planet.";
    case "DEFEATED":
      return "You lost your final planet.";
    default:
      return d.reason;
  }
}

export function Report({ d, messageId, tags, createdAt }: { d: Data; messageId: string; tags: string[]; createdAt: string }) {
  const target = targetPoint(d);
  const returning = d.type === "FREIGHT_RETURNED";
  const from = returning ? target : d.origin;
  const to = returning ? d.origin : target;
  const combat = d.type === "COMBAT_REPORT";
  const trade = tags.includes("trade"),
    freight = tags.includes("freight");
  const siege = d.spaceObjectId && !d.ended && tags.includes("conquest");
  const wormhole = tags.includes("wormhole");
  const text = description(d);
  const mining = d.type === "MINING_DELIVERY" || d.type === "MINE_REPORT";
  const roles: [string, Person | undefined][] = [
    ["Trading partner", d.partner],
    ["Commander", d.commander],
    ["Owner", d.owner],
    ["Attacker", combat ? undefined : d.attacker],
    ["Defender", combat ? undefined : d.defender],
  ];
  return (
    <div className="mail-report">
      {d.waveNumber && d.waveCount && (
        <strong>
          Wave {d.waveNumber} of {d.waveCount} · Synchronized arrival
        </strong>
      )}
      {(from || to) && (
        <div className="mail-route">
          {from && <Place point={from} />}
          {from &&
            to &&
            (trade ? <ArrowRightLeft aria-label="trading with" /> : <ArrowRight aria-label="to" />)}
          {to && <Place point={to} />}
          {mining && d.planet && target !== d.planet && (
            <>
              <ArrowRight aria-label="to" />
              <Place point={d.planet} />
            </>
          )}
        </div>
      )}
      {roles.map(
        ([role, person]) =>
          person && (
            <div key={role} className="mail-role">
              {role} <PersonLink person={person} />
            </div>
          ),
      )}
      {!!d.helpers?.length && (
        <div className="mail-role">
          Supporting commanders {d.helpers.map((h, i) => h && <PersonLink key={i} person={h} />)}
        </div>
      )}
      {combat ? (
        <Battle d={d} />
      ) : text ? (
        <p>
          <ReportText text={text} />
        </p>
      ) : null}
      {wormhole && d.defenderShipsBefore && (
        <Fleet
          name="Planetary defense"
          before={d.defenderShipsBefore}
          after={d.defenderShipsAfter}
          power={d.totalDefenderDefense}
        />
      )}
      {d.type === "SCAN_RESULT" && target && d.report && (
        <ScanRaid target={target} messageId={messageId} observed={d.report.createdAt ?? createdAt} />
      )}
      {d.report && <Intelligence report={d.report} archive />}
      {d.reportData && <Intelligence report={{ createdAt, ...d.reportData }} archive />}
      {mining && <Mining d={d} />}
      {d.type === "FRONTIER" && (
        <>
          {d.voyage && (
            <div className="space-y-1 text-sm">
              <strong className="text-cyan-200">
                {d.voyage.route} · {d.voyage.condition} · {d.voyage.minutes} min on site
              </strong>
              <p>
                Delivered to {d.voyage.home}
                {d.voyage.record && (
                  <span className="text-teal-300"> · Personal best · {d.voyage.record}</span>
                )}
              </p>
            </div>
          )}
          {d.discovery && (
            <>
              <Discoveries key={d.discovery} id={d.discovery} />
              {d.publicAt && d.expiresAt && (
                <small>
                  Public from {time(d.publicAt)} · Expires {time(d.expiresAt)}
                </small>
              )}
            </>
          )}
          {([d.attack, d.defense] as const).map(
            (units, i) =>
              units && (
                <Fleet
                  key={i}
                  name={i ? "Pirates" : "Your ships"}
                  before={units}
                  after={Object.fromEntries(units.map((u) => [u.type, u.left]))}
                />
              ),
          )}
          <Amounts title="Loot" goods={d.loot} />
          <Amounts title="Salvage aboard" goods={d.salvage} />
          <Amounts title="Discovery" goods={{ flux: d.flux }} />
          {d.profit != null && (
            <p>
              Replacements · {fmt(d.replacement ?? 0)} materials ·{" "}
              <strong className={d.profit < 0 ? "text-red-300" : "text-teal-300"}>
                Net {d.profit > 0 ? "+" : ""}
                {fmt(d.profit)}
              </strong>
            </p>
          )}
          {d.wreckage && (
            <p>
              Public salvage · <Place point={d.wreckage} /> · Until {time(d.wreckage.siteEnds)}
            </p>
          )}
          {d.lead && (
            <section className="space-y-1 rounded border border-teal-500/40 bg-teal-500/5 p-3">
              <strong className="text-teal-300">Recovered coordinates</strong>
              <div>
                <Place point={d.lead} /> · {fmt(d.lead.materials)} materials
              </div>
              <p>
                {d.lead.miners
                  ? "Send mining ships"
                  : `${d.lead.suggestion} Fighters for full loot`}
              </p>
              <p className="text-sm text-muted-foreground">
                Public from {time(d.lead.publicAt)} · Expires {time(d.lead.siteEnds)}
              </p>
            </section>
          )}
        </>
      )}
      {d.type === "QUEUE_COMPLETE" && <CompletedQueue d={d} />}
      {d.minutes != null && (
        <p>
          Siege duration · {d.minutes} min · {fmt(d.losses ?? 0)} occupying warships lost
        </p>
      )}
      {d.stock && (
        <Amounts
          title={d.buildings + " buildings · stock"}
          goods={{ titanium: d.stock[0], silicate: d.stock[1], isotope: d.stock[2] }}
        />
      )}
      {(Object.keys(cargo) as (keyof typeof cargo)[]).map((k) => (
        <Amounts key={k} title={cargo[k]} goods={d[k]} loss={k === "lost"} />
      ))}
      {(d.arrivesAt || d.returnsAt) && (
        <div className="mail-times">
          {d.arrivesAt && (
            <span>
              {wormhole ? "Impact" : "Delivery"} · {time(d.arrivesAt)}
            </span>
          )}
          {d.returnsAt && <span>Convoy return · {time(d.returnsAt)}</span>}
        </div>
      )}
      {(trade || freight) && (
        <Link to={trade ? "/trading?tab=market" : "/trading?tab=transport"}>
          {trade ? "View market" : "View transport"} <ArrowRight />
        </Link>
      )}
      {d.nodeId && (
        <Link to="/techtree" state={{ reviewNodeId: d.nodeId }}>
          View research <ArrowRight />
        </Link>
      )}
      {siege && (
        <Link to={"/conquest/" + d.spaceObjectId}>
          View siege <ArrowRight />
        </Link>
      )}
      {wormhole && (
        <Link to={d.wormholeId ? "/wormholes?event=" + d.wormholeId : "/wormholes"}>
          {d.ended?"Operation report":"View wormholes"} <ArrowRight />
        </Link>
      )}
    </div>
  );
}
