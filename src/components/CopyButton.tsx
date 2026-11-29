"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  text: string;
  label: string;
  done: string;
  /** Face that holds the button; its WebGL texture is repainted when the label changes. */
  face: string;
};

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Plex Mono draws ✓ like a radical sign; set the tick in Kissa Sans. */
function Label({ text }: { text: string }) {
  const i = text.indexOf("✓");
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <span className="tick">✓</span>
      {text.slice(i + 1)}
    </>
  );
}

export function CopyButton({ text, label, done, face }: Props) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    ref.current?.dispatchEvent(new CustomEvent("folio:ink", { bubbles: true, detail: { face } }));
  }, [copied, face]);

  return (
    <button
      ref={ref}
      type="button"
      className="copy"
      data-copied={copied ? "" : undefined}
      aria-label={copied ? `${done}` : `${label} ${text}`}
      onClick={async () => {
        if (await writeClipboard(text)) setCopied(true);
      }}
    >
      {copied ? <Label text={done} /> : label}
    </button>
  );
}
