import {ScanMessage} from "./Scanning";
import WikiLink from "@/wiki/WikiLink";
import { useState, useEffect, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api from "@/lib/api";
import { formatNumber } from "@/lib/utils";
import {
  Bell,
  Mail,
  MailOpen,
  Trash2,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  Pickaxe,
  Target,
  Map as MapIcon,
  Info,
  AlertTriangle,
  WifiHigh,
  Factory,
  ShieldAlert,
  Crown,
  Shield,
} from "lucide-react";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";

type MessageCategory = "REPORT" | "SYSTEM" | "PLAYER" | "MINING" | "ATTACK" | "EXPLORE" | "CONQUEST";

type Message = {
  id: string;
  senderId: string;
  recipientId: string;
  title: string;
  body: string;
  isRead: boolean;
  category: MessageCategory;
  tags: string[];
  createdAt: string;
};

export default function Messages() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [params]=useSearchParams();
  const [filter, setFilter] = useState<string>(params.get("filter")==="defense"?"defense":"all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const defenseOnly=filter==="defense";
  const fetchMessages = useCallback(async () => {
    try {
      const { data } = await api.get(defenseOnly?"/messages?tag=defense":"/messages");
      setMessages(data);
    } catch (err) {
      console.error("Failed to fetch messages", err);
    } finally {
      setIsLoading(false);
    }
  }, [defenseOnly]);

  useEffect(() => {
    fetchMessages();
  }, [fetchMessages]);

  const markAsRead = async (id: string) => {
    try {
      await api.put(`/messages/${id}/read`);
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, isRead: true } : m)),
      );
    } catch (err) {
      console.error("Failed to mark as read", err);
    }
  };

  const deleteMessage = async (id: string) => {
    try {
      await api.delete(`/messages/${id}`);
      setMessages((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      console.error("Failed to delete message", err);
    }
  };

  const filteredMessages = messages.filter((m) => {
    if (filter === "all") return true;
    if (filter === "unread") return !m.isRead;
    return m.category === filter || m.tags.includes(filter);
  });

  const categories = [
    {
      id: "all",
      label: "All Messages",
      icon: <Mail className="w-3.5 h-3.5" />,
    },
    {
      id: "unread",
      label: "Unread",
      icon: <Bell className="w-3.5 h-3.5 text-primary" />,
    },
    {
      id:"defense",label:"Empire defense",icon:<ShieldAlert size={14}/>
    },
    {
      id: "scan",
      label: "Espionage",
      icon: <WifiHigh className="w-3.5 h-3.5 text-emerald-400" />,
    },
    {
      id: "MINING",
      label: "Mining",
      icon: <Pickaxe className="w-3.5 h-3.5 text-primary" />,
    },
    {
      id: "ATTACK",
      label: "Combat",
      icon: <Target className="w-3.5 h-3.5 text-red-400" />,
    },
    {
      id: "EXPLORE",
      label: "Discovery",
      icon: <MapIcon className="w-3.5 h-3.5 text-indigo-400" />,
    },
    {
      id: "SYSTEM",
      label: "System",
      icon: <Info className="w-3.5 h-3.5 text-amber-400" />,
    },
    {
      id: "CONQUEST",
      label: "Conquest",
      icon: <Crown className="w-3.5 h-3.5 text-amber-400" />,
    },
  ];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-12">
        <div className="text-primary animate-pulse font-bold tracking-normal">
          Loading messages…
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
        <h1>Messages<WikiLink topic="management" section="messages"/></h1>
        <select aria-label="Filter messages" className="w-full sm:w-auto p-2.5 bg-card border border-border" value={filter} onChange={event => setFilter(event.target.value)}>
          {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.label}</option>)}
        </select>
      </div>

      <div className="space-y-3">
        {filteredMessages.length === 0 ? (
          <div className="bg-card border border-dashed border-border p-16 flex flex-col items-center justify-center opacity-50 text-center">
            <MailOpen className="w-10 h-10 text-subtle mb-4" />
            <div className="text-muted-foreground text-sm font-bold tracking-normal">
              No messages in this category
            </div>
          </div>
        ) : (
          filteredMessages.map((msg) => (
            <MessageItem
              key={msg.id}
              message={msg}
              isExpanded={expandedId === msg.id}
              toggleExpand={() => {
                const newId = expandedId === msg.id ? null : msg.id;
                setExpandedId(newId);
                if (newId && !msg.isRead) {
                  markAsRead(msg.id);
                }
              }}
              onDelete={() => deleteMessage(msg.id)}
            />
          ))
        )}
      </div>
    </div>
  );
}

function MessageItem({
  message,
  isExpanded,
  toggleExpand,
  onDelete,
}: {
  message: Message;
  isExpanded: boolean;
  toggleExpand: () => void;
  onDelete: () => void;
}) {
  const categoryIcons: Record<string, JSX.Element> = {
    SYSTEM: <Info className="w-4 h-4 text-amber-400" />,
    PLAYER: <UserIcon className="w-4 h-4 text-purple-400" />,
    REPORT: <WifiHigh className="w-4 h-4 text-emerald-400" />,
    MINING: <Pickaxe className="w-4 h-4 text-primary" />,
    ATTACK: <Target className="w-4 h-4 text-red-500" />,
    EXPLORE: <MapIcon className="w-4 h-4 text-indigo-400" />,
    CONQUEST: <Crown className="w-4 h-4 text-amber-400" />,
  };

  return (
    <div
      className={`bg-card border transition-all ${
        isExpanded
          ? "border-primary"
          : !message.isRead
            ? "border-primary/30 bg-primary/5"
            : "border-border hover:border-input"
      }`}
    >
      <div
        className="p-3 sm:p-4 cursor-pointer flex items-center gap-2 sm:gap-4"
        role="button" tabIndex={0} aria-expanded={isExpanded}
        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggleExpand(); } }}
        onClick={toggleExpand}
      >
        <div
          className={`shrink-0 w-8 h-8 flex items-center justify-center border ${
            !message.isRead
              ? "bg-primary/20 border-primary text-primary"
              : "bg-panel border-border text-subtle"
          }`}
        >
          {categoryIcons[message.category] || <Mail className="w-4 h-4" />}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            {!message.isRead && (
              <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse shrink-0" />
            )}
            <h3
              className={`text-sm font-bold break-words ${
                !message.isRead ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              {message.title}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-3">
            <span className="text-[13px] text-subtle font-bold tracking-normal">
              From:{" "}
              {message.senderId === "0"
                ? "SYSTEM"
                : `PLAYER_${message.senderId.slice(0, 4)}`}
            </span>
            <span className="text-[13px] text-subtle font-mono whitespace-nowrap">
              {new Date(message.createdAt).toLocaleString()}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            aria-label="Delete message"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="p-2 text-subtle hover:text-red-400 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <div className="shrink-0 text-subtle">
            {isExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </div>
        </div>
      </div>

      {isExpanded && (
        <div className="px-4 pb-5 border-t border-border bg-panel/30 animate-in slide-in-from-top-1 duration-200">
          <div className="mt-4 text-foreground text-sm leading-relaxed font-medium">
            <MessageBody body={message.body} />
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            {message.tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 border border-border bg-card text-subtle text-[13px] font-bold tracking-normal"
              >
                #{tag}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MessageBody({ body }: { body: string }) {
  try {
    const data = JSON.parse(body);

    if(data.type==="SCAN_RESULT"||data.type==="SCAN_DETECTED")return <ScanMessage data={data}/>;
    if(data.type==="SCAN_CANCELLED")return <p>{data.reason}</p>;
    if(data.type==="BELT")return <div className="space-y-3"><p>Peaceful mining at [{data.x}, {data.y}] with double discovery progress. Disperses {new Date(data.expiresAt).toLocaleString()} or when depleted.</p>{Date.parse(data.expiresAt)>Date.now()&&<Link className="text-primary" to={"/map?x="+data.x+"&y="+data.y+"&field="+data.id}>Locate belt →</Link>}</div>;
    if(data.type==="MINING_DELIVERY")return <div className="space-y-3">
      <strong>{data.recovery?"Debris recovered":"Mining delivery"} · [{data.x}, {data.y}]</strong>
      {["titanium","silicate","isotope"].map(k=><div key={k} className="flex justify-between"><span className="capitalize">{k}</span><span>+{formatNumber(data.addition[k])}{data.collected[k]>data.addition[k]&&<span className="text-amber-300"> · {formatNumber(data.collected[k]-data.addition[k])} overflow</span>}</span></div>)}
      {!!data.flux&&<strong className="text-primary">Discovery · +{data.flux} Flux</strong>}
    </div>;
    if (data.type === "MINE_REPORT") {
      return (
        <div className="space-y-4">
          <div className="flex justify-between items-start gap-4">
            <p className="border-l-2 border-primary pl-3 py-1 bg-primary/5 flex-1">
              Fleet arrival at asteroid{" "}
              <span className="text-primary font-bold">{data.targetName}</span>{" "}
              confirmed. Mining operation completed successfully.
            </p>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20 hover:border-primary transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-card border border-border p-4">
              <div className="text-[13px] font-bold text-subtle tracking-normal mb-3 flex items-center gap-1.5">
                <Pickaxe className="w-3 h-3" /> Extracted Resources
              </div>
              <div className="space-y-2">
                {Object.entries(data.collected).map(([res, amount]) => (
                  <div
                    key={res}
                    className="flex justify-between items-center text-sm"
                  >
                    <div className="flex items-center gap-2 tracking-normal font-bold text-foreground">
                      <ResourceIcon type={res} />
                      {res}
                    </div>
                    <span className="font-mono text-primary font-bold">
                      +{formatNumber(amount as number)}
                    </span>
                  </div>
                ))}
                {Object.values(data.collected).every((v) => v === 0) && (
                  <div className="text-[13px] text-red-400 font-bold uppercase italic py-1">
                    No resources available for extraction
                  </div>
                )}
              </div>
            </div>

            <div className="bg-card border border-border p-4">
              <div className="text-[13px] font-bold text-subtle tracking-normal mb-3 flex items-center gap-1.5">
                <Info className="w-3 h-3" /> Status
              </div>
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-[13px] font-bold text-subtle uppercase">
                    Remaining Resources
                  </span>
                  <span className="text-sm font-mono text-foreground">
                    {formatNumber(data.remainingResources || 0)}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[13px] font-bold text-subtle uppercase">
                    Asteroid Status
                  </span>
                  {data.isDepleted ? (
                    <span className="text-[13px] font-bold text-red-500 uppercase flex items-center gap-1 tracking-wider">
                      <AlertTriangle className="w-3 h-3" /> DEPLETED / DESTROYED
                    </span>
                  ) : (
                    <span className="text-[13px] font-bold text-green-500 uppercase flex items-center gap-1 tracking-wider">
                      <CheckCircle2 className="w-3 h-3" /> DEPOSITS REMAIN
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (data.type === "MINE_FAIL") {
      return (
        <div className="space-y-4">
          <div className="flex gap-3 bg-red-900/10 border border-red-500/20 p-4 relative">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
            <p className="text-red-200 text-sm leading-relaxed pr-24">{data.message}</p>
            
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="absolute right-4 top-4 shrink-0 flex items-center gap-1.5 px-3 py-1 bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 hover:border-red-500 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>
        </div>
      );
    }

    if (data.type === "SCAN_SUCCESS") {
      const report = data.reportData;
      return (
        <div className="space-y-4">
          <div className="flex justify-between items-start gap-4">
            <p className="border-l-2 border-emerald-500 pl-3 py-1 bg-emerald-500/5 flex-1">
              Sensor data from <span className="text-emerald-400 font-bold">{data.targetName}</span> successfully decrypted. Detailed planetary intelligence follows.
            </p>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20 hover:border-emerald-500 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="bg-card border border-border p-4">
              <div className="text-[13px] font-bold text-subtle tracking-normal mb-3 flex items-center gap-1.5">
                <WifiHigh className="w-3 h-3" /> Surface Resources
              </div>
              <div className="space-y-2">
                {Object.entries(report.resources || {}).map(([res, amount]) => (
                  <div key={res} className="flex justify-between items-center text-sm">
                    <div className="flex items-center gap-2 tracking-normal font-bold text-foreground">
                      <ResourceIcon type={res} />
                      {res}
                    </div>
                    <span className="font-mono text-emerald-400 font-bold">
                      {formatNumber(amount as number)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {report.buildings && report.buildings.length > 0 && (
              <div className="bg-card border border-border p-4 text-foreground">
                <div className="text-[13px] font-bold text-subtle tracking-normal mb-3 flex items-center gap-1.5">
                  <Factory className="w-3 h-3" /> Structures
                </div>
                <div className="space-y-1.5">
                  {report.buildings.map((b: any) => (
                    <div key={b.type} className="flex justify-between items-center text-[13px]">
                      <span className="text-muted-foreground uppercase font-bold">{b.type.replace(/_/g, " ")}</span>
                      <span className="text-primary font-mono font-bold">LV {b.level}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report.shipsOnPlanet && report.shipsOnPlanet.length > 0 && (
              <div className="bg-card border border-border p-4 lg:col-span-1 md:col-span-2">
                <div className="text-[13px] font-bold text-subtle tracking-normal mb-3 flex items-center gap-1.5">
                  <ShieldAlert className="w-3 h-3" /> Garrisoned Fleet
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                  {report.shipsOnPlanet.map((s: any) => (
                    <div key={s.type} className="flex justify-between items-center text-[13px]">
                      <span className="text-red-400 uppercase font-bold">{s.type}</span>
                      <span className="text-foreground font-mono font-bold">x{s.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    if (data.type === "COMBAT_REPORT") {
      const isVictorious = (data.isAttacker && data.attackerWon) || (!data.isAttacker && !data.attackerWon);

      return (
        <div className="space-y-4">
          <div className="flex justify-between items-start gap-4">
            <p className={`border-l-2 pl-3 py-1 flex-1 font-bold ${
              isVictorious ? "border-emerald-500 bg-emerald-500/5 text-emerald-300" : "border-red-500 bg-red-500/5 text-red-300"
            }`}>
              {isVictorious ? "VICTORY" : "DEFEAT"} — Battle at <span className="underline">{data.targetName}</span>
            </p>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {/* Attacker Stats */}
            <div className="bg-card border border-border p-4">
              <div className="text-sm font-bold text-red-400 tracking-normal mb-3 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5" /> Attacker Fleet (Offense: {formatNumber(data.totalAttackerOffense || 0)})
              </div>
              <div className="space-y-1.5 font-mono text-sm">
                {(data.attackerShipsBefore || []).map((s: any) => {
                  const after = (data.attackerShipsAfter || {})[s.type] ?? s.count;
                  return (
                    <div key={s.type} className="flex justify-between items-center bg-panel p-2 border border-secondary">
                      <span className="text-muted-foreground uppercase font-bold">{s.type}</span>
                      <span>
                        <span className="text-foreground font-bold">{after}</span>
                        <span className="text-subtle ml-1">/ {s.count}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Defender Stats */}
            <div className="bg-card border border-border p-4">
              <div className="text-sm font-bold text-emerald-400 tracking-normal mb-3 flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5" /> Defender Fleet (Defense: {formatNumber(data.totalDefenderDefense || 0)})
              </div>
              <div className="space-y-1.5 font-mono text-sm">
                {data.defenderShipsBefore?.length === 0 ? (
                  <div className="text-subtle italic py-2">No defending garrison or holding fleets</div>
                ) : (
                  (data.defenderShipsBefore || []).map((s: any, idx: number) => {
                    const after = (data.defenderShipsAfter || {})[s.type] ?? 0;
                    return (
                      <div key={`${s.type}-${idx}`} className="flex justify-between items-center bg-panel p-2 border border-secondary">
                        <span className="text-muted-foreground uppercase font-bold">{s.type}</span>
                        <span>
                          <span className="text-foreground font-bold">{after}</span>
                          <span className="text-subtle ml-1">/ {s.count}</span>
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Looted Resources (if any) */}
          {data.lootedResources && Object.values(data.lootedResources).some((v: any) => v > 0) && (
            <div className="bg-panel border border-primary/20 p-4">
              <div className="text-sm font-bold text-primary tracking-normal mb-2 flex items-center gap-1.5">
                <Pickaxe className="w-3.5 h-3.5" /> Looted Resources (Carried by Attacker)
              </div>
              <div className="grid grid-cols-3 gap-3 font-mono text-sm">
                {Object.entries(data.lootedResources).map(([res, amount]) => (
                  <div key={res} className="bg-card border border-border p-2 flex items-center justify-between">
                    <span className="text-subtle uppercase font-bold">{res}</span>
                    <span className="text-primary font-bold">+{formatNumber(amount as number)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    if(data.type==="SIEGE_REPORT")return <div className="space-y-3">
    <strong>{data.targetName} · [{data.targetX}, {data.targetY}]</strong>
    <p>{data.message}</p>
    {data.minutes!=null&&<p>{data.minutes} min · {data.losses} occupying warships lost</p>}
    {!!data.helpers?.length&&<p>Supported by {data.helpers.join(", ")}</p>}
    {data.stock&&<p>{data.buildings} buildings · {formatNumber(data.stock[0])} titanium · {formatNumber(data.stock[1])} silicate · {formatNumber(data.stock[2])} isotope</p>}
    <Link className="text-primary" to={data.ended?"/map?x="+data.targetX+"&y="+data.targetY:"/conquest/"+data.spaceObjectId}>{data.ended?"View map":"View siege"} →</Link></div>;
    if ([
      "CONQUER_FAIL", "CONQUEST_STARTED", "PLANET_UNDER_SIEGE", "FLEET_HOLDING",
      "ATTACK_NO_TARGET", "COUNTER_ATTACK_FAILED", "COUNTER_ATTACK_SUCCESS",
      "SIEGE_BROKEN", "CONQUEST_BROKEN", "CONQUEST_COMPLETE", "WORMHOLE_CLOSED",
      "CONQUEST_COMPLETE_PARTICIPANT", "DEFEATED"
    ].includes(data.type)) {
      const isRed = ["CONQUER_FAIL", "PLANET_UNDER_SIEGE", "COUNTER_ATTACK_FAILED", "CONQUEST_BROKEN", "PLANET_LOST", "DEFEATED"].includes(data.type);
      const isGreen = ["COUNTER_ATTACK_SUCCESS", "SIEGE_BROKEN", "CONQUEST_COMPLETE", "WORMHOLE_CLOSED", "CONQUEST_COMPLETE_PARTICIPANT"].includes(data.type);
      
      const borderColor = isRed ? "border-red-500/20" : isGreen ? "border-emerald-500/20" : "border-amber-500/20";
      const bgColor = isRed ? "bg-red-500/5" : isGreen ? "bg-emerald-500/5" : "bg-amber-500/5";
      const textColor = isRed ? "text-red-400" : isGreen ? "text-emerald-400" : "text-amber-400";
      const labelColor = isRed ? "text-red-200" : isGreen ? "text-emerald-200" : "text-amber-200";
      const icon = isRed ? <ShieldAlert className="w-5 h-5" /> : isGreen ? <CheckCircle2 className="w-5 h-5" /> : <Crown className="w-5 h-5" />;

      let msgBody = data.message || "";
      if (!msgBody) {
        if (data.type === "CONQUEST_STARTED") {
          msgBody = `Attack successful, conquest has been started! Required conquest points: ${data.pointsRequired}. Send holding fleets to secure orbital position.`;
        } else if (data.type === "PLANET_UNDER_SIEGE") {
          msgBody = `WARNING: Your planet ${data.targetName} is under siege by player ${data.attackerId || 'unknown'}. Prepare orbital defenses immediately.`;
        } else if (data.type === "FLEET_HOLDING") {
          msgBody = `Your fleet has arrived and is now holding orbit at ${data.targetName}. Ready to assist in defensive or siege operations.`;
        } else if (data.type === "CONQUEST_COMPLETE") {
          msgBody = `VICTORY! Conquest of planet ${data.targetName} is complete. Control has been successfully transferred.`;
        } else if (data.type === "WORMHOLE_CLOSED") {
          msgBody = `SUCCESS! Wormhole ${data.targetName} has been successfully closed and deactivated. Threat eliminated.`;
        }
      }

      return (
        <div className="space-y-4">
          <div className={`flex gap-3 border ${borderColor} ${bgColor} p-4 relative`}>
            <div className={textColor}>{icon}</div>
            <div className="flex-1 pr-24 pb-8">
              <p className={`${labelColor} text-sm leading-relaxed`}>
                {msgBody}
              </p>
            </div>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className={`absolute right-4 top-4 shrink-0 flex items-center gap-1.5 px-3 py-1 border transition-all font-bold text-[13px] tracking-normal ${
                  isRed
                    ? "bg-red-500/10 text-red-400 border-red-500/30 hover:bg-red-500/20 hover:border-red-500"
                    : isGreen
                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20 hover:border-emerald-500"
                      : "bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500"
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
            {data.spaceObjectId && (
              <Link
                to={`/conquest/${data.spaceObjectId}`}
                className={`absolute right-4 bottom-4 shrink-0 flex items-center gap-1.5 px-3 py-1 border transition-all font-bold text-[13px] tracking-normal ${
                  isRed
                    ? "bg-red-500/10 text-red-400 border-red-500/30 hover:bg-red-500/20 hover:border-red-500"
                    : isGreen
                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20 hover:border-emerald-500"
                      : "bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500"
                }`}
              >
                <Crown className="w-3.5 h-3.5" /> Control Screen
              </Link>
            )}
          </div>
        </div>
      );
    }

    if (data.type === "CONQUEST_SUCCESS") {
      return (
        <div className="space-y-4">
          <div className="flex justify-between items-start gap-4">
            <p className="border-l-2 border-amber-500 pl-3 py-1 bg-amber-500/5 flex-1">
              <Crown className="w-4 h-4 inline text-amber-400 mr-1" />
              Planet <span className="text-amber-400 font-bold">{data.targetName}</span> has been conquered! 
              Sovereignty broken. All infrastructure and resources are now under your control.
            </p>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>
        </div>
      );
    }

    if (data.type === "CONQUEST_PROGRESS") {
      return (
        <div className="space-y-4">
          <div className="flex justify-between items-start gap-4">
            <p className="border-l-2 border-amber-500 pl-3 py-1 bg-amber-500/5 flex-1">
              Siege on <span className="text-amber-400 font-bold">{data.targetName}</span> continues. 
              Sovereignty reduced by <span className="text-amber-400 font-bold">{data.sovereigntyReduction}</span> points.
            </p>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>
          <div className="bg-card border border-border p-4">
            <div className="flex justify-between items-center mb-2">
              <span className="text-[13px] font-bold tracking-normal text-muted-foreground flex items-center gap-1">
                <Shield className="w-3 h-3 text-amber-400" /> Remaining Sovereignty
              </span>
              <span className={`text-sm font-mono font-bold ${
                data.remainingSovereignty > 40 ? 'text-amber-400' : 'text-red-400'
              }`}>
                {data.remainingSovereignty}/100
              </span>
            </div>
            <div className="w-full h-2 bg-inset border border-border overflow-hidden">
              <div
                className={`h-full transition-all ${
                  data.remainingSovereignty > 40 ? 'bg-amber-500' : 'bg-red-500'
                }`}
                style={{ width: `${data.remainingSovereignty}%` }}
              />
            </div>
          </div>
        </div>
      );
    }

    if (data.type === "PLANET_LOST") {
      return (
        <div className="space-y-4">
          <div className="flex gap-3 bg-red-900/10 border border-red-500/20 p-4 relative">
            <ShieldAlert className="w-5 h-5 text-red-500 shrink-0" />
            <p className="text-red-200 text-sm leading-relaxed pr-24">
              Your planet <span className="text-red-400 font-bold">{data.targetName}</span> has been 
              conquered by enemy forces. All assets on the planet have been seized.
            </p>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="absolute right-4 top-4 shrink-0 flex items-center gap-1.5 px-3 py-1 bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 hover:border-red-500 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>
        </div>
      );
    }

    if (data.type === "PLANET_UNDER_ATTACK") {
      return (
        <div className="space-y-4">
          <div className="flex gap-3 bg-amber-900/10 border border-amber-500/20 p-4 relative">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 animate-pulse" />
            <div className="flex-1 pr-24">
              <p className="text-amber-200 text-sm leading-relaxed">
                Your planet <span className="text-amber-400 font-bold">{data.targetName}</span> is under siege!
                Sovereignty reduced to <span className="text-amber-400 font-bold">{data.sovereigntyRemaining}/100</span>.
              </p>
            </div>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="absolute right-4 top-4 shrink-0 flex items-center gap-1.5 px-3 py-1 bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>
        </div>
      );
    }

    if (data.type === "DEFEATED") {
      return (
        <div className="space-y-4">
          <div className="flex gap-3 bg-red-900/20 border border-red-500/30 p-6">
            <ShieldAlert className="w-6 h-6 text-red-500 shrink-0" />
            <div>
              <p className="text-red-200 text-sm leading-relaxed mb-2 font-bold">
                Total Defeat
              </p>
              <p className="text-red-300/80 text-sm leading-relaxed">
                {data.message}
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (data.type === "CONQUER_FAIL") {
      return (
        <div className="space-y-4">
          <div className="flex gap-3 bg-red-900/10 border border-red-500/20 p-4 relative">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
            <p className="text-red-200 text-sm leading-relaxed pr-24">{data.message}</p>
            {data.targetX !== undefined && data.targetY !== undefined && (
              <Link
                to={`/map?x=${data.targetX}&y=${data.targetY}`}
                className="absolute right-4 top-4 shrink-0 flex items-center gap-1.5 px-3 py-1 bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 hover:border-red-500 transition-all font-bold text-[13px] tracking-normal"
              >
                <MapIcon className="w-3.5 h-3.5" /> Loc: [{data.targetX}, {data.targetY}]
              </Link>
            )}
          </div>
        </div>
      );
    }

    return <div className="whitespace-pre-wrap">{data.message || body}</div>;
  } catch (e) {
    return <div className="whitespace-pre-wrap">{body}</div>;
  }
}

function ResourceIcon({ type }: { type: string }) {
  if (type.toLowerCase() === "titanium")
    return <TitaniumIcon className="w-3 h-3" />;
  if (type.toLowerCase() === "silicate")
    return <SilicateIcon className="w-3 h-3" />;
  if (type.toLowerCase() === "isotope")
    return <IsotopeIcon className="w-3 h-3" />;
  return null;
}

function UserIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}
