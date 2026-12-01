import type { ReactNode } from "react";
import site from "@/content/site.json";
import { CopyButton } from "./CopyButton";
import { SoundToggle } from "./SoundToggle";
import { Widget } from "./Widget";

const external = { target: "_blank", rel: "noopener noreferrer" } as const;
const pad2 = (n: number) => String(n).padStart(2, "0");

type Nav = { prev: string; page: string; next: string };

/**
 * Foot of an inner page. Both links are always in the document; the spread
 * layout shows only the one on the outer edge (see globals.css), the
 * single-leaf layout shows both. Page n lies between faces n − 1 and n + 1.
 */
function PageFoot({ n, nav, children }: { n: number; nav: Nav; children?: ReactNode }) {
  const prev = n === 1 ? "#cover" : `#p${n - 1}`;
  const next = n === 10 ? "#back" : `#p${n + 1}`;
  return (
    <footer className="folio-foot">
      <a className="nav nav--prev" href={prev} data-go="prev">
        {nav.prev}
      </a>
      {children}
      <span className="pg">{nav.page}</span>
      <a className="nav nav--next" href={next} data-go="next">
        {nav.next}
      </a>
    </footer>
  );
}

function Cover() {
  const { label, open } = site.cover;
  return (
    <section className="face face--cover" data-face="cover" data-paper="latte" id="cover" aria-label="Front cover">
      <div className="tag">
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
        <div className="tag-line">
          <span>{label.site}</span>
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
    <section className="face face--profile" data-face="p1" data-paper="oat" data-side="left" id="p1" aria-label="Page 01, profile and index">
      <p className="pagehead">{profile.folio}</p>
      <Widget kind="petal" face="p1" label={profile.petalLabel} />
      <div className="profile">
        <h2 className="name">
          <span className="name-en">{identity.name}</span>
          <span className="name-ja" lang="ja">
            {identity.nameJa}
          </span>
        </h2>
        <p className="role" lang="ja">
          {identity.role}
        </p>
        <p className="bio">{profile.bio}</p>
        <p className="place">
          <span>{profile.location}</span>
          <span className="place-sep" aria-hidden="true">
            ·
          </span>
          <a className="place-mail" href={profile.email.href}>
            {profile.email.value}{" "}
            <span className="arrow" aria-hidden="true">
              ↗
            </span>
          </a>
        </p>
      </div>
      <nav className="index" aria-label="Index">
        <p className="section">
          <span className="section-rule" aria-hidden="true" />
          <span>{profile.indexLabel}</span>
        </p>
        <ol className="index-list">
          {profile.index.map((item) => (
            <li key={item.face}>
              <a className="idx" href={`#${item.face}`} data-goto={item.face}>
                <span className="n">{item.page}</span>
                <span className="t">{item.title}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <PageFoot n={1} nav={profile}>
        <SoundToggle off={profile.sound.off} on={profile.sound.on} face="p1" />
      </PageFoot>
    </section>
  );
}

type PlatformData = Nav & {
  folio: string;
  title: string;
  handle: string;
  note: string;
  noteTouch?: string;
  label: string;
  link: { label: string; href: string };
};

/** Pages 02 to 06: a drawing that answers the reader, then where to find the real thing. */
function Platform({
  n,
  data,
  kind,
  hold,
  action,
}: {
  n: number;
  data: PlatformData;
  kind: "telegraph" | "contactSheet" | "commitGrid" | "forwardPass" | "invaders";
  hold?: boolean;
  action?: { name: string; label: string };
}) {
  const id = `p${n}`;
  return (
    <section
      className="face face--plat"
      data-face={id}
      data-paper="ivory"
      data-side={n % 2 ? "left" : "right"}
      id={id}
      aria-label={`Page ${pad2(n)}, ${data.title}`}
    >
      <p className="pagehead">{data.folio}</p>
      <Widget kind={kind} face={id} label={data.label} hold={hold} />
      <div className="plat">
        <div className="plat-head">
          <h2 className="plat-title">{data.title}</h2>
          <span className="plat-handle">{data.handle}</span>
        </div>
        <p className="plat-note">
          {data.noteTouch ? (
            <>
              <span className="copy-pointer">{data.note}</span>
              <span className="copy-touch">{data.noteTouch}</span>
            </>
          ) : (
            data.note
          )}
        </p>
        <div className="plat-row">
          <a className="plat-link" href={data.link.href} {...external}>
            {data.link.label}{" "}
            <span className="arrow" aria-hidden="true">
              ↗
            </span>
          </a>
          {action ? (
            <button type="button" className="act" data-act={action.name}>
              {action.label}
            </button>
          ) : null}
        </div>
      </div>
      <PageFoot n={n} nav={data} />
    </section>
  );
}

function Works() {
  const { works } = site;
  return (
    <section className="face" data-face="p7" data-paper="ivory" data-side="left" id="p7" aria-label="Page 07, projects and friends">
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
      <Widget kind="vellum" face="p7" label={works.vellumLabel} />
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
                <span className={m.byIsHandle ? "by by--handle" : "by"}>{m.by}</span>
                <span className="arrow" aria-hidden="true">
                  ↗
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
      <PageFoot n={7} nav={works} />
    </section>
  );
}

function Gear() {
  const { gear } = site;
  return (
    <section className="face face--gear" data-face="p8" data-paper="ivory" data-side="right" id="p8" aria-label="Page 08, gear">
      <p className="pagehead">{gear.folio}</p>
      <Widget kind="tag" face="p8" label={gear.tagLabel} />
      <p className="intro">{gear.intro}</p>
      {gear.groups.map((g) => (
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
      <PageFoot n={8} nav={gear} />
    </section>
  );
}

function Notes() {
  const { notes } = site;
  return (
    <section className="face face--notes" data-face="p9" data-paper="ivory" data-side="left" id="p9" aria-label="Page 09, notes">
      <p className="pagehead">{notes.folio}</p>
      <p className="intro">
        <span className="copy-desk">{notes.intro}</span>
        <span className="copy-plain">{notes.introPlain}</span>
      </p>
      <Widget kind="sketchpad" face="p9" label={notes.label} hold />
      <div className="pad-tools">
        <button type="button" className="act" data-act="undo">
          {notes.undo}
        </button>
        <button type="button" className="act act--save" data-act="save">
          {notes.save}
        </button>
        <button type="button" className="act" data-act="clear">
          {notes.clear}
        </button>
      </div>
      <PageFoot n={9} nav={notes} />
    </section>
  );
}

function Contact() {
  const { contact } = site;
  return (
    <section className="face" data-face="p10" data-paper="oat" data-side="right" id="p10" aria-label="Page 10, contact">
      <p className="pagehead">{contact.folio}</p>
      <p className="intro intro--lead">{contact.intro}</p>
      <Widget kind="postmark" face="p10" label={contact.postmarkLabel} />
      <div className="contact">
        <p className="section">
          <span className="section-rule" aria-hidden="true" />
          <span>{contact.contactLabel}</span>
        </p>
        <ul className="rows">
          {contact.contacts.map((c) => (
            <li key={c.key}>
              {c.href ? (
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
                  <CopyButton text={c.copy || c.value} label={contact.copyLabel} done={contact.copiedLabel} face="p10" />
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      <p className="closing">{contact.closing}</p>
      <PageFoot n={10} nav={contact} />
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
  const { x, instagram, github, huggingface, steam } = site;
  return (
    <>
      <Cover />
      <Profile />
      <Platform n={2} data={x} kind="telegraph" />
      <Platform n={3} data={instagram} kind="contactSheet" action={{ name: "shutter", label: instagram.action }} />
      <Platform n={4} data={github} kind="commitGrid" />
      <Platform n={5} data={huggingface} kind="forwardPass" action={{ name: "pass", label: huggingface.action }} />
      <Platform n={6} data={steam} kind="invaders" hold />
      <Works />
      <Gear />
      <Notes />
      <Contact />
      <BackCover />
    </>
  );
}
