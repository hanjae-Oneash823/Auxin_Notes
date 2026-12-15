import { BadgeFrame } from './BadgeFrame';
import { PixelSprite } from './badgeParts';
import { CONE, CURSOR, GEM, SNAIL, TANGERINE } from './sprites';
import './adBadges.css';

/** Tear-off tabs at the bottom of the lost poster. */
const POSTER_TABS = 7;
const CRASH_PERCENTS = ['0%', '20%', '40%', '60%', '80%', '100%'];

interface BadgeProps {
  scale?: number;
}

export function SnailAdBadge({ scale }: BadgeProps) {
  return (
    <BadgeFrame scale={scale} className="b-snailad" label="This snail outships your agent. Devs hate him!">
      <div className="b-snailad-photo"><PixelSprite sprite={SNAIL} /></div>
      <div className="b-snailad-copy">
        <div className="b-snailad-pitch">
          <span className="b-snailad-link">THIS SNAIL</span>
          <span>OUTSHIPS</span>
          <span>YOUR AGENT</span>
        </div>
        <div className="b-snailad-hate b-big">DEVS<br />HATE HIM!</div>
      </div>
    </BadgeFrame>
  );
}

export function TangerineAdBadge({ scale }: BadgeProps) {
  return (
    <BadgeFrame scale={scale} className="b-tangad" label="Doctors hate this tangerine. Cures bugs! (It does not.)">
      <div className="b-tangad-copy">
        <span>DOCTORS HATE</span>
        <span className="b-big b-tangad-head">TANGERINE</span>
        <div className="b-stack">
          <span className="b-tangad-claim">CURES BUGS!</span>
          <span className="b-tangad-stamp">IT DOES NOT</span>
        </div>
      </div>
      <PixelSprite sprite={TANGERINE} />
    </BadgeFrame>
  );
}

export function LostBadge({ scale }: BadgeProps) {
  return (
    <BadgeFrame scale={scale} className="b-lost" label="Lost: train of thought. Tear-off tabs disappearing one by one.">
      <div className="b-lost-head">
        <span className="b-big b-lost-title">LOST</span>
        <span className="b-lost-what">TRAIN OF<br />THOUGHT</span>
      </div>
      <div className="b-lost-tabs">
        {Array.from({ length: POSTER_TABS }, (_, index) => (
          <span key={index} />
        ))}
      </div>
    </BadgeFrame>
  );
}

export function ConstructionBadge({ scale }: BadgeProps) {
  return (
    <BadgeFrame scale={scale} className="b-build" label="Graph view: under construction since v0.1.">
      <div className="b-build-stripes" />
      <div className="b-build-body">
        <PixelSprite sprite={CONE} />
        <div className="b-build-copy">
          <span className="b-big b-build-head">GRAPH VIEW</span>
          <div className="b-stack">
            <span className="b-build-soon">COMING SOON</span>
            <span className="b-build-since">SINCE v0.1</span>
          </div>
        </div>
        <PixelSprite sprite={CONE} />
      </div>
      <div className="b-build-stripes" />
    </BadgeFrame>
  );
}

export function PrizeBadge({ scale }: BadgeProps) {
  return (
    <BadgeFrame scale={scale} className="b-prize" label="Winner! Visitor number one million. Your prize: 1 backlink.">
      <span className="b-big b-prize-head">WINNER!</span>
      <div className="b-stack">
        <span className="b-prize-before">VISITOR #1M</span>
        <span className="b-prize-after">YOUR PRIZE:</span>
      </div>
      <div className="b-prize-button">
        <span className="b-prize-before">CLAIM NOW</span>
        <span className="b-prize-after">1 BACKLINK</span>
      </div>
      <span className="b-prize-cursor"><PixelSprite sprite={CURSOR} /></span>
    </BadgeFrame>
  );
}

export function BsodBadge({ scale }: BadgeProps) {
  return (
    <BadgeFrame scale={scale} className="b-bsod" label="Your vault crashed. Cause: 147 tabs.">
      <span className="b-big b-bsod-face">:(</span>
      <div className="b-bsod-copy">
        <span>VAULT CRASH</span>
        <div className="b-stack">
          <span className="b-bsod-before">COLLECTING</span>
          <span className="b-bsod-after">CAUSE:</span>
        </div>
        <div className="b-stack">
          <span className="b-bsod-before b-bsod-pct">
            <span>{CRASH_PERCENTS.map((pct) => <span key={pct}>{pct}</span>)}</span>
          </span>
          <span className="b-bsod-after">147 TABS</span>
        </div>
      </div>
    </BadgeFrame>
  );
}

export function RockBadge({ scale }: BadgeProps) {
  return (
    <BadgeFrame scale={scale} className="b-rock" label="Totally original rock. Legally distinct rock.">
      <span className="b-rock-gem"><PixelSprite sprite={GEM} /></span>
      <div className="b-rock-copy">
        <div className="b-stack">
          <span className="b-rock-before">TOTALLY</span>
          <span className="b-rock-after">LEGALLY</span>
        </div>
        <div className="b-stack">
          <span className="b-rock-before">ORIGINAL</span>
          <span className="b-rock-after">DISTINCT</span>
        </div>
        <span className="b-big b-rock-head">ROCK</span>
      </div>
    </BadgeFrame>
  );
}

export const AD_BADGES = [SnailAdBadge, TangerineAdBadge, LostBadge, ConstructionBadge, PrizeBadge, BsodBadge, RockBadge];
