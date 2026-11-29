import site from "@/content/site.json";
import { CopyButton } from "./CopyButton";

const external = { target: "_blank", rel: "noopener noreferrer" } as const;
const pad2 = (n: number) => String(n).padStart(2, "0");

function RunningHead({ left, right }: { left: string; right: string }) {
  return (
    <header className="runhead">
      <span>{left}</span>
      <span className="trail">{right}</span>
    </header>
  );
}

function Cover() {
  const { cover, meta } = site;
  return (
    <section className="face face--cover" data-face="cover" data-paper="oat" id="cover" aria-label="Front cover">
      <RunningHead left={meta.site} right={cover.label} />
      <div className="cover-field">
        <dl className="specimen">
          {cover.specimen.map((row) => (
            <div key={row.key}>
              <dt>{row.key}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
        <p className="cover-vertical" lang="ja">
          {cover.vertical}
        </p>
      </div>
      <div className="cover-title">
        <h1 className="cover-mark">{cover.title}</h1>
        <p className="cover-sub">{cover.subtitle}</p>
      </div>
      <footer className="cover-foot">
        <span>{cover.foot}</span>
        <a className="open trail" href="#p1" data-go="next">
          {cover.open}
        </a>
      </footer>
    </section>
  );
}

function Profile() {
  const { profile, identity } = site;
  return (
    <section className="face" data-face="p1" data-paper="oat" id="p1" aria-label="Page 01, profile and contact">
      <RunningHead left={profile.folio} right={profile.mark} />
      <div className="profile">
        <p className="name">
          <span className="name-en">{identity.name}</span>
          <span className="name-ja" lang="ja">
            {identity.nameJa}
          </span>
        </p>
        <p className="role">{identity.role}</p>
        <p className="bio">{profile.bio}</p>
        <p className="place">{profile.location}</p>
      </div>
      <div className="contact">
        <p className="label">{profile.contactLabel}</p>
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
      <footer className="folio-foot">
        <a className="nav" href="#cover" data-go="prev">
          {profile.back}
        </a>
        <span className="pg trail">{profile.page}</span>
      </footer>
    </section>
  );
}

function Works() {
  const { works } = site;
  return (
    <section className="face" data-face="p2" data-paper="snow" id="p2" aria-label="Page 02, selected works and friends">
      <RunningHead left={works.folio} right={works.mark} />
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
        <p className="label">{works.moreLabel}</p>
        <ul className="rows rows--soft">
          {works.more.map((m) => (
            <li key={m.href}>
              <a className="mrow" href={m.href} {...external}>
                <span className={"strong" in m && m.strong ? "t t--strong" : "t"}>{m.title}</span>
                <span className="sep" aria-hidden="true">
                  ·
                </span>
                <span className={"byIsHandle" in m && m.byIsHandle ? "by by--mono" : "by"}>{m.by}</span>
                <span className="act">{m.action} ↗</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      <footer className="folio-foot">
        <span className="pg">{works.page}</span>
        <a className="nav trail" href="#p3" data-go="next">
          {works.next}
        </a>
      </footer>
    </section>
  );
}

function Machinery() {
  const { machinery } = site;
  return (
    <section className="face" data-face="p3" data-paper="snow" id="p3" aria-label="Page 03, machinery">
      <RunningHead left={machinery.folio} right={machinery.mark} />
      <p className="intro intro--spec">{machinery.intro}</p>
      {machinery.groups.map((g) => (
        <div className="spec" key={g.label}>
          <p className="label">{g.label}</p>
          <dl className="spec-rows">
            {g.rows.map((r) => (
              <div className="spec-row" key={r.key}>
                <dt>{r.key}</dt>
                <dd>{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <footer className="folio-foot">
        <a className="nav" href="#p2" data-go="prev">
          {machinery.prev}
        </a>
        <span className="pg trail">{machinery.page}</span>
      </footer>
    </section>
  );
}

function Elsewhere() {
  const { elsewhere } = site;
  return (
    <section className="face" data-face="p4" data-paper="oat" id="p4" aria-label="Page 04, elsewhere">
      <RunningHead left={elsewhere.folio} right={elsewhere.mark} />
      <p className="intro">{elsewhere.intro}</p>
      <ul className="rows">
        {elsewhere.links.map((l) => (
          <li key={l.href}>
            <a className="erow" href={l.href} {...external}>
              <span className="t">{l.platform}</span>
              <span className="note">{l.note}</span>
              <span className="h">
                {l.handle}{" "}
                <span className="arrow" aria-hidden="true">
                  ↗
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      <div className="signoff">
        {elsewhere.signoff.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <footer className="folio-foot">
        <span className="pg">{elsewhere.page}</span>
        <a className="nav trail" href="#back" data-go="next">
          {elsewhere.close}
        </a>
      </footer>
    </section>
  );
}

function BackCover() {
  const { back } = site;
  return (
    <section className="face face--back" data-face="back" data-paper="oat" id="back" aria-label="Back cover">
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
