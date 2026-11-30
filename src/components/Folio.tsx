"use client";

import { useEffect, useRef } from "react";
import { mountFolio } from "@/lib/folio/controller";
import { Faces } from "./Faces";

export function Folio() {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    return mountFolio(root);
  }, []);

  return (
    <main className="folio" ref={ref}>
      <canvas className="folio-canvas" data-under aria-hidden="true" />
      <div className="stage" data-stage tabIndex={-1}>
        <Faces />
      </div>
      <div className="desk" data-desk aria-hidden="true" />
      <canvas className="folio-canvas" data-over aria-hidden="true" />
      <div className="veil" data-veil aria-hidden="true">
        <div className="veil-inner">
          <p className="veil-kanji" lang="ja">
            喫茶
          </p>
          <span className="veil-bar">
            <span className="veil-sweep" />
          </span>
          <p className="veil-mark">kissa.cc</p>
        </div>
      </div>
      <p className="sr-only" data-live aria-live="polite" />
    </main>
  );
}
