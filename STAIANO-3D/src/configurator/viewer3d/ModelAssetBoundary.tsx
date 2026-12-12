"use client";
import { Component, type ReactNode } from "react";

// One console warning per asset url (module-level dedupe): a GLB that fails to load
// falls back to the sketch silently in the 3D view, so at least the console says so.
const warnedAssets = new Set<string>();

export class ModelAssetBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; resetKey?: string; assetUrl?: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    const key = this.props.assetUrl ?? error.message;
    if (!warnedAssets.has(key)) {
      warnedAssets.add(key);
      console.warn(`[Staiano] Modello 3D "${key}" non caricato: uso lo schizzo di riserva.`, error);
    }
  }
  componentDidUpdate(previous: { resetKey?: string }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey)
      this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
