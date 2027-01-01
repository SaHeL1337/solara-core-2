import { ModelImage } from "@/components/game/ModelImage";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, Copy, Check, Link2, Search, X } from "lucide-react";
import { buildingArt } from "@/lib/buildingArt";
import { articles, search, type Article } from "./library";
import { LevelTable, Stages, useReference } from "./BuildingReference";
import "./wiki.css";

function CopyLink({
  to,
  label,
  compact = false,
}: {
  to: string;
  label: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(() => setCopied(false), 2000);
      return () => clearTimeout(timer);
    }
  }, [copied]);
  const title = copied ? "Link copied" : "Copy link to " + label;
  const Icon = copied ? Check : compact ? Link2 : Copy;
  return (
    <button
      className={compact ? "wiki-anchor" : "control"}
      title={title}
      aria-label={title}
      onClick={async () => {
        const url = new URL(to, location.origin).href;
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
        } catch {
          window.prompt("Copy this wiki link", url);
        }
      }}
    >
      <Icon />
      {!compact && (copied ? "Copied" : "Copy link")}
    </button>
  );
}

function Text({ value }: { value: string }) {
  return (
    <p>
      {value.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([a-z-]+\.md(?:#[a-z0-9-]+)?\))/g).map((part, i) => {
        if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
        const link = part.match(/^\[([^\]]+)\]\((.+)\)$/);
        return link ? (
          <Link key={i} to={"/wiki/" + link[2].replace(".md", "")}>
            {link[1]}
          </Link>
        ) : (
          part
        );
      })}
    </p>
  );
}
function Reader({ article: a }: { article: Article }) {
  const url = "/wiki/" + a.slug;
  const { hash } = useLocation();
  const { data, level, planet, status } = useReference(a.buildingType);
  const top = useRef<HTMLDivElement>(null);
  const loaded = hash && !!data;
  useEffect(() => {
    if (!hash) {
      top.current?.closest(".game-space")?.scrollTo(0, 0);
      return;
    }
    const target = document.getElementById(hash.slice(1));
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  }, [hash, a.slug, loaded]);
  return (
    <div ref={top} className="wiki-read">
      <aside>
        <nav aria-label="On this page">
          <h3>On this page</h3>
          {a.sections.map((s) => (
            <Link
              aria-current={hash === "#" + s.id ? "location" : undefined}
              key={s.id}
              to={url + "#" + s.id}
            >
              {s.heading}
            </Link>
          ))}
        </nav>
        <Link className="wiki-play" to={a.path}>
          Open{" "}
          {a.buildingType ? "buildings" : a.path === "/techtree" ? "research" : a.path.slice(1)}{" "}
          <ChevronRight />
        </Link>
      </aside>
      <article>
        <header>
          <ModelImage src={a.buildingType ? buildingArt(a.buildingType, level) : a.image} alt="" />
          <div>
            <small>
              {a.group}
              {a.buildingType && planet && (
                <>
                  {" "}
                  · {planet.name} · {level ? "Level " + level : "Unbuilt"}
                </>
              )}
            </small>
            <h1>{a.title}</h1>
          </div>
        </header>
        <details className="wiki-jump">
          <summary>On this page</summary>
          {a.sections.map((s) => (
            <Link key={s.id} to={url + "#" + s.id}>
              {s.heading}
            </Link>
          ))}
        </details>
        <p className="wiki-lead">{a.summary}</p>
        {a.sections.map((s) => (
          <section tabIndex={-1} key={s.id} id={s.id}>
            <h2>
              {s.heading}
              <CopyLink compact label={s.heading} to={url + "#" + s.id} />
            </h2>
            {s.paragraphs.map((line, i) => (
              <Text key={i} value={line} />
            ))}
            {a.buildingType &&
              s.id === "building-stages" &&
              (data ? <Stages data={data} level={level} /> : status)}
            {data && s.id === "levels-and-costs" && <LevelTable data={data} level={level} />}
          </section>
        ))}
        <Link className="wiki-back" to="/wiki">
          <ArrowLeft />
          All articles
        </Link>
      </article>
    </div>
  );
}
function Entry({
  article: a,
  section,
}: {
  article: Article;
  section?: { heading: string; id: string; line: string };
}) {
  return (
    <Link className="wiki-entry" to={"/wiki/" + a.slug + (section ? "#" + section.id : "")}>
      <ModelImage src={a.image} alt="" />
      <div>
        <strong>
          {a.title}
          {section && <span> / {section.heading}</span>}
        </strong>
        <small>{section?.line ?? a.preview}</small>
      </div>
      <ChevronRight />
    </Link>
  );
}
export default function Wiki() {
  const { slug } = useParams();
  const article = articles.find((a) => a.slug === slug);
  const [params, setParams] = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const query = params.get("q") ?? "";
  const searching = !!query.trim();
  const results = searching ? search(query) : [];
  const clear = () => {
    setParams({}, { replace: true });
    input.current?.focus();
  };
  useEffect(() => {
    const title = document.title;
    document.title = (article ? article.title + " · " : "") + "Wiki · Solara Core";
    return () => {
      document.title = title;
    };
  }, [article]);
  return (
    <div className={article?.buildingType ? "command wiki wiki-building" : "command wiki"}>
      <header className="wiki-top">
        {slug ? (
          <Link className="wiki-back" to="/wiki">
            <ArrowLeft />
            Wiki
          </Link>
        ) : (
          <h1>Wiki</h1>
        )}
        {article && <CopyLink label={article.title} to={"/wiki/" + article.slug} />}
      </header>
      <div className="wiki-search">
        <Search />
        <input
          ref={input}
          aria-label="Search wiki"
          placeholder="Search the wiki"
          type="text"
          autoComplete="off"
          maxLength={120}
          value={query}
          onChange={(e) =>
            setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })
          }
          onKeyDown={(e) => {
            if (e.key === "Escape") clear();
            if (e.key === "Enter" && searching)
              document.querySelector<HTMLAnchorElement>(".wiki-entry")?.click();
          }}
        />
        {query && (
          <button aria-label="Clear search" onClick={clear}>
            <X />
          </button>
        )}
      </div>
      {searching ? (
        <section className="wiki-group">
          <h2 role="status">
            {results.length} {results.length === 1 ? "result" : "results"}
          </h2>
          {results.map((r) => (
            <Entry key={r.article.slug} {...r} />
          ))}
          {!results.length && (
            <p>
              No articles match. Try a shorter term or{" "}
              <button onClick={clear}>clear the search</button>.
            </p>
          )}
        </section>
      ) : article ? (
        <Reader key={article.slug} article={article} />
      ) : (
        <>
          {slug && <p role="status">That article isn’t available. Browse the wiki below.</p>}
          <div className="wiki-index">
            {Array.from(new Set(articles.map((a) => a.group))).map((g) => (
              <section
                key={g}
                className={g === "Buildings" ? "wiki-group wiki-directory" : "wiki-group"}
              >
                <h2>{g}</h2>
                {articles
                  .filter((a) => a.group === g)
                  .map((a) => (
                    <Entry key={a.slug} article={a} />
                  ))}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
