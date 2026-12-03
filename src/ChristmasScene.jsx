import React, { useEffect, useRef } from "react";
import { mount } from "./lib/demos/xmas/mount.js";

/** The parent must have a non-zero height. Unmounting disposes the scene. */
export function ChristmasScene() {
  const root = useRef(null);
  useEffect(() => mount(root.current), []);
  return <div ref={root} className="christmas-scene" aria-label="Interactive Christmas snow globe" />;
}
