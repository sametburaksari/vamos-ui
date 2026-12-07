"use client";
// Follows the visitor's light/dark setting after hydration. The inline <head> script does the same
// before first paint, but it does not run when Next renders the document on the client (the 404
// page under multiple root layouts arrives that way), so this keeps both paths in step.
import * as React from "react";

export function SystemMode() {
  React.useEffect(() => {
    const q = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", q.matches);
    apply();
    q.addEventListener("change", apply);
    return () => q.removeEventListener("change", apply);
  }, []);
  return null;
}
