"use client";

import { useEffect, useRef, useState } from "react";
import { sound } from "@/lib/sound";

type Props = {
  off: string;
  on: string;
  /** Face that holds the switch; its print is renewed when the label changes. */
  face: string;
};

/** The mobile sound control: one line of small type, synced with the desk switch. */
export function SoundToggle({ off, on, face }: Props) {
  const [enabled, setEnabled] = useState(true);
  const ref = useRef<HTMLButtonElement>(null);
  const first = useRef(true);

  useEffect(() => {
    setEnabled(sound.on);
    return sound.subscribe(setEnabled);
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    ref.current?.dispatchEvent(new CustomEvent("folio:ink", { bubbles: true, detail: { face } }));
  }, [enabled, face]);

  return (
    <button ref={ref} type="button" className="sound" aria-pressed={enabled} onClick={() => sound.toggle()}>
      {enabled ? on : off}
    </button>
  );
}
