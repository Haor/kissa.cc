import site from "@/content/site.json";
import { CopyButton } from "./CopyButton";

const external = { target: "_blank", rel: "noopener noreferrer" } as const;
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Foot of an inner page. Both links are always in the document; the spread
 * layout shows only the one on the outer edge (see globals.css), the
 * single-leaf layout shows both.
 */
function PageFoot({
  prev,
  page,
  next,
}: {
  prev: { label: string; href: string };
  page: string;
  next: { label: string; href: string };
}) {
  return (
    <footer className="folio-foot">
      <a className="nav nav--prev" href={prev.href} data-go="prev">
        {prev.label}
      </a>
      <span className="pg">{page}</span>
      <a className="nav nav--next" href={next.href} data-go="next">
        {next.label}
      </a>
    </footer>
  );
}

function Cover() {
  const { label, open } = site.cover;
  return (
    <section className="face face--cover" data-face="cover" data-paper="latte" id="cover" aria-label="Front cover">
      <div className="tag">
        <div className="tag-line tag-line--top">
          <span>{label.site}</span>
          <span className="trail">{label.number}</span>
        </div>
        <div className="tag-main">
          <div className="tag-mark">
            <h1 className="tag-title">{label.title}</h1>
            <p className="tag-sub">{label.subtitle}</p>
          </div>
          <p className="tag-vertical" lang="ja">
            {label.vertical}
          </p>
        </div>
        <dl className="tag-formula">
          {label.formula.map((row) => (
            <div key={row.key}>
              <dt>{row.key}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
        <div className="tag-line tag-line--foot">
          <span>{label.foot}</span>
          <span className="trail">{label.mark}</span>
        </div>
      </div>
      <a className="open" href="#p1" data-go="next">
        {open}
      </a>
    </section>
  );
}

function Profile() {
  const { profile, identity } = site;
  return (
    <section
      className="face"
      data-face="p1"
      data-paper="oat"
      data-side="left"
      id="p1"
      aria-label="Page 01, profile and contact"
    >
      <p className="pagehead">{profile.folio}</p>
      <div className="profile">
        <h2 className="name">
          <span className="name-en">{identity.name}</span>
          <span className="name-ja" lang="ja">
            {identity.nameJa}
          </span>
        </h2>
        <p className="role">{identity.role}</p>
        <p className="bio">{profile.bio}</p>
        <p className="place">{profile.location}</p>
      </div>
      <div className="contact">
        <p className="section">
          <span className="section-rule" aria-hidden="true" />
          <span>{profile.contactLabel}</span>
        </p>
        <ul className="rows">
          {profile.contacts.map((c) => (
            <li key={c.key}>
              {"href" in c && c.href ? (
                <a className="crow" href={c.href} {...(c.href.startsWith("http") ? external : {})}>
                  <span className="k">{c.key}</span>
                  <span className="v">{c.value}</span>
                  <span className="arrow" aria-hidden="true">
                    ↗
                  </span>
                </a>
              ) : (
                <div className="crow">
                  <span className="k">{c.key}</span>
                  <span className="v">{c.value}</span>
                  <CopyButton
                    text={"copy" in c && c.copy ? c.copy : c.value}
                    label={profile.copyLabel}
                    done={profile.copiedLabel}
                    face="p1"
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      <PageFoot
        prev={{ label: profile.prev, href: "#cover" }}
        page={profile.page}
        next={{ label: profile.next, href: "#p2" }}
      />
    </section>
  );
}

function Works() {
  const { works } = site;
  return (
    <section
      className="face"
      data-face="p2"
      data-paper="ivory"
      data-side="right"
      id="p2"
      aria-label="Page 02, selected works and friends"
    >
      <p className="pagehead">{works.folio}</p>
      <p className="intro">{works.intro}</p>
      <ol className="works">
        {works.projects.map((p, i) => (
          <li className="work" key={p.title}>
            <div className="work-head">
              <span className="num">{pad2(i + 1)}</span>
              <h2 className="work-title">{p.title}</h2>
              <span className="work-links">
                {p.links.map((l) => (
                  <a key={l.href} href={l.href} {...external} aria-label={`${p.title}: ${l.label}`}>
                    {l.label} ↗
                  </a>
                ))}
              </span>
            </div>
            <p className="work-note">{p.note}</p>
          </li>
        ))}
      </ol>
      <div className="more">
        <span className="short-rule" aria-hidden="true" />
        <h2 className="subhead">{works.moreLabel}</h2>
        <ul className="rows">
          {works.more.map((m) => (
            <li key={m.href}>
              <a className="mrow" href={m.href} {...external}>
                <span className="t">{m.title}</span>
                <span className="sep" aria-hidden="true">
                  ·
                </span>
                <span className={"byIsHandle" in m && m.byIsHandle ? "by by--handle" : "by"}>{m.by}</span>
                <span className="arrow" aria-hidden="true">
                  ↗
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      <PageFoot
        prev={{ label: works.prev, href: "#p1" }}
        page={works.page}
        next={{ label: works.next, href: "#p3" }}
      />
    </section>
  );
}

function Machinery() {
  const { machinery } = site;
  return (
    <section
      className="face"
      data-face="p3"
      data-paper="ivory"
      data-side="left"
      id="p3"
      aria-label="Page 03, machinery"
    >
      <p className="pagehead">{machinery.folio}</p>
      <p className="intro">{machinery.intro}</p>
      {machinery.groups.map((g) => (
        <div className="spec" key={g.label}>
          <h2 className="subhead">{g.label}</h2>
          <dl className="spec-rows">
            {g.rows.map((r) => (
              <div className="spec-row" key={r.key}>
                <dt>
                  <span className="k">{r.key}</span>
                  <span className="leader" aria-hidden="true" />
                </dt>
                <dd>{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <PageFoot
        prev={{ label: machinery.prev, href: "#p2" }}
        page={machinery.page}
        next={{ label: machinery.next, href: "#p4" }}
      />
    </section>
  );
}

function Elsewhere() {
  const { elsewhere } = site;
  return (
    <section
      className="face"
      data-face="p4"
      data-paper="oat"
      data-side="right"
      id="p4"
      aria-label="Page 04, elsewhere"
    >
      <p className="pagehead">{elsewhere.folio}</p>
      <p className="intro">{elsewhere.intro}</p>
      <ul className="rows rows--links">
        {elsewhere.links.map((l) => (
          <li key={l.href}>
            <a className="erow" href={l.href} {...external}>
              <span className="erow-head">
                <span className="t">{l.platform}</span>
                <span className="h">
                  {l.handle}{" "}
                  <span className="arrow" aria-hidden="true">
                    ↗
                  </span>
                </span>
              </span>
              <span className="note">{l.note}</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="closing">{elsewhere.closing}</p>
      <PageFoot
        prev={{ label: elsewhere.prev, href: "#p3" }}
        page={elsewhere.page}
        next={{ label: elsewhere.next, href: "#back" }}
      />
    </section>
  );
}

function BackCover() {
  const { back } = site;
  return (
    <section className="face face--back" data-face="back" data-paper="latte" id="back" aria-label="Back cover">
      <div className="back-space" />
      <div className="back-mark">
        <p className="back-kanji" lang="ja">
          {back.mark}
        </p>
        <p className="back-site">{back.site}</p>
        <a className="restart" href="#cover" data-go="start">
          {back.restart}
        </a>
      </div>
      <div className="back-space back-space--low" />
    </section>
  );
}

export function Faces() {
  return (
    <>
      <Cover />
      <Profile />
      <Works />
      <Machinery />
      <Elsewhere />
      <BackCover />
    </>
  );
}
