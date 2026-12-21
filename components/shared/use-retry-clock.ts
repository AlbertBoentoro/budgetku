"use client";

import { useEffect, useRef, useState } from "react";
import { retryLabel } from "@/lib/retry-clock";

export function useRetryClock() {
  const [label, setLabel] = useState("");
  const deadline = useRef(0);
  const locked = useRef(false);
  const active = Boolean(label);

  useEffect(() => {
    if (!active) return;
    const tick = () => setLabel(retryLabel(Math.ceil((deadline.current - Date.now()) / 1000)));
    const timer = window.setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active]);

  function begin() {
    if (locked.current || Date.now() < deadline.current) return false;
    locked.current = true;
    return true;
  }

  function wait(seconds: number) {
    const text = retryLabel(seconds);
    if (!text) return "";
    deadline.current = Date.now() + seconds * 1000;
    setLabel(text);
    return "Batas tercapai. " + text + ".";
  }

  return {
    label, begin, wait,
    finish() { locked.current = false; },
    fromResponse(response: Response) {
      return response.status === 429 ? wait(Number(response.headers.get("Retry-After"))) : "";
    },
  };
}
