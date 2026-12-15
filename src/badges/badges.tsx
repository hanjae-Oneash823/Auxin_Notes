import { BadgeFrame } from './BadgeFrame';
import { PixelSprite, Roll } from './badgeParts';
import { SPINNER } from './sprites';
import { AD_BADGES } from './adBadges';

const COUNTDOWN_DIGITS = ['9', '8', '7', '6', '5', '4', '3', '2', '1', '0'];
const TAB_COUNTS = [147, 148, 149, 150, 151, 152, 153, 154, 155, 156];
const TAB_COLORS = ['#ff5f57', '#febc2e', '#28c840', '#4aa8ff', '#c77dff', '#ff8fab', '#5ef2e6'];
const SPINNER_VERBS = ['PONDERING', 'SCHLEPPING', 'VIBING', 'BAMBOOZLING'];
const TOKEN_COUNTS = ['1.2K', '2.4K', '4.8K', '9.6K', '19K'];
const CONTEXT_PERCENTS = ['87%', '90%', '93%', '96%', '99%', '3%'];

export function AgentBadge({ scale }: { scale?: number }) {
  return (
    <BadgeFrame scale={scale} className="b-agent" label="Agent wants to: rm -rf vault/. Yes. Yes, always.">
      <div className="b-agent-title">AGENT WANTS TO:</div>
      <div className="b-agent-field">
        <span className="b-agent-cmd">rm -rf vault/</span>
        <span className="b-agent-cursor" />
      </div>
      <div className="b-agent-buttons">
        <span className="b-agent-btn b-agent-yes">YES</span>
        <span className="b-agent-btn b-agent-always">YES, ALWAYS</span>
      </div>
    </BadgeFrame>
  );
}

export function ContinueBadge({ scale }: { scale?: number }) {
  return (
    <BadgeFrame scale={scale} className="b-continue" label="Continue? Insert idea.">
      <div className="b-continue-text">
        <span className="b-big b-continue-head">CONTINUE?</span>
        <span>INSERT IDEA</span>
      </div>
      <div className="b-continue-digit">
        <span className="b-continue-ghost">8</span>
        <div className="b-continue-strip">
          {COUNTDOWN_DIGITS.map((digit) => <span key={digit}>{digit}</span>)}
        </div>
      </div>
      <div className="b-continue-over">GAME OVER</div>
    </BadgeFrame>
  );
}

export function WebringBadge({ scale }: { scale?: number }) {
  // Two copies of the tab row so the marquee wraps without a seam.
  const tabs = [...TAB_COLORS, ...TAB_COLORS];
  return (
    <BadgeFrame scale={scale} className="b-webring" label="Tab hoarders webring. 147 open, and counting.">
      <div className="b-big b-webring-title">TAB HOARDERS</div>
      <div className="b-webring-lane">
        <div className="b-webring-tabs">
          {tabs.map((color, index) => <span key={index} style={{ background: color }} />)}
        </div>
      </div>
      <div className="b-webring-nav">
        <span>&lt;</span>
        <span className="b-webring-count">
          <span className="b-webring-count-strip">
            {TAB_COUNTS.map((count) => <span key={count}>{count}</span>)}
          </span>
        </span>
        <span>OPEN</span>
        <span>&gt;</span>
      </div>
    </BadgeFrame>
  );
}

export function HotLinksBadge({ scale }: { scale?: number }) {
  return (
    <BadgeFrame scale={scale} className="b-hot" label="Hot [[links]] in your vault. 0 backlinks tonight?">
      <div className="b-big b-hot-head">HOT [[LINKS]]</div>
      <div>IN YOUR VAULT</div>
      <div className="b-hot-tail">
        <span className="b-hot-tonight">TONIGHT? <PixelHeart /></span>
        <span className="b-hot-backlinks">0 BACKLINKS</span>
      </div>
    </BadgeFrame>
  );
}

function PixelHeart() {
  return (
    <svg className="b-hot-heart" width="7" height="6" viewBox="0 0 7 6" shapeRendering="crispEdges" aria-hidden>
      <path d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z" fill="#ff2e88" />
    </svg>
  );
}


export function ContextBadge({ scale }: { scale?: number }) {
  return (
    <BadgeFrame scale={scale} className="b-ctx" label="Context 99%. Almost done! Compacting. Hi! Who are you?">
      <div className="b-stack b-big b-ctx-top">
        <span className="b-ctx-used">
          CONTEXT{' '}
          <span className="b-ctx-pct">
            <span>{CONTEXT_PERCENTS.map((pct) => <span key={pct}>{pct}</span>)}</span>
          </span>
        </span>
        <span className="b-ctx-compact">COMPACTING..</span>
      </div>
      <div className="b-ctx-bar"><div className="b-ctx-fill" /></div>
      <div className="b-stack">
        <span className="b-ctx-before">ALMOST DONE!</span>
        <span className="b-ctx-after">HI! WHO R U?</span>
      </div>
    </BadgeFrame>
  );
}

export function SpinnerBadge({ scale }: { scale?: number }) {
  return (
    <BadgeFrame scale={scale} className="b-spin" label="Pondering, schlepping, vibing, bamboozling. Esc to stop.">
      <div className="b-spin-head">
        <PixelSprite sprite={SPINNER} ms={600} />
        <span className="b-big b-spin-verb"><Roll values={SPINNER_VERBS} ms={6000} linePx={10} /></span>
      </div>
      <div className="b-spin-dim">ESC TO STOP</div>
      <div className="b-spin-dim"><Roll values={TOKEN_COUNTS} ms={6000} /> TOKENS</div>
    </BadgeFrame>
  );
}

export const BADGES = [
  AgentBadge, ContinueBadge, WebringBadge, HotLinksBadge,
  ContextBadge, SpinnerBadge,
  ...AD_BADGES,
];
