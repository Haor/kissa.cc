"use client";

import { useEffect, useRef } from "react";
import { commitGrid } from "@/lib/widgets/commit-grid";
import { contactSheet } from "@/lib/widgets/contact-sheet";
import { forwardPass } from "@/lib/widgets/forward-pass";
import { invaders } from "@/lib/widgets/invaders";
import { petal } from "@/lib/widgets/petal";
import { postmark } from "@/lib/widgets/postmark";
import { mountWidget, type Maker } from "@/lib/widgets/runtime";
import { sketchpad } from "@/lib/widgets/sketchpad";
import { tag } from "@/lib/widgets/tag";
import { telegraph } from "@/lib/widgets/telegraph";
import { vellum } from "@/lib/widgets/vellum";

const MAKERS = { telegraph, contactSheet, commitGrid, forwardPass, invaders, sketchpad, petal, vellum, tag, postmark } satisfies Record<string, Maker>;

type Props = {
  kind: keyof typeof MAKERS;
  /** Face that holds the drawing. */
  face: string;
  /** What the drawing shows, for readers who cannot see it. */
  label: string;
  /** The drawing keeps the pointer for itself (a game, a pen): the page under it does not turn. */
  hold?: boolean;
};

/** A drawing on a page: a canvas the folio prints into the leaf like any other mark. */
export function Widget({ kind, face, label, hold = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    return mountWidget(canvas, face, MAKERS[kind], hold);
  }, [kind, face, hold]);

  return <canvas ref={ref} className={`viz viz--${kind}`} data-hold={hold ? "" : undefined} role="img" aria-label={label} />;
}
