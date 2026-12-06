"use client";
// Landing hero: headline, the "New mission" and "Connect your agent" buttons, and the 3D emblem, which loads
// separately from the mission controls. License notice for the adapted hero: cinematic-hero.LICENSE.txt.

import { StatueViewer } from "./statue-viewer";
import { PRODUCT_NAME } from "@/src/shared/product";

/** Hero section; the two buttons call onNewMission and onConnect and do nothing else. */
export function CinematicHero({ onNewMission, onConnect }: { onNewMission: () => void; onConnect: () => void }) {
  return <section className="cinematic-hero" aria-labelledby="brand-hero-title">
    <div className="brand-hero-copy">
      <p className="eyebrow"><span/> YOUR AGENT’S EXTRA HANDS</p>
      <h1 id="brand-hero-title">Hands free.<br/><em>In good hands.</em></h1>
      <p className="brand-hero-description">Your agent has a plan.<br/>{PRODUCT_NAME} brings the extra hands.</p>
      <div className="brand-hero-actions">
        <button className="button primary" onClick={onNewMission}>
          <span aria-hidden="true">+</span>New mission<svg
            width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
            aria-hidden="true"
          ><path d="M4 12h15m-6-6 6 6-6 6"/></svg>
        </button>
        <button className="brand-hero-secondary" onClick={onConnect}>
          Connect your agent<span aria-hidden="true">↗</span>
        </button>
      </div>
      <p className="brand-hero-assurance">
        <svg
          width="14" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6l8-4Z"/>
          <path d="m8 12 3 3 5-6"/>
        </svg>Every commitment is still your call.
      </p>
    </div>
    <StatueViewer/>
  </section>;
}
